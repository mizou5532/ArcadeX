import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type {
  ClientMetricsSample,
  DiagnosticCategory,
  DiagnosticRecordingState,
  DiagnosticReportInput,
  DiagnosticReportSummary,
  TelemetrySnapshot,
} from '@shared/types';
import { detectSalonInfo } from './salon';

const execFileAsync = promisify(execFile);

const MAX_TELEMETRY_BUFFER = 120;
const MAX_EVENT_BUFFER = 100;
const MAX_RECORDING_SAMPLES = 600;
const MAX_RECORDING_MS = 10 * 60_000;
const GPU_CACHE_MS = 3_000;
const SAFE_ID_RE = /^[a-zA-Z0-9_-]+$/;

export const DIAGNOSTIC_CATEGORY_LABELS: Record<DiagnosticCategory, string> = {
  lag: 'Lag / saccades',
  controller: 'Manette / latence entrée',
  display_audio: 'Image / résolution / audio',
  launch: 'Lancement de jeu',
  network: 'Réseau / Sunshine / Moonlight',
  other: 'Autre problème',
};

export interface DiagnosticEvent {
  ts: string;
  source: string;
  message: string;
}

export interface DiagnosticsDeps {
  userDataDir: string;
  appVersion: string;
  execPath?: string;
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  now?: () => Date;
  getDisplayInfo?: () => TelemetrySnapshot['display'];
  getActiveGameTitle?: () => Promise<string | undefined>;
  probeGpu?: () => Promise<TelemetrySnapshot['system']['gpu'] | undefined>;
  probeSunshine?: () => Promise<{ running: boolean; latencyMs: number | null }>;
  readSunshineLogTail?: () => Promise<string[]>;
  detectNetworkType?: () => 'ethernet' | 'wifi' | 'other';
  /** Comptes Xbox / Riot : lignes d'état sans jeton ni identifiant. */
  platformLines?: () => string[];
}

interface CpuTotals {
  idle: number;
  total: number;
}

function readCpuTotals(): CpuTotals {
  let idle = 0;
  let total = 0;
  for (const cpu of os.cpus()) {
    idle += cpu.times.idle;
    total += cpu.times.user + cpu.times.nice + cpu.times.sys + cpu.times.irq + cpu.times.idle;
  }
  return { idle, total };
}

/** Nettoie une ligne de log (retire tokens, mots de passe, clés hex longues et IP publiques). */
export function sanitizeLogLine(line: string): string {
  return line
    .replace(/(api[_-]?key|token|password|secret|authorization)\s*[:=]\s*\S+/gi, '$1=[MASQUÉ]')
    .replace(/\b[A-Fa-f0-9]{32,}\b/g, '[CLÉ_MASQUÉE]')
    .replace(/\b(?!127\.0\.0\.1\b)(?:\d{1,3}\.){3}\d{1,3}\b/g, '[IP]');
}

/** Déduit le type de réseau actif principal (Ethernet vs Wi-Fi) depuis les interfaces locales. */
export function defaultDetectNetworkType(): 'ethernet' | 'wifi' | 'other' {
  const ifaces = os.networkInterfaces();
  let sawWifi = false;
  let sawEth = false;
  for (const [name, addrs] of Object.entries(ifaces)) {
    if (!addrs?.some((a) => !a.internal && a.family === 'IPv4')) continue;
    const low = name.toLowerCase();
    if (/wi-?fi|wlan|wireless|airport/.test(low)) sawWifi = true;
    else if (/ethernet|eth\d|enp|eno|lan/.test(low)) sawEth = true;
  }
  if (sawEth) return 'ethernet';
  if (sawWifi) return 'wifi';
  return 'other';
}

/** Sonde locale TCP (127.0.0.1) vers Sunshine (ports 47989 / 47990) avec mesure RTT ms. */
export async function defaultProbeSunshine(): Promise<{ running: boolean; latencyMs: number | null }> {
  const probePort = (port: number) =>
    new Promise<number | null>((resolve) => {
      const start = performance.now();
      const sock = net.createConnection({ host: '127.0.0.1', port });
      let done = false;
      const finish = (ms: number | null) => {
        if (done) return;
        done = true;
        sock.destroy();
        resolve(ms);
      };
      sock.setTimeout(150);
      sock.once('connect', () => finish(Math.round((performance.now() - start) * 10) / 10));
      sock.once('timeout', () => finish(null));
      sock.once('error', () => finish(null));
    });

  const p1 = await probePort(47989);
  if (p1 !== null) return { running: true, latencyMs: p1 };
  const p2 = await probePort(47990);
  if (p2 !== null) return { running: true, latencyMs: p2 };
  return { running: false, latencyMs: null };
}

/** Interroge nvidia-smi (si présent) de manière non bloquante ; renvoie undefined sinon. */
export async function defaultProbeGpu(): Promise<TelemetrySnapshot['system']['gpu'] | undefined> {
  try {
    const { stdout } = await execFileAsync(
      'nvidia-smi',
      ['--query-gpu=name,utilization.gpu,temperature.gpu,memory.used,memory.total', '--format=csv,noheader,nounits'],
      { timeout: 1500, windowsHide: true },
    );
    const firstLine = stdout.trim().split(/\r?\n/)[0];
    if (!firstLine) return undefined;
    const [name, util, temp, used, total] = firstLine.split(',').map((s) => s.trim());
    if (!name) return undefined;
    const num = (v: string | undefined): number | null => {
      const n = Number(v);
      return Number.isFinite(n) ? n : null;
    };
    return {
      name,
      utilizationPercent: num(util),
      temperatureC: num(temp),
      vramUsedMb: num(used),
      vramTotalMb: num(total),
    };
  } catch {
    return undefined;
  }
}

/** Emplacements standards du journal Sunshine (Windows / Mac / Linux). */
export function sunshineLogCandidatePaths(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  if (platform === 'win32') {
    const pf = env.ProgramFiles || 'C:\\Program Files';
    const out = [path.win32.join(pf, 'Sunshine', 'config', 'sunshine.log')];
    if (env.LOCALAPPDATA) out.push(path.win32.join(env.LOCALAPPDATA, 'Sunshine', 'sunshine.log'));
    return out;
  }
  const home = env.HOME || os.homedir();
  return [path.join(home, '.config', 'sunshine', 'sunshine.log')];
}

export async function defaultReadSunshineLogTail(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
): Promise<string[]> {
  for (const file of sunshineLogCandidatePaths(platform, env)) {
    try {
      if (!existsSync(file)) continue;
      const raw = await readFile(file, 'utf8');
      const lines = raw.split(/\r?\n/).filter(Boolean);
      return lines.slice(-60).map(sanitizeLogLine);
    } catch {
      // ignore unreadable log
    }
  }
  return [];
}

/** Détecte si une session Moonlight semble active d'après les dernières lignes de sunshine.log. */
export function isSunshineSessionActiveFromLog(lines: readonly string[]): boolean {
  let active = false;
  for (const line of lines) {
    if (/CLIENT CONNECTED|Starting streaming|Launching app/i.test(line)) active = true;
    else if (/CLIENT DISCONNECTED|Streaming stopped|Session ended/i.test(line)) active = false;
  }
  return active;
}

function statsOf(values: number[]): { min: number; avg: number; max: number } | null {
  if (values.length === 0) return null;
  let min = values[0];
  let max = values[0];
  let sum = 0;
  for (const v of values) {
    if (v < min) min = v;
    if (v > max) max = v;
    sum += v;
  }
  return {
    min: Math.round(min * 10) / 10,
    avg: Math.round((sum / values.length) * 10) / 10,
    max: Math.round(max * 10) / 10,
  };
}

function formatReportMarkdown(data: {
  id: string;
  createdAt: string;
  appVersion: string;
  platform: string;
  osRelease: string;
  category: DiagnosticCategory;
  note?: string;
  durationSec: number;
  telemetry: TelemetrySnapshot[];
  clientSamples: ClientMetricsSample[];
  events: DiagnosticEvent[];
  sunshineLogTail: string[];
  platformLines?: string[];
}): string {
  const latest = data.telemetry[data.telemetry.length - 1];
  const latestClient = data.clientSamples[data.clientSamples.length - 1];
  const fpsStats = statsOf(data.clientSamples.map((s) => s.fps).filter((v): v is number => v != null && v > 0));
  const ftStats = statsOf(data.clientSamples.map((s) => s.frameTimeMs).filter((v): v is number => v != null && v > 0));
  const worstFt = statsOf(data.clientSamples.map((s) => s.worstFrameTimeMs).filter((v): v is number => v != null && v > 0));
  const cpuStats = statsOf(data.telemetry.map((t) => t.system.cpuPercent).filter((v): v is number => v != null));
  const gpuUtilStats = statsOf(data.telemetry.map((t) => t.system.gpu?.utilizationPercent).filter((v): v is number => v != null));
  const gpuTempStats = statsOf(data.telemetry.map((t) => t.system.gpu?.temperatureC).filter((v): v is number => v != null));
  const latStats = statsOf(data.telemetry.map((t) => t.streaming.localLatencyMs).filter((v): v is number => v != null));

  const lines: string[] = [
    `# Rapport de diagnostic ArcadeX — ${data.id}`,
    '',
    `- **Date** : ${data.createdAt}`,
    `- **Version ArcadeX** : ${data.appVersion} (${data.platform} ${data.osRelease})`,
    `- **Catégorie** : ${DIAGNOSTIC_CATEGORY_LABELS[data.category] ?? data.category}`,
    ...(data.note ? [`- **Note utilisateur** : ${data.note}`] : []),
    `- **Durée analysée** : ${data.durationSec} s (${data.telemetry.length} relevés système, ${data.clientSamples.length} relevés interface)`,
  ];

  if (latest) {
    const d = latest.display;
    lines.push(
      '',
      '## Affichage & Streaming',
      `- **Résolution physique** : ${d.width}×${d.height} (échelle ${Math.round(d.scaleFactor * 100)} %, ${d.refreshRateHz ? `${d.refreshRateHz} Hz` : 'Hz inconnu'}, ${d.fullScreen ? 'plein écran' : 'fenêtré'})`,
      `- **Sunshine** : ${latest.streaming.sunshineInstalled ? 'installé' : 'non détecté'} · ${latest.streaming.sunshineRunning ? 'en cours' : 'arrêté'}${latest.streaming.sunshineSessionActive ? ' · session Moonlight active' : ''}`,
      `- **Réseau PC** : ${latest.streaming.networkType === 'ethernet' ? 'Ethernet' : latest.streaming.networkType === 'wifi' ? 'Wi-Fi (attention aux saccades en streaming)' : 'autre / inconnu'}`,
      ...(latStats ? [`- **Latence locale Sunshine** : min ${latStats.min} ms · moy ${latStats.avg} ms · max ${latStats.max} ms`] : []),
      ...(latest.activeGameTitle ? [`- **Jeu actif** : ${latest.activeGameTitle}`] : []),
    );
  }

  lines.push('', '## Performances');
  if (fpsStats) lines.push(`- **FPS** : min ${fpsStats.min} · moy ${fpsStats.avg} · max ${fpsStats.max}`);
  if (ftStats) lines.push(`- **Frametime** : moy ${ftStats.avg} ms · max ${worstFt ? worstFt.max : ftStats.max} ms`);
  if (cpuStats) lines.push(`- **CPU** : moy ${cpuStats.avg} % · max ${cpuStats.max} %`);
  if (latest) {
    const usedGb = (latest.system.ramUsedBytes / 1024 ** 3).toFixed(1);
    const totalGb = (latest.system.ramTotalBytes / 1024 ** 3).toFixed(1);
    lines.push(`- **RAM** : ${usedGb} / ${totalGb} Go (${latest.system.ramPercent} %)`);
  }
  if (latest?.system.gpu) {
    const g = latest.system.gpu;
    const parts = [g.name];
    if (gpuUtilStats) parts.push(`usage moy ${gpuUtilStats.avg} % / max ${gpuUtilStats.max} %`);
    if (gpuTempStats) parts.push(`temp max ${gpuTempStats.max} °C`);
    if (g.vramUsedMb != null && g.vramTotalMb != null) parts.push(`VRAM ${g.vramUsedMb}/${g.vramTotalMb} Mo`);
    lines.push(`- **GPU** : ${parts.join(' · ')}`);
  }

  const pads = latestClient?.gamepads ?? [];
  lines.push('', '## Manettes détectées');
  if (pads.length === 0) {
    lines.push('- Aucune manette détectée au moment de la capture.');
  } else {
    for (const p of pads) {
      const extras = [
        `mapping=${p.mapping || 'inconnu'}`,
        `${p.buttons} boutons / ${p.axes} axes`,
        ...(p.maxDrift != null ? [`dérive max ${p.maxDrift.toFixed(3)}`] : []),
        ...(p.pollHz != null ? [`sondage ~${p.pollHz} Hz`] : []),
        ...(p.lastInputLatencyMs != null ? [`test latence ${p.lastInputLatencyMs} ms`] : []),
      ];
      lines.push(`- **${p.id}** (${extras.join(', ')})`);
    }
  }

  if (data.platformLines?.length) lines.push('', '## Comptes Xbox et Riot', ...data.platformLines);

  if (data.events.length > 0) {
    lines.push('', '## Événements récents ArcadeX');
    for (const ev of data.events.slice(-20)) {
      lines.push(`- \`${ev.ts}\` [${ev.source}] ${ev.message}`);
    }
  }

  if (data.sunshineLogTail.length > 0) {
    lines.push('', '## Extrait récent sunshine.log (nettoyé)', '```', ...data.sunshineLogTail.slice(-25), '```');
  }

  return lines.join('\n');
}

interface StoredDiagnosticReport {
  summary: DiagnosticReportSummary;
  appVersion: string;
  platform: string;
  osRelease: string;
  telemetry: TelemetrySnapshot[];
  clientSamples: ClientMetricsSample[];
  events: DiagnosticEvent[];
  sunshineLogTail: string[];
}

export class DiagnosticsService {
  private readonly dir: string;
  private lastCpu: CpuTotals = readCpuTotals();
  private gpuCache: { at: number; value: TelemetrySnapshot['system']['gpu'] | undefined } | null = null;
  private readonly telemetryBuffer: TelemetrySnapshot[] = [];
  private readonly eventBuffer: DiagnosticEvent[] = [];
  private lastClientSample: ClientMetricsSample | null = null;

  private activeRecording: {
    startedAt: number;
    startedIso: string;
    category: DiagnosticCategory;
    telemetry: TelemetrySnapshot[];
    clientSamples: ClientMetricsSample[];
    eventsStartIdx: number;
    timer: ReturnType<typeof setInterval> | null;
  } | null = null;

  constructor(private readonly deps: DiagnosticsDeps) {
    this.dir = path.join(deps.userDataDir, 'diagnostics');
  }

  private now(): Date {
    return (this.deps.now ?? (() => new Date()))();
  }

  async diagnosticsDir(): Promise<string> {
    await mkdir(this.dir, { recursive: true });
    return this.dir;
  }

  recordEvent(source: string, message: string): void {
    const clean = sanitizeLogLine(String(message).slice(0, 400));
    this.eventBuffer.push({ ts: this.now().toISOString(), source, message: clean });
    if (this.eventBuffer.length > MAX_EVENT_BUFFER) {
      this.eventBuffer.splice(0, this.eventBuffer.length - MAX_EVENT_BUFFER);
    }
  }

  private sampleCpuPercent(): number | null {
    const cur = readCpuTotals();
    const diffTotal = cur.total - this.lastCpu.total;
    const diffIdle = cur.idle - this.lastCpu.idle;
    this.lastCpu = cur;
    if (diffTotal <= 0) return null;
    const pct = Math.max(0, Math.min(100, Math.round(((diffTotal - diffIdle) / diffTotal) * 100)));
    return pct;
  }

  private async getGpu(): Promise<TelemetrySnapshot['system']['gpu'] | undefined> {
    const nowMs = Date.now();
    if (this.gpuCache && nowMs - this.gpuCache.at < GPU_CACHE_MS) {
      return this.gpuCache.value;
    }
    const probe = this.deps.probeGpu ?? defaultProbeGpu;
    const value = await probe().catch(() => undefined);
    this.gpuCache = { at: nowMs, value };
    return value;
  }

  async getTelemetry(): Promise<TelemetrySnapshot> {
    const platform = this.deps.platform ?? process.platform;
    const env = this.deps.env ?? process.env;
    const salon = detectSalonInfo(this.deps.execPath ?? process.execPath, platform, env);
    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const usedMem = Math.max(0, totalMem - freeMem);
    const ramPercent = totalMem > 0 ? Math.round((usedMem / totalMem) * 100) : 0;

    const [gpu, sunshineProbe, logTail, activeGameTitle] = await Promise.all([
      this.getGpu(),
      (this.deps.probeSunshine ?? defaultProbeSunshine)().catch(() => ({ running: false, latencyMs: null })),
      (this.deps.readSunshineLogTail ?? (() => defaultReadSunshineLogTail(platform, env)))().catch(() => []),
      this.deps.getActiveGameTitle ? this.deps.getActiveGameTitle().catch(() => undefined) : Promise.resolve(undefined),
    ]);

    const display = this.deps.getDisplayInfo
      ? this.deps.getDisplayInfo()
      : { width: 1920, height: 1080, scaleFactor: 1, refreshRateHz: null, fullScreen: false };

    const snap: TelemetrySnapshot = {
      ts: this.now().toISOString(),
      display,
      system: {
        cpuPercent: this.sampleCpuPercent(),
        ramUsedBytes: usedMem,
        ramTotalBytes: totalMem,
        ramPercent,
        ...(gpu ? { gpu } : {}),
      },
      streaming: {
        sunshineInstalled: salon.sunshineInstalled,
        sunshineRunning: sunshineProbe.running,
        sunshineSessionActive: sunshineProbe.running && isSunshineSessionActiveFromLog(logTail),
        localLatencyMs: sunshineProbe.latencyMs,
        networkType: (this.deps.detectNetworkType ?? defaultDetectNetworkType)(),
      },
      ...(activeGameTitle ? { activeGameTitle } : {}),
    };

    this.telemetryBuffer.push(snap);
    if (this.telemetryBuffer.length > MAX_TELEMETRY_BUFFER) {
      this.telemetryBuffer.splice(0, this.telemetryBuffer.length - MAX_TELEMETRY_BUFFER);
    }

    return snap;
  }

  /** Vérification légère de session Moonlight active (sans sonde GPU ni métriques CPU). */
  async isSunshineSessionActive(): Promise<boolean> {
    const platform = this.deps.platform ?? process.platform;
    const env = this.deps.env ?? process.env;
    const probe = await (this.deps.probeSunshine ?? defaultProbeSunshine)().catch(() => ({ running: false, latencyMs: null }));
    if (!probe.running) return false;
    const logTail = await (this.deps.readSunshineLogTail ?? (() => defaultReadSunshineLogTail(platform, env)))().catch(() => []);
    return isSunshineSessionActiveFromLog(logTail);
  }

  getState(): DiagnosticRecordingState {
    if (!this.activeRecording) {
      return { recording: false, startedAt: null, category: 'lag', sampleCount: 0 };
    }
    return {
      recording: true,
      startedAt: this.activeRecording.startedIso,
      category: this.activeRecording.category,
      sampleCount: this.activeRecording.telemetry.length + this.activeRecording.clientSamples.length,
    };
  }

  async startRecording(category: DiagnosticCategory, clientSample?: ClientMetricsSample): Promise<DiagnosticRecordingState> {
    if (this.activeRecording) {
      return this.getState();
    }
    const now = this.now();
    const initialTelemetry = await this.getTelemetry();
    const rec = {
      startedAt: now.getTime(),
      startedIso: now.toISOString(),
      category,
      telemetry: [initialTelemetry],
      clientSamples: clientSample ? [clientSample] : [],
      eventsStartIdx: this.eventBuffer.length,
      timer: null as ReturnType<typeof setInterval> | null,
    };
    if (clientSample) this.lastClientSample = clientSample;
    this.recordEvent('diagnostic', `Enregistrement démarré (${DIAGNOSTIC_CATEGORY_LABELS[category]})`);

    rec.timer = setInterval(() => {
      if (!this.activeRecording) return;
      if (this.now().getTime() - rec.startedAt >= MAX_RECORDING_MS) {
        void this.stopRecording('Arrêt automatique (durée maximale 10 min atteinte)').catch(() => undefined);
        return;
      }
      void this.getTelemetry()
        .then((snap) => {
          if (this.activeRecording === rec && rec.telemetry.length < MAX_RECORDING_SAMPLES) {
            rec.telemetry.push(snap);
          }
        })
        .catch(() => undefined);
    }, 2_000);
    rec.timer.unref?.();

    this.activeRecording = rec;
    return this.getState();
  }

  pushClientSample(sample: ClientMetricsSample): void {
    this.lastClientSample = sample;
    if (this.activeRecording && this.activeRecording.clientSamples.length < MAX_RECORDING_SAMPLES) {
      this.activeRecording.clientSamples.push(sample);
    }
  }

  async stopRecording(note?: string): Promise<DiagnosticReportSummary> {
    const rec = this.activeRecording;
    if (!rec) {
      return this.captureInstantReport({ category: 'other', note });
    }
    this.activeRecording = null;
    if (rec.timer) clearInterval(rec.timer);

    const finalSnap = await this.getTelemetry();
    rec.telemetry.push(finalSnap);
    const durationSec = Math.max(1, Math.round((this.now().getTime() - rec.startedAt) / 1000));
    const events = this.eventBuffer.slice(Math.max(0, rec.eventsStartIdx - 10));

    return this.saveReport({
      category: rec.category,
      note: note?.trim() || undefined,
      durationSec,
      telemetry: rec.telemetry,
      clientSamples: rec.clientSamples,
      events,
    });
  }

  async captureInstantReport(input: DiagnosticReportInput): Promise<DiagnosticReportSummary> {
    const snap = await this.getTelemetry();
    const recentTelemetry = this.telemetryBuffer.slice(-30);
    if (!recentTelemetry.includes(snap)) recentTelemetry.push(snap);
    const clientSamples: ClientMetricsSample[] = [];
    if (input.samples?.length) clientSamples.push(...input.samples);
    else if (input.clientSample) clientSamples.push(input.clientSample);
    else if (this.lastClientSample) clientSamples.push(this.lastClientSample);

    return this.saveReport({
      category: input.category,
      note: input.note?.trim() || undefined,
      durationSec: Math.max(0, recentTelemetry.length * 2),
      telemetry: recentTelemetry,
      clientSamples,
      events: this.eventBuffer.slice(-25),
    });
  }

  private async saveReport(params: {
    category: DiagnosticCategory;
    note?: string;
    durationSec: number;
    telemetry: TelemetrySnapshot[];
    clientSamples: ClientMetricsSample[];
    events: DiagnosticEvent[];
  }): Promise<DiagnosticReportSummary> {
    const now = this.now();
    const createdAt = now.toISOString();
    const stamp = createdAt.replace(/[:.]/g, '-').slice(0, 19);
    const id = `diag-${stamp}-${Math.random().toString(36).slice(2, 6)}`;
    const fileName = `${id}.md`;
    const platform = this.deps.platform ?? process.platform;
    const env = this.deps.env ?? process.env;
    const sunshineLogTail = await (this.deps.readSunshineLogTail ?? (() => defaultReadSunshineLogTail(platform, env)))().catch(
      () => [],
    );

    const summaryText = formatReportMarkdown({
      id,
      createdAt,
      appVersion: this.deps.appVersion,
      platform,
      osRelease: os.release(),
      category: params.category,
      note: params.note,
      durationSec: params.durationSec,
      platformLines: (() => {
        try {
          return this.deps.platformLines?.() ?? [];
        } catch {
          return [];
        }
      })(),
      telemetry: params.telemetry,
      clientSamples: params.clientSamples,
      events: params.events,
      sunshineLogTail,
    });

    const summary: DiagnosticReportSummary = {
      id,
      fileName,
      createdAt,
      category: params.category,
      ...(params.note ? { note: params.note } : {}),
      durationSec: params.durationSec,
      sampleCount: params.telemetry.length + params.clientSamples.length,
      summaryText,
    };

    const stored: StoredDiagnosticReport = {
      summary,
      appVersion: this.deps.appVersion,
      platform,
      osRelease: os.release(),
      telemetry: params.telemetry,
      clientSamples: params.clientSamples,
      events: params.events,
      sunshineLogTail,
    };

    await mkdir(this.dir, { recursive: true });
    await Promise.all([
      writeFile(path.join(this.dir, `${id}.json`), JSON.stringify(stored, null, 2), 'utf8'),
      writeFile(path.join(this.dir, `${id}.md`), summaryText, 'utf8'),
    ]);

    return summary;
  }

  async listReports(): Promise<DiagnosticReportSummary[]> {
    let entries: string[];
    try {
      entries = await readdir(this.dir);
    } catch {
      return [];
    }
    const out: DiagnosticReportSummary[] = [];
    for (const name of entries) {
      if (!name.endsWith('.json')) continue;
      try {
        const raw = await readFile(path.join(this.dir, name), 'utf8');
        const parsed = JSON.parse(raw) as Partial<StoredDiagnosticReport>;
        if (parsed.summary && typeof parsed.summary.id === 'string' && typeof parsed.summary.createdAt === 'string') {
          out.push(parsed.summary);
        }
      } catch {
        // ignore corrupted file
      }
    }
    return out.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }

  async deleteReport(id: string): Promise<DiagnosticReportSummary[]> {
    if (!SAFE_ID_RE.test(id)) throw new Error('Identifiant de rapport invalide');
    await rm(path.join(this.dir, `${id}.json`), { force: true });
    await rm(path.join(this.dir, `${id}.md`), { force: true });
    return this.listReports();
  }

  dispose(): void {
    if (this.activeRecording?.timer) {
      clearInterval(this.activeRecording.timer);
      this.activeRecording.timer = null;
    }
  }
}

import { spawn as nodeSpawn } from 'node:child_process';
import { access } from 'node:fs/promises';
import path from 'node:path';
import type { UpdatePhase } from '@shared/types';
import { fetchJson } from '../http';

/**
 * N° 69 : mises à jour des jeux Epic faites par Steammm, avec Legendary (outil libre utilisé par le
 * lanceur Heroic), embarqué dans l'installeur (`resources/legendary.exe`). Legendary a sa propre
 * configuration (`<données>/legendary`, variable LEGENDARY_CONFIG_PATH) et **sa propre session** :
 * Steammm lui donne un code d'échange à usage unique, jamais ses jetons. La synchronisation
 * ponctuelle (`egl-sync --one-shot`) garde le lanceur Epic au courant des versions installées.
 */

const EXCHANGE_URL = 'https://account-public-service-prod03.ol.epicgames.com/account/api/oauth/exchange';

export interface LegendaryProgress { phase: UpdatePhase; percent?: number; etaSec?: number; bytesDone?: number; bytesTotal?: number; bytesPerSecond?: number }

const MIB = 1024 * 1024;
const hms = (h: string, m: string, s: string) => Number(h) * 3600 + Number(m) * 60 + Number(s);

/** Lit une ligne de sortie de Legendary ; null si elle ne dit rien de la progression. */
export function parseLegendaryLine(line: string): Partial<LegendaryProgress> | null {
  let m = /= Progress: ([\d.]+)% \(\d+\/\d+\), Running for [\d:]+, ETA: (\d+):(\d\d):(\d\d)/.exec(line);
  if (m) return { phase: 'downloading', percent: Number(m[1]), etaSec: hms(m[2], m[3], m[4]) };
  m = /Download size: ([\d.]+) MiB/.exec(line);
  if (m) return { bytesTotal: Math.round(Number(m[1]) * MIB) };
  m = / - Downloaded: ([\d.]+) MiB/.exec(line);
  if (m) return { bytesDone: Math.round(Number(m[1]) * MIB) };
  m = / \+ Download\s+- ([\d.]+) MiB\/s \(raw\)/.exec(line);
  if (m) return { bytesPerSecond: Math.round(Number(m[1]) * MIB) };
  if (/Verification progress|Verifying/i.test(line)) return { phase: 'verifying' };
  if (/Preparing download|Downloading manifest|Parsing game manifest/i.test(line)) return { phase: 'preallocating' };
  if (/Finished installation process|Download size is 0/i.test(line)) return { phase: 'finishing' };
  return null;
}

/** Code d'échange à usage unique (pour `legendary auth --token`), obtenu avec la session de Steammm. */
export async function getExchangeCode(accessToken: string): Promise<string> {
  const r = await fetchJson<{ code?: string }>(EXCHANGE_URL, { headers: { Authorization: `bearer ${accessToken}` } });
  if (!r.code) throw new Error('exchange');
  return r.code;
}

export interface Spawned { done: Promise<number>; kill(): void }
export type SpawnFn = (exe: string, args: string[], env: Record<string, string>, onLine: (line: string) => void) => Spawned;

/** Lance une commande et découpe sa sortie (stdout + stderr) en lignes. */
export const defaultSpawn: SpawnFn = (exe, args, env, onLine) => {
  const child = nodeSpawn(exe, args, { env: { ...process.env, ...env }, windowsHide: true });
  let buffer = '';
  const feed = (chunk: Buffer) => {
    buffer += chunk.toString('utf8');
    const lines = buffer.split(/\r?\n|\r/);
    buffer = lines.pop() ?? '';
    for (const l of lines) if (l.trim()) onLine(l);
  };
  child.stdout?.on('data', feed);
  child.stderr?.on('data', feed);
  return {
    done: new Promise((resolve) => {
      child.on('error', () => resolve(-1));
      child.on('close', (code) => {
        if (buffer.trim()) onLine(buffer);
        resolve(code ?? -1);
      });
    }),
    kill: () => child.kill(),
  };
};

export interface LegendaryDeps {
  /** Chemin de legendary.exe (null : absent, mises à jour Epic par le lanceur Epic). */
  exePath: string | null;
  configDir: string;
  /** Jeton d'accès Epic à jour de Steammm (null : pas connecté). */
  getAccessToken: () => Promise<string | null>;
  spawn?: SpawnFn;
  exchange?: (accessToken: string) => Promise<string>;
  exists?: (file: string) => Promise<boolean>;
}

const fileExists = (f: string) => access(f).then(() => true, () => false);

export class LegendaryUpdater {
  private synced = false;
  private readonly running = new Map<string, Spawned>();

  constructor(private readonly deps: LegendaryDeps) {}

  get available(): boolean {
    return !!this.deps.exePath;
  }

  isRunning(appName: string): boolean {
    return this.running.has(appName);
  }

  private run(args: string[], onLine: (l: string) => void = () => undefined, key?: string): Promise<number> {
    const exe = this.deps.exePath;
    if (!exe) return Promise.reject(new Error('legendary-missing'));
    const p = (this.deps.spawn ?? defaultSpawn)(exe, args, { LEGENDARY_CONFIG_PATH: this.deps.configDir }, onLine);
    if (key) this.running.set(key, p);
    return p.done.finally(() => {
      if (key) this.running.delete(key);
    });
  }

  /** Session Legendary : créée une fois avec un code d'échange (Legendary la rafraîchit ensuite seul). */
  private async ensureLoggedIn(): Promise<void> {
    if (await (this.deps.exists ?? fileExists)(path.join(this.deps.configDir, 'user.json'))) return;
    const token = await this.deps.getAccessToken();
    if (!token) throw new Error('epic-login');
    const code = await (this.deps.exchange ?? getExchangeCode)(token);
    if ((await this.run(['auth', '--token', code])) !== 0) throw new Error('legendary-auth');
  }

  /** Met à jour un jeu Epic installé par le lanceur Epic ; `onProgress` reçoit la progression. */
  async update(appName: string, onProgress: (p: LegendaryProgress) => void): Promise<void> {
    if (!/^[\w.-]{1,120}$/.test(appName)) throw new Error('Argument invalide');
    if (this.running.has(appName)) return;
    onProgress({ phase: 'preallocating' });
    await this.ensureLoggedIn();
    if (!this.synced) {
      // Liste des jeux (base de Legendary) puis import des jeux installés par le lanceur Epic.
      await this.run(['list-games', '--json']);
      if ((await this.run(['-y', 'egl-sync', '--one-shot'])) !== 0) throw new Error('legendary-sync');
      this.synced = true;
    }
    let state: LegendaryProgress = { phase: 'preallocating' };
    const code = await this.run(
      ['-y', 'update', appName, '--skip-sdl'],
      (line) => {
        const p = parseLegendaryLine(line);
        if (!p) return;
        state = { ...state, ...p };
        onProgress(state);
      },
      appName,
    );
    if (code !== 0) throw new Error(this.cancelled.delete(appName) ? 'cancelled' : 'legendary-update');
    onProgress({ ...state, phase: 'finishing', percent: 100 });
    // Garde le lanceur Epic au courant de la nouvelle version (sinon il croirait le jeu à mettre à jour).
    await this.run(['-y', 'egl-sync', '--one-shot']).catch(() => -1);
  }

  private readonly cancelled = new Set<string>();

  cancel(appName: string): void {
    const p = this.running.get(appName);
    if (!p) return;
    this.cancelled.add(appName);
    p.kill();
  }
}

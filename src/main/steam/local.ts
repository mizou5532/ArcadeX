import { execFile } from 'node:child_process';
import { watch, type FSWatcher } from 'node:fs';
import { access, readdir, readFile, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import type { InstallInfo, UpdatePhase, UpdateState } from '@shared/types';
import { parseVdf } from './vdf';

export interface InstalledSteamApp {
  appId: string; name: string; installPath: string; sizeOnDisk: number; update: UpdateState; install?: InstallInfo;
  /** false : première installation en cours (manifeste présent, jeu pas encore jouable). */
  fullyInstalled?: boolean;
}

/** Jeu jouable : drapeau « FullyInstalled » (4), ou aucun téléchargement demandé (manifeste atypique). */
export function isFullyInstalled(flags: number): boolean {
  return (flags & 4) !== 0 || (flags & (2 | 1024)) === 0;
}

const unixIso = (v: unknown): string | undefined => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? new Date(n * 1000).toISOString() : undefined;
};

/** Extracts SteamPath from `reg query HKCU\Software\Valve\Steam /v SteamPath` output. */
export function parseRegQuerySteamPath(stdout: string): string | null {
  const m = /SteamPath\s+REG_SZ\s+(.+?)\s*$/m.exec(stdout);
  return m ? path.normalize(m[1].trim()) : null;
}

/** Mac : dossier Steam par défaut (`~/Library/Application Support/Steam`). */
export function macSteamPath(home: string = homedir()): string {
  return path.join(home, 'Library', 'Application Support', 'Steam');
}

export async function findSteamPath(platform: NodeJS.Platform = process.platform): Promise<string | null> {
  const env = process.env.STEAMMM_STEAM_PATH;
  if (env) return env;
  if (platform === 'darwin') {
    const p = macSteamPath();
    return access(path.join(p, 'steamapps')).then(
      () => p,
      () => null,
    );
  }
  if (platform !== 'win32') return null;
  return new Promise((resolve) => {
    execFile('reg', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'], { windowsHide: true }, (err, stdout) => {
      resolve(err ? null : parseRegQuerySteamPath(stdout));
    });
  });
}

/** N° 68 : étape en cours d'après les StateFlags (Validating, Preallocating, Downloading, Staging, Committing). */
export function updatePhase(flags: number): UpdatePhase | undefined {
  if (flags & 4194304) return 'finishing';
  if (flags & 2097152) return 'installing';
  if (flags & 1048576) return 'downloading';
  if (flags & 524288) return 'preallocating';
  if (flags & 131072) return 'verifying';
  return undefined;
}

export function decodeStateFlags(flags: number, bytesDone?: number, bytesTotal?: number, bytesStaged?: number, bytesToStage?: number, scheduledAutoUpdate?: number): UpdateState {
  let status: UpdateState['status'];
  if (flags & 512) status = 'paused';
  else if (flags & 256 || flags & 1048576) status = 'downloading';
  else if (flags & 1024) status = 'queued';
  else if (flags & 2) status = 'available';
  else status = 'up-to-date';
  const state: UpdateState = { status };
  const phase = status === 'downloading' || status === 'paused' || status === 'queued' ? updatePhase(flags) : undefined;
  if (phase) state.phase = phase;
  // Pendant l'installation (staging), la progression est celle des octets installés.
  if (phase === 'installing' && bytesToStage !== undefined && bytesToStage > 0) {
    state.bytesDone = bytesStaged ?? 0;
    state.bytesTotal = bytesToStage;
  } else if (bytesTotal !== undefined && bytesTotal > 0) {
    state.bytesDone = bytesDone ?? 0;
    state.bytesTotal = bytesTotal;
  }
  if (status !== 'up-to-date' && scheduledAutoUpdate && Number.isFinite(scheduledAutoUpdate) && scheduledAutoUpdate > 0) {
    state.scheduledAt = new Date(scheduledAutoUpdate * 1000).toISOString();
  }
  return state;
}

async function readVdfFile(file: string): Promise<Record<string, any> | null> {
  try {
    return parseVdf(await readFile(file, 'utf8'));
  } catch {
    return null;
  }
}

export async function readLibraryFolders(steamPath: string): Promise<string[]> {
  const base = path.resolve(steamPath);
  const root = await readVdfFile(path.join(base, 'steamapps', 'libraryfolders.vdf'));
  if (!root) {
    try { await readdir(base); return [base]; } catch { return []; }
  }
  const block = root.libraryfolders ?? {};
  const found: string[] = [base];
  for (const [key, value] of Object.entries(block)) {
    if (!/^\d+$/.test(key)) continue; // skip TimeNextStatsReport etc.
    const p = typeof value === 'string' ? value : (value as any)?.path;
    if (typeof p === 'string' && p) found.push(path.resolve(base, p));
  }
  const seen = new Set<string>();
  return found.filter((p) => {
    const k = p.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export async function readInstalledSteamApps(steamPath: string): Promise<InstalledSteamApp[]> {
  const apps: InstalledSteamApp[] = [];
  for (const lib of await readLibraryFolders(steamPath)) {
    const dir = path.join(lib, 'steamapps');
    let files: string[];
    try { files = await readdir(dir); } catch { continue; }
    for (const f of files) {
      if (!/^appmanifest_\d+\.acf$/i.test(f)) continue;
      const file = path.join(dir, f);
      const s = (await readVdfFile(file))?.appstate;
      if (!s?.appid || !s.name) continue;
      // N° 51 : date d'installation = création du manifeste ; dernière mise à jour, build et branche dans l'ACF.
      const install: InstallInfo = {};
      const st = await stat(file).catch(() => null);
      const born = st ? (st.birthtimeMs > 0 ? st.birthtimeMs : st.ctimeMs) : 0;
      if (born > 0) install.installedAt = new Date(born).toISOString();
      const updated = unixIso(s.lastupdated);
      if (updated) install.updatedAt = updated;
      if (s.buildid && String(s.buildid) !== '0') install.buildId = String(s.buildid);
      const beta = (s.userconfig as Record<string, unknown> | undefined)?.betakey ?? (s.mountedconfig as Record<string, unknown> | undefined)?.betakey;
      if (typeof beta === 'string' && beta) install.branch = beta;
      const flags = Number(s.stateflags) || 0;
      apps.push({
        install,
        ...(isFullyInstalled(flags) ? {} : { fullyInstalled: false }),
        appId: String(s.appid),
        name: String(s.name),
        installPath: path.join(dir, 'common', String(s.installdir ?? '')),
        sizeOnDisk: Number(s.sizeondisk) || 0,
        update: decodeStateFlags(
          Number(s.stateflags) || 0,
          Number(s.bytesdownloaded) || 0,
          Number(s.bytestodownload) || 0,
          Number(s.bytesstaged) || 0,
          Number(s.bytestostage) || 0,
          Number(s.scheduledautoupdate) || 0,
        ),
      });
    }
  }
  return apps;
}

export async function detectLocalSteamId(steamPath: string): Promise<string | null> {
  const root = await readVdfFile(path.join(steamPath, 'config', 'loginusers.vdf'));
  const users = root?.users;
  if (!users) return null;
  for (const [id, u] of Object.entries(users)) {
    if ((u as any)?.mostrecent === '1') return id;
  }
  return null;
}

export function watchSteamApps(steamPath: string, onChange: () => void, debounceMs = 500): () => void {
  const watchers: FSWatcher[] = [];
  let timer: NodeJS.Timeout | null = null;
  let closed = false;
  const fire = (): void => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { if (!closed) onChange(); }, debounceMs);
  };
  void readLibraryFolders(steamPath).then((libs) => {
    if (closed) return;
    for (const lib of libs) {
      try {
        const w = watch(path.join(lib, 'steamapps'), fire);
        w.on('error', () => {});
        watchers.push(w);
      } catch { /* library missing */ }
    }
  });
  return () => {
    closed = true;
    if (timer) clearTimeout(timer);
    watchers.forEach((w) => w.close());
  };
}

/**
 * Progression notée par Steam dans le manifeste d'un jeu (`BytesDownloaded`, `BytesStaged`…).
 * Steam ne le réécrit pas en continu : sert à recaler l'estimation quand il le fait. null : pas de manifeste.
 */
export async function readAppProgress(
  steamPath: string,
  appId: string,
): Promise<{ bytesDownloaded: number; bytesToDownload: number; bytesStaged: number; bytesToStage: number } | null> {
  if (!/^\d+$/.test(appId)) return null;
  for (const lib of await readLibraryFolders(steamPath)) {
    const s = (await readVdfFile(path.join(lib, 'steamapps', `appmanifest_${appId}.acf`)))?.appstate;
    if (!s) continue;
    return {
      bytesDownloaded: Number(s.bytesdownloaded) || 0,
      bytesToDownload: Number(s.bytestodownload) || 0,
      bytesStaged: Number(s.bytesstaged) || 0,
      bytesToStage: Number(s.bytestostage) || 0,
    };
  }
  return null;
}

/**
 * Politique de mise à jour d'un jeu dans son manifeste ACF (`AutoUpdateBehavior`) :
 * 0 = toujours à jour, 1 = seulement au lancement, 2 = haute priorité. `null` si illisible.
 */
export async function readAutoUpdateBehavior(steamPath: string, appId: string): Promise<number | null> {
  if (!/^\d+$/.test(appId)) return null;
  for (const lib of await readLibraryFolders(steamPath)) {
    const s = (await readVdfFile(path.join(lib, 'steamapps', `appmanifest_${appId}.acf`)))?.appstate;
    if (!s) continue;
    const raw = s.autoupdatebehavior;
    if (raw === undefined || raw === null || raw === '') return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** Taille totale (octets) des fichiers d'un dossier et de ses sous-dossiers ; 0 s'il n'existe pas. */
export async function directorySize(dir: string): Promise<number> {
  let total = 0;
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) total += await directorySize(p);
    else if (e.isFile()) total += (await stat(p).catch(() => null))?.size ?? 0;
  }
  return total;
}

const STEAM_ID_BASE = 76561197960265728n;
const SCREENSHOT_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

/** N° 21 : convertit un SteamID 64 bits en identifiant de dossier `userdata/<accountId>`. */
export function steamIdToAccountId(steamId64: string): string | null {
  if (!/^\d+$/.test(steamId64)) return null;
  const diff = BigInt(steamId64) - STEAM_ID_BASE;
  return diff > 0n ? diff.toString() : null;
}

/** N° 21 : liste les captures locales Steam d'un jeu (les plus récentes d'abord). */
export async function readLocalSteamScreenshots(
  steamPath: string,
  appId: string,
  steamId?: string,
): Promise<string[]> {
  if (!/^\d+$/.test(appId)) return [];
  const userdataDir = path.join(steamPath, 'userdata');
  const preferred = steamId ? steamIdToAccountId(steamId) : null;
  const accounts: string[] = [];
  if (preferred) accounts.push(preferred);
  try {
    const entries = await readdir(userdataDir, { withFileTypes: true });
    for (const e of entries) {
      if (e.isDirectory() && /^\d+$/.test(e.name) && e.name !== '0' && e.name !== preferred) {
        accounts.push(e.name);
      }
    }
  } catch {
    // userdata absent
  }

  const found: Array<{ url: string; mtime: number; name: string }> = [];
  for (const accountId of accounts) {
    const dir = path.join(userdataDir, accountId, '760', 'remote', appId, 'screenshots');
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      if (!e.isFile()) continue;
      const ext = path.extname(e.name).toLowerCase();
      if (!SCREENSHOT_MIME[ext]) continue;
      const s = await stat(path.join(dir, e.name)).catch(() => null);
      if (!s?.isFile()) continue;
      found.push({
        url: `steammm-img://screenshot/${accountId}/${appId}/${encodeURIComponent(e.name)}`,
        mtime: s.mtimeMs,
        name: e.name,
      });
    }
    if (preferred && accountId === preferred && found.length > 0) break;
  }

  return found
    .sort((a, b) => b.mtime - a.mtime || b.name.localeCompare(a.name))
    .map((f) => f.url);
}

/** N° 21 : lit une capture locale Steam validée (aucune traversée de dossier, images seulement). */
export async function readLocalScreenshotFile(
  steamPath: string,
  accountId: string,
  appId: string,
  filename: string,
): Promise<{ body: Uint8Array; contentType: string } | null> {
  if (!/^\d+$/.test(accountId) || !/^\d+$/.test(appId)) return null;
  if (!filename || filename.includes('/') || filename.includes('\\') || filename.includes('..')) return null;
  const contentType = SCREENSHOT_MIME[path.extname(filename).toLowerCase()];
  if (!contentType) return null;
  const file = path.join(steamPath, 'userdata', accountId, '760', 'remote', appId, 'screenshots', filename);
  try {
    const body = new Uint8Array(await readFile(file));
    return { body, contentType };
  } catch {
    return null;
  }
}

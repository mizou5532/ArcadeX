import { execFile } from 'node:child_process';
import { watch, type FSWatcher } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { UpdateState } from '@shared/types';
import { parseVdf } from './vdf';

export interface InstalledSteamApp { appId: string; name: string; installPath: string; sizeOnDisk: number; update: UpdateState }

/** Extracts SteamPath from `reg query HKCU\Software\Valve\Steam /v SteamPath` output. */
export function parseRegQuerySteamPath(stdout: string): string | null {
  const m = /SteamPath\s+REG_SZ\s+(.+?)\s*$/m.exec(stdout);
  return m ? path.normalize(m[1].trim()) : null;
}

export async function findSteamPath(): Promise<string | null> {
  const env = process.env.STEAMMM_STEAM_PATH;
  if (env) return env;
  if (process.platform !== 'win32') return null;
  return new Promise((resolve) => {
    execFile('reg', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'], { windowsHide: true }, (err, stdout) => {
      resolve(err ? null : parseRegQuerySteamPath(stdout));
    });
  });
}

export function decodeStateFlags(flags: number, bytesDone?: number, bytesTotal?: number): UpdateState {
  let status: UpdateState['status'];
  if (flags & 512) status = 'paused';
  else if (flags & 256 || flags & 1048576) status = 'downloading';
  else if (flags & 1024) status = 'queued';
  else if (flags & 2) status = 'available';
  else status = 'up-to-date';
  const state: UpdateState = { status };
  if (bytesTotal !== undefined && bytesTotal > 0) {
    state.bytesDone = bytesDone ?? 0;
    state.bytesTotal = bytesTotal;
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
      const s = (await readVdfFile(path.join(dir, f)))?.appstate;
      if (!s?.appid || !s.name) continue;
      apps.push({
        appId: String(s.appid),
        name: String(s.name),
        installPath: path.join(dir, 'common', String(s.installdir ?? '')),
        sizeOnDisk: Number(s.sizeondisk) || 0,
        update: decodeStateFlags(Number(s.stateflags) || 0, Number(s.bytesdownloaded) || 0, Number(s.bytestodownload) || 0),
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

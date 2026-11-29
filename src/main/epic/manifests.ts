import { homedir } from 'node:os';
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';

export interface EpicInstalled {
  appName: string; displayName: string; namespace: string; catalogItemId: string;
  installPath: string; version: string; sizeOnDisk: number;
  /** N° 51 : création du manifeste (≈ date d'installation, ISO). */
  installedAt?: string;
}

export function epicManifestsDir(platform: NodeJS.Platform = process.platform, home: string = homedir()): string {
  if (process.env.STEAMMM_EPIC_MANIFESTS) return process.env.STEAMMM_EPIC_MANIFESTS;
  // Mac : le lanceur Epic range ses fiches dans la bibliothèque de l'utilisateur.
  if (platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests');
  return 'C:\\ProgramData\\Epic\\EpicGamesLauncher\\Data\\Manifests';
}

export async function readEpicInstalled(dir: string = epicManifestsDir()): Promise<EpicInstalled[]> {
  let names: string[];
  try { names = await readdir(dir); } catch { return []; }
  const out: EpicInstalled[] = [];
  for (const name of names.filter((n) => n.endsWith('.item')).sort()) {
    try {
      const m = JSON.parse(await readFile(path.join(dir, name), 'utf8')) as Record<string, unknown>;
      if (m.bIsIncompleteInstall === true || typeof m.AppName !== 'string' || !m.AppName) continue;
      if (m.CatalogNamespace === 'ue') continue;
      if (typeof m.MainGameAppName === 'string' && m.MainGameAppName && m.MainGameAppName !== m.AppName) continue;
      const st = await stat(path.join(dir, name)).catch(() => null);
      const born = st ? (st.birthtimeMs > 0 ? st.birthtimeMs : st.ctimeMs) : 0;
      out.push({
        ...(born > 0 ? { installedAt: new Date(born).toISOString() } : {}),
        appName: m.AppName,
        displayName: typeof m.DisplayName === 'string' && m.DisplayName ? m.DisplayName : m.AppName,
        namespace: String(m.CatalogNamespace ?? ''),
        catalogItemId: String(m.CatalogItemId ?? ''),
        installPath: String(m.InstallLocation ?? ''),
        version: String(m.AppVersionString ?? ''),
        sizeOnDisk: Number(m.InstallSize) || 0,
      });
    } catch { /* unreadable or invalid manifest: ignore */ }
  }
  return out;
}

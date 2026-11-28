import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

export interface EpicInstalled {
  appName: string; displayName: string; namespace: string; catalogItemId: string;
  installPath: string; version: string; sizeOnDisk: number;
}

export function epicManifestsDir(): string {
  return process.env.STEAMMM_EPIC_MANIFESTS || 'C:\\ProgramData\\Epic\\EpicGamesLauncher\\Data\\Manifests';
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
      out.push({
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

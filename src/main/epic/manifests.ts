import { homedir } from 'node:os';
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';

export interface EpicInstalled {
  appName: string; displayName: string; namespace: string; catalogItemId: string;
  installPath: string; version: string; sizeOnDisk: number;
  /** N° 51 : création du manifeste (≈ date d'installation, ISO). */
  installedAt?: string;
  /** Installé par le nouveau lanceur Epic (2026) : ses mises à jour passent par lui. */
  newLauncher?: true;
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

/**
 * Nouveau lanceur Epic (« Epic Games Launcher » refait, oct. 2026, id `com.epicgames.eglv2`) : il est
 * installé pour l'utilisateur seul et n'écrit plus de fiches `.item` dans `ProgramData`. Sa liste des
 * jeux installés est `%LOCALAPPDATA%\com.epicgames.eglv2\installations.jsonl`, un journal où chaque
 * installation ou mise à jour ajoute une ligne JSON (la dernière ligne d'un `installationId` fait foi).
 * Correspondance avec l'ancien format : `artifactId` = AppName, `itemId` = CatalogItemId, `dir` = dossier.
 * Le titre n'y est pas : il vient de `cache\prod\catalog-cache.json`, sinon du nom du dossier.
 */
export function epicV2Dir(platform: NodeJS.Platform = process.platform, vars: NodeJS.ProcessEnv = process.env): string | null {
  if (vars.STEAMMM_EPIC_V2_DIR) return vars.STEAMMM_EPIC_V2_DIR;
  if (platform !== 'win32') return null; // emplacement Mac/Linux du nouveau lanceur pas encore connu
  const local = vars.LOCALAPPDATA || (vars.USERPROFILE ? path.win32.join(vars.USERPROFILE, 'AppData', 'Local') : '');
  return local ? path.win32.join(local, 'com.epicgames.eglv2') : null;
}

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

/** Dernier nom de dossier d'un chemin Windows ou Unix (« C:\\Epic Games\\Alpha\\ » → « Alpha »). */
const lastFolder = (p: string) => p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || undefined;

/** Titres du cache du catalogue du nouveau lanceur, par identifiant d'article ; {} si illisible. */
export function parseEpicV2Catalog(text: string): Record<string, string> {
  let data: unknown;
  try { data = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { return {}; }
  const items = (data as { items?: unknown } | null)?.items;
  if (!items || typeof items !== 'object') return {};
  const out: Record<string, string> = {};
  for (const [id, v] of Object.entries(items as Record<string, unknown>)) {
    const item = (v as { item?: unknown } | null)?.item ?? v;
    const title = str((item as { title?: unknown } | null)?.title);
    if (title) out[id] = title;
  }
  return out;
}

/** Lignes de `installations.jsonl` → jeux installés complets (sans DLC ni Unreal Engine). */
export function parseEpicV2Installations(text: string, titles: Record<string, string> = {}): EpicInstalled[] {
  const last = new Map<string, Record<string, unknown>>();
  const firstSeen = new Map<string, string>();
  for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    if (!line.trim()) continue;
    let o: unknown;
    try { o = JSON.parse(line); } catch { continue; } // ligne coupée (écriture en cours) : ignorée
    if (!o || typeof o !== 'object' || Array.isArray(o)) continue;
    const rec = o as Record<string, unknown>;
    const id = str(rec.installationId);
    if (!id) continue; // ligne d'en-tête (`version`, `entries`)
    last.set(id, rec);
    const at = str(rec.writtenAt);
    if (at && !firstSeen.has(id)) firstSeen.set(id, at);
  }
  const out: EpicInstalled[] = [];
  const seen = new Set<string>();
  for (const [id, r] of last) {
    if (r.complete !== true || str(r.parentInstallationId)) continue;
    const appName = str(r.artifactId);
    const namespace = str(r.namespace);
    const dir = str(r.dir);
    if (!appName || !dir || namespace === 'ue' || seen.has(appName)) continue;
    seen.add(appName);
    const itemId = str(r.itemId) ?? '';
    const born = firstSeen.get(id);
    const bornMs = born ? Date.parse(born) : NaN;
    out.push({
      appName,
      displayName: titles[itemId] ?? lastFolder(dir) ?? appName,
      namespace: namespace ?? '',
      catalogItemId: itemId,
      installPath: dir,
      version: str(r.version) ?? '',
      sizeOnDisk: 0, // le nouveau format ne donne pas la taille : inconnue (« — »)
      ...(Number.isFinite(bornMs) ? { installedAt: new Date(bornMs).toISOString() } : {}),
      newLauncher: true,
    });
  }
  return out.sort((a, b) => a.appName.localeCompare(b.appName));
}

/** Jeux installés par le nouveau lanceur Epic ; [] s'il est absent. */
export async function readEpicV2Installed(dir: string | null = epicV2Dir()): Promise<EpicInstalled[]> {
  if (!dir) return [];
  let text: string;
  try { text = await readFile(path.join(dir, 'installations.jsonl'), 'utf8'); } catch { return []; }
  const catalog = await readFile(path.join(dir, 'cache', 'prod', 'catalog-cache.json'), 'utf8').catch(() => '');
  return parseEpicV2Installations(text, catalog ? parseEpicV2Catalog(catalog) : {});
}

/**
 * Jeux installés, ancien et nouveau lanceur réunis. Une fiche de l'ancien lanceur l'emporte (taille
 * connue), sauf si elle pointe sur un autre dossier que celle du nouveau : le nouveau fait alors foi.
 */
export async function readAllEpicInstalled(): Promise<EpicInstalled[]> {
  const [legacy, next] = await Promise.all([readEpicInstalled(), readEpicV2Installed()]);
  const byApp = new Map(legacy.map((g) => [g.appName, g]));
  for (const g of next) {
    const old = byApp.get(g.appName);
    if (!old) byApp.set(g.appName, g);
    else if (old.installPath.replace(/[\\/]+$/, '').toLowerCase() !== g.installPath.replace(/[\\/]+$/, '').toLowerCase()) byApp.set(g.appName, g);
  }
  return [...byApp.values()];
}

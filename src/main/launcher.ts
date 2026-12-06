import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { macSteamPath } from './steam/local';
import { execFile } from 'node:child_process';
import type { Game } from '@shared/types';

export type LaunchAction = 'play' | 'install' | 'update' | 'uninstall';

export const STEAM_MAIN_URL = 'steam://open/main';
export const STEAM_DOWNLOADS_URL = 'steam://open/downloads';

/** Protocol URL handing the action to the game's launcher (the app never downloads anything itself). */
export function launchUrl(g: Game, action: LaunchAction, opts: { steamUpdate?: 'direct' | 'downloads' } = {}): string {
  if (g.platform === 'steam') {
    if (action === 'play') return `steam://rungameid/${g.platformId}`;
    if (action === 'install') return `steam://install/${g.platformId}`;
    if (action === 'uninstall') return `steam://uninstall/${g.platformId}`;
    // N° 68 : « validate » fait vérifier les fichiers par Steam, qui télécharge alors la mise à jour en
    // attente sans ouvrir sa page Téléchargements ni lancer le jeu. Repli : ouvrir les Téléchargements.
    return opts.steamUpdate === 'downloads' ? STEAM_DOWNLOADS_URL : `steam://validate/${g.platformId}`;
  }
  if (action === 'uninstall') return 'com.epicgames.launcher://store/library';
  if (!g.epic) throw new Error(`Identifiants Epic manquants pour ${g.id}`);
  const { namespace, catalogItemId, appName } = g.epic;
  const app = [namespace, catalogItemId, appName].map(encodeURIComponent).join('%3A');
  // Epic applies a pending update before launching ("Mettre à jour et jouer").
  const query = action === 'install' ? 'action=install' : 'action=launch&silent=true';
  return `com.epicgames.launcher://apps/${app}?${query}`;
}

/** Page du jeu dans sa boutique ; null pour un jeu des connecteurs qui n'en donne pas (ou une adresse douteuse). */
export function storeUrl(g: Game): string | null {
  if (g.platform === 'steam') return `https://store.steampowered.com/app/${g.platformId}/`;
  if (g.platform === 'epic') return `https://store.epicgames.com/fr/browse?q=${encodeURIComponent(g.title)}`;
  const page = g.launch?.store;
  return typeof page === 'string' && /^https:\/\/[^\s"<>]+$/.test(page) && page.length <= 2048 ? page : null;
}

type Run = (cmd: string, args: string[]) => Promise<string>;

const runCommand: Run = (cmd, args) =>
  new Promise((resolve, reject) => {
    execFile(cmd, args, { windowsHide: true }, (err, stdout) => (err ? reject(err) : resolve(stdout)));
  });

/** Mac : un programme dont le nom est exactement `name` tourne-t-il ? (`pgrep -x`, code 1 = aucun) */
async function macProcessRunning(name: string, run: Run): Promise<boolean> {
  try {
    const out = await run('pgrep', ['-x', name]);
    return out.trim().length > 0;
  } catch {
    return false;
  }
}

export async function isSteamRunning(platform: NodeJS.Platform = process.platform, run: Run = runCommand): Promise<boolean> {
  if (platform === 'darwin') return macProcessRunning('steam_osx', run);
  if (platform !== 'win32') return false;
  try {
    const out = await run('tasklist', ['/FI', 'IMAGENAME eq steam.exe', '/NH']);
    return /^steam\.exe\s/im.test(out);
  } catch {
    return false;
  }
}

/** « Jouer » discret : le lanceur Epic tourne-t-il déjà ? (Windows seulement) */
export async function isEpicLauncherRunning(platform: NodeJS.Platform = process.platform, run: Run = runCommand): Promise<boolean> {
  if (platform === 'darwin') return macProcessRunning('EpicGamesLauncher', run);
  if (platform !== 'win32') return false;
  try {
    const out = await run('tasklist', ['/FI', 'IMAGENAME eq EpicGamesLauncher.exe', '/NH']);
    return /^EpicGamesLauncher\.exe\s/im.test(out);
  } catch {
    return false;
  }
}

/** Programme en cours : son nom (sans « .exe ») et son chemin quand le système le laisse lire. */
export interface RunningProcess {
  name: string;
  path?: string;
}

/**
 * Liste des programmes Windows, une ligne « nom<TAB>chemin » chacun, renvoyée en base64 (UTF-8) :
 * un chemin accentué (« D:\Jeux vidéo\… ») survit ainsi à la page de code de la console.
 */
const PROCESS_LIST_SCRIPT = [
  '$l = Get-Process | ForEach-Object { $_.ProcessName + [char]9 + $_.Path }',
  '[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes(($l -join [char]10)))',
].join('\n');

/**
 * A2 et connecteurs : programmes en cours, pour reconnaître un jeu lancé hors Steam (Epic, Xbox, Riot…
 * ne publient pas le jeu en cours comme Steam le fait avec RunningAppID). Le chemin d'un programme
 * protégé (anti-triche, droits administrateur) est illisible : il ne reste que son nom.
 */
export async function runningProcesses(platform: NodeJS.Platform = process.platform, run: Run = runCommand): Promise<RunningProcess[]> {
  if (platform === 'darwin') {
    // Mac : `ps` donne le chemin complet de chaque programme (…/Jeu.app/Contents/MacOS/Jeu).
    try {
      const out = await run('ps', ['-axo', 'comm=']);
      return out
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .map((l) => (l.startsWith('/') ? { name: path.posix.basename(l), path: l } : { name: l }));
    } catch {
      return [];
    }
  }
  if (platform !== 'win32') return [];
  try {
    const encoded = Buffer.from(PROCESS_LIST_SCRIPT, 'utf16le').toString('base64');
    const out = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded]);
    return Buffer.from(out.trim(), 'base64')
      .toString('utf8')
      .split(/\r?\n/)
      .flatMap((line): RunningProcess[] => {
        const [name = '', file = ''] = line.split('\t').map((x) => x.trim());
        if (!name) return [];
        return file ? [{ name, path: file }] : [{ name }];
      });
  } catch {
    return [];
  }
}

/** Compteurs de Steam (`steam.exe`) et du réseau, en un seul PowerShell caché. */
const STEAM_IO_SCRIPT = [
  "$p = Get-CimInstance Win32_Process -Filter \"Name='steam.exe'\"",
  'if (-not $p) { exit }',
  '$r = ($p | Measure-Object -Property ReadTransferCount -Sum).Sum',
  '$w = ($p | Measure-Object -Property WriteTransferCount -Sum).Sum',
  '$n = [int64]0',
  'foreach ($i in [System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()) {',
  "  if ($i.NetworkInterfaceType -ne 'Loopback' -and $i.OperationalStatus -eq 'Up') { $n += $i.GetIPStatistics().BytesReceived }",
  '}',
  'Write-Output "$r $w $n"',
].join('\n');

/** Lit « lus écrits reçus » ; null si Steam ne tourne pas ou si la sortie est illisible. */
export function parseSteamIo(out: string): { read: number; write: number; net?: number } | null {
  const [r, w, n] = out.trim().split(/\s+/).map(Number);
  if (!Number.isFinite(r) || !Number.isFinite(w) || r <= 0) return null;
  return Number.isFinite(n) && n > 0 ? { read: r, write: w, net: n } : { read: r, write: w };
}

/**
 * Octets lus et écrits sur le disque par Steam depuis son lancement, et octets reçus par le réseau :
 * estimation de la vérification, de l'installation et du téléchargement (Steam n'expose aucune
 * progression en direct). Windows seulement ; null si Steam ne tourne pas ou si la mesure échoue.
 */
export async function steamIo(platform: NodeJS.Platform = process.platform, run: Run = runCommand): Promise<{ read: number; write: number; net?: number } | null> {
  if (platform !== 'win32') return null;
  try {
    const encoded = Buffer.from(STEAM_IO_SCRIPT, 'utf16le').toString('base64');
    return parseSteamIo(await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded]));
  } catch {
    return null;
  }
}

/** Chemin comparable : séparateurs unifiés (« \\ » Windows, « / » Mac), sans séparateur final, casse ignorée. */
const comparablePath = (p: string) => p.replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
const programName = (n: string) => n.trim().replace(/\.exe$/i, '').toLowerCase();

/**
 * A2 et connecteurs : le jeu installé dont un programme tourne. D'abord par dossier (le plus long gagne :
 * un jeu peut être installé dans le dossier d'un autre), sinon par nom de programme (chemin illisible).
 */
export function trackedGameFromProcesses(processes: RunningProcess[], games: Pick<Game, 'id' | 'installPath' | 'launch'>[]): string | null {
  const running = processes.flatMap((p) => (p.path ? [comparablePath(p.path)] : []));
  let best: { id: string; len: number } | null = null;
  for (const g of games) {
    if (!g.installPath) continue;
    const dir = `${comparablePath(g.installPath)}\\`;
    if (dir.length < 6) continue; // jamais un dossier racine (« d:\ »)
    if ((!best || dir.length > best.len) && running.some((p) => p.startsWith(dir))) best = { id: g.id, len: dir.length };
  }
  if (best) return best.id;
  const names = new Set(processes.map((p) => programName(p.name)));
  return games.find((g) => g.launch?.processNames?.some((n) => names.has(programName(n))))?.id ?? null;
}

/** N° 42 : extrait RunningAppID (hexadécimal ou décimal) de la sortie `reg query`. */
export function parseRunningAppId(stdout: string): string | null {
  const m = /RunningAppID\s+REG_DWORD\s+(0x[0-9a-f]+|\d+)/i.exec(stdout);
  if (!m) return null;
  const n = m[1].toLowerCase().startsWith('0x') ? parseInt(m[1], 16) : parseInt(m[1], 10);
  return Number.isFinite(n) && n > 0 ? String(n) : null;
}

/** N° 42 : lit l'AppID du jeu Steam actuellement lancé (Windows seulement). */
/** Mac : `RunningAppID` dans `<Steam>/registry.vdf` (équivalent du registre Windows). */
export function parseRegistryVdfRunningAppId(text: string): string | null {
  const m = /"RunningAppID"\s+"(\d+)"/i.exec(text);
  return m && m[1] !== '0' ? m[1] : null;
}

export async function detectRunningSteamAppId(
  platform: NodeJS.Platform = process.platform,
  run: Run = runCommand,
  readRegistryVdf: () => Promise<string> = () => readFile(path.join(process.env.STEAMMM_STEAM_PATH || macSteamPath(), 'registry.vdf'), 'utf8'),
): Promise<string | null> {
  if (platform === 'darwin') return readRegistryVdf().then(parseRegistryVdfRunningAppId, () => null);
  if (platform !== 'win32') return null;
  try {
    const out = await run('reg', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'RunningAppID']);
    return parseRunningAppId(out);
  } catch {
    return null;
  }
}

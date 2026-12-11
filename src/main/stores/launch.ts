import type { Game, LaunchCommand } from '@shared/types';
import type { LaunchAction } from '../launcher';

/**
 * Connecteurs : une commande de lancement est une donnée (gardée dans le cache de la
 * bibliothèque). Avant de l'exécuter, le processus principal la revérifie : adresse d'un
 * lanceur connu, ou programme / raccourci au chemin absolu, jamais un script.
 */

const ALLOWED_SCHEMES = new Set([
  'uplay:',
  'amazon-games:',
  'goggalaxy:',
  'origin2:',
  'battlenet:',
  'msxbox:',
  'ms-settings:',
  'steam:',
  'com.epicgames.launcher:',
]);

const MAX_URL = 2048;
const MAX_ARGS = 32;
const MAX_ARG = 1024;

export function isAllowedLaunchUrl(url: unknown): url is string {
  if (typeof url !== 'string' || !url || url.length > MAX_URL) return false;
  // Pas d'espace ni de caractère de contrôle : une adresse de lanceur n'en a jamais besoin.
  if (/[\s\u0000-\u001f\u007f"<>]/.test(url)) return false;
  try {
    return ALLOWED_SCHEMES.has(new URL(url).protocol);
  } catch {
    return false;
  }
}

const WIN_ABS = /^[A-Za-z]:[\\/]/;

/** Chemin absolu local : « C:\… » (ou « C:/… ») sous Windows, « /… » sur Mac ; jamais un partage réseau. */
function isLocalAbsolute(p: unknown): p is string {
  if (typeof p !== 'string' || !p || p.length > 1024 || p.includes('\u0000')) return false;
  if (p.startsWith('\\\\') || p.startsWith('//')) return false;
  return WIN_ABS.test(p) || p.startsWith('/');
}

function isProgram(p: unknown): p is string {
  if (!isLocalAbsolute(p)) return false;
  // Sous Windows, un programme finit par .exe (pas de .bat, .cmd, .ps1…) ; sur Mac, binaire sans extension.
  return WIN_ABS.test(p) ? /\.exe$/i.test(p) : true;
}

const OPENABLE = /\.(lnk|url|exe|app)$/i;

function cleanArgs(v: unknown): string[] | null {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > MAX_ARGS) return null;
  for (const a of v) if (typeof a !== 'string' || a.length > MAX_ARG || a.includes('\u0000')) return null;
  return v as string[];
}

/** Commande vérifiée, ou null si elle ne doit pas être exécutée. */
export function validateLaunchCommand(cmd: unknown): LaunchCommand | null {
  if (typeof cmd !== 'object' || cmd === null || Array.isArray(cmd)) return null;
  const c = cmd as Record<string, unknown>;
  if ('url' in c) return isAllowedLaunchUrl(c.url) ? { url: c.url } : null;
  if ('open' in c) return isLocalAbsolute(c.open) && OPENABLE.test(c.open) ? { open: c.open } : null;
  if ('exe' in c) {
    if (!isProgram(c.exe)) return null;
    const args = cleanArgs(c.args);
    if (!args) return null;
    if (c.cwd !== undefined && !isLocalAbsolute(c.cwd)) return null;
    return { exe: c.exe, ...(args.length ? { args } : {}), ...(typeof c.cwd === 'string' ? { cwd: c.cwd } : {}) };
  }
  return null;
}

interface SpawnedChild {
  once(event: 'spawn', cb: () => void): unknown;
  once(event: 'error', cb: (err: Error) => void): unknown;
  unref(): void;
}

export interface LaunchDeps {
  openExternal(url: string): Promise<void>;
  /** Comme `shell.openPath` d'Electron : chaîne vide si tout va bien, sinon le message d'erreur. */
  openPath(p: string): Promise<string>;
  spawn(exe: string, args: string[], opts: { cwd?: string; detached: true; stdio: 'ignore'; windowsHide: false }): SpawnedChild;
}

/** Exécute une commande après vérification (« launch-refused » sinon) ; le programme est détaché d'ArcadeX. */
export async function runLaunchCommand(cmd: LaunchCommand, deps: LaunchDeps): Promise<void> {
  const ok = validateLaunchCommand(cmd);
  if (!ok) throw new Error('launch-refused');
  if ('url' in ok) return deps.openExternal(ok.url);
  if ('open' in ok) {
    const err = await deps.openPath(ok.open);
    if (err) throw new Error(err);
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const child = deps.spawn(ok.exe, ok.args ?? [], { ...(ok.cwd ? { cwd: ok.cwd } : {}), detached: true, stdio: 'ignore', windowsHide: false });
    child.once('error', reject);
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}

/**
 * Commande vérifiée d'un jeu des connecteurs pour une action : « no-launch » si le connecteur n'en donne
 * pas (les mises à jour passent toujours par le lanceur), « launch-refused » si elle est douteuse,
 * « console-only » pour un jeu Xbox joué seulement sur console.
 */
export function storeLaunchCommand(game: Pick<Game, 'launch' | 'xbox'>, action: LaunchAction): LaunchCommand {
  // Jeu du compte Xbox joué seulement sur console : rien à lancer ni à installer sur ce PC.
  if (game.xbox?.consoleOnly && (action === 'play' || action === 'install')) throw new Error('console-only');
  const raw = action === 'update' ? undefined : game.launch?.[action];
  if (!raw) throw new Error('no-launch');
  const cmd = validateLaunchCommand(raw);
  if (!cmd) throw new Error('launch-refused');
  return cmd;
}

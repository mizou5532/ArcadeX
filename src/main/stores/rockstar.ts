import type { Game, GameLaunch } from '@shared/types';
import { joinFor, nativePath } from './env';
import { exeCommand, slugId, storeGame, type StoreDetector } from './game';
import { splitCommandLine } from './registry';

/**
 * Connecteur Rockstar Games Launcher : entrées de désinstallation d'éditeur Rockstar Games
 * (`uninstall.exe -uninstall=<titleId>`) et clés `Rockstar Games\<Nom>` (InstallFolder), réunies par dossier.
 * Lancement : `Play<Jeu>.exe` du dossier s'il existe (PlayGTAV.exe), sinon `Launcher.exe -launchTitleInFolder <dossier>`.
 */

/** Le lanceur et le Social Club ne sont pas des jeux (par identifiant de titre, ou par nom de clé de registre). */
const IGNORED_IDS = new Set(['launcher', 'socialclub', 'rgsc']);
const IGNORED_NAMES = /^(launcher|rockstar games launcher|(rockstar games )?social club)$/i;
const TITLE_ID = /^[a-z0-9_]{1,40}$/;
const PLAY_EXE = /^Play[A-Za-z0-9]+\.exe$/i;

interface Found {
  titleId?: string;
  name: string;
  dir?: string;
  uninstall?: { exe: string; args: string[] };
}

export const detectRockstar: StoreDetector = async (env) => {
  if (env.platform !== 'win32') return { games: [], detected: false };
  const reg = await env.registry();
  const sameDir = (a: string, b: string) => nativePath(env, a).toLowerCase() === nativePath(env, b).toLowerCase();

  const found: Found[] = [];
  for (const e of reg.uninstall) {
    if (!/rockstar/i.test(e.publisher ?? '')) continue;
    const cmd = splitCommandLine(e.uninstallString);
    const titleId = cmd?.args.find((a) => /^-uninstall=/i.test(a))?.slice('-uninstall='.length).trim().toLowerCase();
    if (!cmd || !titleId || !TITLE_ID.test(titleId) || IGNORED_IDS.has(titleId)) continue;
    found.push({ titleId, name: e.displayName ?? titleId, dir: e.installLocation, uninstall: cmd });
  }
  for (const r of reg.rockstarGames) {
    if (IGNORED_NAMES.test(r.name) || found.some((f) => f.dir && sameDir(f.dir, r.installFolder))) continue;
    found.push({ name: r.name, dir: r.installFolder });
  }

  const launcherExe = joinFor(env, reg.launchers.rockstar ? nativePath(env, reg.launchers.rockstar) : joinFor(env, env.programFiles, 'Rockstar Games', 'Launcher'), 'Launcher.exe');
  const hasLauncher = await env.exists(launcherExe);
  const games: Game[] = [];
  const seen = new Set<string>();
  for (const f of found) {
    const id = f.titleId ?? slugId(f.name);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const installPath = f.dir ? nativePath(env, f.dir) : undefined;
    const files = installPath ? await env.list(installPath) : null;
    const launch: GameLaunch = {};
    const playExe = files?.find((n) => PLAY_EXE.test(n));
    if (installPath && playExe) launch.play = exeCommand(joinFor(env, installPath, playExe), [], installPath);
    else if (installPath && hasLauncher) launch.play = exeCommand(launcherExe, ['-launchTitleInFolder', installPath]);
    if (f.uninstall) launch.uninstall = exeCommand(f.uninstall.exe, f.uninstall.args);
    games.push(storeGame('rockstar', id, f.name, { installed: files !== null, ...(installPath ? { installPath } : {}), launch }));
  }
  return { games, detected: games.length > 0 || !!reg.launchers.rockstar };
};

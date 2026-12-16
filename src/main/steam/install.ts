import { execFile, spawn } from 'node:child_process';
import { access, mkdir, statfs, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { readLibraryFolders } from './local';
import { t } from '@shared/i18n';

/**
 * Installation d'un jeu Steam depuis ArcadeX, sans la fenêtre d'installation de Steam.
 *
 * Steam n'a pas de commande pour installer un jeu sans sa fenêtre (`steam://install` ouvre toujours sa
 * boîte de dialogue). Méthode utilisée : écrire dans la bibliothèque Steam choisie le manifeste du jeu
 * (`steamapps/appmanifest_<id>.acf`) avec l'état « téléchargement demandé » (StateFlags 1026 =
 * mise à jour requise + commencée), puis redémarrer Steam discrètement : au démarrage, Steam lit les
 * manifestes de ses bibliothèques et télécharge le jeu dans `steamapps/common/<installdir>`.
 */

export interface SteamLibraryChoice {
  /** Dossier de la bibliothèque (celui qui contient `steamapps`). */
  path: string;
  /** Octets libres sur le disque (null : inconnu). */
  freeBytes: number | null;
  totalBytes: number | null;
  /** Bibliothèque du dossier d'installation de Steam lui-même. */
  isSteamFolder: boolean;
}

export async function diskSpace(dir: string): Promise<{ free: number; total: number } | null> {
  try {
    const s = await statfs(dir);
    return { free: Number(s.bavail) * Number(s.bsize), total: Number(s.blocks) * Number(s.bsize) };
  } catch {
    return null;
  }
}

/** Bibliothèques Steam (libraryfolders.vdf) avec l'espace libre de leur disque. */
export async function steamLibraryChoices(
  steamPath: string,
  deps: { folders?: typeof readLibraryFolders; space?: typeof diskSpace } = {},
): Promise<SteamLibraryChoice[]> {
  const folders = await (deps.folders ?? readLibraryFolders)(steamPath);
  const base = path.resolve(steamPath).toLowerCase();
  return Promise.all(
    folders.map(async (p) => {
      const s = await (deps.space ?? diskSpace)(p);
      return { path: p, freeBytes: s?.free ?? null, totalBytes: s?.total ?? null, isSteamFolder: path.resolve(p).toLowerCase() === base };
    }),
  );
}

/** Nom du dossier du jeu (`steamapps/common/<nom>`) : caractères interdits sous Windows retirés. */
export function installDirName(title: string, appId: string): string {
  const clean = title
    .replace(/[<>:"/\\|?*\u0000-\u001f™®©]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '');
  return clean && !/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(clean) ? clean.slice(0, 120) : `app_${appId}`;
}

const vdfString = (v: string): string => v.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\r\n]+/g, ' ');

/** Manifeste minimal qui demande à Steam de télécharger le jeu au prochain démarrage. */
export function appManifestText(appId: string, name: string, installdir: string): string {
  const rows: Array<[string, string]> = [
    ['appid', appId],
    ['Universe', '1'],
    ['name', name],
    ['StateFlags', '1026'],
    ['installdir', installdir],
    ['LastUpdated', '0'],
    ['SizeOnDisk', '0'],
    ['buildid', '0'],
    ['BytesToDownload', '0'],
    ['BytesDownloaded', '0'],
    ['AutoUpdateBehavior', '0'],
    ['AllowOtherDownloadsWhileRunning', '0'],
    ['ScheduledAutoUpdate', '0'],
  ];
  return `"AppState"\n{\n${rows.map(([k, v]) => `\t"${k}"\t\t"${vdfString(v)}"`).join('\n')}\n}\n`;
}

/**
 * Écrit le manifeste dans la bibliothèque choisie. Refuse si le jeu a déjà un manifeste dans l'une
 * des bibliothèques (installé, ou installation déjà en cours).
 */
export async function writeInstallManifest(
  libraries: readonly string[],
  library: string,
  appId: string,
  name: string,
): Promise<string> {
  if (!/^\d+$/.test(appId)) throw new Error(t('Jeu Steam invalide'));
  for (const lib of libraries) {
    const exists = await access(path.join(lib, 'steamapps', `appmanifest_${appId}.acf`)).then(
      () => true,
      () => false,
    );
    if (exists) throw new Error('already-installing');
  }
  const steamapps = path.join(library, 'steamapps');
  await mkdir(path.join(steamapps, 'common'), { recursive: true });
  const file = path.join(steamapps, `appmanifest_${appId}.acf`);
  await writeFile(file, appManifestText(appId, name, installDirName(name, appId)), { encoding: 'utf8', flag: 'wx' });
  return file;
}

export interface RestartDeps {
  platform?: NodeJS.Platform;
  isRunning: () => Promise<boolean>;
  run?: (cmd: string, args: string[]) => Promise<void>;
  start?: (cmd: string, args: string[]) => void;
  wait?: (ms: number) => Promise<void>;
  /** Arguments supplémentaires passés au démarrage de Steam (ex. `-cef-enable-debugging`). */
  extraArgs?: string[];
}

const runHidden = (cmd: string, args: string[]): Promise<void> =>
  new Promise((resolve) => {
    execFile(cmd, args, { windowsHide: true, timeout: 30_000 }, () => resolve());
  });

/** Lance un programme détaché (il survit à ArcadeX). */
const startDetached = (cmd: string, args: string[]): void => {
  const child = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true });
  child.on('error', () => undefined);
  child.unref();
};

/**
 * Redémarre Steam en arrière-plan (zone de notification, sans fenêtre) pour qu'il lise les
 * nouveaux manifestes. Steam fermé : il est simplement lancé.
 */
export async function restartSteamQuietly(steamPath: string, deps: RestartDeps): Promise<void> {
  const platform = deps.platform ?? process.platform;
  const run = deps.run ?? runHidden;
  const start = deps.start ?? startDetached;
  const wait = deps.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const extra = deps.extraArgs ?? [];
  if (await deps.isRunning().catch(() => false)) {
    if (platform === 'darwin') await run('osascript', ['-e', 'quit app "Steam"']);
    else await run(path.join(steamPath, 'steam.exe'), ['-shutdown']);
    // Steam peut mettre un moment à se fermer (fin des écritures en cours).
    for (let i = 0; i < 60 && (await deps.isRunning().catch(() => false)); i++) await wait(1000);
    // Toujours en vie après l'attente : relancer ne servirait à rien (le processus vivant ne relit
    // pas les manifestes) — on signale l'échec au lieu de lancer dans le vide.
    if (await deps.isRunning().catch(() => false)) throw new Error('steam-still-running');
    await wait(2000);
  }
  if (platform === 'darwin') start('open', ['-g', '-a', 'Steam', '--args', '-silent', ...extra]);
  else start(path.join(steamPath, 'steam.exe'), ['-silent', ...extra]);
}

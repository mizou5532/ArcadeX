import { spawn as nodeSpawn } from 'node:child_process';
import { access, copyFile, readdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
/** Legendary ne sert que sous Windows : chemins Windows partout (tests compris, même lancés sur Mac). */
const winPath = path.win32;
import type { UpdatePhase } from '@shared/types';
import { fetchJson } from '../http';
import { epicManifestsDir } from './manifests';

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

/** Fiche d'un jeu dans `<config Legendary>/installed.json`. */
export interface LegendaryInstalled { install_path: string; version: string; egl_guid?: string; [k: string]: unknown }

/** Installation d'un jeu par le lanceur Epic (fichier `<InstallationGuid>.item`). */
export interface EglInstall { guid: string; installLocation: string; version: string; itemFile: string }

export interface FsLike {
  readFile(file: string): Promise<string>;
  writeFile(file: string, data: string): Promise<void>;
  readdir(dir: string): Promise<string[]>;
  copyFile(from: string, to: string): Promise<void>;
}

const readText = (f: string) => readFile(f, 'utf8');
const writeText = async (f: string, d: string) => {
  const tmp = `${f}.steammm-tmp`;
  await writeFile(tmp, d, 'utf8');
  await rename(tmp, f);
};

export const samePath = (a: string, b: string): boolean =>
  path.win32.normalize(a).replace(/[\\/]+$/, '').toLowerCase() === path.win32.normalize(b).replace(/[\\/]+$/, '').toLowerCase();

/** Cherche la fiche du lanceur Epic d'un jeu (même AppName, installation complète). */
export async function findEglInstall(appName: string, dir: string, fs?: FsLike): Promise<EglInstall | null> {
  let names: string[];
  try {
    names = await (fs?.readdir ?? readdir)(dir);
  } catch {
    return null;
  }
  for (const name of names) {
    if (!/^[0-9A-F]{32}\.item$/i.test(name)) continue;
    const itemFile = winPath.join(dir, name);
    try {
      const m = JSON.parse(await (fs?.readFile ?? readText)(itemFile)) as Record<string, unknown>;
      if (m.AppName !== appName || m.bIsIncompleteInstall === true) continue;
      if (typeof m.InstallLocation !== 'string' || !m.InstallLocation) continue;
      return {
        guid: typeof m.InstallationGuid === 'string' && m.InstallationGuid ? m.InstallationGuid : name.slice(0, 32),
        installLocation: m.InstallLocation,
        version: typeof m.AppVersionString === 'string' ? m.AppVersionString : '',
        itemFile,
      };
    } catch {
      /* fiche illisible */
    }
  }
  return null;
}

/**
 * Met le lanceur Epic au courant d'une nouvelle version installée par Legendary, comme l'export de
 * Legendary : manifeste de la version dans `<jeu>/.egstore/<guid>.manifest` et `AppVersionString`.
 */
export async function exportToEgl(appName: string, version: string, egl: EglInstall, configDir: string, fs?: FsLike): Promise<void> {
  const manifests = winPath.join(configDir, 'manifests');
  const files = await (fs?.readdir ?? readdir)(manifests);
  const wanted = files.find((f) => f.startsWith(`${appName}_`) && f.endsWith(`_${version}.manifest`));
  if (!wanted) throw new Error('manifest-missing');
  await (fs?.copyFile ?? copyFile)(winPath.join(manifests, wanted), winPath.join(egl.installLocation, '.egstore', `${egl.guid}.manifest`));
  const item = JSON.parse(await (fs?.readFile ?? readText)(egl.itemFile)) as Record<string, unknown>;
  item.AppVersionString = version;
  await (fs?.writeFile ?? writeText)(egl.itemFile, JSON.stringify(item, null, '\t'));
}

export interface LegendaryDeps {
  /** Chemin de legendary.exe (null : absent, mises à jour Epic par le lanceur Epic). */
  exePath: string | null;
  configDir: string;
  /** Jeton d'accès Epic à jour de Steammm (null : pas connecté). */
  getAccessToken: () => Promise<string | null>;
  spawn?: SpawnFn;
  exchange?: (accessToken: string) => Promise<string>;
  exists?: (file: string) => Promise<boolean>;
  /** Dossier des fiches du lanceur Epic (défaut : ProgramData). */
  eglManifestsDir?: string;
  fs?: FsLike;
  /** Suppression d'un fichier (tests : faux disque). */
  unlink?: (file: string) => Promise<void>;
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
    if (await (this.deps.exists ?? fileExists)(winPath.join(this.deps.configDir, 'user.json'))) return;
    const token = await this.deps.getAccessToken();
    if (!token) throw new Error('epic-login');
    const code = await (this.deps.exchange ?? getExchangeCode)(token);
    if ((await this.run(['auth', '--token', code])) !== 0) throw new Error('legendary-auth');
  }

  private async readInstalled(): Promise<Record<string, LegendaryInstalled>> {
    try {
      return JSON.parse(await (this.deps.fs?.readFile ?? readText)(winPath.join(this.deps.configDir, 'installed.json'))) as Record<string, LegendaryInstalled>;
    } catch {
      return {};
    }
  }

  /**
   * Met à jour un jeu Epic installé par le lanceur Epic, **dans son dossier** ; `onProgress` reçoit la progression.
   *
   * `egl-sync` de Legendary n'importe pas les jeux du lanceur Epic quand `MainGameAppName` est vide
   * (cas réel : il les prend pour des DLC), et `legendary update` installait alors une 2ᵉ copie du
   * jeu ailleurs. On lie donc nous-mêmes Legendary à l'installation d'Epic :
   *  1. `import` du dossier d'Epic si Legendary ne connaît pas ce jeu à cet endroit et dans cette version ;
   *  2. contrôle : Legendary doit pointer sur le dossier d'Epic, sinon on s'arrête sans rien télécharger ;
   *  3. `repair` après un import (Legendary note la dernière version sans que les fichiers le soient : la
   *     vérification retélécharge seulement les fichiers changés), sinon `update` ;
   *  4. le lanceur Epic est mis au courant comme le fait l'export de Legendary (manifeste dans
   *     `.egstore` et `AppVersionString` de sa fiche).
   */
  async update(appName: string, onProgress: (p: LegendaryProgress) => void): Promise<void> {
    if (!/^[\w.-]{1,120}$/.test(appName)) throw new Error('Argument invalide');
    if (this.running.has(appName)) return;
    // Un marqueur d'annulation d'une tentative précédente ne doit pas survivre à celle-ci :
    // sinon un échec franc plus tard serait rapporté « cancelled » à tort.
    this.cancelled.delete(appName);
    onProgress({ phase: 'preallocating' });
    const egl = await findEglInstall(appName, this.deps.eglManifestsDir ?? epicManifestsDir('win32'), this.deps.fs);
    if (!egl) throw new Error('epic-not-installed');
    await this.ensureLoggedIn();
    if (!this.synced) {
      // Base de Legendary (métadonnées des jeux possédés), nécessaire à l'import.
      // Marquée synchronisée seulement si la commande a réussi : un échec transitoire ne doit
      // pas figer l'état pour toute la vie de l'instance.
      if ((await this.run(['list-games', '--json'])) === 0) this.synced = true;
    }

    let known = (await this.readInstalled())[appName];
    const linked = !!known && samePath(known.install_path, egl.installLocation) && known.version === egl.version;
    if (!linked) {
      // Une fiche Legendary ailleurs ou dans une autre version : on l'oublie sans toucher aux fichiers.
      if (known) await this.run(['-y', 'uninstall', '--keep-files', appName]);
      if ((await this.run(['-y', 'import', '--skip-dlcs', appName, egl.installLocation])) !== 0) throw new Error('legendary-import');
      known = (await this.readInstalled())[appName];
    }
    if (!known || !samePath(known.install_path, egl.installLocation)) throw new Error('legendary-path');
    if (known.egl_guid !== egl.guid) {
      const all = await this.readInstalled();
      all[appName] = { ...all[appName], egl_guid: egl.guid };
      await (this.deps.fs?.writeFile ?? writeText)(winPath.join(this.deps.configDir, 'installed.json'), JSON.stringify(all, null, 2));
    }

    let state: LegendaryProgress = { phase: linked ? 'preallocating' : 'verifying' };
    onProgress(state);
    const code = await this.run(
      ['-y', linked ? 'update' : 'repair', appName, '--skip-sdl'],
      (line) => {
        const p = parseLegendaryLine(line);
        if (!p) return;
        state = { ...state, ...p };
        onProgress(state);
      },
      appName,
    );
    if (code !== 0) throw new Error(this.cancelled.delete(appName) ? 'cancelled' : 'legendary-update');
    this.cancelled.delete(appName);
    onProgress({ ...state, phase: 'finishing', percent: 100 });
    // Le lanceur Epic doit voir la nouvelle version (sinon il croirait le jeu encore à mettre à jour).
    const done = (await this.readInstalled())[appName];
    if (done?.version) await exportToEgl(appName, done.version, egl, this.deps.configDir, this.deps.fs).catch(() => undefined);
  }

  /**
   * #6 : déconnexion Epic. Legendary garde sa propre session (`user.json`, jeton de rafraîchissement
   * en clair) : on lui demande de se déconnecter (`auth --delete`, fenêtre cachée) s'il est là, puis on
   * efface `user.json` dans tous les cas (Legendary absent, en échec ou fichier déjà parti).
   */
  async logout(): Promise<void> {
    if (this.deps.exePath) await this.run(['auth', '--delete']).catch(() => undefined);
    await (this.deps.unlink ?? unlink)(winPath.join(this.deps.configDir, 'user.json')).catch(() => undefined);
    this.synced = false; // un autre compte peut se connecter ensuite : sa liste de jeux sera relue
  }

  private readonly cancelled = new Set<string>();

  cancel(appName: string): void {
    const p = this.running.get(appName);
    if (!p) return;
    this.cancelled.add(appName);
    p.kill();
  }
}

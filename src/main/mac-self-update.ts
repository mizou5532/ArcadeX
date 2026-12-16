import { EventEmitter } from 'node:events';
import path from 'node:path';
import { isNewerVersion, RELEASES_API } from './github-release';
import type { UpdateInfoLike, UpdaterLike } from './updater';
import { t } from '@shared/i18n';

/**
 * Mise à jour intégrée sur Mac, sans certificat Apple (l'installateur d'electron-updater exige une
 * appli signée par Apple). ArcadeX télécharge lui-même l'archive .zip de la release GitHub, vérifie
 * son empreinte SHA-256 (fichier `ArcadeX-<v>-mac-sha256.txt` de la release), la décompresse, puis
 * « Redémarrer pour installer » quitte, remplace l'appli dans son dossier et la relance.
 */

/** Erreur à montrer telle quelle à l'utilisateur (au lieu du message générique). */
export class MacUpdateError extends Error {
  readonly userFacing = true;
}

const RELEASE_DOWNLOAD = 'https://github.com/mizou5532/ArcadeX/releases/download';
export const macZipName = (version: string, arch: string) => `ArcadeX-${version}-${arch}-mac.zip`;
export const macChecksumsName = (version: string) => `ArcadeX-${version}-mac-sha256.txt`;

/** Lit `<sha256>  <fichier>` (sortie de `shasum -a 256`) et rend l'empreinte du fichier voulu. */
export function checksumFor(text: string, file: string): string | null {
  for (const line of text.split(/\r?\n/)) {
    const m = /^([0-9a-f]{64})\s+\*?(.+?)\s*$/i.exec(line);
    if (m && m[2] === file) return m[1].toLowerCase();
  }
  return null;
}

/** Dossier `.app` de l'appli en cours, à partir de son exécutable (…/ArcadeX.app/Contents/MacOS/ArcadeX). */
export function appBundleFromExe(exe: string): string | null {
  const m = /^(.*?\.app)\/Contents\/MacOS\/[^/]+$/.exec(exe);
  return m ? m[1] : null;
}

/** Peut-on remplacer l'appli là où elle est ? Pas depuis l'image disque ni depuis la « translocation » de macOS. */
export function installBlocker(bundle: string | null): string | null {
  if (!bundle) return t('Impossible de trouver ArcadeX sur ce Mac.');
  if (bundle.includes('/AppTranslocation/') || bundle.startsWith('/Volumes/')) {
    return t('Glisse d’abord ArcadeX dans le dossier Applications (et lance-le depuis là), puis recommence la mise à jour.');
  }
  return null;
}

/** Script lancé après la fermeture d'ArcadeX : remplace l'appli (avec retour arrière si ça échoue) et la relance. */
export function installScript(opts: { pid: number; newApp: string; oldApp: string }): string {
  const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
  return [
    '#!/bin/bash',
    `PID=${opts.pid}`,
    `NEW=${q(opts.newApp)}`,
    `OLD=${q(opts.oldApp)}`,
    // Attendre la fin d'ArcadeX (30 s au plus).
    'for i in $(seq 1 60); do kill -0 "$PID" 2>/dev/null || break; sleep 0.5; done',
    'rm -rf "$OLD.old"',
    // Le déplacement initial et la copie n'ont pas le même remède : si `mv` échoue, l'ancienne appli
    // est toujours en place et intacte — il ne faut surtout pas la supprimer (la relance finale la
    // rouvre telle quelle). La restauration ne vaut que si `mv` a réussi et que `ditto` a échoué.
    'if ! mv "$OLD" "$OLD.old"; then',
    '  :',
    'elif ditto "$NEW" "$OLD"; then',
    '  rm -rf "$OLD.old"',
    'else',
    '  rm -rf "$OLD"; mv "$OLD.old" "$OLD"',
    'fi',
    'xattr -cr "$OLD" 2>/dev/null',
    'open "$OLD"',
    '',
  ].join('\n');
}

export interface MacUpdaterDeps {
  currentVersion: string;
  arch: string;
  /** Chemin de l'exécutable en cours (`process.execPath`). */
  exePath: string;
  pid: number;
  tempDir: string;
  fetchJson(url: string): Promise<unknown>;
  fetchText(url: string): Promise<string>;
  /** Télécharge `url` dans `file` ; `onProgress(0..1)`. */
  download(url: string, file: string, onProgress: (ratio: number) => void): Promise<void>;
  sha256(file: string): Promise<string>;
  /** `ditto -x -k zip dir`. */
  unzip(zip: string, dir: string): Promise<void>;
  /** Version lue dans `<app>/Contents/Info.plist` (CFBundleShortVersionString). */
  bundleVersion(app: string): Promise<string | null>;
  canWrite(dir: string): Promise<boolean>;
  mkdirClean(dir: string): Promise<void>;
  writeScript(file: string, text: string): Promise<void>;
  /** Lance le script détaché (`/bin/bash file`), qui survit à la fermeture d'ArcadeX. */
  runDetached(file: string): void;
  quit(): void;
}

export class MacSelfUpdater extends EventEmitter implements UpdaterLike {
  autoDownload = false;
  autoInstallOnAppQuit = false;
  private latest: string | null = null;
  private ready: { version: string; app: string } | null = null;

  constructor(private readonly deps: MacUpdaterDeps) {
    super();
  }

  async checkForUpdates(): Promise<{ isUpdateAvailable: boolean; updateInfo: UpdateInfoLike } | null> {
    this.emit('checking-for-update');
    const r = (await this.deps.fetchJson(RELEASES_API)) as { tag_name?: unknown; body?: unknown; draft?: unknown };
    const version = typeof r.tag_name === 'string' ? r.tag_name.replace(/^v/, '') : '';
    if (!version || r.draft === true) return null;
    const info: UpdateInfoLike = { version, releaseNotes: typeof r.body === 'string' ? r.body : null };
    const available = isNewerVersion(version, this.deps.currentVersion);
    if (available) this.latest = version;
    return { isUpdateAvailable: available, updateInfo: info };
  }

  async downloadUpdate(): Promise<void> {
    const version = this.latest;
    if (!version) throw new Error('no-update');
    const bundle = appBundleFromExe(this.deps.exePath);
    const blocked = installBlocker(bundle);
    if (blocked) throw new MacUpdateError(blocked);
    if (!(await this.deps.canWrite(path.posix.dirname(bundle!)))) {
      throw new MacUpdateError(t('ArcadeX ne peut pas se remplacer dans ce dossier : déplace-le dans Applications.'));
    }
    const zipName = macZipName(version, this.deps.arch);
    const work = path.posix.join(this.deps.tempDir, `arcadex-update-${version}`);
    await this.deps.mkdirClean(work);
    const zip = path.posix.join(work, zipName);
    const expected = checksumFor(await this.deps.fetchText(`${RELEASE_DOWNLOAD}/v${version}/${macChecksumsName(version)}`), zipName);
    if (!expected) throw new MacUpdateError(t('Empreinte de la mise à jour introuvable : téléchargement annulé.'));
    await this.deps.download(`${RELEASE_DOWNLOAD}/v${version}/${zipName}`, zip, (ratio) => this.emit('download-progress', { percent: Math.round(ratio * 100) }));
    // Archive modifiée ou incomplète : on n'installe rien.
    if ((await this.deps.sha256(zip)) !== expected) throw new MacUpdateError(t('La mise à jour téléchargée est abîmée (empreinte différente) : rien n’a été installé.'));
    const out = path.posix.join(work, 'app');
    await this.deps.unzip(zip, out);
    const app = path.posix.join(out, 'ArcadeX.app');
    if ((await this.deps.bundleVersion(app)) !== version) throw new MacUpdateError(t('La mise à jour téléchargée ne correspond pas à la version attendue.'));
    this.ready = { version, app };
    this.emit('update-downloaded', { version });
  }

  quitAndInstall(): void {
    const bundle = appBundleFromExe(this.deps.exePath);
    if (!this.ready || !bundle) return;
    const script = path.posix.join(path.posix.dirname(path.posix.dirname(this.ready.app)), 'install.sh');
    void this.deps
      .writeScript(script, installScript({ pid: this.deps.pid, newApp: this.ready.app, oldApp: bundle }))
      .then(() => {
        this.deps.runDetached(script);
        this.deps.quit();
      })
      .catch((e: unknown) => this.emit('error', e instanceof Error ? e : new Error(String(e))));
  }
}

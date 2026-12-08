import type { UpdaterLike } from './updater';

/**
 * Mac sans certificat Apple : electron-updater ne peut pas installer une appli non signée. On lit donc
 * la dernière release publique de GitHub nous-mêmes ; « Télécharger » ouvre sa page (fichier .dmg).
 */

export const RELEASES_API = 'https://api.github.com/repos/mizou5532/ArcadeX/releases/latest';
export const releasePageUrl = (version: string) => `https://github.com/mizou5532/ArcadeX/releases/tag/v${version}`;

/** Compare deux versions « 1.2.3 » : vrai si `a` est plus récente que `b`. */
export function isNewerVersion(a: string, b: string): boolean {
  const pa = a.replace(/^v/, '').split(/[.-]/).map((x) => parseInt(x, 10));
  const pb = b.replace(/^v/, '').split(/[.-]/).map((x) => parseInt(x, 10));
  for (let i = 0; i < 3; i++) {
    const x = Number.isFinite(pa[i]) ? pa[i] : 0;
    const y = Number.isFinite(pb[i]) ? pb[i] : 0;
    if (x !== y) return x > y;
  }
  return false;
}

type FetchJson = (url: string) => Promise<unknown>;

/** Adaptateur « vérification seulement » au format attendu par AppUpdateService. */
export function githubCheckOnlyUpdater(currentVersion: string, fetchJson: FetchJson): UpdaterLike {
  return {
    autoDownload: false,
    autoInstallOnAppQuit: false,
    on: () => undefined,
    async checkForUpdates() {
      const r = (await fetchJson(RELEASES_API)) as { tag_name?: unknown; body?: unknown; draft?: unknown };
      const version = typeof r.tag_name === 'string' ? r.tag_name.replace(/^v/, '') : '';
      if (!version || r.draft === true) return null;
      return { isUpdateAvailable: isNewerVersion(version, currentVersion), updateInfo: { version, releaseNotes: typeof r.body === 'string' ? r.body : null } };
    },
    async downloadUpdate() {
      /* remplacé par `manualDownload` */
    },
    quitAndInstall() {
      /* impossible sans certificat : l'utilisateur installe le .dmg */
    },
  };
}

import { getLanguage, t, type Language } from '@shared/i18n';
import { EventEmitter } from 'node:events';
import type { AppUpdateState } from '@shared/types';
import { parseReleaseNotes } from '@shared/release-notes';

/** What we read from electron-updater's UpdateInfo (builder-util-runtime). */
export interface UpdateInfoLike {
  version: string;
  releaseNotes?: string | ReadonlyArray<{ version: string; note: string | null }> | null;
}

/**
 * The subset of electron-updater's `autoUpdater` (AppUpdater) used here. Injected so the state
 * machine is tested with a fake; the real object is only created in index.ts, when packaged.
 */
export interface UpdaterLike {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  on(event: 'checking-for-update', listener: () => void): unknown;
  on(event: 'update-available' | 'update-not-available' | 'update-downloaded', listener: (info: UpdateInfoLike) => void): unknown;
  on(event: 'download-progress', listener: (info: { percent: number }) => void): unknown;
  on(event: 'error', listener: (error: Error) => void): unknown;
  /** Resolves null when the updater is inactive (e.g. no app-update.yml). */
  checkForUpdates(): Promise<{ isUpdateAvailable: boolean; updateInfo: UpdateInfoLike } | null>;
  downloadUpdate(): Promise<unknown>;
  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void;
}

const checkError = () => t('Impossible de vérifier les mises à jour. Vérifie ta connexion.');
const downloadError = () => t('Le téléchargement de la mise à jour a échoué.');
const MAX_NOTES = 300;

const BLOCK_TAG = /<\/?(?:p|div|br|hr|li|ul|ol|h[1-6]|tr|td|th|table|blockquote|pre)\b[^>]*>/gi;
const ENTITIES: Record<string, string> = { nbsp: ' ', lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' };

/** Titre qui sépare les notes anglaises (avant) des notes françaises (après), en Markdown ou en HTML. */
const FRENCH_PART = /(?:^|\n)[ \t]*#{1,6}[ \t]*Français[ \t]*(?:\r?\n|$)|<h[1-6][^>]*>(?:\s|<[^>]+>)*Français(?:\s|<[^>]+>)*<\/h[1-6]>|<!--\s*fr\s*-->/i;

/**
 * Notes de version bilingues (build/release-notes.md) : l'anglais d'abord, puis un titre « Français »
 * suivi des notes en français. Rend la partie de la langue demandée ; sans ce titre, tout le texte.
 */
export function pickNotes(raw: string, lang: Language): string {
  const m = FRENCH_PART.exec(raw);
  if (!m) return raw;
  const part = lang === 'fr' ? raw.slice(m.index + m[0].length) : raw.slice(0, m.index);
  // Le trait de séparation (--- ou <hr>) entre les deux parties n'appartient à aucune.
  return part.replace(/^(?:\s|---+|<hr\s*\/?>)+|(?:\s|---+|<hr\s*\/?>)+$/gi, '');
}

/** GitHub release notes arrive as HTML (or a list of notes): plain text, truncated. */
export function releaseNotesText(notes: UpdateInfoLike['releaseNotes']): string | undefined {
  if (!notes) return undefined;
  const raw = typeof notes === 'string' ? notes : notes.map((n) => n.note ?? '').join(' ');
  const text = raw
    .replace(BLOCK_TAG, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (m, dec?: string, hex?: string, name?: string) => {
      if (dec || hex) {
        const code = dec ? Number(dec) : parseInt(hex!, 16);
        return Number.isInteger(code) && code <= 0x10ffff ? String.fromCodePoint(code) : m;
      }
      return ENTITIES[name!.toLowerCase()] ?? m;
    })
    // Notes écrites en Markdown (build/release-notes.md) : titres, gras, code et puces en texte simple.
    .replace(/^\s*#{1,6}\s+(.*)$/gm, '$1 :')
    .replace(/^\s*[-*]\s+/gm, '• ')
    .replace(/\*\*|__|`/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return undefined;
  return text.length > MAX_NOTES ? `${text.slice(0, MAX_NOTES - 1).trimEnd()}…` : text;
}

function warn(e: unknown): void {
  console.warn('[steammm] mise à jour de l’appli :', e instanceof Error ? e.message : String(e));
}

/** The real updater only exists in the installed app; `load` is not even called otherwise. */
export function packagedUpdater(isPackaged: boolean, load: () => UpdaterLike): UpdaterLike | null {
  return isPackaged ? load() : null;
}

/**
 * Self-update of Steammm from GitHub Releases. Emits `changed` with the new AppUpdateState.
 * Without an updater (not packaged: dev, tests) everything is a no-op and the status stays 'unsupported'.
 */
export class AppUpdateService extends EventEmitter {
  private readonly updater: UpdaterLike | null;
  private readonly currentVersion: string;
  private current: AppUpdateState;
  private busy: 'check' | 'download' | null = null;
  private checking: Promise<AppUpdateState> | null = null;
  /** State before the running check: a known update survives a failed re-check. */
  private beforeCheck: AppUpdateState | null = null;
  private downloading: Promise<void> | null = null;

  private readonly manualDownload: ((version: string) => Promise<void>) | null;

  constructor(deps: { updater: UpdaterLike | null; currentVersion: string; manualDownload?: (version: string) => Promise<void> }) {
    super();
    this.updater = deps.updater;
    this.currentVersion = deps.currentVersion;
    this.manualDownload = deps.manualDownload ?? null;
    this.current = { status: this.updater ? 'idle' : 'unsupported', currentVersion: this.currentVersion, ...(this.manualDownload ? { manual: true } : {}) };
    if (this.updater) this.attach(this.updater);
  }

  state(): AppUpdateState {
    return { ...this.current };
  }

  /**
   * Asks GitHub for a newer version. A downloading / downloaded update is kept as is; an already
   * known version stays visible while checking and is restored if the re-check fails.
   */
  check(): Promise<AppUpdateState> {
    const updater = this.updater;
    if (!updater || this.current.status === 'downloading' || this.current.status === 'downloaded') {
      return Promise.resolve(this.state());
    }
    this.checking ??= (async () => {
      this.lastCheckAt = Date.now();
      this.busy = 'check';
      this.beforeCheck = this.state();
      this.startChecking();
      try {
        const result = await updater.checkForUpdates();
        if (this.current.status === 'checking') {
          if (result?.isUpdateAvailable) this.setAvailable(result.updateInfo);
          else if (result) this.set({ status: 'not-available' });
          else if (this.beforeCheck.version) this.set(this.beforeCheck);
          else this.set({ status: 'idle' });
        }
      } catch (e) {
        this.failCheck(e);
      } finally {
        this.busy = null;
        this.checking = null;
        this.beforeCheck = null;
      }
      return this.state();
    })();
    return this.checking;
  }

  /** Downloads the available update (also retries a failed download). */
  download(): Promise<void> {
    const updater = this.updater;
    const { status, version } = this.current;
    if (!updater || !(status === 'available' || (status === 'error' && version))) {
      return this.downloading ?? Promise.resolve();
    }
    // Mac sans certificat : on ouvre la page de la release, l'état reste « disponible ».
    if (this.manualDownload && version) return this.manualDownload(version).catch((e: unknown) => warn(e));
    this.downloading ??= (async () => {
      this.busy = 'download';
      this.set({ status: 'downloading', version: this.current.version, notes: this.current.notes, notesDetail: this.current.notesDetail, percent: 0 });
      try {
        await updater.downloadUpdate();
        if (this.current.status === 'downloading') this.set({ ...this.current, status: 'downloaded', percent: 100 });
      } catch (e) {
        this.failDownload(e);
      } finally {
        this.busy = null;
        this.downloading = null;
      }
    })();
    return this.downloading;
  }

  /** Quits and runs the downloaded installer silently, then relaunches Steammm. */
  async install(): Promise<void> {
    if (this.updater && this.current.status === 'downloaded') this.updater.quitAndInstall(true, true);
  }

  private lastCheckAt = 0;

  /**
   * Vérifie seulement si la dernière vérification date de plus de `maxAgeMs` (retour dans l'appli) :
   * une version publiée pendant que Steammm tourne apparaît sans attendre la vérification régulière.
   */
  checkIfStale(maxAgeMs: number, now: number = Date.now()): Promise<AppUpdateState> {
    if (!this.updater || now - this.lastCheckAt < maxAgeMs) return Promise.resolve(this.state());
    return this.check();
  }

  /** First check after `initialDelayMs`, then every `intervalMs`. Returns a function that stops it. */
  schedule(initialDelayMs: number, intervalMs: number): () => void {
    if (!this.updater) return () => undefined;
    let interval: ReturnType<typeof setInterval> | undefined;
    const timeout = setTimeout(() => {
      void this.check();
      interval = setInterval(() => void this.check(), intervalMs);
    }, initialDelayMs);
    return () => {
      clearTimeout(timeout);
      if (interval) clearInterval(interval);
    };
  }

  private attach(updater: UpdaterLike): void {
    updater.autoDownload = false;
    updater.autoInstallOnAppQuit = true;
    updater.on('checking-for-update', () => {
      const { status } = this.current;
      if (status !== 'checking' && status !== 'downloading' && status !== 'downloaded') this.startChecking();
    });
    updater.on('update-available', (info) => {
      if (this.current.status === 'checking') this.setAvailable(info);
    });
    updater.on('update-not-available', () => {
      if (this.current.status === 'checking') this.set({ status: 'not-available' });
    });
    updater.on('download-progress', ({ percent }) => {
      if (this.current.status !== 'downloading') return;
      const rounded = Math.max(0, Math.min(100, Math.round(percent)));
      if (rounded !== this.current.percent) this.set({ ...this.current, percent: rounded });
    });
    updater.on('update-downloaded', (info) => {
      this.set({ ...this.current, status: 'downloaded', version: info.version || this.current.version, percent: 100 });
    });
    updater.on('error', (e) => {
      // The failing operation (check / download) also rejects; outside of one, only log.
      if (this.busy === 'check') this.failCheck(e);
      else if (this.busy === 'download') this.failDownload(e);
      else warn(e);
    });
  }

  private setAvailable(info: UpdateInfoLike): void {
    const notes = typeof info.releaseNotes === 'string' ? pickNotes(info.releaseNotes, getLanguage()) : info.releaseNotes;
    const raw = typeof notes === 'string' ? notes : (notes ?? []).map((n) => n.note ?? '').join('\n');
    const detail = parseReleaseNotes(raw);
    this.set({ status: 'available', version: info.version, notes: releaseNotesText(notes), ...(detail.length ? { notesDetail: detail } : {}) });
  }

  /** 'checking' keeps the version / notes already known, so the pastille stays visible. */
  private startChecking(): void {
    this.set({ status: 'checking', version: this.current.version, notes: this.current.notes, notesDetail: this.current.notesDetail });
  }

  // The error event and the rejection both report the same failure: only the first one acts.
  private failCheck(e: unknown): void {
    if (this.current.status !== 'checking') return;
    warn(e);
    const before = this.beforeCheck;
    if (before?.version) this.set(before);
    else this.set({ status: 'error', error: checkError(), failedAction: 'check' });
  }

  private failDownload(e: unknown): void {
    if (this.current.status !== 'downloading') return;
    warn(e);
    const { version, notes, notesDetail } = this.current;
    // Mac : message précis (déplacer l'appli dans Applications, empreinte différente…).
    const precise = e instanceof Error && (e as { userFacing?: boolean }).userFacing === true ? e.message : null;
    this.set({ status: 'error', version, notes, notesDetail, error: precise ?? downloadError(), failedAction: 'download' });
  }

  private set(next: Omit<AppUpdateState, 'currentVersion'>): void {
    const state: AppUpdateState = { status: next.status, currentVersion: this.currentVersion };
    if (next.version !== undefined) state.version = next.version;
    if (next.notes !== undefined) state.notes = next.notes;
    if (next.notesDetail !== undefined) state.notesDetail = next.notesDetail;
    if (next.percent !== undefined) state.percent = next.percent;
    if (next.error !== undefined) state.error = next.error;
    if (next.failedAction !== undefined) state.failedAction = next.failedAction;
    if (this.manualDownload) state.manual = true;
    this.current = state;
    this.emit('changed', this.state());
  }
}

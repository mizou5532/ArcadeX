import { EventEmitter } from 'node:events';
import type { AppUpdateState } from '@shared/types';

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

const CHECK_ERROR = 'Impossible de vérifier les mises à jour. Vérifie ta connexion.';
const DOWNLOAD_ERROR = 'Le téléchargement de la mise à jour a échoué.';
const MAX_NOTES = 300;

const BLOCK_TAG = /<\/?(?:p|div|br|hr|li|ul|ol|h[1-6]|tr|td|th|table|blockquote|pre)\b[^>]*>/gi;
const ENTITIES: Record<string, string> = { nbsp: ' ', lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' };

/** GitHub release notes arrive as HTML (or a list of notes): plain text, truncated. */
export function releaseNotesText(notes: UpdateInfoLike['releaseNotes']): string | undefined {
  if (!notes) return undefined;
  const raw = typeof notes === 'string' ? notes : notes.map((n) => n.note ?? '').join(' ');
  const text = raw
    .replace(BLOCK_TAG, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (m, dec?: string, hex?: string, name?: string) => {
      if (dec) return String.fromCodePoint(Number(dec));
      if (hex) return String.fromCodePoint(parseInt(hex, 16));
      return ENTITIES[name!.toLowerCase()] ?? m;
    })
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return undefined;
  return text.length > MAX_NOTES ? `${text.slice(0, MAX_NOTES - 1).trimEnd()}…` : text;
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
  private downloading: Promise<void> | null = null;

  constructor(deps: { updater: UpdaterLike | null; currentVersion: string }) {
    super();
    this.updater = deps.updater;
    this.currentVersion = deps.currentVersion;
    this.current = { status: this.updater ? 'idle' : 'unsupported', currentVersion: this.currentVersion };
    if (this.updater) this.attach(this.updater);
  }

  state(): AppUpdateState {
    return { ...this.current };
  }

  /** Asks GitHub for a newer version. A downloading / downloaded update is kept as is. */
  check(): Promise<AppUpdateState> {
    const updater = this.updater;
    if (!updater || this.current.status === 'downloading' || this.current.status === 'downloaded') {
      return Promise.resolve(this.state());
    }
    this.checking ??= (async () => {
      this.busy = 'check';
      this.set({ status: 'checking' });
      try {
        const result = await updater.checkForUpdates();
        if (this.current.status === 'checking') {
          if (!result) this.set({ status: 'idle' });
          else if (result.isUpdateAvailable) this.setAvailable(result.updateInfo);
          else this.set({ status: 'not-available' });
        }
      } catch (e) {
        this.fail(CHECK_ERROR, e);
      } finally {
        this.busy = null;
        this.checking = null;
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
    this.downloading ??= (async () => {
      this.busy = 'download';
      this.set({ ...this.current, status: 'downloading', percent: 0, error: undefined });
      try {
        await updater.downloadUpdate();
        if (this.current.status === 'downloading') this.set({ ...this.current, status: 'downloaded', percent: 100 });
      } catch (e) {
        this.fail(DOWNLOAD_ERROR, e);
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
      if (status !== 'checking' && status !== 'downloading' && status !== 'downloaded') this.set({ status: 'checking' });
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
      if (this.busy) this.fail(this.busy === 'check' ? CHECK_ERROR : DOWNLOAD_ERROR, e);
      else console.warn('[steammm] mise à jour de l’appli :', e?.message ?? String(e));
    });
  }

  private setAvailable(info: UpdateInfoLike): void {
    this.set({ status: 'available', version: info.version, notes: releaseNotesText(info.releaseNotes) });
  }

  private fail(message: string, e: unknown): void {
    if (this.current.status === 'error' && this.current.error === message) return;
    console.warn('[steammm] mise à jour de l’appli :', e instanceof Error ? e.message : String(e));
    const keep = this.busy === 'download' ? { version: this.current.version, notes: this.current.notes } : {};
    this.set({ status: 'error', ...keep, error: message });
  }

  private set(next: Omit<AppUpdateState, 'currentVersion'>): void {
    const state: AppUpdateState = { status: next.status, currentVersion: this.currentVersion };
    if (next.version !== undefined) state.version = next.version;
    if (next.notes !== undefined) state.notes = next.notes;
    if (next.percent !== undefined) state.percent = next.percent;
    if (next.error !== undefined) state.error = next.error;
    this.current = state;
    this.emit('changed', this.state());
  }
}

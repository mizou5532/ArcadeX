import { EventEmitter } from 'node:events';
import path from 'node:path';
import type { SyncState } from '@shared/types';
import type { PlaytimeHistory, UserData } from './storage';
import { flattenUserData, mergeHistory, mergeItems, parseSyncFile, unflattenUserData, type SyncFile, type SyncItems } from './sync-merge';

/**
 * Synchronisation PC ↔ Mac par un dossier cloud (spec 2026-11-29-macos-sync-design §6) : fichier
 * `<dossier>/ArcadeX-sync.json`, fusion à trois branches avec la dernière version synchronisée
 * (`sync-base.json`, local). Au démarrage, toutes les 5 min, 3 s après une modification, au retour
 * de la fenêtre. Fichier illisible ou d'une version future : jamais écrasé.
 */

export const SYNC_FILE = 'ArcadeX-sync.json';
const INTERVAL_MS = 5 * 60_000;
const DEBOUNCE_MS = 3000;

interface SyncBase { folder: string; items: SyncItems; localModifiedAt: number }

export interface SyncDeps {
  getFolder(): string | null;
  setFolder(folder: string | null): Promise<void>;
  library: {
    syncData(): Promise<{ userData: UserData; history: PlaytimeHistory }>;
    applySyncData(userData: UserData, history: PlaytimeHistory): Promise<void>;
    demoMode(): Promise<boolean>;
    on(event: 'userDataChanged', cb: () => void): unknown;
  };
  /** Lecture d'un fichier : null s'il n'existe pas ; erreur si le dossier est inaccessible. */
  readFile(file: string): Promise<string | null>;
  /** Écriture atomique (fichier temporaire puis renommage). */
  writeFile(file: string, text: string): Promise<void>;
  folderExists(folder: string): Promise<boolean>;
  readBase(): Promise<unknown>;
  writeBase(v: SyncBase): Promise<void>;
  device: string;
  now?: () => number;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const stripLocal = (h: PlaytimeHistory): PlaytimeHistory => {
  const { liveCounted: _live, ...rest } = h;
  return rest;
};

export class SyncService extends EventEmitter {
  private readonly now: () => number;
  private state: SyncState;
  private running: Promise<SyncState> | null = null;
  private again = false;
  private debounce: ReturnType<typeof setTimeout> | null = null;
  private interval: ReturnType<typeof setInterval> | null = null;
  private localModifiedAt = 0;

  constructor(private readonly deps: SyncDeps) {
    super();
    this.now = deps.now ?? (() => Date.now());
    const folder = deps.getFolder();
    this.state = folder ? { status: 'idle', folder } : { status: 'off' };
    deps.library.on('userDataChanged', () => {
      this.localModifiedAt = this.now();
      this.schedule();
    });
  }

  snapshot(): SyncState {
    return { ...this.state };
  }

  /** Démarre la synchro régulière (au lancement de l'appli). */
  start(): void {
    void this.syncNow();
    this.interval ??= setInterval(() => void this.syncNow(), INTERVAL_MS);
  }

  stop(): void {
    if (this.interval) clearInterval(this.interval);
    if (this.debounce) clearTimeout(this.debounce);
    this.interval = null;
    this.debounce = null;
  }

  /** 3 s après une modification locale (plusieurs modifications rapprochées = une seule synchro). */
  private schedule(): void {
    if (!this.deps.getFolder()) return;
    if (this.debounce) clearTimeout(this.debounce);
    this.debounce = setTimeout(() => {
      this.debounce = null;
      void this.syncNow();
    }, DEBOUNCE_MS);
  }

  async setFolder(folder: string | null): Promise<SyncState> {
    await this.deps.setFolder(folder);
    this.set(folder ? { status: 'idle', folder } : { status: 'off' });
    return folder ? this.syncNow() : this.snapshot();
  }

  /** Une synchro à la fois ; une demande pendant une synchro en relance une juste après. */
  syncNow(): Promise<SyncState> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    const p = (async () => {
      let result = await this.run();
      while (this.again) {
        this.again = false;
        result = await this.run();
      }
      return result;
    })().finally(() => {
      this.running = null;
    });
    this.running = p;
    return p;
  }

  private async run(): Promise<SyncState> {
    const folder = this.deps.getFolder();
    if (!folder) {
      this.set({ status: 'off' });
      return this.snapshot();
    }
    if (await this.deps.library.demoMode()) return this.snapshot(); // le mode démo ne se synchronise jamais
    const prev = this.state;
    this.set({ ...prev, status: 'syncing', folder });
    try {
      if (!(await this.deps.folderExists(folder))) throw new SyncError('Dossier de synchro introuvable (déconnecté ou supprimé ?).');
      const file = path.join(folder, SYNC_FILE);
      const raw = await this.deps.readFile(file);
      let remote: SyncFile | null = null;
      if (raw !== null) {
        let json: unknown;
        try {
          json = JSON.parse(raw);
        } catch {
          json = null;
        }
        const parsed = parseSyncFile(json);
        if (parsed === 'future') throw new SyncError("Le fichier de synchro vient d'une version plus récente d'ArcadeX : mets à jour cette appli.");
        if (!parsed) throw new SyncError('Fichier de synchro illisible : il n’a pas été modifié. Vérifie le dossier ou choisis-en un autre.');
        remote = parsed;
      }

      const local = await this.deps.library.syncData();
      const localItems = flattenUserData(local.userData);
      const base = this.parseBase(await this.deps.readBase().catch(() => null), folder);
      if (base && base.localModifiedAt > this.localModifiedAt) this.localModifiedAt = base.localModifiedAt;

      let items = localItems;
      let history = local.history;
      if (remote) {
        const localWins = this.localModifiedAt > Date.parse(remote.updatedAt);
        items = mergeItems(base?.items ?? {}, localItems, remote.items, localWins);
        history = mergeHistory(local.history, remote.history);
      }
      if (!same(items, localItems) || !same(history, local.history)) {
        await this.deps.library.applySyncData(unflattenUserData(items, local.userData), history);
      }
      const shared = stripLocal(history);
      if (!remote || !same(items, remote.items) || !same(shared, remote.history)) {
        const out: SyncFile = { v: 1, updatedAt: new Date(this.now()).toISOString(), device: this.deps.device, items, history: shared };
        await this.deps.writeFile(file, JSON.stringify(out));
      }
      await this.deps.writeBase({ folder, items, localModifiedAt: this.localModifiedAt });
      this.set({ status: 'ok', folder, lastSyncAt: new Date(this.now()).toISOString(), ...(remote ? { otherDevice: remote.device } : {}) });
    } catch (e) {
      const message = e instanceof SyncError ? e.message : 'La synchronisation a échoué. Réessaie.';
      this.set({ status: 'error', folder, error: message, ...(prev.lastSyncAt ? { lastSyncAt: prev.lastSyncAt } : {}) });
    }
    return this.snapshot();
  }

  private parseBase(v: unknown, folder: string): SyncBase | null {
    if (typeof v !== 'object' || v === null) return null;
    const o = v as Partial<SyncBase>;
    // Autre dossier : la base ne vaut plus (première synchro avec ce dossier = union des deux côtés).
    if (o.folder !== folder || typeof o.items !== 'object' || o.items === null) return null;
    return { folder, items: o.items, localModifiedAt: typeof o.localModifiedAt === 'number' ? o.localModifiedAt : 0 };
  }

  private set(next: SyncState): void {
    if (same(next, this.state)) return;
    this.state = next;
    this.emit('changed', this.snapshot());
  }
}

class SyncError extends Error {}

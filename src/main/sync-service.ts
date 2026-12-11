import { EventEmitter } from 'node:events';
import path from 'node:path';
import type { SyncState } from '@shared/types';
import type { PlaytimeHistory, UserData } from './storage';
import { randomUUID } from 'node:crypto';
import { ancestorsAfter, cleanRemoteItems, descendsFrom, flattenUserData, LATE_KINDS, massLoss, mergeHistory, mergeItems, parseSyncFile, parseTimes, remoteItemsFor, remoteTimeOf, same, unflattenUserData, type SyncFile, type SyncItems, type SyncTimes } from './sync-merge';
import { t } from '@shared/i18n';

/**
 * Synchronisation PC ↔ Mac par un dossier cloud (spec 2026-11-29-macos-sync-design §6) : fichier
 * `<dossier>/ArcadeX-sync.json`, fusion à trois branches avec la dernière version synchronisée
 * (`sync-base.json`, local). Au démarrage, toutes les 5 min, 3 s après une modification, au retour
 * de la fenêtre. Fichier illisible ou d'une version future : jamais écrasé.
 */

export const SYNC_FILE = 'ArcadeX-sync.json';
const INTERVAL_MS = 5 * 60_000;
const UNSAVED = () => t('ArcadeX n’arrive pas à enregistrer tes données perso sur cet ordinateur (fichier bloqué par un antivirus ?) : la synchro attend pour ne rien perdre.');
const DEBOUNCE_MS = 3000;

/**
 * Dernière version synchronisée : ses éléments et la révision du fichier qu'ils représentent. `recover` : les données
 * locales étaient abîmées et n'ont pas encore été récupérées depuis le fichier (la prochaine synchro réunit les deux côtés).
 */
interface SyncBase { folder: string; items: SyncItems; localModifiedAt: number; rev?: string; recover?: boolean; times?: SyncTimes }

export interface SyncDeps {
  getFolder(): string | null;
  setFolder(folder: string | null): Promise<void>;
  library: {
    /** `damaged` : données perso locales illisibles (sans copie saine) : jamais propagées comme des suppressions. */
    syncData(): Promise<{ userData: UserData; history: PlaytimeHistory; damaged?: boolean; unsaved?: boolean }>;
    /** Rejette si les données fusionnées n'ont pas pu être enregistrées (la synchro s'arrête alors sans rien avancer). */
    applySyncData(userData: UserData, history: PlaytimeHistory, basedOn?: { userData: UserData; history: PlaytimeHistory }): Promise<boolean>;
    demoMode(): Promise<boolean>;
    on(event: 'userDataChanged', cb: () => void): unknown;
  };
  /** Lecture d'un fichier : null s'il n'existe pas ; erreur si le dossier est inaccessible. */
  readFile(file: string): Promise<string | null>;
  /** Écriture atomique (fichier temporaire puis renommage). */
  writeFile(file: string, text: string): Promise<void>;
  /** État du dossier : présent, absent, ou accès refusé (macOS : autorisation iCloud / Documents). */
  folderStatus(folder: string): Promise<'ok' | 'missing' | 'denied'>;
  readBase(): Promise<unknown>;
  writeBase(v: SyncBase): Promise<void>;
  device: string;
  now?: () => number;
}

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
  /** Heure de modification de chaque élément local (ce qui a changé depuis la synchro précédente est daté). */
  private localTimes: SyncTimes | null = null;
  private lastLocal: SyncItems | null = null;
  /** Données locales abîmées déjà récupérées depuis le fichier pendant cette session. */
  private recovered = false;
  /** Dernier avertissement montré en bulle (pas deux fois le même de suite). */
  private lastNotice: string | null = null;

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
      const fs = await this.deps.folderStatus(folder);
      if (fs === 'denied') throw new SyncError(t("ArcadeX n'a pas accès au dossier de synchro : autorise-le dans Réglages Système › Confidentialité et sécurité (Fichiers et dossiers), ou choisis un autre dossier."));
      if (fs === 'missing') throw new SyncError(t('Dossier de synchro introuvable (déconnecté ou supprimé ?).'));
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
        if (parsed === 'future') throw new SyncError(t("Le fichier de synchro vient d'une version plus récente d'ArcadeX : mets à jour cette appli."));
        if (!parsed) throw new SyncError(t('Fichier de synchro illisible : il n’a pas été modifié. Vérifie le dossier ou choisis-en un autre.'));
        remote = parsed;
      }

      const local = await this.deps.library.syncData();
      // Ce qui est en mémoire n'est pas sur le disque : synchroniser maintenant ferait croire, au prochain lancement,
      // que ces éléments ont été supprimés ici. On attend que l'enregistrement réussisse.
      if (local.unsaved) throw new SyncError(UNSAVED(), true);
      const localItems = flattenUserData(local.userData);
      const base = this.parseBase(await this.deps.readBase().catch(() => null), folder);
      if (base && base.localModifiedAt > this.localModifiedAt) this.localModifiedAt = base.localModifiedAt;
      // Données perso locales perdues (fichier abîmé sans copie saine) : surtout ne pas les propager comme des
      // suppressions. Sans fichier de synchro à relire, on ne touche à rien et on le dit.
      const damaged = (local.damaged === true && !this.recovered) || base?.recover === true;
      if (damaged && !remote) {
        await this.deps.writeBase({ ...(base ?? { items: {}, localModifiedAt: this.localModifiedAt }), folder, recover: true });
        throw new SyncError(t('Tes données perso sur cet ordinateur sont abîmées et aucune copie n’a pu être relue : la synchro est en pause pour ne rien effacer sur l’autre ordinateur.'), true);
      }

      // Heure de chaque modification locale : ce qui a changé depuis le dernier passage prend l'heure de la dernière
      // modification faite ici (synchro 3 s après chaque modification : c'est presque l'heure exacte).
      const now = this.now();
      if (!this.localTimes) {
        this.localTimes = { ...(base?.times ?? {}) };
        this.lastLocal = base?.items ?? null;
      }
      const stamp = Math.min(this.localModifiedAt || now, now);
      const seen = this.lastLocal ?? {};
      for (const k of new Set([...Object.keys(localItems), ...Object.keys(seen)])) if (!same(localItems[k], seen[k])) this.localTimes[k] = stamp;
      this.lastLocal = localItems;
      const localTimes = this.localTimes;
      const localTime = (k: string) => Math.min(localTimes[k] ?? stamp, now);
      const remoteTime = remote ? remoteTimeOf(remote, now) : () => 0;
      // Conflit sur un même élément : la modification la plus récente de cet élément gagne (égalité : celle d'ici).
      const localWins = (k: string) => localTime(k) >= remoteTime(k);

      let items = localItems;
      let history = local.history;
      let warning: string | undefined;
      let baseItems: SyncItems = {};
      let remoteItems: SyncItems = {};
      if (remote) {
        // La base ne vaut que si le fichier est celui qu'on a écrit/lu en dernier, ou en descend (même après plusieurs
        // écritures de l'autre ordinateur pendant que celui-ci était éteint). Sinon (écritures croisées des deux
        // machines avant que le cloud ne les échange) : union, rien n'est perdu.
        const baseValid = !!base?.rev && descendsFrom(remote, base.rev);
        baseItems = baseValid ? base!.items : {};
        // Revérifié comme les données locales : un élément mal formé ne fait ni planter un écran ni rien effacer.
        remoteItems = cleanRemoteItems(remoteItemsFor(remote, baseItems), baseItems);
        if (damaged) {
          // Récupération : tout ce que contient le fichier revient ici, rien n'est effacé nulle part.
          items = mergeItems({}, localItems, remoteItems, localWins);
          warning = t('Tes données perso sur cet ordinateur étaient abîmées : ArcadeX les a récupérées depuis le dossier de synchro, sans rien effacer.');
        } else if (massLoss(baseItems, localItems) || massLoss(baseItems, remoteItems)) {
          // Un côté a perdu presque tout d'un coup : par prudence, aucune suppression n'est propagée.
          items = mergeItems({}, localItems, remoteItems, localWins);
          warning = t('Presque toutes tes données perso avaient disparu d’un côté : par prudence, ArcadeX n’a rien effacé et a gardé ce qui existe sur les deux ordinateurs.');
        } else {
          items = mergeItems(baseItems, localItems, remoteItems, localWins);
        }
        history = mergeHistory(local.history, remote.history);
      }
      if (!same(items, localItems) || !same(history, local.history)) {
        const applied = await this.deps.library.applySyncData(unflattenUserData(items, local.userData), history, local).catch(() => {
          throw new SyncError(UNSAVED(), true);
        });
        if (!applied) {
          // Modifié pendant la synchro : on recommence avec les nouvelles données (rien n'est écrasé).
          this.again = true;
          this.set({ ...prev, status: prev.status === 'syncing' ? 'idle' : prev.status, folder });
          return this.snapshot();
        }
      }
      // Heure de chaque élément gardé : celle du côté d'où vient sa valeur.
      const times: SyncTimes = {};
      for (const k of Object.keys(items)) {
        const localChanged = !same(localItems[k], baseItems[k]);
        const remoteChanged = !!remote && !same(remoteItems[k], baseItems[k]);
        const fromLocal = same(items[k], localItems[k]) && (localChanged || !remoteChanged);
        times[k] = fromLocal ? localTime(k) : remoteTime(k);
      }
      const shared = stripLocal(history);
      let rev = remote?.rev;
      if (!remote || !same(items, remote.items) || !same(shared, remote.history)) {
        rev = randomUUID();
        const out: SyncFile = { v: 1, updatedAt: new Date(this.now()).toISOString(), device: this.deps.device, items, history: shared, rev, parent: remote?.rev ?? null, ancestors: ancestorsAfter(remote), times, kinds: [...LATE_KINDS] };
        await this.deps.writeFile(file, JSON.stringify(out));
      }
      await this.deps.writeBase({ folder, items, localModifiedAt: this.localModifiedAt, ...(rev ? { rev } : {}), times });
      this.localTimes = { ...times };
      this.lastLocal = items;
      if (damaged) this.recovered = true;
      this.set({ status: 'ok', folder, lastSyncAt: new Date(this.now()).toISOString(), ...(remote ? { otherDevice: remote.device } : {}), ...(warning ? { warning } : {}) });
      if (warning) this.notice(warning);
      else this.lastNotice = null;
    } catch (e) {
      const message = e instanceof SyncError ? e.message : t('La synchronisation a échoué. Réessaie.');
      this.set({ status: 'error', folder, error: message, ...(prev.lastSyncAt ? { lastSyncAt: prev.lastSyncAt } : {}) });
      if (e instanceof SyncError && e.alert) this.notice(message);
    }
    return this.snapshot();
  }

  /** Bulle dans la fenêtre (événement `notice`) pour ce qui touche à la sûreté des données ; pas deux fois de suite. */
  private notice(message: string): void {
    if (message === this.lastNotice) return;
    this.lastNotice = message;
    this.emit('notice', message);
  }

  private parseBase(v: unknown, folder: string): SyncBase | null {
    if (typeof v !== 'object' || v === null) return null;
    const o = v as Partial<SyncBase>;
    // Autre dossier : la base ne vaut plus (première synchro avec ce dossier = union des deux côtés).
    if (o.folder !== folder || typeof o.items !== 'object' || o.items === null) return null;
    return {
      folder, items: o.items, localModifiedAt: typeof o.localModifiedAt === 'number' ? o.localModifiedAt : 0,
      ...(typeof o.rev === 'string' ? { rev: o.rev } : {}), ...(o.recover === true ? { recover: true } : {}),
      ...(parseTimes(o.times) ? { times: parseTimes(o.times) } : {}),
    };
  }

  private set(next: SyncState): void {
    if (same(next, this.state)) return;
    this.state = next;
    this.emit('changed', this.snapshot());
  }
}

/** Erreur expliquée à l'utilisateur ; `alert` : aussi montrée en bulle (sûreté des données). */
class SyncError extends Error {
  constructor(message: string, readonly alert = false) {
    super(message);
  }
}

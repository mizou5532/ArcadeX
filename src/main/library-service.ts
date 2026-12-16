import { EventEmitter } from 'node:events';
import { dayKey } from '@shared/activity';
import { DEMO_GAMES, demoDetails, demoDiscountedDlcs, localizeDemoGame } from '@shared/demo';
import { demoFriendLinks } from '@shared/demo-friends';
import { cleanFriendLinks } from '@shared/friend-links';
import { isStorePlatform, storeStatusFromGames } from '@shared/platforms';
import type {
  ArtKind, ArtSearchResult, CustomArt, DiscountedDlc, Dlc, DownloadMonitorState, GameHistory, PlaySession, Price, TimeToBeat, UpdatePhase, UpdateRequestResult, UpdateState,
  Achievement, AchievementSummary, ActivityDay, CollectionStyles, Game, GameDetails, GameMeta, GamePurchase, GameStatus, GameUserNote, LibrarySnapshot, LiveSession, NewsItem, Platform, SmartCollection, SourceError,
  InstallLibrary,
  InstallOptions,
  LinkedFriend,
  StoreStatus,
} from '@shared/types';
import { collectionInfos, renameInList } from '@shared/library';
import { cleanLinks } from '@shared/links';
import { cleanJournal, cleanTodos } from '@shared/journal';
import { applySmartCollections, mergeSmartCollectionInfos, sanitizeSmartRules } from '@shared/smart-collections';
import { isArtKind, isValidCustomArtUrl, type CustomArtFiles } from './custom-art';
import { needsEnrichment, type enrichGame } from './enrich';
import type { loadEpicGames } from './epic/provider';
import { ensureFresh } from './epic/auth';
import { HttpError } from './http';
import type { IgdbClient } from './igdb/client';
import { getAchievements, getAppDetails, getDlcs, getNews, getPrices, steamArt, STORE_CURRENCY } from './steam/api';
import path from 'node:path';
import { borrowTwinArt, findSteamMatch, gamesNeedingArt, searchSteamArt, type StoreSearch } from './epic/art-fallback';
import { hasCefMarker, setCefMarker, SteamCefBridge, type SteamCefBridgeLike } from './steam/cef-bridge';
import { ContentLogTail } from './steam/content-log';
import { readAppProgress, readAutoUpdateBehavior, readInstalledSteamApps, readLibraryFolders, readLocalSteamScreenshots, watchSteamApps } from './steam/local';
import { readGameWorkshopMods } from './steam/workshop';
import { minimizeSteamMainWindow, openEpicQuietly, openSteamOnMac, openSteamQuietly } from './steam/quiet';
import { isSteamTool } from './steam/tools';
import { isEpicLauncherRunning, launchUrl, steamIo, trackedGameFromProcesses, type RunningProcess } from './launcher';
import { SteamUpdateQueue, type AcfProgress, type SteamIo } from './steam/update-queue';
import { restartSteamQuietly, steamLibraryChoices, writeInstallManifest } from './steam/install';
import type { loadSteamGames } from './steam/provider';
import { searchSteamGridDb } from './steamgriddb';
import type { PlaytimeHistory, Secrets, Storage, UserData } from './storage';
import type { StoreLoadResult } from './stores/index';
import { t } from '@shared/i18n';

export interface LibraryDeps {
  storage: Storage;
  loadSteam: typeof loadSteamGames;
  loadEpic: typeof loadEpicGames;
  enrich: typeof enrichGame;
  igdbFactory: (creds: { clientId: string; clientSecret: string }) => IgdbClient;
  steamPath: () => Promise<string | null>;
  isSteamRunning: () => Promise<boolean>;
  /** N° 42 : AppID du jeu Steam actuellement lancé (null sinon). */
  runningSteamAppId?: () => Promise<string | null>;
  /** A2 et connecteurs : programmes en cours (nom, chemin s'il est lisible), pour chronométrer les jeux hors Steam. */
  runningProcesses?: () => Promise<RunningProcess[]>;
  /** Connecteurs (Xbox, Riot Games…, ajout manuel) ; absent : les jeux de ces plateformes restent tels qu'en cache. */
  loadStores?: () => Promise<StoreLoadResult>;
  now?: () => Date;
  /** STEAMMM_DEMO=1: demo mode regardless of the user setting. */
  forceDemo?: boolean;
  // Overridable for tests; default to the real Steam / Epic helpers.
  steamDetails?: (appId: string) => Promise<GameMeta | null>;
  steamAchievements?: (apiKey: string, steamId: string, appId: string) => Promise<Achievement[] | null>;
  steamNews?: (appId: string) => Promise<NewsItem[]>;
  readSteamApps?: typeof readInstalledSteamApps;
  readSteamScreenshots?: typeof readLocalSteamScreenshots;
  /** N° 71 : captures locales d'un jeu Epic. */
  readEpicScreenshots?: (installPath: string | undefined, title: string) => Promise<string[]>;
  libraryFolders?: (steamPath: string) => Promise<string[]>;
  watch?: (steamPath: string, onChange: () => void) => () => void;
  /** N° 35 : dossier des images personnalisées choisies sur le PC (absent : envoi impossible). */
  customArtFiles?: CustomArtFiles;
  /** N° 66 : prix et DLC (boutique Steam) ; remplaçables dans les tests. */
  steamPrices?: (appIds: string[]) => Promise<Map<string, Price | null>>;
  steamDlc?: (appId: string) => Promise<Dlc[]>;
  /** N° 69 : mises à jour Epic par Legendary (absent : par le lanceur Epic). */
  epicUpdater?: {
    readonly available: boolean;
    update(appName: string, onProgress: (p: { phase: UpdatePhase; bytesDone?: number; bytesTotal?: number; bytesPerSecond?: number; percent?: number }) => void): Promise<void>;
    cancel(appName: string): void;
  };
  searchArt?: typeof searchSteamGridDb;
  /** Envoi discret d'une commande à Steam (sans le mettre au premier plan). */
  steamQuiet?: (url: string, steamPath: string, steamRunning: boolean, deps?: undefined, opts?: { mainWindowOnly?: boolean }) => Promise<void>;
  /** « Jouer » un jeu Epic sans mettre le lanceur Epic au premier plan. */
  epicQuiet?: (url: string, epicRunning: boolean) => Promise<void>;
  isEpicRunning?: () => Promise<boolean>;
  /** Nouvelles lignes du journal de téléchargement de Steam (remplaçable dans les tests). */
  steamLog?: (steamPath: string) => Promise<string[]>;
  /** Octets déjà téléchargés pour un jeu (dossier steamapps/downloading). */
  /** Progression notée par Steam dans le manifeste d'un jeu (recalage de l'estimation). */
  steamAppProgress?: (steamPath: string, appId: string) => Promise<AcfProgress | null>;
  /** Octets lus par Steam depuis son lancement (progression de la vérification des fichiers). */
  steamIo?: () => Promise<SteamIo | null>;
  /** Installation dans l'appli (remplaçables dans les tests). */
  libraryChoices?: (steamPath: string) => Promise<InstallLibrary[]>;
  writeInstallManifest?: (libraries: readonly string[], library: string, appId: string, name: string) => Promise<string>;
  restartSteam?: (steamPath: string, extraArgs?: string[]) => Promise<void>;
  minimizeSteam?: () => Promise<void>;
  /** Pont CEF Steam optionnel (contrôle direct, remplaçable dans les tests). */
  steamCef?: SteamCefBridgeLike | null;
  hasCefMarker?: (steamPath: string) => Promise<boolean>;
  setCefMarker?: (steamPath: string, enabled: boolean) => Promise<void>;
  /** Recherche de la boutique Steam (jaquettes Epic de secours). */
  steamStoreSearch?: StoreSearch;
  /** N° 89 : mettre automatiquement les mises à jour en pause pendant le jeu (vrai par défaut). */
  autoPauseUpdates?: () => boolean;
}

const ENRICH_BATCH = 10;

const ERRORS = {
  steamNetwork: (): SourceError => ({ source: 'steam', code: 'network', message: t('Impossible de joindre Steam. Réessaie plus tard.') }),
  steamBadKey: (): SourceError => ({ source: 'steam', code: 'bad-key', message: t('Clé API Steam refusée : vérifie ta clé dans les réglages.') }),
  epicNetwork: (): SourceError => ({ source: 'epic', code: 'network', message: t('Impossible de joindre Epic. Réessaie plus tard.') }),
};

function rejectionError(platform: Platform, e: unknown): SourceError {
  if (platform === 'steam') return e instanceof HttpError && (e.status === 401 || e.status === 403) ? ERRORS.steamBadKey() : ERRORS.steamNetwork();
  return ERRORS.epicNetwork();
}

function notInstalled(g: Game): Game {
  const { installPath: _p, sizeOnDisk: _s, install: _i, ...rest } = g;
  return { ...rest, installed: false, update: null };
}

function mergeArt(prev: Game['art'], fresh: Game['art']): Game['art'] {
  const art = { ...prev };
  for (const [k, v] of Object.entries(fresh) as [keyof Game['art'], string | undefined][]) if (v) art[k] = v;
  return art;
}

/**
 * Fresh provider data wins, but what a refresh cannot know is carried over from the cache:
 * metadata, achievements, extra art and known playtimes. When the source reported an error
 * (`partial`), games missing from the fresh list are kept (as not installed: the local scan worked).
 */
function mergeSource(prev: Game[], fresh: Game[], partial: boolean): Game[] {
  const prevById = new Map(prev.map((g) => [g.id, g]));
  const out = fresh.map((f) => {
    const p = prevById.get(f.id);
    if (!p) return f;
    return {
      ...f,
      playtimeMinutes: f.playtimeMinutes ?? p.playtimeMinutes,
      lastPlayed: f.lastPlayed ?? p.lastPlayed,
      achievements: f.achievements ?? p.achievements,
      meta: f.meta ?? p.meta,
      art: mergeArt(p.art, f.art),
    };
  });
  if (partial) {
    const freshIds = new Set(fresh.map((g) => g.id));
    for (const p of prev) if (!freshIds.has(p.id)) out.push(p.installed ? notInstalled(p) : p);
  }
  return out;
}

/**
 * Connecteurs, plateforme par plateforme : un jeu vu puis disparu reste « non installé » (comme un jeu
 * possédé Steam / Epic), sauf un jeu ajouté à la main que l'utilisateur a retiré. Un connecteur illisible
 * garde ses jeux tels quels ; un connecteur désactivé retire les siens de l'affichage (les données perso
 * restent, et reviennent avec lui).
 */
function mergeStores(prev: Game[], res: StoreLoadResult): Game[] {
  return res.status.flatMap((s) => {
    if (!s.enabled) return [];
    let before = prev.filter((g) => g.platform === s.platform);
    // Compte Xbox déconnecté : ses jeux et ses heures partent (les jeux installés reviennent par la lecture du PC).
    if (s.platform === 'xbox' && res.xboxAccount === false) before = before.filter((g) => !g.xbox);
    if (s.error) return before;
    return mergeSource(before, res.games.filter((g) => g.platform === s.platform), s.platform !== 'manual');
  });
}

/**
 * N° 55 : les anciennes « notes libres » (n° 40) deviennent la première entrée du journal de partie
 * (une seule fois ; le statut et la note sur 5 restent dans `notes`).
 */
export function migrateNotesToJournal(u: UserData, now: Date): UserData {
  const notes = u.notes ?? {};
  const withText = Object.entries(notes).filter(([, n]) => n.note && n.note.trim());
  if (withText.length === 0) return u;
  const journal = { ...(u.journal ?? {}) };
  const nextNotes: Record<string, GameUserNote> = {};
  for (const [id, n] of Object.entries(notes)) {
    const { note, ...rest } = n;
    if (note && note.trim() && !journal[id]?.length) {
      journal[id] = [{ id: 'note-migree', date: now.toISOString(), title: 'Notes', text: note }];
    }
    if (rest.status || rest.rating) nextNotes[id] = rest;
  }
  const { notes: _n, ...base } = u;
  return { ...base, ...(Object.keys(nextNotes).length ? { notes: nextNotes } : {}), journal };
}

function summarize(list: Achievement[]): AchievementSummary {
  const unlocked = list.filter((a) => a.unlocked);
  const at = (a: Achievement) => (a.unlockedAt ? Date.parse(a.unlockedAt) || 0 : 0);
  const recent = [...unlocked].sort((a, b) => at(b) - at(a)).slice(0, 3);
  return { unlocked: unlocked.length, total: list.length, recent };
}

/** Durée d'affichage d'une mise à jour terminée dans le panneau des mises à jour. */
const FINISHED_VISIBLE_MS = 15 * 60_000;
const installKey = (g: Game) => JSON.stringify([g.installed, g.installPath, g.sizeOnDisk, g.update]);

/**
 * Cache-first library: serves the cache immediately, refreshes Steam + Epic in parallel,
 * enriches metadata in the background and owns the stored state (secrets, user data) that
 * SettingsService changes. Emits 'changed' (LibrarySnapshot) whenever the visible library changes.
 */
export class LibraryService extends EventEmitter {
  private readonly now: () => Date;
  private loaded: Promise<void> | null = null;
  private games: Game[] = [];
  private demoGames: Game[] = DEMO_GAMES;
  private refreshedAt: string | null = null;
  private errors: SourceError[] = [];
  private steamRunning = false;
  private userData: UserData = { favorites: [], hidden: [], collections: {}, demo: false, collectionOrder: [], collectionStyles: {} };

  private inflight: Promise<LibrarySnapshot> | null = null;
  private refreshQueued = false;
  private enriching: Promise<void> | null = null;
  private enrichAgain = false;
  /** N° 10 : avancement de l'enrichissement en cours (annoncé dans l'instantané). */
  private enrichProgress: { done: number; total: number } | null = null;
  private readonly tried = new Set<string>(); // enrichment attempted this session
  private readonly achievementsTried = new Set<string>(); // background achievements attempted this session
  private readonly ttbTried = new Set<string>(); // n° 64 : durées pour finir tentées cette session
  private pricesTried = false; // n° 66 : prix chargés cette session
  private dlcDealsCache: { at: number; items: DiscountedDlc[] } | null = null; // n° 85 : DLC en promo (rafraîchi au lancement)
  private readonly rateSamples = new Map<string, { bytes: number; t: number; rate?: number }>();
  /** État en direct des mises à jour Steam suivies dans le journal de Steam (prime sur les manifestes ACF). */
  private readonly steamLive = new Map<string, UpdateState>();
  /** Fin des dernières mises à jour Steam (id du jeu → ms), affichées « Terminée » un moment. */
  private readonly steamFinished = new Map<string, number>();
  private steamQueue: SteamUpdateQueue | null = null;
  private steamCef: SteamCefBridgeLike | null = null;
  private steamLogTail: { path: string; tail: ContentLogTail } | null = null;
  private lastSteamEmit = 0;
  private lastMonitorKey = '';
  private steamQueueTriedAt = Number.NEGATIVE_INFINITY;
  /** Jeux dont l'espace disque demandé a déjà été cherché dans la boutique (une fois par session). */
  private readonly diskTried = new Set<string>();
  /** Installations par la fenêtre de Steam : réduire Steam quand le téléchargement commence. Jeux installés par la boîte de Steam → heure limite (au-delà, plus aucune réduction de la fenêtre Steam). */
  private readonly minimizeOnStart = new Map<string, number>();
  private readonly artSearched = new Set<string>();
  private writes: Promise<unknown> = Promise.resolve();
  /** Travail lancé sans être attendu (jaquettes, relecture des manifestes) : il peut encore écrire, idle() l'attend. */
  private readonly background = new Set<Promise<void>>();

  private watching = false;
  private watchKey: string | null = null;
  private unwatch: (() => void) | null = null;

  constructor(private readonly deps: LibraryDeps) {
    super();
    this.now = deps.now ?? (() => new Date());
  }

  // ---- state -------------------------------------------------------------------------------

  private get isDemo(): boolean {
    return this.deps.forceDemo === true || this.userData.demo;
  }

  private history: PlaytimeHistory = { lastSeen: {}, epicLastPlayed: {}, days: {} };
  /** État des connecteurs à la dernière lecture (vide tant qu'ils n'ont pas été lus). */
  private stores: StoreStatus[] = [];
  /** N° 35 : images personnalisées du mode démo (en mémoire seulement). */
  private demoArt: Record<string, CustomArt> = {};
  /** Amis multi-plateformes en mode démo : en mémoire seulement. */
  private demoLinks: LinkedFriend[] = demoFriendLinks();
  /** Images introuvables déjà signalées pendant cette session. */
  private readonly missingArtTried = new Set<string>();
  private artQueue: Promise<void> = Promise.resolve();
  private activeSession: LiveSession | null = null;

  private init(): Promise<void> {
    this.loaded ??= (async () => {
      const { storage } = this.deps;
      const [cache, userData, history] = await Promise.all([
        storage.readCache(),
        storage.readUserData(),
        storage.readHistory(),
      ]);
      // Données perso illisibles sans copie saine : rendues vides, mais signalées à la synchro (jamais propagées).
      this.userDataDamaged = storage.userDataHealth === 'damaged';
      this.userData = migrateNotesToJournal(userData, this.now());
      if (this.userData !== userData) await this.saveUserData().catch(() => undefined);
      this.history = history;
      if (cache) {
        this.games = this.withUserData(cache.games);
        this.refreshedAt = cache.refreshedAt;
      }
    })();
    return this.loaded;
  }

  private withUserData(games: Game[]): Game[] {
    const favorites = new Set(this.userData.favorites);
    const hidden = new Set(this.userData.hidden);
    const notes = this.userData.notes ?? {};
    const epicLast = this.history.epicLastPlayed; // dernière session de tous les jeux hors Steam
    const firstSeen = this.history.firstSeen ?? {};
    const nowMs = this.now().getTime();
    const SEVEN_DAYS_MS = 7 * 86_400_000;
    return games.map((g) => {
      const { hidden: _h, status: _st, userRating: _r, userNote: _n, isNew: _new, addedAt: _a, links: _l, journal: _j, todos: _t, paidPrice: _pp, purchasedAt: _pa, ...rest } = g;
      const out: Game = { ...rest, favorite: favorites.has(g.id), collections: this.userData.collections[g.id] ?? [] };
      if (g.platform !== 'steam' && !out.lastPlayed && epicLast[g.id]) out.lastPlayed = epicLast[g.id];
      if (hidden.has(g.id)) out.hidden = true;
      const n = notes[g.id];
      if (n?.status) out.status = n.status;
      if (n?.rating) out.userRating = n.rating;
      if (n?.note) out.userNote = n.note;
      const purchase = this.userData.purchases?.[g.id];
      if (purchase?.paidPrice !== undefined) out.paidPrice = purchase.paidPrice;
      if (purchase?.purchasedAt) out.purchasedAt = purchase.purchasedAt;
      const seenIso = firstSeen[g.id];
      if (seenIso) out.addedAt = seenIso;
      const links = this.userData.links?.[g.id];
      if (links?.length) out.links = links;
      const journal = this.userData.journal?.[g.id];
      if (journal?.length) out.journal = journal;
      const todos = this.userData.todos?.[g.id];
      if (todos?.length) out.todos = todos;
      if (seenIso) {
        const seenMs = Date.parse(seenIso);
        if (!Number.isNaN(seenMs) && nowMs - seenMs < SEVEN_DAYS_MS) out.isNew = true;
      }
      return out;
    });
  }

  /**
   * N° 35 : applique les images personnalisées au moment de l'envoi au rendu seulement : `this.games`
   * (et le cache) gardent les images d'origine, que l'actualisation et l'enrichissement complètent.
   */
  private present(game: Game): Game {
    const g = this.isDemo ? game : this.withTrackedPlaytime([game])[0];
    const auto = this.isDemo ? undefined : this.userData.autoArt?.[g.id];
    const custom = (this.isDemo ? this.demoArt : this.userData.customArt ?? {})[g.id];
    if (!custom && !auto) return g;
    const kinds = custom ? (Object.keys(custom) as ArtKind[]).filter((k) => custom[k]) : [];
    const out: Game = { ...g, art: { ...g.art, ...auto, ...custom } };
    if (kinds.length > 0) out.customArt = kinds;
    return out;
  }

  /** Même tableau s'il n'y a aucune image personnalisée ni de remplacement. */
  private presentAll(games: Game[]): Game[] {
    const custom = this.isDemo ? this.demoArt : this.userData.customArt ?? {};
    const auto = this.isDemo ? {} : this.userData.autoArt ?? {};
    return Object.keys(custom).length === 0 && Object.keys(auto).length === 0 ? games : games.map((g) => this.present(g));
  }

  private activityList(): ActivityDay[] {
    return Object.entries(this.history.days)
      .map(([date, d]) => ({ date, minutes: d.minutes, games: d.games }))
      .sort((a, b) => a.date.localeCompare(b.date));
  }

  private downloadsState(): DownloadMonitorState | undefined {
    const base = this.steamQueue?.getMonitorState();
    const epicActive = this.games.find((g) => g.platform === 'epic' && g.update?.status === 'downloading');
    if (!base && !epicActive) return undefined;
    const state: DownloadMonitorState = base ?? {
      mode: 'fallback',
      cefMarkerPresent: false,
      allPaused: (this.pausedEpicUpdates.size > 0 || this.autoPausedEpicUpdates.size > 0) && this.activeEpicUpdates.size === 0,
      throttlingSuspended: false,
      networkBytesPerSecond: 0,
      peakNetworkBytesPerSecond: 0,
      diskBytesPerSecond: 0,
      sessionDownloadedBytes: 0,
      history: [],
    };
    if (!state.activeGameId && epicActive?.update) {
      const rate = epicActive.update.bytesPerSecond ?? 0;
      return {
        ...state,
        activeGameId: epicActive.id,
        networkBytesPerSecond: rate,
        peakNetworkBytesPerSecond: Math.max(state.peakNetworkBytesPerSecond, epicActive.update.peakBytesPerSecond ?? rate),
      };
    }
    return state;
  }

  private view(): LibrarySnapshot {
    const smart = this.userData.smartCollections ?? [];
    if (this.isDemo) {
      const local = this.demoGames.map(localizeDemoGame);
      const games = smart.length > 0 ? applySmartCollections(local, smart) : local;
      return {
        games: this.presentAll(games), refreshedAt: null, refreshing: false, errors: [], steamRunning: this.steamRunning, demo: true,
        collections: this.collectionList(games),
        ...(smart.length > 0 ? { smartCollections: smart } : {}),
      };
    }
    const activity = this.activityList();
    const sessions = this.sessionList();
    const tracked = this.withTrackedPlaytime(this.games);
    const games = smart.length > 0 ? applySmartCollections(tracked, smart) : tracked;
    const downloads = this.downloadsState();
    return {
      games: this.presentAll(games), refreshedAt: this.refreshedAt, refreshing: this.inflight !== null,
      errors: this.errors, steamRunning: this.steamRunning, demo: false, enrichment: this.enrichProgress,
      collections: this.collectionList(games),
      ...(smart.length > 0 ? { smartCollections: smart } : {}),
      ...(activity.length > 0 ? { activity } : {}),
      ...(this.activeSession ? { activeSession: this.activeSession } : {}),
      ...(sessions.length > 0 ? { sessions } : {}),
      ...(downloads ? { downloads } : {}),
    };
  }

  /** N° 58 : toutes les sessions enregistrées, les plus récentes (2 000 au plus). */
  private sessionList(): (PlaySession & { gameId: string })[] {
    const all: (PlaySession & { gameId: string })[] = [];
    for (const [gameId, list] of Object.entries(this.history.sessions ?? {})) for (const x of list) all.push({ ...x, gameId });
    all.sort((a, b) => a.start.localeCompare(b.start));
    return all.slice(-2000);
  }

  /** N° 42 : détecte le jeu Steam (ou, A2 et connecteurs, un jeu hors Steam) en cours d'exécution et chronomètre la session. */
  async pollRunningGame(): Promise<void> {
    if (!this.deps.runningSteamAppId) return;
    await this.init();
    if (this.isDemo) return;
    const appId = await this.deps.runningSteamAppId().catch(() => null);
    const nextId = appId ? `steam:${appId}` : await this.runningTrackedGame();
    const known = nextId && this.games.some((g) => g.id === nextId) ? nextId : null;
    if (known && this.activeSession?.gameId === known) return;
    const wasPlaying = this.activeSession !== null;
    if (this.activeSession) await this.endSession(this.activeSession);
    this.activeSession = known ? { gameId: known, startedAt: this.now().toISOString() } : null;
    if (this.activeSession && !wasPlaying && this.deps.autoPauseUpdates?.() !== false) {
      this.pauseUpdatesForGame();
    } else if (!this.activeSession && wasPlaying) {
      this.resumeUpdatesAfterGame();
    }
    this.emitChanged();
  }

  /**
   * A2 et connecteurs : jeu installé hors Steam dont un programme tourne, par son dossier ou le nom de son
   * programme (liste des programmes lue au plus toutes les 20 s).
   */
  private lastProcessScan = 0;
  private lastTrackedRunning: string | null = null;
  private async runningTrackedGame(): Promise<string | null> {
    if (!this.deps.runningProcesses) return null;
    const tracked = this.games.filter((g) => g.platform !== 'steam' && g.installed && (g.installPath || g.launch?.processNames?.length));
    if (tracked.length === 0) return null;
    const t = this.now().getTime();
    if (t - this.lastProcessScan < 20_000) return this.lastTrackedRunning;
    this.lastProcessScan = t;
    const processes = await this.deps.runningProcesses().catch((): RunningProcess[] => []);
    this.lastTrackedRunning = trackedGameFromProcesses(processes, tracked);
    return this.lastTrackedRunning;
  }

  /**
   * A2 et connecteurs : Epic ne donne le temps de jeu que pour quelques jeux, les autres plateformes jamais.
   * On affiche alors le temps chronométré par ArcadeX (sessions en direct) et la fin de la dernière session.
   */
  private withTrackedPlaytime(games: Game[]): Game[] {
    const perGame = this.history.perGame ?? {};
    const sessions = this.history.sessions ?? {};
    return games.map((g) => {
      if (g.platform === 'steam') return g;
      if (g.playtimeMinutes !== null) {
        // Heures Xbox : elles priment, mais la dernière partie chronométrée peut être plus récente.
        const last = g.xbox ? sessions[g.id]?.at(-1) : undefined;
        if (!last) return g;
        const end = new Date(Date.parse(last.start) + last.minutes * 60_000).toISOString();
        return !g.lastPlayed || Date.parse(end) > Date.parse(g.lastPlayed) ? { ...g, lastPlayed: end } : g;
      }
      const days = perGame[g.id];
      const minutes = days ? Object.values(days).reduce((a, b) => a + b, 0) : 0;
      if (minutes <= 0) return g;
      const last = sessions[g.id]?.at(-1);
      const lastEnd = last ? new Date(Date.parse(last.start) + last.minutes * 60_000).toISOString() : null;
      return { ...g, playtimeMinutes: minutes, lastPlayed: g.lastPlayed ?? lastEnd };
    });
  }

  /** N° 42 et 54 : fin d'une session en direct : journée, jeu et liste des sessions. */
  private async endSession(ended: LiveSession): Promise<void> {
    this.activeSession = null;
    const now = this.now();
    const elapsedMin = Math.max(1, Math.round((now.getTime() - Date.parse(ended.startedAt)) / 60_000));
    const today = dayKey(now);
    if (!today || !Number.isFinite(elapsedMin)) return;
    this.addPlaytime(ended.gameId, today, elapsedMin);
    this.addSession(ended.gameId, { start: ended.startedAt, minutes: elapsedMin, live: true });
    // Ces minutes reviendront dans le temps de jeu de la plateforme : elles ne seront pas recomptées.
    // Total déjà connu : on l'avance directement ; synchronisé, il évite aussi qu'un autre ordinateur
    // recompte ces minutes quand il verra le nouveau total.
    if (this.history.lastSeen[ended.gameId] !== undefined) {
      this.history.lastSeen = { ...this.history.lastSeen, [ended.gameId]: this.history.lastSeen[ended.gameId] + elapsedMin };
    } else {
      const counted = (this.history.liveCounted ??= {});
      counted[ended.gameId] = (counted[ended.gameId] ?? 0) + elapsedMin;
    }
    this.history = { ...this.history };
    await this.queue(() => this.deps.storage.writeHistory(this.history)).catch(() => undefined);
  }

  /** N° 54 : historique d'un jeu pour sa fiche (null s'il n'y a encore rien). */
  private gameHistory(id: string): GameHistory | null {
    const perDay = this.history.perGame?.[id] ?? {};
    const sessions = this.history.sessions?.[id] ?? [];
    const days = Object.entries(perDay).map(([date, minutes]) => ({ date, minutes })).sort((a, b) => a.date.localeCompare(b.date));
    if (days.length === 0 && sessions.length === 0) return null;
    return { days, sessions: [...sessions] };
  }

  /** N° 41 et 54 : ajoute des minutes de jeu à une journée (total et par jeu). */
  private addPlaytime(gameId: string, day: string, minutes: number): void {
    const entry = this.history.days[day] ?? { minutes: 0, games: [] };
    entry.minutes += minutes;
    if (!entry.games.includes(gameId)) entry.games.push(gameId);
    this.history.days[day] = entry;
    const perGame = (this.history.perGame ??= {});
    const g = (perGame[gameId] ??= {});
    g[day] = (g[day] ?? 0) + minutes;
  }

  private addSession(gameId: string, session: PlaySession): void {
    const all = (this.history.sessions ??= {});
    const list = (all[gameId] ??= []);
    list.push(session);
    if (list.length > 200) list.splice(0, list.length - 200);
  }

  private collectionList(games: Game[]) {
    const base = collectionInfos(games, this.userData.collectionOrder, this.userData.collectionStyles);
    return mergeSmartCollectionInfos(base, this.userData.smartCollections ?? [], this.userData.collectionStyles);
  }

  private emitChanged(): void {
    this.emit('changed', this.view());
  }

  /** Serialises every storage write (and secrets read-modify-write). */
  private queue<T>(fn: () => Promise<T>): Promise<T> {
    const p = this.writes.then(fn);
    this.writes = p.catch(() => undefined);
    return p;
  }

  private persistCache(): Promise<void> {
    return this.queue(() => this.deps.storage.writeCache({ games: this.games, refreshedAt: this.refreshedAt })).catch(() => undefined);
  }

  private persistUserData(synced = true): Promise<void> {
    // Synchronisation PC ↔ Mac : une modification locale de données partagées déclenche une synchro
    // (pas le mode démo ni les images trouvées automatiquement, qui restent propres à chaque machine).
    if (synced) this.emit('userDataChanged');
    return this.saveUserData();
  }

  /**
   * Enregistre les données perso. Un échec n'est jamais avalé : il est noté (la synchro se met en pause tant que le
   * disque n'a pas ce qu'on a en mémoire, sinon elle propagerait comme supprimé ce qui n'a pas été enregistré).
   */
  private saveUserData(): Promise<void> {
    return this.queue(() => this.deps.storage.writeUserData(this.userData)).then(
      () => {
        this.userDataUnsaved = false;
      },
      (e: unknown) => {
        this.userDataUnsaved = true;
        console.warn('[library] données perso non enregistrées', e);
        throw e;
      },
    );
  }

  /** Vrai si user-data.json était illisible au lancement, sans copie saine : les données perso ne sont pas fiables. */
  private userDataDamaged = false;
  /** Vrai si le dernier enregistrement des données perso a échoué (fichier bloqué, disque plein…). */
  private userDataUnsaved = false;

  /**
   * Synchronisation : données perso et historique actuels. `damaged` : données locales perdues, à ne pas propager ;
   * `unsaved` : la mémoire n'a pas pu être enregistrée sur le disque (nouvel essai fait ici d'abord).
   */
  async syncData(): Promise<{ userData: UserData; history: PlaytimeHistory; damaged?: boolean; unsaved?: boolean }> {
    await this.init();
    if (this.userDataUnsaved) await this.saveUserData().catch(() => undefined);
    return {
      userData: this.userData, history: this.history,
      ...(this.userDataDamaged ? { damaged: true } : {}), ...(this.userDataUnsaved ? { unsaved: true } : {}),
    };
  }

  /**
   * Synchronisation : applique les données fusionnées (le mode démo local est conservé). Refuse (false)
   * si les données locales ont changé depuis `basedOn` (modification pendant la synchro) : on refusionnera.
   */
  async applySyncData(userData: UserData, history: PlaytimeHistory, basedOn?: { userData: UserData; history: PlaytimeHistory }): Promise<boolean> {
    await this.init();
    if (basedOn && (basedOn.userData !== this.userData || basedOn.history !== this.history)) return false;
    const before = { userData: this.userData, history: this.history, unsaved: this.userDataUnsaved };
    this.userData = { ...userData, demo: this.userData.demo };
    this.history = history;
    const applied = this.userData;
    try {
      await this.saveUserData();
      await this.queue(() => this.deps.storage.writeHistory(this.history));
    } catch (e) {
      // Rien n'a pu être enregistré : la mémoire reprend ce qu'a le disque, et l'erreur remonte à la synchro
      // (qui n'avance alors pas sa version de référence : rien ne sera perdu au prochain lancement).
      if (this.userData === applied) {
        this.userData = before.userData;
        this.history = before.history;
        this.userDataUnsaved = before.unsaved;
      }
      throw e;
    }
    this.games = this.withUserData(this.games);
    this.emitChanged();
    return true;
  }

  /** Read-modify-write of the secrets, serialised with every other storage write. */
  updateSecrets(fn: (s: Secrets) => Secrets): Promise<void> {
    const { storage } = this.deps;
    return this.queue(async () => storage.writeSecrets(fn(await storage.readSecrets())));
  }

  private async steamPath(): Promise<string | null> {
    return this.deps.steamPath().catch(() => null);
  }

  /** Waits until no refresh or enrichment is running (tests, shutdown). */
  async idle(): Promise<void> {
    for (;;) {
      const p = this.inflight ?? this.enriching ?? this.background.values().next().value;
      if (!p) break;
      await p.catch(() => undefined);
    }
    await this.writes;
  }

  private inBackground(work: Promise<unknown>): void {
    const p: Promise<void> = work.then(
      () => undefined,
      () => undefined,
    ).finally(() => this.background.delete(p));
    this.background.add(p);
  }

  // ---- library -----------------------------------------------------------------------------

  /** Connecteurs : état de chaque plateforme à la dernière lecture (vide avant la première) ; démo : d'après ses jeux. */
  storeStatus(): StoreStatus[] {
    if (this.isDemo) return storeStatusFromGames(this.demoGames);
    return this.stores.map((s) => ({ ...s }));
  }

  async snapshot(): Promise<LibrarySnapshot> {
    await this.init();
    return this.view();
  }

  /** Mode démo actif (léger : ne reconstruit pas l'instantané ; utilisé par les amis toutes les 30 s). */
  async demoMode(): Promise<boolean> {
    await this.init();
    return this.isDemo;
  }

  async game(id: string): Promise<Game> {
    await this.init();
    const g = (this.isDemo ? this.demoGames : this.games).find((x) => x.id === id);
    if (!g) throw new Error(t('Jeu introuvable : {id}', { id }));
    return this.present(g);
  }

  private rawGame(id: string): Game | undefined {
    return (this.isDemo ? this.demoGames : this.games).find((x) => x.id === id);
  }

  async refresh(): Promise<LibrarySnapshot> {
    await this.init();
    if (this.isDemo) return this.view();
    if (!this.inflight) {
      this.inflight = (async () => {
        try {
          await this.load();
        } catch {
          // Unexpected failure (providers report their own errors): keep the current library.
        } finally {
          this.inflight = null;
        }
        this.emitChanged();
        await this.syncWatch();
        this.startEnrichment();
        this.inBackground(this.fillMissingArt());
        if (this.refreshQueued) {
          this.refreshQueued = false;
          void this.refresh();
        }
        return this.view();
      })();
      this.emitChanged();
    }
    return this.inflight;
  }

  /**
   * N° 10 : actualise seulement si la dernière actualisation date de plus de `maxAgeMs`
   * (fenêtre qui reprend le focus après une session de jeu).
   */
  async refreshIfStale(maxAgeMs: number): Promise<void> {
    await this.init();
    if (this.isDemo || this.inflight) return;
    const last = this.refreshedAt ? Date.parse(this.refreshedAt) : NaN;
    if (Number.isNaN(last) || this.now().getTime() - last > maxAgeMs) await this.refresh();
  }

  /** Jaquettes absentes des jeux hors Steam : images Steam du même jeu (recherche boutique, une fois par jeu). */
  async fillMissingArt(): Promise<void> {
    if (this.isDemo) return;
    let changed = false;
    for (const g of gamesNeedingArt(this.games)) {
      if (this.artSearched.has(g.id)) continue;
      this.artSearched.add(g.id);
      const art = await searchSteamArt(g.title, this.deps.steamStoreSearch).catch(() => null);
      if (!art) continue;
      this.patch(g.id, (x) => ({ ...x, art: { ...art, ...x.art } }));
      changed = true;
    }
    if (changed) {
      await this.persistCache();
      this.emitChanged();
    }
  }

  /**
   * Actualise avec les réglages actuels et attend la fin (connecteur activé ou coupé, jeu ajouté à la
   * main) : une actualisation commencée avant le changement est d'abord attendue, jamais réutilisée.
   */
  async refreshAfterSettingsChange(): Promise<LibrarySnapshot> {
    await this.init();
    while (this.inflight) await this.inflight.catch(() => undefined);
    return this.refresh();
  }

  /** Refresh after a settings change: never reuse a refresh started with the old settings. */
  refreshSoon(): void {
    if (this.inflight) this.refreshQueued = true;
    else void this.refresh();
  }

  private async load(): Promise<void> {
    const { loadSteam, loadEpic, loadStores, isSteamRunning, storage } = this.deps;
    const [secrets, steamPath] = await Promise.all([storage.readSecrets(), this.steamPath()]);
    const steamCfg = secrets.steam ? { apiKey: secrets.steam.apiKey, steamId: secrets.steam.steamId } : null;
    const usedEpic = secrets.epic ?? null;
    const [steamRes, epicRes, running, storesRes] = await Promise.allSettled([
      loadSteam(steamCfg, steamPath),
      loadEpic(usedEpic),
      isSteamRunning(),
      loadStores ? loadStores() : Promise.resolve(null),
    ]);

    const errors: SourceError[] = [];
    const prevSteam = this.games.filter((g) => g.platform === 'steam');
    const prevEpic = this.games.filter((g) => g.platform === 'epic');
    const prevStores = this.games.filter((g) => isStorePlatform(g.platform));

    let steamGames = prevSteam;
    if (steamRes.status === 'rejected') errors.push(rejectionError('steam', steamRes.reason));
    else {
      errors.push(...steamRes.value.errors);
      steamGames = mergeSource(prevSteam, steamRes.value.games, steamRes.value.errors.length > 0);
    }

    let epicGames = prevEpic;
    let storeEpicSession: (() => Promise<void>) | null = null;
    if (epicRes.status === 'rejected') errors.push(rejectionError('epic', epicRes.reason));
    else {
      const { games, session } = epicRes.value;
      // Epic login is optional: "not connected" is only an error once the user had connected.
      const expectLogin = usedEpic !== null || secrets.epicExpired === true;
      const epicErrors = expectLogin ? epicRes.value.errors : epicRes.value.errors.filter((e) => e.code !== 'auth');
      errors.push(...epicErrors);
      epicGames = mergeSource(prevEpic, games, epicErrors.length > 0);
      if (usedEpic) storeEpicSession = () => this.persistEpicSession(usedEpic, session);
    }

    // Connecteurs : chacun signale lui-même ses erreurs ; un échec imprévu garde les jeux déjà connus.
    let storeGames = prevStores;
    if (storesRes.status === 'rejected') console.warn('[connecteurs] lecture impossible :', storesRes.reason);
    else if (storesRes.value) {
      errors.push(...storesRes.value.errors);
      storeGames = mergeStores(prevStores, storesRes.value);
      this.stores = storesRes.value.status;
    }

    // Assign before any await: background enrichment may patch this.games meanwhile.
    const rawGames = borrowTwinArt([...steamGames.filter((g) => !isSteamTool(g.platformId, g.title)), ...epicGames, ...storeGames]);
    const historyChanged = this.recordHistory(rawGames);
    this.games = this.withUserData(rawGames);
    this.errors = errors;
    this.refreshedAt = this.now().toISOString();
    if (running.status === 'fulfilled') this.steamRunning = running.value;
    if (storeEpicSession) await storeEpicSession();
    if (historyChanged) await this.queue(() => this.deps.storage.writeHistory(this.history)).catch(() => undefined);
    await this.persistCache();
  }

  /** N° 41 & 47 : enregistre les deltas quotidiens, la dernière session Epic et la première détection. */
  private recordHistory(games: Game[]): boolean {
    const now = this.now();
    const today = dayKey(now);
    const isoNow = now.toISOString();
    let changed = false;
    if (!this.history.firstSeen && games.length > 0) {
      // Première initialisation : tous les jeux déjà présents sont marqués comme anciens (J-30).
      const baseline = new Date(now.getTime() - 30 * 86_400_000).toISOString();
      this.history.firstSeen = {};
      for (const g of games) this.history.firstSeen[g.id] = baseline;
      changed = true;
    } else if (this.history.firstSeen) {
      for (const g of games) {
        if (!this.history.firstSeen[g.id]) {
          this.history.firstSeen[g.id] = isoNow;
          changed = true;
        }
      }
    }
    for (const g of games) {
      if (g.playtimeMinutes === null) continue;
      const prev = this.history.lastSeen[g.id];
      if (prev === undefined) {
        this.history.lastSeen[g.id] = g.playtimeMinutes;
        changed = true;
      } else if (g.playtimeMinutes > prev) {
        const delta = g.playtimeMinutes - prev;
        this.history.lastSeen[g.id] = g.playtimeMinutes;
        // N° 54 : les minutes déjà chronométrées en direct ne sont pas recomptées.
        const live = this.history.liveCounted?.[g.id] ?? 0;
        const fresh = Math.max(0, delta - live);
        if (live > 0) {
          const left = live - Math.min(live, delta);
          if (left > 0) this.history.liveCounted![g.id] = left;
          else delete this.history.liveCounted![g.id];
        }
        if (today && fresh > 0) {
          this.addPlaytime(g.id, today, fresh);
          // Session déduite (jeu fermé avant que Steammm ne la voie, ou jeu Epic).
          this.addSession(g.id, { start: isoNow, minutes: fresh });
        }
        if (g.platform === 'epic') this.history.epicLastPlayed[g.id] = isoNow;
        changed = true;
      }
    }
    return changed;
  }

  /** N° 41 : appelé au lancement d'un jeu (donne une date de dernière session aux jeux hors Steam). */
  async markLaunched(id: string): Promise<void> {
    await this.init();
    if (this.isDemo) return;
    const g = this.games.find((x) => x.id === id);
    if (!g) return;
    const now = this.now();
    const today = dayKey(now);
    if (g.platform !== 'steam') this.history.epicLastPlayed[id] = now.toISOString();
    if (today) {
      const entry = this.history.days[today] ?? { minutes: 0, games: [] };
      if (!entry.games.includes(id)) entry.games.push(id);
      this.history.days[today] = entry;
    }
    await this.queue(() => this.deps.storage.writeHistory(this.history)).catch(() => undefined);
    if (g.platform !== 'steam') {
      this.games = this.withUserData(this.games);
      await this.persistCache();
      this.emitChanged();
    }
  }

  /** Stores a refreshed session or forgets a refused one, unless the user re-logged meanwhile. */
  private persistEpicSession(used: NonNullable<Secrets['epic']>, next: Secrets['epic'] | null): Promise<void> {
    if (next && next.accessToken === used.accessToken && next.refreshToken === used.refreshToken) return Promise.resolve();
    return this.updateSecrets((s) => {
      if (s.epic?.refreshToken !== used.refreshToken) return s;
      if (next) return { ...s, epic: next };
      const { epic: _e, ...rest } = s;
      return { ...rest, epicExpired: true };
    }).catch(() => undefined);
  }

  // ---- enrichment --------------------------------------------------------------------------

  /** New metadata sources (IGDB credentials): games already tried get another chance. */
  retryEnrichment(): void {
    this.tried.clear();
    this.startEnrichment();
  }

  private startEnrichment(): void {
    if (this.isDemo) return;
    if (this.enriching) {
      this.enrichAgain = true;
      return;
    }
    this.enriching = this.enrichAll().then(() => this.loadRecentAchievements()).then(() => this.loadTimeToBeat()).then(() => this.loadPrices()).finally(() => {
      this.enriching = null;
      if (this.enrichAgain) {
        this.enrichAgain = false;
        this.startEnrichment();
      }
    });
  }

  private async enrichAll(): Promise<void> {
    const secrets = await this.deps.storage.readSecrets().catch((): Secrets => ({}));
    const igdb = secrets.igdb ? this.deps.igdbFactory(secrets.igdb) : null;
    const steamDetails = this.deps.steamDetails ?? getAppDetails;
    const now = this.now();
    let pending = 0;
    const total = this.games.filter((g) => !this.tried.has(g.id) && needsEnrichment(g, now)).length;
    this.enrichProgress = total > 0 ? { done: 0, total } : null;
    const flush = async () => {
      pending = 0;
      await this.persistCache();
      this.emitChanged();
    };
    for (;;) {
      if (this.isDemo) {
        this.enrichProgress = null;
        return;
      }
      const next = this.games.find((g) => !this.tried.has(g.id) && needsEnrichment(g, now));
      if (!next) break;
      this.tried.add(next.id);
      if (this.enrichProgress) {
        const done = Math.min(this.enrichProgress.done + 1, this.enrichProgress.total);
        this.enrichProgress = { done, total: Math.max(this.enrichProgress.total, done) };
      }
      let enriched: Game;
      try {
        enriched = await this.deps.enrich(next, { steamDetails, igdb, steamSearch: (title) => findSteamMatch(title, this.deps.steamStoreSearch) }, now);
      } catch {
        continue;
      }
      if (enriched === next) continue;
      // Only take what enrichment produces: the game may have changed meanwhile (update state…).
      // La durée pour finir (n° 64) est chargée à part : la garder quand les métadonnées sont rafraîchies.
      if (this.patch(next.id, (g) => ({
        ...g,
        meta: enriched.meta && g.meta?.timeToBeat !== undefined ? { ...enriched.meta, timeToBeat: g.meta.timeToBeat } : enriched.meta,
        art: enriched.art,
      }))) pending++;
      if (pending >= ENRICH_BATCH) await flush();
    }
    const announced = this.enrichProgress !== null;
    this.enrichProgress = null;
    if (pending > 0) await flush();
    else if (announced) this.emitChanged();
  }

  /**
   * N° 22 : charge les succès de toute la bibliothèque Steam en arrière-plan, les jeux joués
   * récemment en priorité, un par un (une fois par session, échecs ignorés), en enregistrant
   * par lots de 10 pour alimenter les stats et le tri par succès sans bloquer l'interface.
   */
  private async loadRecentAchievements(): Promise<void> {
    if (this.isDemo) return;
    const { steam } = await this.deps.storage.readSecrets().catch((): Secrets => ({}));
    if (!steam) return;
    const playedAt = (g: Game) => (g.lastPlayed ? Date.parse(g.lastPlayed) || 0 : 0);
    const queue = this.games
      .filter((g) => g.platform === 'steam' && g.achievements === null && !this.achievementsTried.has(g.id))
      .sort((a, b) => playedAt(b) - playedAt(a) || (b.playtimeMinutes ?? 0) - (a.playtimeMinutes ?? 0));
    const load = this.deps.steamAchievements ?? getAchievements;
    let pending = 0;
    const flush = async () => {
      pending = 0;
      await this.persistCache();
      this.emitChanged();
    };
    for (const g of queue) {
      if (this.isDemo) break; // keep what was already loaded
      this.achievementsTried.add(g.id);
      const list = await load(steam.apiKey, steam.steamId, g.platformId).catch(() => null);
      if (!list) continue;
      const summary = summarize(list);
      if (this.patch(g.id, (x) => ({ ...x, achievements: summary }))) pending++;
      if (pending >= ENRICH_BATCH) await flush();
    }
    if (pending > 0) await flush();
  }

  /**
   * N° 64 : durées pour finir (IGDB, identifiants Twitch requis) en arrière-plan, une fois par jeu
   * et par session : jeux non terminés joués récemment d'abord. Introuvable = null (pas de nouvel essai).
   */
  private async loadTimeToBeat(): Promise<void> {
    if (this.isDemo) return;
    const { igdb } = await this.deps.storage.readSecrets().catch((): Secrets => ({}));
    if (!igdb) return;
    const client = this.deps.igdbFactory(igdb);
    if (typeof client.timeToBeat !== 'function') return;
    const playedAt = (g: Game) => (g.lastPlayed ? Date.parse(g.lastPlayed) || 0 : 0);
    const done = (g: Game) => g.status === 'completed' || g.status === '100%';
    const queue = this.games
      .filter((g) => g.meta && g.meta.timeToBeat === undefined && !this.ttbTried.has(g.id))
      .sort((a, b) => Number(done(a)) - Number(done(b)) || playedAt(b) - playedAt(a) || (b.playtimeMinutes ?? 0) - (a.playtimeMinutes ?? 0));
    let pending = 0;
    const flush = async () => {
      pending = 0;
      await this.persistCache();
      this.emitChanged();
    };
    for (const g of queue) {
      if (this.isDemo) break;
      this.ttbTried.add(g.id);
      let ttb: TimeToBeat | null;
      try {
        ttb = await client.timeToBeat(g.title);
      } catch {
        continue; // réseau ou quota : nouvel essai à la prochaine session
      }
      if (this.patch(g.id, (x) => (x.meta ? { ...x, meta: { ...x.meta, timeToBeat: ttb } } : x))) pending++;
      if (pending >= ENRICH_BATCH) await flush();
    }
    if (pending > 0) await flush();
  }

  /** N° 66 : prix actuels des jeux Steam pas encore connus (une fois par session, par lots de 100). */
  private async loadPrices(): Promise<void> {
    if (this.isDemo || this.pricesTried) return;
    this.pricesTried = true;
    const ids = this.games
      .filter(
        (g) =>
          g.platform === 'steam' &&
          g.meta &&
          (g.meta.price === undefined || (g.meta.price !== null && !g.meta.price.free && g.meta.price.currency !== STORE_CURRENCY)),
      )
      .map((g) => g.platformId);
    if (ids.length === 0) return;
    const prices = await (this.deps.steamPrices ?? getPrices)(ids).catch(() => new Map<string, Price | null>());
    let changed = false;
    for (const [appId, price] of prices) {
      if (this.patch(`steam:${appId}`, (g) => (g.meta ? { ...g, meta: { ...g.meta, price } } : g))) changed = true;
    }
    if (changed) {
      await this.persistCache();
      this.emitChanged();
    }
  }

  private patch(id: string, fn: (g: Game) => Game): Game | null {
    const i = this.games.findIndex((g) => g.id === id);
    if (i < 0) return null;
    const games = this.games.slice();
    games[i] = fn(games[i]);
    this.games = games;
    return games[i];
  }

  // ---- details & local state ---------------------------------------------------------------

  async details(id: string): Promise<GameDetails> {
    await this.init();
    if (this.isDemo) {
      const d = demoDetails(id);
      const own = this.demoGames.find((g) => g.id === id);
      return { ...d, game: this.present(own ? localizeDemoGame(own) : d.game) };
    }
    const g = this.rawGame(id);
    if (!g) throw new Error(t('Jeu introuvable : {id}', { id }));
    if (g.platform !== 'steam') {
      const history = this.gameHistory(id);
      const localScreenshots = this.deps.readEpicScreenshots
        ? await this.deps.readEpicScreenshots(g.installPath, g.title).catch(() => [])
        : [];
      return {
        game: this.present(g),
        achievements: null,
        news: null,
        ...(history ? { history } : {}),
        ...(localScreenshots.length > 0 ? { localScreenshots } : {}),
      };
    }
    const { steam } = await this.deps.storage.readSecrets();
    const loadAchievements = this.deps.steamAchievements ?? getAchievements;
    const loadNews = this.deps.steamNews ?? ((appId: string) => getNews(appId));
    const loadShots = this.deps.readSteamScreenshots ?? readLocalSteamScreenshots;
    const sp = await this.steamPath();
    const loadDlc = this.deps.steamDlc ?? ((appId: string) => getDlcs(appId));
    const [achievements, news, localScreenshots, dlc, workshopMods] = await Promise.all([
      steam ? loadAchievements(steam.apiKey, steam.steamId, g.platformId).catch(() => null) : Promise.resolve(null),
      loadNews(g.platformId).catch(() => null),
      sp ? loadShots(sp, g.platformId, steam?.steamId).catch(() => []) : Promise.resolve([]),
      loadDlc(g.platformId).catch(() => null),
      sp ? readGameWorkshopMods(sp, g.platformId).catch(() => []) : Promise.resolve([]),
    ]);
    let game = g;
    if (achievements) {
      const summary = summarize(achievements);
      // The game may have changed while loading (favourite, install state…): start from the current entry.
      const current = this.games.find((x) => x.id === id) ?? g;
      game = { ...current, achievements: summary };
      // Unchanged summary: nothing to store or announce.
      if (JSON.stringify(summary) !== JSON.stringify(current.achievements)) {
        game = this.patch(id, (x) => ({ ...x, achievements: summary })) ?? game;
        await this.persistCache();
        this.emitChanged();
      }
    }
    if (dlc && this.deps.storage.readDlcCache && this.deps.storage.writeDlcCache) {
      void this.queue(async () => {
        const cache = await this.deps.storage.readDlcCache();
        cache[id] = { at: this.now().toISOString(), dlcs: dlc };
        await this.deps.storage.writeDlcCache(cache);
      }).catch(() => undefined);
    }
    const out: GameDetails = { game: this.present(game), achievements, news, dlc };
    const history = this.gameHistory(id);
    if (history) out.history = history;
    if (localScreenshots.length > 0) out.localScreenshots = localScreenshots;
    if (workshopMods.length > 0) out.workshopMods = workshopMods;
    return out;
  }

  /**
   * N° 85 : DLC en rabais de jeux Steam possédés.
   * Léger : cache disque (`cache/dlc.json`), rafraîchissement au lancement seulement (TTL 6 h),
   * prix actualisés en lots de 100 via `getPrices` (pipeline n° 66), et au plus 8 appels `getDlcs`
   * pour découvrir les DLC des jeux récents / installés pas encore en cache.
   */
  async discountedDlcs(): Promise<DiscountedDlc[]> {
    await this.init();
    if (this.isDemo) return demoDiscountedDlcs();

    const nowMs = this.now().getTime();
    const SESSION_TTL_MS = 6 * 60 * 60_000;
    const ENTRY_TTL_MS = 24 * 60 * 60_000;
    if (this.dlcDealsCache && nowMs - this.dlcDealsCache.at < SESSION_TTL_MS) {
      return this.dlcDealsCache.items;
    }

    const hidden = new Set(this.userData.hidden);
    const owned = this.games.filter((g) => g.platform === 'steam' && !hidden.has(g.id));
    if (owned.length === 0) {
      this.dlcDealsCache = { at: nowMs, items: [] };
      return [];
    }

    const cache: Record<string, { at: string; dlcs: Dlc[] }> = this.deps.storage.readDlcCache
      ? await this.deps.storage.readDlcCache().catch(() => ({}))
      : {};
    let dirty = false;

    // 1. Découvrir les DLC des jeux prioritaires (joués récemment / installés / favoris) non encore en cache.
    const loadDlc = this.deps.steamDlc ?? ((appId: string) => getDlcs(appId));
    const favorites = new Set(this.userData.favorites);
    const prioritized = [...owned].sort((a, b) => {
      const score = (g: Game) =>
        (g.installed ? 4 : 0) + (favorites.has(g.id) ? 2 : 0) + (g.lastPlayed ? 1 : 0);
      const diff = score(b) - score(a);
      if (diff !== 0) return diff;
      return (b.playtimeMinutes ?? 0) - (a.playtimeMinutes ?? 0);
    });

    let fetched = 0;
    const MAX_DISCOVERY = 8;
    for (const g of prioritized) {
      if (fetched >= MAX_DISCOVERY) break;
      const entry = cache[g.id];
      const fresh = entry && nowMs - Date.parse(entry.at) < ENTRY_TTL_MS;
      if (fresh) continue;
      // Si la fiche sait déjà que le jeu n'a aucun DLC, éviter un appel inutile si déjà vu une fois.
      if (entry && entry.dlcs.length === 0 && g.meta && (!g.meta.dlcIds || g.meta.dlcIds.length === 0)) continue;
      fetched++;
      const list = await loadDlc(g.platformId).catch(() => null);
      if (list) {
        cache[g.id] = { at: this.now().toISOString(), dlcs: list };
        dirty = true;
      }
    }

    // 2. Actualiser en une requête groupée (lots de 100) les prix de tous les DLC en cache des jeux possédés.
    const cachedDlcIds = new Set<string>();
    for (const g of owned) {
      for (const d of cache[g.id]?.dlcs ?? []) cachedDlcIds.add(d.id);
    }
    if (cachedDlcIds.size > 0) {
      const freshPrices = await (this.deps.steamPrices ?? getPrices)([...cachedDlcIds]).catch(
        () => new Map<string, Price | null>(),
      );
      if (freshPrices.size > 0) {
        for (const g of owned) {
          const entry = cache[g.id];
          if (!entry) continue;
          let changed = false;
          const updated = entry.dlcs.map((d) => {
            if (!freshPrices.has(d.id)) return d;
            const p = freshPrices.get(d.id);
            if (!p) return d;
            changed = true;
            return { ...d, price: p };
          });
          if (changed) {
            cache[g.id] = { at: entry.at, dlcs: updated };
            dirty = true;
          }
        }
      }
    }

    if (dirty && this.deps.storage.writeDlcCache) {
      await this.queue(() => this.deps.storage.writeDlcCache(cache)).catch(() => undefined);
    }

    // 3. Extraire les DLC en rabais, dédupliquer et trier par % de réduction décroissant.
    const seen = new Set<string>();
    const deals: DiscountedDlc[] = [];
    for (const g of owned) {
      for (const d of cache[g.id]?.dlcs ?? []) {
        if (seen.has(d.id)) continue;
        if (!d.price || d.price.free || d.price.discount <= 0) continue;
        seen.add(d.id);
        const item: DiscountedDlc = {
          id: d.id,
          name: d.name,
          price: d.price,
          gameId: g.id,
          gameTitle: g.title,
          url: `https://store.steampowered.com/app/${encodeURIComponent(d.id)}`,
        };
        if (d.image) item.image = d.image;
        deals.push(item);
      }
    }
    deals.sort((a, b) => b.price.discount - a.price.discount || a.price.final - b.price.final || a.name.localeCompare(b.name, 'fr'));
    const top = deals.slice(0, 20);
    this.dlcDealsCache = { at: nowMs, items: top };
    return top;
  }

  /** Re-reads only the local Steam manifests (install / update states), e.g. on a file change. */
  async refreshUpdateStates(): Promise<void> {
    await this.init();
    if (this.isDemo) return;
    const steamPath = await this.steamPath();
    if (!steamPath) return;
    let apps;
    try {
      apps = await (this.deps.readSteamApps ?? readInstalledSteamApps)(steamPath);
    } catch {
      return;
    }
    const byId = new Map(apps.map((a) => [a.appId, a]));
    let changed = false;
    const next = this.games.map((g) => {
      if (g.platform !== 'steam') return g;
      const a = byId.get(g.platformId);
      byId.delete(g.platformId);
      // Steam met ce jeu à jour d'après le manifeste : on suit aussi la progression dans son journal.
      if (a && a.update.status === 'downloading' && !this.steamLive.has(g.id)) this.steamQueue?.adopt(a.appId, a.update.phase);
      const u = a
        ? { ...g, installed: a.fullyInstalled !== false, installPath: a.installPath, sizeOnDisk: a.sizeOnDisk, update: this.steamLive.get(g.id) ?? this.withFinished(g.id, this.withRate(g.id, a.update)), ...(a.install && Object.keys(a.install).length ? { install: a.install } : {}) }
        : g.installed ? notInstalled(g) : g;
      if (installKey(u) !== installKey(g)) changed = true;
      return u;
    });
    for (const a of byId.values()) {
      if (isSteamTool(a.appId, a.name)) continue;
      changed = true;
      next.push({
        id: `steam:${a.appId}`, platform: 'steam', platformId: a.appId, title: a.name, installed: a.fullyInstalled !== false,
        installPath: a.installPath, sizeOnDisk: a.sizeOnDisk, playtimeMinutes: null, lastPlayed: null,
        achievements: null, art: steamArt(a.appId), meta: null, collections: [], favorite: false, update: a.update,
      });
    }
    if (changed) {
      this.games = this.withUserData(next);
      await this.persistCache();
      this.emitChanged();
    }
    await this.syncWatch();
  }

  /**
   * Mises à jour Steam lancées par Steammm : mises en file (une à la fois, sinon Steam suspend la
   * précédente), demandées à Steam sans le mettre au premier plan, et suivies en direct.
   */
  async updateSteam(ids: string[]): Promise<UpdateRequestResult[]> {
    await this.init();
    if (this.isDemo) throw new Error('demo');
    const steamPath = await this.steamPath();
    if (!steamPath) throw new Error('steam-missing');
    const appIds = [...new Set(ids
      .map((id) => this.rawGame(id))
      .filter((g): g is Game => !!g && g.platform === 'steam' && g.installed)
      .map((g) => g.platformId))];
    // Double clic : une demande déjà en cours pour ce jeu n'est pas renvoyée à Steam, on attend la même réponse.
    const fresh = appIds.filter((a) => !this.steamRequests.has(`update:${a}`));
    if (fresh.length) {
      const batch = this.ensureSteamQueue(steamPath).enqueue(fresh);
      for (const a of fresh) {
        this.trackSteamRequest(
          `update:${a}`,
          batch.then((rs) => rs.find((r) => r.gameId === `steam:${a}`) ?? { gameId: `steam:${a}`, status: 'refused' as const }),
        );
      }
    }
    return Promise.all(appIds.map((a) => this.steamRequests.get(`update:${a}`)!));
  }

  /** Demandes Steam en cours (mise à jour, vérification), une par jeu : un double clic attend la première. */
  private readonly steamRequests = new Map<string, Promise<UpdateRequestResult>>();

  private trackSteamRequest(key: string, p: Promise<UpdateRequestResult>): Promise<UpdateRequestResult> {
    this.steamRequests.set(key, p);
    const clear = () => {
      if (this.steamRequests.get(key) === p) this.steamRequests.delete(key);
    };
    p.then(clear, clear);
    return p;
  }

  /**
   * Clic « Vérifier les fichiers du jeu (long) » : seul chemin qui demande `steam://validate` à Steam
   * (refusé avec la raison pendant un jeu, si les téléchargements sont en pause ou « seulement au lancement »).
   */
  async verifySteamFiles(id: string): Promise<UpdateRequestResult> {
    await this.init();
    if (this.isDemo) throw new Error('demo');
    const steamPath = await this.steamPath();
    if (!steamPath) throw new Error('steam-missing');
    const g = this.rawGame(id);
    if (!g || g.platform !== 'steam' || !g.installed || !/^\d+$/.test(g.platformId)) throw new Error('not-found');
    const key = `verify:${g.platformId}`;
    return this.steamRequests.get(key) ?? this.trackSteamRequest(key, this.ensureSteamQueue(steamPath).verify(g.platformId));
  }

  /**
   * « Jouer » sans que Steam ou le lanceur Epic passe au premier plan. Rend false quand ce n'est pas
   * possible (mode démo, autre système que Windows, Steam introuvable) : l'appelant lance alors normalement.
   */
  async playQuietly(id: string): Promise<boolean> {
    await this.init();
    if (this.isDemo) return false;
    const quietSteam = this.deps.steamQuiet ?? (process.platform === 'win32' ? openSteamQuietly : null);
    const quietEpic = this.deps.epicQuiet ?? (process.platform === 'win32' ? openEpicQuietly : null);
    const g = this.rawGame(id);
    if (!g) return false;
    if (g.platform === 'steam') {
      const steamPath = await this.steamPath();
      if (!steamPath || !quietSteam || !/^\d+$/.test(g.platformId)) return false;
      const running = await this.deps.isSteamRunning().catch(() => true);
      await quietSteam(`steam://rungameid/${g.platformId}`, steamPath, running, undefined, { mainWindowOnly: true });
      return true;
    }
    if (!g.epic || !quietEpic) return false;
    const running = await (this.deps.isEpicRunning ?? isEpicLauncherRunning)().catch(() => true);
    await quietEpic(launchUrl(g, 'play'), running);
    return true;
  }

  /**
   * Fenêtre « Installer » : espace demandé par la boutique (lu dans les configurations requises,
   * chargé une fois si la fiche en cache ne l'a pas) et bibliothèques Steam avec leur espace libre.
   */
  async installOptions(id: string): Promise<InstallOptions> {
    await this.init();
    const g = this.rawGame(id);
    if (!g) throw new Error(t('Jeu introuvable : {id}', { id }));
    const sys: 'windows' | 'mac' = process.platform === 'darwin' ? 'mac' : 'windows';
    let required = g.meta?.diskRequirement?.[sys] ?? null;
    if (required === null && g.platform === 'steam' && !this.isDemo && !this.diskTried.has(g.id)) {
      this.diskTried.add(g.id);
      const fresh = await (this.deps.steamDetails ?? getAppDetails)(g.platformId).catch(() => null);
      if (fresh?.diskRequirement) {
        required = fresh.diskRequirement[sys] ?? null;
        this.patch(g.id, (x) => ({ ...x, meta: x.meta ? { ...x.meta, diskRequirement: fresh.diskRequirement, ...(fresh.platforms ? { platforms: fresh.platforms } : {}) } : fresh }));
        await this.persistCache();
        this.emitChanged();
      }
    }
    if (g.platform !== 'steam' || this.isDemo) {
      return { requiredBytes: required, libraries: [], canInstallInApp: false, steamRunning: false, gameRunning: false };
    }
    const steamPath = await this.steamPath();
    if (!steamPath) return { requiredBytes: required, libraries: [], canInstallInApp: false, steamRunning: false, gameRunning: false };
    const [libraries, steamRunning, runningApp] = await Promise.all([
      (this.deps.libraryChoices ?? steamLibraryChoices)(steamPath).catch(() => []),
      this.deps.isSteamRunning().catch(() => false),
      this.deps.runningSteamAppId?.().catch(() => null) ?? Promise.resolve(null),
    ]);
    return { requiredBytes: required, libraries, canInstallInApp: libraries.length > 0, steamRunning, gameRunning: !!runningApp };
  }

  /**
   * Installe un jeu Steam dans la bibliothèque choisie sans la fenêtre de Steam : manifeste
   * « téléchargement demandé » puis redémarrage discret de Steam (voir steam/install.ts). La
   * progression s'affiche ensuite dans le panneau des mises à jour.
   */
  async installSteamInApp(id: string, libraryPath: string): Promise<void> {
    await this.init();
    if (this.isDemo) throw new Error('demo');
    const g = this.rawGame(id);
    if (!g || g.platform !== 'steam' || !/^\d+$/.test(g.platformId)) throw new Error('not-found');
    if (g.installed) throw new Error('already-installed');
    const steamPath = await this.steamPath();
    if (!steamPath) throw new Error('steam-missing');
    if (await this.deps.runningSteamAppId?.().catch(() => null)) throw new Error('steam-game-running');
    const folders = await (this.deps.libraryFolders ?? readLibraryFolders)(steamPath);
    const lib = folders.find((f) => path.resolve(f).toLowerCase() === path.resolve(libraryPath).toLowerCase());
    if (!lib) throw new Error(t('Bibliothèque Steam inconnue'));
    await (this.deps.writeInstallManifest ?? writeInstallManifest)(folders, lib, g.platformId, g.title);
    // Steam redémarre et lit le manifeste : on suit le jeu sans lui envoyer de commande ; s'il ne
    // s'est rien passé au bout de 2 minutes, le jeu affiche une erreur avec « Réessayer » (aucune
    // commande automatique).
    await this.ensureSteamQueue(steamPath).enqueue([g.platformId], { noTrigger: true, graceMs: 120_000 });
    const restart = this.deps.restartSteam ?? ((p: string) => restartSteamQuietly(p, { isRunning: () => this.deps.isSteamRunning() }));
    void restart(steamPath).catch(() => undefined);
  }

  /** Installation par la boîte de dialogue de Steam : on réduit Steam dès que le téléchargement commence. */
  noteSteamDialogInstall(id: string): void {
    const g = this.rawGame(id);
    // Valable 15 min : une installation annulée ne doit pas réduire Steam bien plus tard, sans clic.
    if (g?.platform === 'steam') this.minimizeOnStart.set(g.platformId, this.now().getTime() + 15 * 60_000);
  }

  /** Jeux Steam en cours de mise à jour par Steammm (pour la boucle de suivi). */
  get steamUpdatesPending(): boolean {
    return (this.steamQueue?.pending.length ?? 0) > 0;
  }

  /**
   * À appeler toutes les ~1,5 s : avance la file et rafraîchit la progression affichée. Le journal de
   * Steam est lu en permanence (simple lecture de la taille du fichier quand rien ne change) pour suivre
   * aussi les mises à jour que Steam fait de lui-même.
   */
  async tickSteamUpdates(): Promise<void> {
    if (!this.steamQueue) {
      // Steam introuvable : on ne recherche pas son dossier plus d'une fois toutes les 30 s.
      const t = this.now().getTime();
      if (t - this.steamQueueTriedAt < 30_000) return;
      this.steamQueueTriedAt = t;
      await this.init();
      if (this.isDemo) return;
      const steamPath = await this.steamPath().catch(() => null);
      if (!steamPath || this.steamQueue) return;
      this.ensureSteamQueue(steamPath);
    }
    await this.steamQueue!.tick();
    // Si la télémétrie (mode CEF, débit, graphique, pause globale) a évolué, rafraîchit le panneau.
    const mon = this.steamQueue!.getMonitorState();
    const key = `${mon.mode}|${mon.cefMarkerPresent}|${mon.allPaused}|${mon.throttlingSuspended}|${mon.activeGameId ?? ''}|${mon.networkBytesPerSecond}|${mon.diskBytesPerSecond}|${mon.history.length}`;
    if (key !== this.lastMonitorKey) {
      this.lastMonitorKey = key;
      const now = Date.now();
      if (now - this.lastSteamEmit > 700) {
        this.lastSteamEmit = now;
        this.emitChanged();
      }
    }
  }

  /** Une mise à jour finie depuis moins de 15 min : « Terminée » dans le panneau des mises à jour. */
  private withFinished(id: string, u: UpdateState | null): UpdateState | null {
    const at = this.steamFinished.get(id);
    if (at === undefined) return u;
    const expired = this.now().getTime() - at > FINISHED_VISIBLE_MS;
    if (expired) this.steamFinished.delete(id);
    if (expired || !u || u.status !== 'up-to-date') return u;
    return { ...u, finishedAt: new Date(at).toISOString() };
  }

  private ensureSteamQueue(steamPath: string): SteamUpdateQueue {
    if (this.steamQueue) return this.steamQueue;
    const logFile = path.join(steamPath, 'logs', 'content_log.txt');
    const readLog = this.deps.steamLog
      ? () => this.deps.steamLog!(steamPath)
      : () => {
          // Premier passage : les 256 derniers Ko donnent la taille d'une mise à jour déjà commencée.
          if (this.steamLogTail?.path !== logFile) this.steamLogTail = { path: logFile, tail: new ContentLogTail(logFile, 256 * 1024) };
          return this.steamLogTail.tail.read();
        };
    if (!this.steamCef) {
      if (this.deps.steamCef !== undefined) this.steamCef = this.deps.steamCef;
      else if (!this.deps.steamLog) this.steamCef = new SteamCefBridge({ now: () => this.now().getTime() });
    }
    const byAppId = (appId: string) => this.games.find((g) => g.platform === 'steam' && g.platformId === appId);
    this.steamQueue = new SteamUpdateQueue({
      trigger: async (appId, how) => {
        const running = await this.deps.isSteamRunning().catch(() => true);
        const url = `steam://${how}/${appId}`;
        if (this.deps.steamQuiet) await this.deps.steamQuiet(url, steamPath, running);
        else if (process.platform === 'darwin') await openSteamOnMac(url);
        else await openSteamQuietly(url, steamPath, running);
      },
      readLog,
      appProgress: (appId) => (this.deps.steamAppProgress ?? readAppProgress)(steamPath, appId),
      isUpToDate: async (appId) => {
        const apps = await (this.deps.readSteamApps ?? readInstalledSteamApps)(steamPath);
        const a = apps.find((x) => x.appId === appId);
        return !a || a.update.status === 'up-to-date';
      },
      steamIo: this.deps.steamIo ?? (() => steamIo()),
      installedSize: async (appId) => byAppId(appId)?.sizeOnDisk ?? 0,
      ...(this.steamCef ? { cef: this.steamCef } : {}),
      cefMarkerPresent: () => (this.deps.hasCefMarker ?? hasCefMarker)(steamPath),
      isGameRunning: async () => Boolean(this.activeSession || (await this.deps.runningSteamAppId?.().catch(() => null))),
      appAutoUpdateBehavior: (appId) => readAutoUpdateBehavior(steamPath, appId),
      onStarted: (appId) => {
        const until = this.minimizeOnStart.get(appId);
        this.minimizeOnStart.delete(appId);
        if (until === undefined || this.now().getTime() > until) return;
        const minimize = this.deps.minimizeSteam ?? (process.platform === 'win32' ? () => minimizeSteamMainWindow() : null);
        void minimize?.().catch(() => undefined);
      },
      onFinished: (appId) => {
        const g = byAppId(appId);
        if (g) this.steamFinished.set(g.id, this.now().getTime());
      },
      now: () => this.now().getTime(),
      onState: (appId, state) => {
        const g = byAppId(appId);
        if (!g) return;
        if (state) this.steamLive.set(g.id, state);
        else this.steamLive.delete(g.id);
        if (state) {
          this.patch(g.id, (x) => ({ ...x, update: state }));
          const t = Date.now();
          if (state.status !== 'downloading' || t - this.lastSteamEmit > 700) {
            this.lastSteamEmit = t;
            this.emitChanged();
          }
        } else {
          // Fin : le manifeste ACF redevient la référence (à jour, ou encore à faire si Steam a refusé).
          this.inBackground(this.refreshUpdateStates().then(() => this.emitChanged()));
        }
      },
    });
    return this.steamQueue;
  }

  /** Met en pause la mise à jour d'un jeu (Steam ou Epic). */
  async pauseUpdate(id: string): Promise<void> {
    await this.init();
    if (this.isDemo) throw new Error('demo');
    const g = this.rawGame(id);
    if (!g) return;
    if (g.platform === 'steam') {
      const steamPath = await this.steamPath();
      if (!steamPath) throw new Error('steam-missing');
      await this.ensureSteamQueue(steamPath).pauseGame(g.platformId);
      this.emitChanged();
      return;
    }
    if (this.activeEpicUpdates.has(id) && g.epic) {
      this.pausedEpicUpdates.add(id);
      this.deps.epicUpdater?.cancel(g.epic.appName);
      this.patch(id, (x) => ({ ...x, update: { ...(x.update ?? { status: 'paused' }), status: 'paused', source: 'epic' } }));
      this.emitChanged();
    }
  }

  /** Reprend une mise à jour en pause (ou la relance après une erreur). */
  async resumeUpdate(id: string): Promise<void> {
    await this.init();
    if (this.isDemo) throw new Error('demo');
    const g = this.rawGame(id);
    if (!g) return;
    if (g.platform === 'steam') {
      const steamPath = await this.steamPath();
      if (!steamPath) throw new Error('steam-missing');
      await this.ensureSteamQueue(steamPath).resumeGame(g.platformId);
      this.emitChanged();
      return;
    }
    if (g.platform === 'epic' && this.canUpdateEpic) {
      this.pausedEpicUpdates.delete(id);
      this.autoPausedEpicUpdates.delete(id);
      void this.updateEpic(id).catch(() => undefined);
    }
  }

  /** Passe un jeu en tête de file et démarre sa mise à jour immédiatement. */
  async prioritizeUpdate(id: string): Promise<void> {
    await this.init();
    if (this.isDemo) throw new Error('demo');
    const g = this.rawGame(id);
    if (!g) return;
    if (g.platform === 'steam') {
      const steamPath = await this.steamPath();
      if (!steamPath) throw new Error('steam-missing');
      await this.ensureSteamQueue(steamPath).prioritize(g.platformId);
      this.emitChanged();
      return;
    }
    if (g.platform === 'epic' && this.canUpdateEpic && !this.activeEpicUpdates.has(id)) {
      this.pausedEpicUpdates.delete(id);
      this.autoPausedEpicUpdates.delete(id);
      void this.updateEpic(id).catch(() => undefined);
    }
  }

  /** Déplace un jeu vers le haut ou le bas dans la file d'attente. */
  async moveUpdateInQueue(id: string, direction: 'up' | 'down'): Promise<void> {
    await this.init();
    if (this.isDemo) throw new Error('demo');
    const g = this.rawGame(id);
    if (!g || g.platform !== 'steam') return;
    const steamPath = await this.steamPath();
    if (!steamPath) throw new Error('steam-missing');
    await this.ensureSteamQueue(steamPath).move(g.platformId, direction);
    this.emitChanged();
  }

  /** Retire un jeu de la file d'attente (Steam ou Epic). */
  async removeUpdateFromQueue(id: string): Promise<void> {
    await this.init();
    if (this.isDemo) throw new Error('demo');
    const g = this.rawGame(id);
    if (!g) return;
    if (g.platform === 'steam') {
      await this.steamQueue?.remove(g.platformId);
      this.emitChanged();
      return;
    }
    this.cancelEpicUpdate(id);
    if (g.update?.status === 'paused' || g.update?.status === 'queued') {
      this.patch(id, (x) => ({ ...x, update: { status: 'available' } }));
    }
    this.emitChanged();
  }

  /** Met en pause toutes les mises à jour actives et en file. */
  async pauseAllUpdates(): Promise<void> {
    await this.init();
    if (this.isDemo) throw new Error('demo');
    if (this.steamQueue) await this.steamQueue.pauseAll();
    for (const id of [...this.activeEpicUpdates]) {
      this.pausedEpicUpdates.add(id);
      const g = this.rawGame(id);
      if (g?.epic) this.deps.epicUpdater?.cancel(g.epic.appName);
      this.patch(id, (x) => ({ ...x, update: { ...(x.update ?? { status: 'paused' }), status: 'paused', source: 'epic' } }));
    }
    this.emitChanged();
  }

  /** Reprend toutes les mises à jour en pause. */
  async resumeAllUpdates(): Promise<void> {
    await this.init();
    if (this.isDemo) throw new Error('demo');
    if (this.steamQueue) await this.steamQueue.resumeAll();
    const toResume = [...new Set([...this.pausedEpicUpdates, ...this.autoPausedEpicUpdates])];
    this.pausedEpicUpdates.clear();
    this.autoPausedEpicUpdates.clear();
    for (const id of toResume) {
      void this.updateEpic(id).catch(() => undefined);
    }
    this.emitChanged();
  }

  /** Suspend ou rétablit la limitation de bande passante Steam (mode contrôle direct). */
  async setDownloadThrottling(suspended: boolean): Promise<void> {
    await this.init();
    if (this.isDemo) throw new Error('demo');
    const steamPath = await this.steamPath();
    if (!steamPath) throw new Error('steam-missing');
    await this.ensureSteamQueue(steamPath).setThrottling(suspended);
    this.emitChanged();
  }

  /** Active ou bascule le lancement automatique du jeu à la fin de sa mise à jour (mode direct). */
  async setLaunchOnUpdateComplete(id: string): Promise<void> {
    await this.init();
    if (this.isDemo) throw new Error('demo');
    const g = this.rawGame(id);
    if (!g || g.platform !== 'steam') return;
    const steamPath = await this.steamPath();
    if (!steamPath) throw new Error('steam-missing');
    await this.ensureSteamQueue(steamPath).setLaunchOnComplete(g.platformId);
    this.emitChanged();
  }

  /** Efface la liste des mises à jour récemment terminées. */
  async clearFinishedUpdates(): Promise<void> {
    await this.init();
    if (this.isDemo) return;
    this.steamFinished.clear();
    let changed = false;
    this.games = this.games.map((g) => {
      if (!g.update?.finishedAt) return g;
      changed = true;
      const { finishedAt: _f, ...rest } = g.update;
      return { ...g, update: rest };
    });
    if (changed) this.emitChanged();
  }

  /**
   * Active ou désactive le contrôle direct de Steam (fichier `.cef-enable-remote-debugging`) et
   * redémarre Steam discrètement si demandé (refuse si un jeu Steam est actuellement lancé).
   */
  async setSteamDirectControl(enabled: boolean, restartSteam: boolean): Promise<{ cefMarkerPresent: boolean; connected: boolean }> {
    await this.init();
    if (this.isDemo) throw new Error('demo');
    const steamPath = await this.steamPath();
    if (!steamPath) throw new Error('steam-missing');
    if (restartSteam && (await this.deps.runningSteamAppId?.().catch(() => null))) {
      throw new Error('steam-game-running');
    }
    await (this.deps.setCefMarker ?? setCefMarker)(steamPath, enabled);
    if (restartSteam) {
      const extraArgs = enabled ? ['-cef-enable-debugging'] : [];
      const restart =
        this.deps.restartSteam ??
        ((p: string, args?: string[]) => restartSteamQuietly(p, { isRunning: () => this.deps.isSteamRunning(), extraArgs: args }));
      await restart(steamPath, extraArgs);
      if (this.steamCef instanceof SteamCefBridge) this.steamCef.resetBackoff();
    }
    const status = await this.ensureSteamQueue(steamPath).refreshCefStatus();
    this.emitChanged();
    return status;
  }

  /** Libère proprement les observateurs et la connexion CEF à la fermeture de l'appli. */
  dispose(): void {
    this.stopWatching();
    this.steamCef?.dispose();
    this.steamCef = null;
  }

  /** N° 69 : Steammm peut mettre à jour les jeux Epic lui-même (Legendary présent). */
  get canUpdateEpic(): boolean {
    return !!this.deps.epicUpdater?.available && !this.isDemo;
  }

  /** N° 89 : mises à jour Epic actives. Deux ensembles de pause distincts : celle de l'utilisateur
   *  (`pausedEpicUpdates`, manuelle) ne doit jamais être relancée par la fin d'une session de jeu ;
   *  seule la pause automatique pendant le jeu (`autoPausedEpicUpdates`) repart toute seule. */
  private readonly activeEpicUpdates = new Set<string>();
  private readonly pausedEpicUpdates = new Set<string>();
  private readonly autoPausedEpicUpdates = new Set<string>();

  /**
   * N° 69 : met à jour un jeu Epic avec Legendary ; la progression s'affiche comme celle d'un jeu
   * Steam (panneau des mises à jour). Rejette avec Error('cancelled') si l'utilisateur annule.
   */
  async updateEpic(id: string): Promise<void> {
    await this.init();
    const updater = this.deps.epicUpdater;
    const g = this.rawGame(id);
    if (!updater?.available || !g || g.platform !== 'epic' || !g.installed || !g.epic) throw new Error('epic-update-unavailable');
    const before = g.update;
    let lastEmit = 0;
    let peakRate = 0;
    const startedAt = this.now().toISOString();
    const setState = (u: UpdateState, force = false) => {
      this.patch(id, (x) => ({ ...x, update: u }));
      const t = Date.now();
      if (force || t - lastEmit > 800) {
        lastEmit = t;
        this.emitChanged();
      }
    };
    this.pausedEpicUpdates.delete(id);
    this.autoPausedEpicUpdates.delete(id);
    this.activeEpicUpdates.add(id);
    setState({ status: 'downloading', phase: 'preallocating', source: 'epic', startedAt }, true);
    try {
      await updater.update(g.epic.appName, (p) => {
        const total = p.bytesTotal ?? (p.bytesDone && p.percent ? Math.round(p.bytesDone / (p.percent / 100)) : undefined);
        const u: UpdateState = { status: 'downloading', phase: p.phase, source: 'epic', startedAt };
        if (total && total > 0) {
          u.bytesTotal = total;
          u.bytesDone = Math.min(total, p.bytesDone ?? Math.round((total * (p.percent ?? 0)) / 100));
        }
        if (p.bytesPerSecond) {
          u.bytesPerSecond = p.bytesPerSecond;
          if (p.bytesPerSecond > peakRate) peakRate = p.bytesPerSecond;
          if (peakRate > 0) u.peakBytesPerSecond = peakRate;
          if (u.bytesTotal && u.bytesDone !== undefined && u.bytesTotal > u.bytesDone) {
            u.etaSeconds = Math.round((u.bytesTotal - u.bytesDone) / p.bytesPerSecond);
          }
        }
        setState(u);
      });
      const finishedMs = this.now().getTime();
      this.steamFinished.set(id, finishedMs);
      setState({ status: 'up-to-date', finishedAt: new Date(finishedMs).toISOString(), source: 'epic' }, true);
      await this.persistCache();
      this.refreshSoon();
    } catch (e) {
      if (this.pausedEpicUpdates.has(id) || this.autoPausedEpicUpdates.has(id)) {
        setState({ status: 'paused', source: 'epic' }, true);
        return;
      }
      setState(before ?? { status: 'available' }, true);
      throw e;
    } finally {
      this.activeEpicUpdates.delete(id);
    }
  }

  /** N° 69 : jeton d'accès Epic à jour pour Legendary (session rafraîchie et réenregistrée si besoin). */
  async freshEpicAccessToken(): Promise<string | null> {
    const { epic } = await this.deps.storage.readSecrets().catch((): Secrets => ({}));
    if (!epic) return null;
    try {
      const next = await ensureFresh(epic, this.now());
      await this.persistEpicSession(epic, next);
      return next.accessToken;
    } catch {
      return null;
    }
  }

  cancelEpicUpdate(id: string): void {
    this.pausedEpicUpdates.delete(id);
    this.autoPausedEpicUpdates.delete(id);
    const g = this.rawGame(id);
    if (g?.epic) this.deps.epicUpdater?.cancel(g.epic.appName);
  }

  /** N° 89 : met en pause la file Steam et suspend les mises à jour Epic actives pendant le jeu. */
  pauseUpdatesForGame(): void {
    this.steamQueue?.pause();
    for (const id of [...this.activeEpicUpdates]) {
      this.autoPausedEpicUpdates.add(id);
      const g = this.rawGame(id);
      if (g?.epic) this.deps.epicUpdater?.cancel(g.epic.appName);
      this.patch(id, (x) => ({ ...x, update: { status: 'paused' } }));
    }
  }

  /** N° 89 : reprend automatiquement les mises à jour suspendues à la fin de la session.
   *  Les pauses manuelles de l'utilisateur ne sont jamais relancées ici. */
  resumeUpdatesAfterGame(): void {
    void this.steamQueue?.resume();
    const toResume = [...this.autoPausedEpicUpdates];
    this.autoPausedEpicUpdates.clear();
    for (const id of toResume) {
      void this.updateEpic(id).catch(() => undefined);
    }
  }

  /** N° 89 : applique immédiatement un changement du réglage autoPauseUpdates. */
  syncAutoPauseUpdates(): void {
    if (!this.activeSession) return;
    if (this.deps.autoPauseUpdates?.() !== false) this.pauseUpdatesForGame();
    else this.resumeUpdatesAfterGame();
    this.emitChanged();
  }

  /** N° 68 : vitesse lissée d'un téléchargement à partir des relevés successifs des octets. */
  private withRate(id: string, u: UpdateState | null): UpdateState | null {
    if (!u || u.status !== 'downloading' || u.phase === 'installing' || u.bytesDone === undefined) {
      this.rateSamples.delete(id);
      return u;
    }
    const t = this.now().getTime();
    const prev = this.rateSamples.get(id);
    let rate = prev?.rate;
    if (prev && t > prev.t && u.bytesDone >= prev.bytes) {
      const instant = ((u.bytesDone - prev.bytes) * 1000) / (t - prev.t);
      rate = rate === undefined ? instant : rate * 0.6 + instant * 0.4;
    }
    this.rateSamples.set(id, { bytes: u.bytesDone, t, rate });
    return rate !== undefined && rate > 0 ? { ...u, bytesPerSecond: Math.round(rate) } : u;
  }

  /** Fallback polling while a Steam download is running (file watching can miss writes). */
  async pollDownloads(): Promise<void> {
    await this.init();
    const active = this.games.some((g) => g.platform === 'steam' && (g.update?.status === 'downloading' || g.update?.status === 'queued'));
    if (active && !this.isDemo) await this.refreshUpdateStates();
  }

  async pollSteamRunning(): Promise<void> {
    await this.init();
    const running = await this.deps.isSteamRunning().catch(() => false);
    if (running === this.steamRunning) return;
    this.steamRunning = running;
    this.emitChanged();
  }

  async startWatching(): Promise<void> {
    this.watching = true;
    await this.syncWatch();
  }

  stopWatching(): void {
    this.watching = false;
    this.watchKey = null;
    this.unwatch?.();
    this.unwatch = null;
  }

  /** (Re)subscribes the Steam watcher when the Steam path or its library folders change. */
  private async syncWatch(): Promise<void> {
    if (!this.watching) return;
    const steamPath = await this.steamPath();
    const folders = steamPath ? await (this.deps.libraryFolders ?? readLibraryFolders)(steamPath).catch(() => []) : [];
    const key = JSON.stringify([steamPath, folders]);
    if (!this.watching || key === this.watchKey) return;
    this.unwatch?.();
    this.unwatch = null;
    this.watchKey = key;
    if (steamPath) this.unwatch = (this.deps.watch ?? watchSteamApps)(steamPath, () => this.inBackground(this.refreshUpdateStates()));
  }

  // ---- user data ---------------------------------------------------------------------------

  async setFavorite(id: string, favorite: boolean): Promise<void> {
    await this.init();
    if (this.isDemo) {
      this.demoGames = this.demoGames.map((g) => (g.id === id ? { ...g, favorite } : g));
    } else {
      const set = new Set(this.userData.favorites);
      if (favorite) set.add(id);
      else set.delete(id);
      this.userData = { ...this.userData, favorites: [...set] };
      await this.persistUserData();
      this.games = this.withUserData(this.games);
    }
    this.emitChanged();
  }

  async setHidden(id: string, hidden: boolean): Promise<void> {
    await this.init();
    if (this.isDemo) {
      this.demoGames = this.demoGames.map((g) => (g.id === id ? { ...g, hidden } : g));
    } else {
      const set = new Set(this.userData.hidden);
      if (hidden) set.add(id);
      else set.delete(id);
      this.userData = { ...this.userData, hidden: [...set] };
      await this.persistUserData();
      this.games = this.withUserData(this.games);
    }
    this.emitChanged();
  }

  async setCollections(id: string, collections: string[]): Promise<void> {
    await this.init();
    const list = [...new Set(collections.map((c) => c.trim()).filter(Boolean))];
    if (this.isDemo) {
      this.demoGames = this.demoGames.map((g) => (g.id === id ? { ...g, collections: list } : g));
    } else {
      const { [id]: _old, ...others } = this.userData.collections;
      this.userData = { ...this.userData, collections: list.length ? { ...others, [id]: list } : others };
      await this.persistUserData();
      this.games = this.withUserData(this.games);
    }
    this.emitChanged();
  }

  /** N° 40 : statut personnel, note sur 5 et notes libres par jeu. */
  async setGameNote(id: string, patch: GameUserNote): Promise<void> {
    await this.init();
    const VALID = new Set<GameStatus>(['backlog', 'playing', 'completed', '100%', 'abandoned']);
    const applyPatch = (prev: GameUserNote): GameUserNote => {
      const next: GameUserNote = { ...prev };
      if ('status' in patch) {
        if (patch.status && VALID.has(patch.status)) next.status = patch.status;
        else delete next.status;
      }
      if ('rating' in patch) {
        if (typeof patch.rating === 'number' && patch.rating >= 1 && patch.rating <= 5) next.rating = Math.round(patch.rating);
        else delete next.rating;
      }
      if ('note' in patch) {
        if (typeof patch.note === 'string' && patch.note.trim()) next.note = patch.note;
        else delete next.note;
      }
      return next;
    };
    if (this.isDemo) {
      this.demoGames = this.demoGames.map((g) => {
        if (g.id !== id) return g;
        const n = applyPatch({ status: g.status, rating: g.userRating, note: g.userNote });
        const { status: _s, userRating: _r, userNote: _n, ...rest } = g;
        return { ...rest, ...(n.status ? { status: n.status } : {}), ...(n.rating ? { userRating: n.rating } : {}), ...(n.note ? { userNote: n.note } : {}) };
      });
    } else {
      const notes = { ...(this.userData.notes ?? {}) };
      const next = applyPatch(notes[id] ?? {});
      if (next.status || next.rating || next.note) notes[id] = next;
      else delete notes[id];
      const { notes: _old, ...base } = this.userData;
      this.userData = Object.keys(notes).length > 0 ? { ...base, notes } : base;
      await this.persistUserData();
      this.games = this.withUserData(this.games);
    }
    this.emitChanged();
  }

  /** N° 80 : prix réellement payé (centimes) et date d'achat (YYYY-MM-DD) par jeu. */
  async setGamePurchase(id: string, purchase: GamePurchase | null): Promise<void> {
    await this.init();
    const clean: { paidPrice?: number; purchasedAt?: string } = {};
    if (purchase) {
      if (typeof purchase.paidPrice === 'number' && Number.isFinite(purchase.paidPrice) && purchase.paidPrice >= 0) {
        clean.paidPrice = Math.min(100_000_00, Math.round(purchase.paidPrice));
      }
      if (typeof purchase.purchasedAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(purchase.purchasedAt)) {
        clean.purchasedAt = purchase.purchasedAt;
      }
    }
    const hasValue = clean.paidPrice !== undefined || clean.purchasedAt !== undefined;
    if (this.isDemo) {
      this.demoGames = this.demoGames.map((g) => {
        if (g.id !== id) return g;
        const { paidPrice: _pp, purchasedAt: _pa, ...rest } = g;
        return {
          ...rest,
          ...(clean.paidPrice !== undefined ? { paidPrice: clean.paidPrice } : {}),
          ...(clean.purchasedAt ? { purchasedAt: clean.purchasedAt } : {}),
        };
      });
    } else {
      const purchases = { ...(this.userData.purchases ?? {}) };
      if (hasValue) purchases[id] = clean;
      else delete purchases[id];
      const { purchases: _old, ...base } = this.userData;
      this.userData = Object.keys(purchases).length > 0 ? { ...base, purchases } : base;
      await this.persistUserData();
      this.games = this.withUserData(this.games);
    }
    this.emitChanged();
  }

  /** N° 52, 55, 56 : remplace une liste perso d'un jeu (liens, journal, « À faire »). */
  private async setGameList(key: 'links' | 'journal' | 'todos', id: string, list: unknown[]): Promise<void> {
    await this.init();
    if (this.isDemo) {
      this.demoGames = this.demoGames.map((g) => {
        if (g.id !== id) return g;
        const rest = { ...g };
        delete rest[key];
        return list.length ? { ...rest, [key]: list } : rest;
      });
    } else {
      const all: Record<string, unknown[]> = { ...((this.userData[key] as Record<string, unknown[]> | undefined) ?? {}) };
      if (list.length) all[id] = list;
      else delete all[id];
      const base = { ...this.userData };
      delete base[key];
      this.userData = Object.keys(all).length ? ({ ...base, [key]: all } as UserData) : base;
      await this.persistUserData();
      this.games = this.withUserData(this.games);
    }
    this.emitChanged();
  }

  // ---- amis multi-plateformes (spec 2026-12-06-amis-multiplateformes) -----------------------

  /** Surnoms des amis lus dans le client Steam (Contrôle direct actif) ; null sinon. */
  /**
   * Surnoms Steam, lus seulement si le contrôle direct est déjà connecté (aucune connexion ni commande
   * envoyée à Steam pour eux : une lecture automatique ne doit jamais toucher aux fenêtres de Steam).
   */
  async readSteamNicknames(): Promise<Map<string, string> | null> {
    if (this.isDemo || !this.steamCef?.readNicknames || !this.steamCef.isConnected) return null;
    return this.steamCef.readNicknames();
  }

  /** Fiches d'amis (une par personne, avec ses comptes). */
  async friendLinks(): Promise<LinkedFriend[]> {
    await this.init();
    return this.isDemo ? this.demoLinks : (this.userData.friendLinks ?? []);
  }

  /** Remplace les fiches d'amis par `raw` nettoyé (rien n'est écrit sans l'être) ; rend ce qui est gardé. */
  async setFriendLinks(raw: unknown): Promise<LinkedFriend[]> {
    await this.init();
    const next = cleanFriendLinks(raw);
    if (this.isDemo) {
      this.demoLinks = next;
    } else {
      const { friendLinks: _old, ...base } = this.userData;
      this.userData = next.length > 0 ? { ...base, friendLinks: next } : base;
      await this.persistUserData();
    }
    this.emitChanged();
    return next;
  }

  /** N° 52 : liens perso d'un jeu (https seulement, 20 au plus). */
  setGameLinks(id: string, raw: unknown): Promise<void> {
    return this.setGameList('links', id, cleanLinks(raw));
  }

  /** N° 55 : journal de partie d'un jeu. */
  setGameJournal(id: string, raw: unknown): Promise<void> {
    return this.setGameList('journal', id, cleanJournal(raw));
  }

  /** N° 56 : liste « À faire » d'un jeu. */
  setGameTodos(id: string, raw: unknown): Promise<void> {
    return this.setGameList('todos', id, cleanTodos(raw));
  }

  // ---- images personnalisées (n° 35) --------------------------------------------------------

  /** url null : image d'origine. Rejette avec Error('bad-image') si l'adresse n'est pas acceptée. */
  async setCustomArt(id: string, kind: ArtKind, url: string | null): Promise<void> {
    await this.init();
    if (!isArtKind(kind)) throw new Error('Argument invalide');
    if (url !== null && !isValidCustomArtUrl(url)) throw new Error('bad-image');
    const apply = (all: Record<string, CustomArt>): { next: Record<string, CustomArt>; old?: string } => {
      const { [kind]: old, ...others } = all[id] ?? {};
      const entry: CustomArt = url ? { ...others, [kind]: url } : others;
      const { [id]: _prev, ...rest } = all;
      return { next: Object.keys(entry).length > 0 ? { ...rest, [id]: entry } : rest, old };
    };
    if (this.isDemo) {
      this.demoArt = apply(this.demoArt).next;
    } else {
      const { next, old } = apply(this.userData.customArt ?? {});
      const { customArt: _c, ...base } = this.userData;
      this.userData = Object.keys(next).length > 0 ? { ...base, customArt: next } : base;
      await this.persistUserData();
      if (old && old !== url) await this.deps.customArtFiles?.remove(old).catch(() => undefined);
    }
    this.emitChanged();
  }

  /** Image choisie sur le PC (data URL). Rejette avec Error('bad-image'). */
  async uploadCustomArt(id: string, kind: ArtKind, dataUrl: string): Promise<void> {
    await this.init();
    if (!isArtKind(kind)) throw new Error('Argument invalide');
    const files = this.deps.customArtFiles;
    if (!files) throw new Error('bad-image');
    if (!this.rawGame(id)) throw new Error(t('Jeu introuvable : {id}', { id }));
    const url = await files.save(dataUrl);
    await this.setCustomArt(id, kind, url);
  }

  /**
   * Une image affichée a échoué partout (adresse absente du CDN, jeu retiré de la boutique…) :
   * cherche une image de remplacement sur SteamGridDB (clé enregistrée), sinon sur IGDB, et la
   * retient (`userData.autoArt`) pour ne plus jamais refaire la recherche. Une fois par session.
   */
  async reportMissingArt(id: string, kind: 'cover' | 'hero'): Promise<void> {
    await this.init();
    if (this.isDemo || (kind !== 'cover' && kind !== 'hero')) return;
    const key = `${id}|${kind}`;
    if (this.missingArtTried.has(key) || this.userData.autoArt?.[id]?.[kind]) return;
    this.missingArtTried.add(key);
    const g = this.rawGame(id);
    if (!g) return;
    this.artQueue = this.artQueue.then(async () => {
      const secrets = await this.deps.storage.readSecrets().catch((): Secrets => ({}));
      let url: string | undefined;
      if (secrets.steamgriddb?.apiKey) {
        const found = await (this.deps.searchArt ?? searchSteamGridDb)(secrets.steamgriddb.apiKey, g, kind).catch(() => []);
        url = found[0]?.url;
      }
      if (!url && secrets.igdb) {
        const ig = await this.deps.igdbFactory(secrets.igdb).findGame(g.title).catch(() => null);
        url = ig?.art[kind];
      }
      if (!url || !isValidCustomArtUrl(url) || url === g.art[kind]) return;
      const autoArt = { ...(this.userData.autoArt ?? {}) };
      autoArt[id] = { ...autoArt[id], [kind]: url };
      this.userData = { ...this.userData, autoArt };
      await this.persistUserData(false).catch(() => undefined);
      this.emitChanged();
    });
    await this.artQueue;
  }

  async searchCustomArt(id: string, kind: ArtKind): Promise<ArtSearchResult> {
    await this.init();
    if (!isArtKind(kind)) throw new Error('Argument invalide');
    const g = this.rawGame(id);
    if (!g) throw new Error(t('Jeu introuvable : {id}', { id }));
    const { steamgriddb } = await this.deps.storage.readSecrets().catch((): Secrets => ({}));
    if (!steamgriddb?.apiKey) return { candidates: [], error: 'no-key' };
    try {
      const candidates = await (this.deps.searchArt ?? searchSteamGridDb)(steamgriddb.apiKey, g, kind);
      return candidates.length > 0 ? { candidates } : { candidates: [], error: 'not-found' };
    } catch (e) {
      if (e instanceof HttpError && (e.status === 401 || e.status === 403)) return { candidates: [], error: 'bad-key' };
      return { candidates: [], error: 'network' };
    }
  }

  // ---- collections (n° 14) ---------------------------------------------------------------------

  /** Applique `fn` à la liste de collections de chaque jeu (démo : jeux de démo ; sinon : user-data). */
  private async mapCollections(fn: (id: string, list: string[]) => string[], layout?: (u: UserData) => UserData): Promise<void> {
    await this.init();
    if (layout) this.userData = layout(this.userData);
    if (this.isDemo) {
      this.demoGames = this.demoGames.map((g) => ({ ...g, collections: fn(g.id, g.collections) }));
    } else {
      const ids = new Set([...Object.keys(this.userData.collections), ...this.games.map((g) => g.id)]);
      const collections: Record<string, string[]> = {};
      for (const id of ids) {
        const list = fn(id, this.userData.collections[id] ?? []);
        if (list.length) collections[id] = list;
      }
      this.userData = { ...this.userData, collections };
      this.games = this.withUserData(this.games);
    }
    await this.persistUserData();
    this.emitChanged();
  }

  async renameCollection(from: string, to: string): Promise<void> {
    const name = to.trim();
    if (!name || name === from) return;
    await this.mapCollections(
      (_id, list) => renameInList(list, from, name),
      (u) => {
        const { [from]: style, ...styles } = u.collectionStyles;
        return {
          ...u,
          collectionOrder: renameInList(u.collectionOrder, from, name),
          collectionStyles: style && !styles[name] ? { ...styles, [name]: style } : styles,
        };
      },
    );
  }

  async deleteCollection(name: string): Promise<void> {
    await this.mapCollections(
      (_id, list) => list.filter((c) => c !== name),
      (u) => {
        const { [name]: _gone, ...styles } = u.collectionStyles;
        return { ...u, collectionOrder: u.collectionOrder.filter((c) => c !== name), collectionStyles: styles };
      },
    );
  }

  async editCollection(ids: string[], name: string, add: boolean): Promise<void> {
    const col = name.trim();
    if (!col) return;
    const targets = new Set(ids);
    await this.mapCollections((id, list) => {
      if (!targets.has(id)) return list;
      if (add) return list.includes(col) ? list : [...list, col];
      return list.filter((c) => c !== col);
    });
  }

  async setCollectionLayout(order: string[], styles: CollectionStyles): Promise<void> {
    await this.init();
    this.userData = { ...this.userData, collectionOrder: [...new Set(order)], collectionStyles: styles };
    await this.persistUserData();
    this.emitChanged();
  }

  /** N° 88 : crée ou met à jour une collection intelligente. */
  async saveSmartCollection(col: SmartCollection): Promise<void> {
    await this.init();
    const id = col.id.trim().slice(0, 80) || `smart:${Date.now()}`;
    const name = col.name.trim().slice(0, 60);
    if (!name) throw new Error(t('Nom de collection requis'));
    const clean: SmartCollection = { id, name, rules: sanitizeSmartRules(col.rules) };
    const prev = this.userData.smartCollections ?? [];
    const idx = prev.findIndex((c) => c.id === id);
    const next = idx >= 0 ? prev.map((c, i) => (i === idx ? clean : c)) : [...prev, clean];
    this.userData = { ...this.userData, smartCollections: next };
    await this.persistUserData();
    this.emitChanged();
  }

  /** N° 88 : supprime une collection intelligente. */
  async deleteSmartCollection(id: string): Promise<void> {
    await this.init();
    const prev = this.userData.smartCollections ?? [];
    const removed = prev.find((c) => c.id === id);
    if (!removed) return;
    const next = prev.filter((c) => c.id !== id);
    const { [removed.name]: _gone, ...styles } = this.userData.collectionStyles;
    this.userData = {
      ...this.userData,
      smartCollections: next.length > 0 ? next : undefined,
      collectionOrder: this.userData.collectionOrder.filter((n) => n !== removed.name),
      collectionStyles: styles,
    };
    await this.persistUserData();
    this.emitChanged();
  }

  async clearCache(): Promise<void> {
    await this.init();
    await this.queue(() => this.deps.storage.clearCache());
    this.games = [];
    this.refreshedAt = null;
    this.errors = [];
    this.tried.clear();
    this.achievementsTried.clear();
    this.ttbTried.clear();
    this.pricesTried = false;
    this.dlcDealsCache = null;
    this.emitChanged();
    this.refreshSoon();
  }

  /** Demo mode as chosen in the settings (STEAMMM_DEMO=1 still forces it). */
  async setDemoMode(on: boolean): Promise<void> {
    await this.init();
    this.userData = { ...this.userData, demo: on };
    await this.persistUserData(false);
    this.emitChanged();
    if (!this.isDemo) this.refreshSoon();
  }
}

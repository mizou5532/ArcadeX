import { EventEmitter } from 'node:events';
import { DEMO_GAMES, demoDetails } from '@shared/demo';
import type {
  Achievement, AchievementSummary, Game, GameDetails, GameMeta, LibrarySnapshot, NewsItem, Platform, SettingsView, SourceError,
} from '@shared/types';
import { needsEnrichment, type enrichGame } from './enrich';
import { exchangeAuthCode, extractAuthCode } from './epic/auth';
import type { loadEpicGames } from './epic/provider';
import { HttpError } from './http';
import type { IgdbClient } from './igdb/client';
import { getAchievements, getAppDetails, getNews, resolveSteamId, steamArt } from './steam/api';
import { detectLocalSteamId, readInstalledSteamApps, readLibraryFolders, watchSteamApps } from './steam/local';
import type { loadSteamGames } from './steam/provider';
import type { Secrets, Storage, UserData } from './storage';

export interface LibraryDeps {
  storage: Storage;
  loadSteam: typeof loadSteamGames;
  loadEpic: typeof loadEpicGames;
  enrich: typeof enrichGame;
  igdbFactory: (creds: { clientId: string; clientSecret: string }) => IgdbClient;
  steamPath: () => Promise<string | null>;
  isSteamRunning: () => Promise<boolean>;
  now?: () => Date;
  /** STEAMMM_DEMO=1: demo mode regardless of the user setting. */
  forceDemo?: boolean;
  // Overridable for tests; default to the real Steam / Epic helpers.
  steamDetails?: (appId: string) => Promise<GameMeta | null>;
  steamAchievements?: (apiKey: string, steamId: string, appId: string) => Promise<Achievement[] | null>;
  steamNews?: (appId: string) => Promise<NewsItem[]>;
  readSteamApps?: typeof readInstalledSteamApps;
  libraryFolders?: (steamPath: string) => Promise<string[]>;
  watch?: (steamPath: string, onChange: () => void) => () => void;
  detectSteamId?: (steamPath: string) => Promise<string | null>;
  resolveSteamId?: typeof resolveSteamId;
  exchangeAuthCode?: typeof exchangeAuthCode;
}

const ENRICH_BATCH = 10;

const ERRORS = {
  steamNetwork: { source: 'steam', code: 'network', message: 'Impossible de joindre Steam. Réessaie plus tard.' },
  steamBadKey: { source: 'steam', code: 'bad-key', message: 'Clé API Steam refusée : vérifie ta clé dans les réglages.' },
  epicNetwork: { source: 'epic', code: 'network', message: 'Impossible de joindre Epic. Réessaie plus tard.' },
} satisfies Record<string, SourceError>;

function rejectionError(platform: Platform, e: unknown): SourceError {
  if (platform === 'steam') return e instanceof HttpError && (e.status === 401 || e.status === 403) ? ERRORS.steamBadKey : ERRORS.steamNetwork;
  return ERRORS.epicNetwork;
}

function notInstalled(g: Game): Game {
  const { installPath: _p, sizeOnDisk: _s, ...rest } = g;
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

function summarize(list: Achievement[]): AchievementSummary {
  const unlocked = list.filter((a) => a.unlocked);
  const at = (a: Achievement) => (a.unlockedAt ? Date.parse(a.unlockedAt) || 0 : 0);
  const recent = [...unlocked].sort((a, b) => at(b) - at(a)).slice(0, 3);
  return { unlocked: unlocked.length, total: list.length, recent };
}

const installKey = (g: Game) => JSON.stringify([g.installed, g.installPath, g.sizeOnDisk, g.update]);

/**
 * Cache-first library: serves the cache immediately, refreshes Steam + Epic in parallel,
 * enriches metadata in the background and owns the settings that drive the providers.
 * Emits 'changed' (LibrarySnapshot) whenever the visible library changes.
 */
export class LibraryService extends EventEmitter {
  private readonly now: () => Date;
  private loaded: Promise<void> | null = null;
  private games: Game[] = [];
  private demoGames: Game[] = DEMO_GAMES;
  private refreshedAt: string | null = null;
  private errors: SourceError[] = [];
  private steamRunning = false;
  private userData: UserData = { favorites: [], collections: {}, demo: false };

  private inflight: Promise<LibrarySnapshot> | null = null;
  private refreshQueued = false;
  private enriching: Promise<void> | null = null;
  private enrichAgain = false;
  private readonly tried = new Set<string>(); // enrichment attempted this session
  private writes: Promise<unknown> = Promise.resolve();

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

  private init(): Promise<void> {
    this.loaded ??= (async () => {
      const { storage } = this.deps;
      const [cache, userData] = await Promise.all([storage.readCache(), storage.readUserData()]);
      this.userData = userData;
      if (cache) {
        this.games = this.withUserData(cache.games);
        this.refreshedAt = cache.refreshedAt;
      }
    })();
    return this.loaded;
  }

  private withUserData(games: Game[]): Game[] {
    const favorites = new Set(this.userData.favorites);
    return games.map((g) => ({ ...g, favorite: favorites.has(g.id), collections: this.userData.collections[g.id] ?? [] }));
  }

  private view(): LibrarySnapshot {
    if (this.isDemo) {
      return { games: this.demoGames, refreshedAt: null, refreshing: false, errors: [], steamRunning: this.steamRunning, demo: true };
    }
    return {
      games: this.games, refreshedAt: this.refreshedAt, refreshing: this.inflight !== null,
      errors: this.errors, steamRunning: this.steamRunning, demo: false,
    };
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

  private persistUserData(): Promise<void> {
    return this.queue(() => this.deps.storage.writeUserData(this.userData));
  }

  private updateSecrets(fn: (s: Secrets) => Secrets): Promise<void> {
    const { storage } = this.deps;
    return this.queue(async () => storage.writeSecrets(fn(await storage.readSecrets())));
  }

  private async steamPath(): Promise<string | null> {
    return this.deps.steamPath().catch(() => null);
  }

  /** Waits until no refresh or enrichment is running (tests, shutdown). */
  async idle(): Promise<void> {
    for (;;) {
      const p = this.inflight ?? this.enriching;
      if (!p) break;
      await p.catch(() => undefined);
    }
    await this.writes;
  }

  // ---- library -----------------------------------------------------------------------------

  async snapshot(): Promise<LibrarySnapshot> {
    await this.init();
    return this.view();
  }

  async game(id: string): Promise<Game> {
    await this.init();
    const g = (this.isDemo ? this.demoGames : this.games).find((x) => x.id === id);
    if (!g) throw new Error(`Jeu introuvable : ${id}`);
    return g;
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

  /** Refresh after a settings change: never reuse a refresh started with the old settings. */
  private refreshSoon(): void {
    if (this.inflight) this.refreshQueued = true;
    else void this.refresh();
  }

  private async load(): Promise<void> {
    const { loadSteam, loadEpic, isSteamRunning, storage } = this.deps;
    const [secrets, steamPath] = await Promise.all([storage.readSecrets(), this.steamPath()]);
    const steamCfg = secrets.steam ? { apiKey: secrets.steam.apiKey, steamId: secrets.steam.steamId } : null;
    const usedEpic = secrets.epic ?? null;
    const [steamRes, epicRes, running] = await Promise.allSettled([loadSteam(steamCfg, steamPath), loadEpic(usedEpic), isSteamRunning()]);

    const errors: SourceError[] = [];
    const prevSteam = this.games.filter((g) => g.platform === 'steam');
    const prevEpic = this.games.filter((g) => g.platform === 'epic');

    let steamGames = prevSteam;
    if (steamRes.status === 'rejected') errors.push(rejectionError('steam', steamRes.reason));
    else {
      errors.push(...steamRes.value.errors);
      steamGames = mergeSource(prevSteam, steamRes.value.games, steamRes.value.errors.length > 0);
    }

    let epicGames = prevEpic;
    if (epicRes.status === 'rejected') errors.push(rejectionError('epic', epicRes.reason));
    else {
      const { games, session } = epicRes.value;
      // Epic login is optional: "not connected" is only an error once the user had connected.
      const expectLogin = usedEpic !== null || secrets.epicExpired === true;
      const epicErrors = expectLogin ? epicRes.value.errors : epicRes.value.errors.filter((e) => e.code !== 'auth');
      errors.push(...epicErrors);
      epicGames = mergeSource(prevEpic, games, epicErrors.length > 0);
      if (usedEpic) await this.persistEpicSession(usedEpic, session);
    }

    this.games = this.withUserData([...steamGames, ...epicGames]);
    this.errors = errors;
    this.refreshedAt = this.now().toISOString();
    if (running.status === 'fulfilled') this.steamRunning = running.value;
    await this.persistCache();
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

  private startEnrichment(): void {
    if (this.isDemo) return;
    if (this.enriching) {
      this.enrichAgain = true;
      return;
    }
    this.enriching = this.enrichAll().finally(() => {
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
    const flush = async () => {
      pending = 0;
      await this.persistCache();
      this.emitChanged();
    };
    for (;;) {
      if (this.isDemo) return;
      const next = this.games.find((g) => !this.tried.has(g.id) && needsEnrichment(g, now));
      if (!next) break;
      this.tried.add(next.id);
      let enriched: Game;
      try {
        enriched = await this.deps.enrich(next, { steamDetails, igdb }, now);
      } catch {
        continue;
      }
      if (enriched === next) continue;
      // Only take what enrichment produces: the game may have changed meanwhile (update state…).
      if (this.patch(next.id, (g) => ({ ...g, meta: enriched.meta, art: enriched.art }))) pending++;
      if (pending >= ENRICH_BATCH) await flush();
    }
    if (pending > 0) await flush();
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
      return { ...d, game: this.demoGames.find((g) => g.id === id) ?? d.game };
    }
    const g = await this.game(id);
    if (g.platform !== 'steam') return { game: g, achievements: null, news: null };
    const { steam } = await this.deps.storage.readSecrets();
    const loadAchievements = this.deps.steamAchievements ?? getAchievements;
    const loadNews = this.deps.steamNews ?? ((appId: string) => getNews(appId));
    const [achievements, news] = await Promise.all([
      steam ? loadAchievements(steam.apiKey, steam.steamId, g.platformId).catch(() => null) : Promise.resolve(null),
      loadNews(g.platformId).catch(() => null),
    ]);
    let game = g;
    if (achievements) {
      const summary = summarize(achievements);
      game = { ...g, achievements: summary };
      // Unchanged summary: no 'changed', or the renderer (which refetches details on change) would loop.
      if (JSON.stringify(summary) !== JSON.stringify(g.achievements)) {
        game = this.patch(id, (x) => ({ ...x, achievements: summary })) ?? game;
        await this.persistCache();
        this.emitChanged();
      }
    }
    return { game, achievements, news };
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
      const u = a ? { ...g, installed: true, installPath: a.installPath, sizeOnDisk: a.sizeOnDisk, update: a.update } : g.installed ? notInstalled(g) : g;
      if (installKey(u) !== installKey(g)) changed = true;
      return u;
    });
    for (const a of byId.values()) {
      changed = true;
      next.push({
        id: `steam:${a.appId}`, platform: 'steam', platformId: a.appId, title: a.name, installed: true,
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
    if (steamPath) this.unwatch = (this.deps.watch ?? watchSteamApps)(steamPath, () => void this.refreshUpdateStates());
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

  async clearCache(): Promise<void> {
    await this.init();
    await this.queue(() => this.deps.storage.clearCache());
    this.games = [];
    this.refreshedAt = null;
    this.errors = [];
    this.tried.clear();
    this.emitChanged();
    this.refreshSoon();
  }

  // ---- settings ----------------------------------------------------------------------------

  async getSettings(): Promise<SettingsView> {
    await this.init();
    const s = await this.deps.storage.readSecrets();
    const steam: SettingsView['steam'] = s.steam
      ? { configured: true, steamId: s.steam.steamId, personaName: s.steam.personaName }
      : { configured: false };
    if (!s.steam) {
      const p = await this.steamPath();
      const detected = p ? await (this.deps.detectSteamId ?? detectLocalSteamId)(p).catch(() => null) : null;
      if (detected) steam.detectedSteamId = detected;
    }
    const epic: SettingsView['epic'] = { loggedIn: !!s.epic };
    if (s.epic?.displayName) epic.displayName = s.epic.displayName;
    return { steam, epic, igdb: { configured: !!s.igdb }, demo: this.isDemo };
  }

  /** Rejects with Error('bad-key' | 'profile-not-found' | 'network'). */
  async saveSteam(input: { apiKey: string; profile: string }): Promise<SettingsView> {
    const apiKey = input.apiKey.trim();
    let profile: { steamId: string; personaName: string };
    try {
      profile = await (this.deps.resolveSteamId ?? resolveSteamId)(apiKey, input.profile.trim());
    } catch (e) {
      if (e instanceof HttpError) throw new Error(e.status === 401 || e.status === 403 ? 'bad-key' : 'network');
      throw new Error('profile-not-found');
    }
    await this.updateSecrets((s) => ({ ...s, steam: { apiKey, ...profile } }));
    this.refreshSoon();
    return this.getSettings();
  }

  /** Accepts the raw code or the pasted redirect JSON; rejects with Error('invalid-code' | 'network'). */
  async epicLoginWithCode(input: string): Promise<SettingsView> {
    const code = extractAuthCode(input);
    if (!code) throw new Error('invalid-code');
    let session;
    try {
      session = await (this.deps.exchangeAuthCode ?? exchangeAuthCode)(code);
    } catch (e) {
      if (e instanceof HttpError) throw new Error(e.status >= 400 && e.status < 500 ? 'invalid-code' : 'network');
      throw e;
    }
    await this.updateSecrets(({ epicExpired: _x, ...s }) => ({ ...s, epic: session }));
    this.refreshSoon();
    return this.getSettings();
  }

  async epicLogout(): Promise<SettingsView> {
    await this.updateSecrets(({ epic: _e, epicExpired: _x, ...s }) => s);
    this.refreshSoon();
    return this.getSettings();
  }

  async saveIgdb(input: { clientId: string; clientSecret: string }): Promise<SettingsView> {
    const igdb = { clientId: input.clientId.trim(), clientSecret: input.clientSecret.trim() };
    await this.updateSecrets((s) => ({ ...s, igdb }));
    this.tried.clear(); // games left without metadata get a second chance with IGDB
    this.startEnrichment();
    return this.getSettings();
  }

  async setDemo(on: boolean): Promise<SettingsView> {
    await this.init();
    this.userData = { ...this.userData, demo: on };
    await this.persistUserData();
    this.emitChanged();
    if (!this.isDemo) this.refreshSoon();
    return this.getSettings();
  }
}

import { EventEmitter } from 'node:events';
import { demoFriends, demoFriendsForGame, demoFriendsOverview } from '@shared/demo-friends';
import { diffFriendGames, mergeEvents, type GamesMap } from '@shared/friends-hub';
import { sortOwners, toPresence, type RawSummary } from '@shared/friends';
import { friendName } from '@shared/steam-nicknames';
import type { Achievement, FriendEvent, FriendGameEntry, FriendOverviewEntry, FriendPresence, FriendRecentGame, FriendsOverview, FriendsSnapshot, GameFriends } from '@shared/types';

/**
 * Amis Steam (spec 2026-11-29-friends-design) : présence relue toutes les 2 min (fenêtre visible),
 * liste toutes les 30 min, jeux des amis une fois par jour (un ami à la fois, cache disque),
 * succès à la demande (30 min en mémoire). Séparé de LibraryService : un changement de présence
 * n'émet que `changed` (FriendsSnapshot), jamais `libraryChanged`.
 */

const PRESENCE_MS = 2 * 60_000;
const LIST_MS = 30 * 60_000;
const OWNED_MS = 24 * 60 * 60_000;
const ACH_MS = 30 * 60_000;
const OPEN_REFRESH_MS = 30_000;
const OWNED_SPACING_MS = 2000;
/** Les relevés arrivent toutes les 30 s : petite marge pour ne pas sauter un tour. */
const SLACK_MS = 1000;

type OwnedGameLite = { appId: string; name?: string; playtimeMinutes: number; lastPlayed: string | null };
export type OwnedEntry = { at: number; games: OwnedGameLite[] | 'private'; recent?: FriendRecentGame[] | 'private' };
/** Historique pour le fil d'activité : dernier relevé par ami et événements. */
export interface FriendsHistory { v: 1; steamId: string; last: Record<string, GamesMap>; events: FriendEvent[]; lastAt?: Record<string, number> }
/** Relevé trop ancien (ami retiré puis rajouté, profil longtemps privé) : nouveau point de départ, sans rafale d'événements. */
const BASELINE_MAX_AGE_MS = 7 * 24 * 60 * 60_000;
interface FriendsCache { v: 1; steamId: string; owned: Record<string, OwnedEntry> }

export interface FriendsDeps {
  getSteam(): Promise<{ apiKey: string; steamId: string } | null>;
  enabled(): boolean;
  isDemo(): Promise<boolean>;
  visible(): boolean;
  api: {
    getFriendList(apiKey: string, steamId: string): Promise<{ steamId: string; since: string | null }[] | 'private'>;
    getPlayerSummaries(apiKey: string, ids: readonly string[]): Promise<RawSummary[]>;
    getOwnedGames(apiKey: string, steamId: string): Promise<{ appId: string; name?: string; playtimeMinutes: number; lastPlayed: string | null }[] | 'private'>;
    getAchievements(apiKey: string, steamId: string, appId: string): Promise<Achievement[] | null>;
    /** Jeux des 2 dernières semaines (fil d'activité, classements). */
    getRecentlyPlayed?(apiKey: string, steamId: string): Promise<FriendRecentGame[] | 'private'>;
  };
  /** Surnoms Steam (Contrôle direct ou dernier relevé) et noms donnés aux fiches d'amis Steam, par SteamID. */
  names?(): { nicknames: ReadonlyMap<string, string>; cards: ReadonlyMap<string, string>; found?: number | null };
  readCache(): Promise<unknown>;
  writeCache(v: FriendsCache): Promise<void>;
  readHistory?(): Promise<unknown>;
  writeHistory?(v: FriendsHistory): Promise<void>;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

function parseCache(v: unknown): FriendsCache | null {
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Record<string, unknown>;
  if (o.v !== 1 || typeof o.steamId !== 'string' || typeof o.owned !== 'object' || o.owned === null) return null;
  const owned: Record<string, OwnedEntry> = {};
  for (const [id, e] of Object.entries(o.owned as Record<string, unknown>)) {
    if (typeof e !== 'object' || e === null) continue;
    const { at, games } = e as { at?: unknown; games?: unknown };
    if (typeof at !== 'number') continue;
    const recent = (e as { recent?: unknown }).recent;
    const withRecent = (entry: OwnedEntry): OwnedEntry => {
      if (recent === 'private') entry.recent = 'private';
      else if (Array.isArray(recent)) {
        entry.recent = recent.filter(
          (r): r is FriendRecentGame => typeof r === 'object' && r !== null && typeof r.appId === 'string' && typeof r.name === 'string' && typeof r.minutes2Weeks === 'number' && typeof r.playtimeMinutes === 'number',
        );
      }
      return entry;
    };
    if (games === 'private') owned[id] = withRecent({ at, games });
    else if (Array.isArray(games)) {
      owned[id] = withRecent({
        at,
        games: games.filter((g): g is OwnedGameLite => typeof g === 'object' && g !== null && typeof g.appId === 'string' && typeof g.playtimeMinutes === 'number'),
      });
    }
  }
  return { v: 1, steamId: o.steamId, owned };
}

function parseHistory(v: unknown): FriendsHistory | null {
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Record<string, unknown>;
  if (o.v !== 1 || typeof o.steamId !== 'string' || typeof o.last !== 'object' || o.last === null || !Array.isArray(o.events)) return null;
  const last: Record<string, GamesMap> = {};
  for (const [id, m] of Object.entries(o.last as Record<string, unknown>)) {
    if (typeof m !== 'object' || m === null) continue;
    const games: GamesMap = {};
    for (const [app, min] of Object.entries(m as Record<string, unknown>)) if (typeof min === 'number') games[app] = min;
    last[id] = games;
  }
  const kinds = new Set(['new-game', 'first-play', 'session']);
  const events = (o.events as unknown[]).filter(
    (e): e is FriendEvent =>
      typeof e === 'object' && e !== null && typeof (e as FriendEvent).friendId === 'string' && kinds.has((e as FriendEvent).kind) &&
      typeof (e as FriendEvent).appId === 'string' && typeof (e as FriendEvent).name === 'string' && typeof (e as FriendEvent).at === 'string',
  );
  const lastAt: Record<string, number> = {};
  if (typeof o.lastAt === 'object' && o.lastAt !== null) for (const [k, n] of Object.entries(o.lastAt as Record<string, unknown>)) if (typeof n === 'number') lastAt[k] = n;
  return { v: 1, steamId: o.steamId, last, events, lastAt };
}

function liteGames(games: { appId: string; name?: string; playtimeMinutes: number; lastPlayed: string | null }[] | 'private'): OwnedGameLite[] | 'private' {
  if (games === 'private') return 'private';
  return games.map((g) => {
    const out: OwnedGameLite = { appId: g.appId, playtimeMinutes: g.playtimeMinutes, lastPlayed: g.lastPlayed };
    if (g.name) out.name = g.name;
    return out;
  });
}

export class FriendsService extends EventEmitter {
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private state: FriendsSnapshot = { state: 'loading', friends: [], updatedAt: null };
  private account: string | null = null;
  private ids: string[] = [];
  private since = new Map<string, string | null>();
  private listAt: number | null = null;
  private presenceAt: number | null = null;
  private owned: Record<string, OwnedEntry> = {};
  private cacheLoaded = false;
  private readonly achievements = new Map<string, { at: number; value: { unlocked: number; total: number } | null }>();
  private ownedRun: Promise<void> | null = null;
  /** Écritures de friends.json, l'une après l'autre (même fichier temporaire). */
  private writes: Promise<void> = Promise.resolve();
  private gamesAt: string | undefined;
  private history: FriendsHistory | null = null;
  private historyWrites: Promise<void> = Promise.resolve();
  private running: Promise<void> | null = null;
  /** Incrémenté à chaque changement de compte : une boucle en cours s'arrête. */
  private generation = 0;

  constructor(private readonly deps: FriendsDeps) {
    super();
    this.now = deps.now ?? (() => Date.now());
    this.sleep = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  snapshot(): FriendsSnapshot {
    return this.state;
  }

  // ---- accès pour le profil d'un ami (friend-profile-service) --------------------------------

  /** Compte Steam pour lequel la liste est chargée (null avant le premier passage). */
  currentAccount(): string | null {
    return this.account;
  }
  isFriend(id: string): boolean {
    return this.ids.includes(id);
  }
  friendIds(): readonly string[] {
    return this.ids;
  }
  presenceOf(id: string): FriendPresence | undefined {
    return this.state.friends.find((f) => f.steamId === id);
  }
  friendSinceOf(id: string): string | null {
    return this.since.get(id) ?? null;
  }
  ownedEntry(id: string): OwnedEntry | undefined {
    return this.owned[id];
  }
  /** Jeux d'un ami rechargés par le profil : gardés dans le même cache que la boucle quotidienne. */
  async storeOwned(id: string, games: Parameters<typeof liteGames>[0], account: string): Promise<OwnedEntry> {
    const entry: OwnedEntry = { at: this.now(), games: liteGames(games) };
    // Compte changé pendant la requête : on ne mélange pas les caches.
    if (account !== this.account) return entry;
    const prev = this.owned[id];
    if (prev?.recent) entry.recent = prev.recent;
    // Le fil n'avance qu'avec la boucle quotidienne : un relevé du profil entre deux jours couperait
    // une longue session en deux petites (sous le seuil).
    this.owned[id] = entry;
    if (this.account) await this.writeCache({ v: 1, steamId: this.account, owned: this.owned });
    return entry;
  }

  /** Appelé toutes les 30 s : décide seul s'il faut interroger Steam (fenêtre visible seulement). */
  tick(): Promise<void> {
    return this.run({ ignoreVisibility: false, force: false, minAgeMs: PRESENCE_MS - SLACK_MS });
  }

  /** Ouverture de la liste (données de plus de 30 s) ou « Réessayer » / réglages changés (`force`). */
  async refresh(force = false): Promise<FriendsSnapshot> {
    await this.run({ ignoreVisibility: true, force, minAgeMs: OPEN_REFRESH_MS });
    return this.state;
  }

  /** Attend la fin du chargement des jeux des amis (tests). */
  async idle(): Promise<void> {
    while (this.ownedRun) await this.ownedRun;
  }

  private async run(opts: { ignoreVisibility: boolean; force: boolean; minAgeMs: number }): Promise<void> {
    // Un seul passage à la fois : un appel pendant un passage attend sa fin.
    while (this.running) await this.running;
    const p = this.pass(opts).finally(() => {
      if (this.running === p) this.running = null;
    });
    this.running = p;
    return p;
  }

  private async pass(opts: { ignoreVisibility: boolean; force: boolean; minAgeMs: number }): Promise<void> {
    if (!this.deps.enabled()) {
      this.stopOwnedLoop();
      return this.set({ state: 'disabled', friends: [], updatedAt: null });
    }
    if (await this.deps.isDemo()) {
      this.stopOwnedLoop();
      if (!this.state.demo) this.set({ state: 'ok', friends: demoFriends(new Date(this.now())).map((f) => this.named(f)), updatedAt: new Date(this.now()).toISOString(), demo: true });
      return;
    }
    const steam = await this.deps.getSteam().catch(() => null);
    if (!steam) {
      this.stopOwnedLoop();
      return this.set({ state: 'unconfigured', friends: [], updatedAt: null });
    }
    if (this.account !== steam.steamId) await this.switchAccount(steam.steamId);
    if (this.state.demo || this.state.state === 'disabled' || this.state.state === 'unconfigured') {
      this.set({ state: 'loading', friends: [], updatedAt: null });
      this.listAt = null;
      this.presenceAt = null;
    }
    if (!this.cacheLoaded) await this.loadCache();
    if (!opts.ignoreVisibility && !this.deps.visible()) return;

    const now = this.now();
    try {
      if (opts.force || this.listAt === null || now - this.listAt >= LIST_MS - SLACK_MS) {
        const list = await this.deps.api.getFriendList(steam.apiKey, steam.steamId);
        this.listAt = now;
        if (list === 'private') {
          this.ids = [];
          return this.set({ state: 'private-list', friends: [], updatedAt: new Date(now).toISOString() });
        }
        this.ids = list.map((f) => f.steamId);
        this.since = new Map(list.map((f) => [f.steamId, f.since]));
        this.presenceAt = null;
      }
      if (this.state.state === 'private-list' && this.ids.length === 0 && !opts.force) return;
      if (opts.force || this.presenceAt === null || now - this.presenceAt >= opts.minAgeMs) {
        const raws = await this.deps.api.getPlayerSummaries(steam.apiKey, this.ids);
        const prev = new Map(this.state.friends.map((f) => [f.steamId, f]));
        const iso = new Date(now).toISOString();
        const friends = raws.map((r) => this.named(toPresence(r, prev.get(r.steamid), iso)));
        this.presenceAt = now;
        this.set(this.withNames(this.withGamesAt({ state: 'ok', friends, updatedAt: iso })));
      }
    } catch {
      // Steam injoignable : on garde le dernier état connu ; erreur seulement sans données.
      if (this.state.state !== 'ok') this.set({ state: 'error', friends: [], updatedAt: null });
      return;
    }
    this.startOwnedLoop(steam);
  }

  /** Arrête la boucle des jeux des amis (désactivé, démo, compte changé). */
  private stopOwnedLoop(): void {
    this.generation++;
    this.ownedRun = null;
  }

  private withNames(s: FriendsSnapshot): FriendsSnapshot {
    const found = this.deps.names?.().found;
    const { nicknamesFound: _old, ...base } = s;
    return typeof found === 'number' ? { ...base, nicknamesFound: found } : base;
  }

  private withGamesAt(s: FriendsSnapshot): FriendsSnapshot {
    return this.gamesAt ? { ...s, gamesAt: this.gamesAt } : s;
  }

  private writeCache(v: FriendsCache): Promise<void> {
    const copy: FriendsCache = { v: 1, steamId: v.steamId, owned: { ...v.owned } };
    this.writes = this.writes.then(() => this.deps.writeCache(copy)).catch(() => undefined);
    return this.writes;
  }

  private async switchAccount(steamId: string): Promise<void> {
    const hadAccount = this.account !== null;
    this.stopOwnedLoop();
    this.gamesAt = undefined;
    this.account = steamId;
    this.ids = [];
    this.listAt = null;
    this.presenceAt = null;
    this.owned = {};
    this.achievements.clear();
    this.history = hadAccount ? { v: 1, steamId, last: {}, events: [] } : null;
    this.cacheLoaded = !hadAccount ? false : true;
    if (hadAccount) {
      this.set({ state: 'loading', friends: [], updatedAt: null });
      await this.writeCache({ v: 1, steamId, owned: {} });
      this.writeHistory();
    }
  }

  private async loadCache(): Promise<void> {
    this.cacheLoaded = true;
    const c = parseCache(await this.deps.readCache().catch(() => null));
    if (c && c.steamId === this.account) this.owned = { ...c.owned, ...this.owned };
    const h = parseHistory(await (this.deps.readHistory?.() ?? Promise.resolve(null)).catch(() => null));
    this.history = h && h.steamId === this.account ? h : { v: 1, steamId: this.account ?? '', last: {}, events: [] };
  }

  /** Compare le relevé avec le précédent : événements du fil d'activité (premier relevé = point de départ). */
  private recordHistory(id: string, entry: OwnedEntry): void {
    if (!this.history || entry.games === 'private' || !this.account) return;
    const lastAt = this.history.lastAt?.[id];
    const fresh = lastAt !== undefined && entry.at - lastAt <= BASELINE_MAX_AGE_MS;
    const { events, next } = diffFriendGames(id, fresh ? this.history.last[id] : undefined, entry.games, new Date(entry.at).toISOString());
    // Amis retirés de la liste : leur dernier relevé est oublié (le fichier ne grossit pas sans fin).
    const keep = new Set(this.ids);
    const last: Record<string, GamesMap> = {};
    const at: Record<string, number> = {};
    for (const [k, v] of Object.entries(this.history.last)) if (keep.has(k)) last[k] = v;
    for (const [k, v] of Object.entries(this.history.lastAt ?? {})) if (keep.has(k)) at[k] = v;
    last[id] = next;
    at[id] = entry.at;
    this.history = { ...this.history, last, lastAt: at, events: mergeEvents(this.history.events, events, this.now()) };
    // Écrit par la boucle quotidienne toutes les 25 réponses et à la fin, pas à chaque ami.
  }

  /** Écritures regroupées : si une écriture attend déjà, elle prendra le dernier état. */
  private historyDirty = false;
  private writeHistory(): void {
    if (!this.history || !this.deps.writeHistory) return;
    if (this.historyDirty) return;
    this.historyDirty = true;
    this.historyWrites = this.historyWrites
      .then(() => {
        this.historyDirty = false;
        return this.history ? this.deps.writeHistory!(this.history) : undefined;
      })
      .catch(() => undefined);
  }

  /** Attend les écritures en cours (tests). */
  async flushHistory(): Promise<void> {
    await this.historyWrites;
  }

  /** Tous les amis (jeux, 2 dernières semaines) et le fil d'activité. */
  async overview(): Promise<FriendsOverview> {
    if (!this.deps.enabled()) return { status: 'unavailable', friends: [], events: [] };
    if (await this.deps.isDemo()) return demoFriendsOverview(new Date(this.now()));
    const steam = await this.deps.getSteam().catch(() => null);
    if (!steam || this.state.state === 'private-list' || this.state.state === 'error') return { status: 'unavailable', friends: [], events: [] };
    if (steam.steamId !== this.account || this.state.state !== 'ok') return { status: 'loading', friends: [], events: [] };
    const friends = this.state.friends.map((presence) => {
      const e = this.owned[presence.steamId];
      const entry: FriendOverviewEntry = {
        presence,
        games: !e ? null : e.games === 'private' ? ('private' as const) : e.games.map((g) => [g.appId, g.playtimeMinutes] as [string, number]),
        recent: e?.recent ?? (e?.games === 'private' ? ('private' as const) : null),
      };
      const since = this.since.get(presence.steamId);
      if (since) entry.friendSince = since;
      if (e && Array.isArray(e.games)) {
        const top = e.games.reduce<OwnedGameLite | null>((b, g) => (g.playtimeMinutes > (b?.playtimeMinutes ?? 0) ? g : b), null);
        if (top?.name) entry.topGameName = top.name;
      }
      return entry;
    });
    return { status: 'ok', friends, events: (this.history?.events ?? []).filter((ev) => this.ids.includes(ev.friendId)) };
  }

  /** Index AppID → amis et AppID → titre (cache local, aucun appel Steam) pour la Boutique. */
  async ownedGamesIndex(): Promise<{ byApp: Map<string, string[]>; names: Map<string, string> } | null> {
    if (!this.deps.enabled()) return null;
    if (await this.deps.isDemo()) {
      const ov = demoFriendsOverview(new Date(this.now()));
      const byApp = new Map<string, string[]>();
      const names = new Map<string, string>();
      for (const f of ov.friends) {
        if (f.presence.gameAppId && f.presence.gameName) names.set(f.presence.gameAppId, f.presence.gameName);
        if (Array.isArray(f.recent)) for (const r of f.recent) if (r.name) names.set(r.appId, r.name);
        if (Array.isArray(f.games)) {
          for (const [appId] of f.games) {
            const list = byApp.get(appId);
            if (list) list.push(f.presence.steamId);
            else byApp.set(appId, [f.presence.steamId]);
          }
        }
      }
      for (const ev of ov.events) if (ev.appId && ev.name && !names.has(ev.appId)) names.set(ev.appId, ev.name);
      return { byApp, names };
    }
    const steam = await this.deps.getSteam().catch(() => null);
    if (!steam || this.state.state === 'private-list' || this.state.state === 'error') return null;
    if (!this.cacheLoaded && steam.steamId === this.account) await this.loadCache();
    const byApp = new Map<string, string[]>();
    const names = new Map<string, string>();
    const known = this.ids.length ? this.ids : Object.keys(this.owned);
    for (const f of this.state.friends) {
      if (f.gameAppId && f.gameName) names.set(f.gameAppId, f.gameName);
    }
    for (const id of known) {
      const e = this.owned[id];
      if (!e || e.games === 'private') continue;
      if (Array.isArray(e.recent)) for (const r of e.recent) if (r.name && !names.has(r.appId)) names.set(r.appId, r.name);
      for (const g of e.games) {
        if (g.name && !names.has(g.appId)) names.set(g.appId, g.name);
        const list = byApp.get(g.appId);
        if (list) list.push(id);
        else byApp.set(g.appId, [id]);
      }
    }
    return { byApp, names };
  }

  private startOwnedLoop(steam: { apiKey: string; steamId: string }): void {
    if (this.ownedRun) return;
    const gen = this.generation;
    const stale = this.ids.filter((id) => {
      const e = this.owned[id];
      return !e || this.now() - e.at >= OWNED_MS - SLACK_MS;
    });
    if (stale.length === 0) return;
    const run = (async () => {
      for (let i = 0; i < stale.length; i++) {
        if (gen !== this.generation) return;
        if (i > 0) await this.sleep(OWNED_SPACING_MS);
        if (gen !== this.generation || !this.deps.enabled()) return;
        try {
          const games = await this.deps.api.getOwnedGames(steam.apiKey, stale[i]);
          const recent = games === 'private' ? ('private' as const) : await this.deps.api.getRecentlyPlayed?.(steam.apiKey, stale[i]).catch(() => undefined);
          if (gen !== this.generation) return;
          const entry: OwnedEntry = { at: this.now(), games: liteGames(games) };
          if (recent) entry.recent = recent;
          this.owned[stale[i]] = entry;
          this.recordHistory(stale[i], entry);
          if ((i + 1) % 25 === 0) this.writeHistory();
          await this.writeCache({ v: 1, steamId: steam.steamId, owned: this.owned });
          // Toutes les 10 réponses (et à la fin) : la fiche ouverte se met à jour.
          if ((i + 1) % 10 === 0 || i === stale.length - 1) this.markGamesChanged();
        } catch {
          /* réessayé au prochain passage */
        }
      }
      if (gen === this.generation) {
        this.writeHistory();
        this.markGamesChanged();
      }
    })().finally(() => {
      if (this.ownedRun === run) this.ownedRun = null;
    });
    this.ownedRun = run;
  }

  /** Amis qui ont un jeu Steam ; succès chargés seulement pour ceux qui y ont joué. */
  async forGame(appId: string, withAchievements: boolean): Promise<GameFriends> {
    if (!this.deps.enabled()) return { status: 'unavailable', owners: [], privateCount: 0 };
    if (await this.deps.isDemo()) return demoFriendsForGame(appId, withAchievements, new Date(this.now()));
    const steam = await this.deps.getSteam().catch(() => null);
    if (!steam || this.state.state === 'private-list') return { status: 'unavailable', owners: [], privateCount: 0 };
    // Premier passage pas encore fait (ou compte qui vient de changer) : il arrive dans un instant.
    if (steam.steamId !== this.account) return { status: 'loading-games', owners: [], privateCount: 0 };
    const known = this.ids.length ? this.ids : Object.keys(this.owned);
    const entries = known.map((id) => [id, this.owned[id]] as const).filter((e): e is readonly [string, OwnedEntry] => !!e[1]);
    // Premier chargement en cours : une réponse partielle ferait croire qu'aucun ami n'a le jeu.
    const pending = this.ownedRun !== null && this.ids.some((id) => !this.owned[id]);
    if (entries.length === 0 || pending) {
      if (this.state.state === 'error') return { status: 'unavailable', owners: [], privateCount: 0 };
      return { status: 'loading-games', owners: [], privateCount: 0 };
    }
    const presence = new Map<string, FriendPresence>(this.state.friends.map((f) => [f.steamId, f]));
    let privateCount = 0;
    const owners: FriendGameEntry[] = [];
    for (const [id, e] of entries) {
      if (e.games === 'private') {
        privateCount++;
        continue;
      }
      const g = e.games.find((x) => x.appId === appId);
      if (!g) continue;
      const p = presence.get(id);
      const out: FriendGameEntry = { steamId: id, name: p?.name ?? id, ...(p?.personaName ? { personaName: p.personaName } : {}), playtimeMinutes: g.playtimeMinutes, lastPlayed: g.lastPlayed, inGame: p?.status === 'ingame' && p.gameAppId === appId };
      if (p?.avatarUrl) out.avatarUrl = p.avatarUrl;
      owners.push(out);
    }
    if (withAchievements) {
      const played = owners.filter((o) => o.playtimeMinutes > 0);
      for (let i = 0; i < played.length; i += 4) {
        await Promise.all(played.slice(i, i + 4).map(async (o) => (o.achievements = await this.achievementsOf(steam.apiKey, o.steamId, appId))));
      }
      for (const o of owners) if (o.achievements === undefined) o.achievements = null;
    }
    return { status: 'ok', owners: sortOwners(owners), privateCount };
  }

  async achievementsOf(apiKey: string, friendId: string, appId: string): Promise<{ unlocked: number; total: number } | null> {
    const key = `${friendId}:${appId}`;
    const hit = this.achievements.get(key);
    if (hit && this.now() - hit.at < ACH_MS) return hit.value;
    let value: { unlocked: number; total: number } | null = null;
    try {
      const list = await this.deps.api.getAchievements(apiKey, friendId, appId);
      value = list && list.length ? { unlocked: list.filter((a) => a.unlocked).length, total: list.length } : null;
    } catch {
      return null;
    }
    this.achievements.set(key, { at: this.now(), value });
    return value;
  }

  private markGamesChanged(): void {
    this.gamesAt = new Date(this.now()).toISOString();
    if (this.state.state === 'ok' && !this.state.demo) this.set(this.withGamesAt(this.state));
  }

  /** Nom affiché : nom donné dans ArcadeX > surnom Steam > pseudo ; le pseudo reste à côté. */
  named(f: FriendPresence): FriendPresence {
    const persona = f.personaName ?? f.name;
    const names = this.deps.names?.();
    const name = friendName({ persona, nickname: names?.nicknames.get(f.steamId), card: names?.cards.get(f.steamId) });
    const { personaName: _old, ...base } = f;
    return name === persona ? { ...base, name: persona } : { ...base, name, personaName: persona };
  }

  /** Un surnom Steam ou le nom d'une fiche a changé : noms refaits, sans appel à Steam. */
  renamed(): void {
    if (this.state.state !== 'ok') return;
    this.set(this.withNames({ ...this.state, friends: this.state.friends.map((f) => this.named(f)) }));
  }

  private set(next: FriendsSnapshot): void {
    if (JSON.stringify(next) === JSON.stringify(this.state)) return;
    this.state = next;
    this.emit('changed', next);
  }
}

import { demoFriendProfile, demoFriendProfileExtras } from '@shared/demo-friends';
import { toPresence, type RawSummary } from '@shared/friends';
import type { FriendOwnedGame, FriendPresence, FriendProfile, FriendProfileExtras, FriendRecentGame } from '@shared/types';
import type { FriendsService, OwnedEntry } from './friends-service';

/**
 * Profil d'un ami (spec 2026-11-29-friend-profile-design). Deux temps :
 * - `profile()` : identité, niveau, badges, jeux récents, jeux, amis en commun (~6 appels rapides) ;
 * - `profileExtras()` : genres (boutique, ≤ 15 jeux, cache disque) et succès (≤ 8 jeux, cache 30 min).
 */

const OWNED_FRESH_MS = 60 * 60_000;
const GENRES_TTL_MS = 30 * 24 * 60 * 60_000;
const MAX_GENRE_LOOKUPS = 15;
const MAX_ACHIEVEMENT_GAMES = 8;
/** La boutique peut être occupée (enrichissement de la bibliothèque) : on n'attend pas plus. */
const GENRES_DEADLINE_MS = 25_000;

type GenresCache = Record<string, { at: number; genres: string[] }>;

export interface FriendProfileDeps {
  getSteam(): Promise<{ apiKey: string; steamId: string } | null>;
  enabled(): boolean;
  isDemo(): Promise<boolean>;
  friends: Pick<FriendsService, 'currentAccount' | 'isFriend' | 'friendIds' | 'presenceOf' | 'friendSinceOf' | 'ownedEntry' | 'storeOwned' | 'achievementsOf' | 'refresh'> & Partial<Pick<FriendsService, 'named'>>;
  api: {
    getPlayerSummaries(apiKey: string, ids: readonly string[]): Promise<RawSummary[]>;
    getSteamLevel(apiKey: string, steamId: string): Promise<number | null>;
    getBadges(apiKey: string, steamId: string): Promise<{ count: number; xp: number | null } | null>;
    getRecentlyPlayed(apiKey: string, steamId: string): Promise<FriendRecentGame[] | 'private'>;
    getOwnedGames(apiKey: string, steamId: string): Promise<{ appId: string; name?: string; playtimeMinutes: number; lastPlayed: string | null }[] | 'private'>;
    getFriendList(apiKey: string, steamId: string): Promise<{ steamId: string; since: string | null }[] | 'private'>;
    getStoreGenres(appId: string): Promise<string[] | null>;
  };
  readGenres(): Promise<unknown>;
  writeGenres(v: GenresCache): Promise<void>;
  now?: () => number;
}

const orNull = <T>(p: Promise<T>): Promise<T | null> => p.catch(() => null);

function ownedToGames(entry: OwnedEntry | undefined): FriendOwnedGame[] | 'private' | null {
  if (!entry) return null;
  if (entry.games === 'private') return 'private';
  return entry.games.map((g) => ({ appId: g.appId, name: g.name ?? `App ${g.appId}`, playtimeMinutes: g.playtimeMinutes, lastPlayed: g.lastPlayed }));
}

export class FriendProfileService {
  private readonly now: () => number;
  private genres: GenresCache | null = null;
  private genreWrites: Promise<void> = Promise.resolve();

  constructor(private readonly deps: FriendProfileDeps) {
    this.now = deps.now ?? (() => Date.now());
  }

  /** null : amis désactivés, Steam non configuré, ou ce joueur n'est pas dans la liste d'amis. */
  async profile(id: string): Promise<FriendProfile | null> {
    if (!this.deps.enabled()) return null;
    if (await this.deps.isDemo()) {
      const demo = demoFriendProfile(id, new Date(this.now()));
      return demo && this.deps.friends.named ? { ...demo, presence: this.deps.friends.named(demo.presence) } : demo;
    }
    const steam = await this.deps.getSteam().catch(() => null);
    if (!steam) return null;
    const { friends, api } = this.deps;
    if (friends.currentAccount() !== steam.steamId || !friends.isFriend(id)) await friends.refresh();
    if (!friends.isFriend(id)) return null;

    const cached = friends.ownedEntry(id);
    const cachedOk = cached && this.now() - cached.at < OWNED_FRESH_MS && (cached.games === 'private' || cached.games.every((g) => g.name));
    const [summaries, level, badges, recent, owned, list] = await Promise.all([
      orNull(api.getPlayerSummaries(steam.apiKey, [id])),
      orNull(api.getSteamLevel(steam.apiKey, id)),
      orNull(api.getBadges(steam.apiKey, id)),
      orNull(api.getRecentlyPlayed(steam.apiKey, id)),
      cachedOk ? Promise.resolve(cached) : orNull(api.getOwnedGames(steam.apiKey, id).then((g) => friends.storeOwned(id, g, steam.steamId))),
      orNull(api.getFriendList(steam.apiKey, id)),
    ]);

    const raw = summaries?.find((s) => s.steamid === id);
    const prev = friends.presenceOf(id);
    const fresh = raw ? toPresence(raw, prev, new Date(this.now()).toISOString()) : null;
    // Nom affiché (surnom Steam, nom donné dans ArcadeX) comme sur la page Amis.
    const presence: FriendPresence = fresh ? (friends.named?.(fresh) ?? fresh) : prev ?? { steamId: id, name: id, status: 'offline', private: true };
    // Les champs privés de Steam ne sont envoyés que pour un profil public.
    const publicProfile = raw?.communityvisibilitystate === 3;
    const mine = new Set(friends.friendIds());
    let commonFriends: FriendProfile['commonFriends'] = null;
    if (list === 'private') commonFriends = 'private';
    else if (list) {
      commonFriends = list
        .filter((f) => mine.has(f.steamId))
        .map((f) => friends.presenceOf(f.steamId) ?? { steamId: f.steamId, name: f.steamId, status: 'offline' as const, private: true });
    }

    const out: FriendProfile = {
      presence,
      level,
      badges: badges ? badges.count : null,
      xp: badges ? badges.xp : null,
      recent,
      games: ownedToGames(owned ?? (cached || undefined)),
      commonFriends,
    };
    if (raw?.avatarfull) out.avatarFull = raw.avatarfull;
    if (publicProfile && raw?.timecreated) out.createdAt = new Date(raw.timecreated * 1000).toISOString();
    if (publicProfile && raw?.loccountrycode) out.country = raw.loccountrycode;
    const since = friends.friendSinceOf(id);
    if (since) out.friendSince = since;
    return out;
  }

  /**
   * `achievements` : succès de ses 8 jeux les plus joués (~1 s) ; `genres` : genres boutique de ses 15 jeux
   * les plus joués hors de `myAppIds` (1 appel / 1,6 s, cache disque). Deux demandes séparées pour que
   * les succès n'attendent pas la boutique.
   */
  async profileExtras(id: string, myAppIds: readonly string[], part: 'achievements' | 'genres' = 'achievements'): Promise<FriendProfileExtras> {
    const out: FriendProfileExtras = { genres: {}, achievements: {} };
    if (!this.deps.enabled()) return out;
    if (await this.deps.isDemo()) {
      const d = demoFriendProfileExtras(id, myAppIds);
      return part === 'genres' ? { genres: d.genres, achievements: {} } : { genres: {}, achievements: d.achievements };
    }
    const steam = await this.deps.getSteam().catch(() => null);
    if (!steam || !this.deps.friends.isFriend(id)) return out;
    const games = ownedToGames(this.deps.friends.ownedEntry(id));
    if (!games || games === 'private') return out;
    const played = games.filter((g) => g.playtimeMinutes > 0).sort((a, b) => b.playtimeMinutes - a.playtimeMinutes);

    if (part === 'achievements') {
      const top = played.slice(0, MAX_ACHIEVEMENT_GAMES);
      for (let i = 0; i < top.length; i += 4) {
        await Promise.all(
          top.slice(i, i + 4).map(async (g) => {
            out.achievements[g.appId] = await this.deps.friends.achievementsOf(steam.apiKey, id, g.appId).catch(() => null);
          }),
        );
      }
      return out;
    }

    const mine = new Set(myAppIds);
    const cache = await this.loadGenres();
    let changed = false;
    const deadline = this.now() + GENRES_DEADLINE_MS;
    for (const g of played.filter((x) => !mine.has(x.appId)).slice(0, MAX_GENRE_LOOKUPS)) {
      const hit = cache[g.appId];
      if (hit && this.now() - hit.at < GENRES_TTL_MS) {
        if (hit.genres.length) out.genres[g.appId] = hit.genres;
        continue;
      }
      if (this.now() > deadline) continue; // le reste viendra à la prochaine ouverture (cache)
      const genres = await this.deps.api.getStoreGenres(g.appId).catch(() => undefined);
      if (genres === undefined) continue; // réseau : réessayé à la prochaine ouverture
      cache[g.appId] = { at: this.now(), genres: genres ?? [] };
      changed = true;
      if (genres?.length) out.genres[g.appId] = genres;
    }
    if (changed) {
      const copy = { ...cache };
      this.genreWrites = this.genreWrites.then(() => this.deps.writeGenres(copy)).catch(() => undefined);
    }
    return out;
  }

  private async loadGenres(): Promise<GenresCache> {
    if (this.genres) return this.genres;
    const raw = await this.deps.readGenres().catch(() => null);
    const out: GenresCache = {};
    if (raw && typeof raw === 'object') {
      for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
        const e = v as { at?: unknown; genres?: unknown };
        if (typeof e?.at === 'number' && Array.isArray(e.genres)) out[k] = { at: e.at, genres: e.genres.filter((x): x is string => typeof x === 'string') };
      }
    }
    this.genres = out;
    return out;
  }
}

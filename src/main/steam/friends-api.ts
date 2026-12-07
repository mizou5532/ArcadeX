import { steamLanguage } from '../content-language';
import type { RawSummary } from '@shared/friends';
import { fetchJson, HttpError, RateLimiter } from '../http';
import { storeLimiter } from './api';

const API = 'https://api.steampowered.com';
const qs = (o: Record<string, string>) => new URLSearchParams(o).toString();

/**
 * Liste d'amis Steam. `'private'` : la liste d'amis de l'utilisateur n'est pas publique (401).
 * Un 403 (clé refusée ou révoquée) reste une erreur : « Impossible de charger… / Réessayer ».
 */
export async function getFriendList(apiKey: string, steamId: string): Promise<{ steamId: string; since: string | null }[] | 'private'> {
  try {
    const r = await fetchJson<{ friendslist?: { friends?: { steamid: string; friend_since?: number }[] } }>(
      `${API}/ISteamUser/GetFriendList/v1/?${qs({ key: apiKey, steamid: steamId, relationship: 'friend' })}`,
    );
    return (r.friendslist?.friends ?? []).map((f) => ({ steamId: f.steamid, since: f.friend_since ? new Date(f.friend_since * 1000).toISOString() : null }));
  } catch (e) {
    if (e instanceof HttpError && e.status === 401) return 'private';
    throw e;
  }
}

/** Résumés des joueurs, par lots de 100 (limite de Steam). */
export async function getPlayerSummaries(apiKey: string, ids: readonly string[]): Promise<RawSummary[]> {
  const out: RawSummary[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const r = await fetchJson<{ response?: { players?: RawSummary[] } }>(
      `${API}/ISteamUser/GetPlayerSummaries/v2/?${qs({ key: apiKey, steamids: ids.slice(i, i + 100).join(',') })}`,
    );
    out.push(...(r.response?.players ?? []));
  }
  return out;
}

/** Niveau Steam d'un joueur (null si inconnu ou privé). */
export async function getSteamLevel(apiKey: string, steamId: string): Promise<number | null> {
  const r = await fetchJson<{ response?: { player_level?: number } }>(`${API}/IPlayerService/GetSteamLevel/v1/?${qs({ key: apiKey, steamid: steamId })}`);
  return typeof r.response?.player_level === 'number' ? r.response.player_level : null;
}

/** Badges et XP (null si le profil ne les partage pas). */
export async function getBadges(apiKey: string, steamId: string): Promise<{ count: number; xp: number | null } | null> {
  const r = await fetchJson<{ response?: { badges?: unknown[]; player_xp?: number } }>(`${API}/IPlayerService/GetBadges/v1/?${qs({ key: apiKey, steamid: steamId })}`);
  if (!r.response?.badges) return null;
  return { count: r.response.badges.length, xp: typeof r.response.player_xp === 'number' ? r.response.player_xp : null };
}

export interface RecentGame { appId: string; name: string; minutes2Weeks: number; playtimeMinutes: number }

/** Jeux des 2 dernières semaines. `'private'` : détails de jeu privés (pas de champ `games`). */
export async function getRecentlyPlayed(apiKey: string, steamId: string): Promise<RecentGame[] | 'private'> {
  const r = await fetchJson<{ response?: { total_count?: number; games?: { appid: number; name?: string; playtime_2weeks?: number; playtime_forever?: number }[] } }>(
    `${API}/IPlayerService/GetRecentlyPlayedGames/v1/?${qs({ key: apiKey, steamid: steamId })}`,
  );
  if (!r.response) return 'private';
  if (!r.response.games) return r.response.total_count === 0 ? [] : 'private';
  return r.response.games.map((g) => ({ appId: String(g.appid), name: g.name ?? `App ${g.appid}`, minutes2Weeks: g.playtime_2weeks ?? 0, playtimeMinutes: g.playtime_forever ?? 0 }));
}

/** Genres d'un jeu selon la boutique Steam (limiteur partagé). null si la boutique ne connaît pas le jeu. */
export async function getStoreGenres(appId: string, limiter: RateLimiter = storeLimiter): Promise<string[] | null> {
  const r = await limiter.schedule(() =>
    fetchJson<Record<string, { success: boolean; data?: { genres?: { description: string }[] } | unknown[] }>>(
      `https://store.steampowered.com/api/appdetails?${qs({ appids: appId, filters: 'genres', l: steamLanguage(), cc: 'FR' })}`,
    ),
  );
  const e = r[appId];
  if (!e?.success) return null;
  const d = e.data;
  if (!d || Array.isArray(d)) return [];
  return (d.genres ?? []).map((g) => g.description);
}

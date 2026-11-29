import type { RawSummary } from '@shared/friends';
import { fetchJson, HttpError } from '../http';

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

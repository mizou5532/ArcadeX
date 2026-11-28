import type { ArtCandidate, ArtKind, Game } from '@shared/types';
import { fetchJson, HttpError } from './http';

/**
 * N° 35 : catalogue communautaire SteamGridDB (clé API gratuite et facultative, saisie dans les
 * Réglages). Jeux Steam : recherche directe par AppID ; sinon (Epic, AppID inconnu) recherche par titre.
 */

const BASE = 'https://www.steamgriddb.com/api/v2';
const PATHS: Record<ArtKind, string> = { cover: 'grids', hero: 'heroes', logo: 'logos' };
const QUERY: Record<ArtKind, string> = {
  cover: '?dimensions=600x900,342x482,660x930&types=static&nsfw=false&humor=any',
  hero: '?types=static&nsfw=false&humor=any',
  logo: '?types=static&nsfw=false&humor=any',
};
export const MAX_CANDIDATES = 30;

interface SgdbImage { url?: unknown; thumb?: unknown; width?: unknown; height?: unknown; nsfw?: unknown }
interface SgdbResponse<T> { success?: boolean; data?: T }
type Fetch = <T>(url: string, init: RequestInit) => Promise<T>;

const isHttps = (v: unknown): v is string => typeof v === 'string' && v.startsWith('https://');

function toCandidates(list: unknown): ArtCandidate[] {
  if (!Array.isArray(list)) return [];
  const out: ArtCandidate[] = [];
  for (const raw of list as SgdbImage[]) {
    if (!raw || raw.nsfw === true || !isHttps(raw.url)) continue;
    const c: ArtCandidate = { url: raw.url, thumb: isHttps(raw.thumb) ? raw.thumb : raw.url };
    if (typeof raw.width === 'number') c.width = raw.width;
    if (typeof raw.height === 'number') c.height = raw.height;
    out.push(c);
    if (out.length >= MAX_CANDIDATES) break;
  }
  return out;
}

/** Rejette avec HttpError (401/403 : clé refusée ; 0 / 5xx : réseau). */
export async function searchSteamGridDb(
  apiKey: string,
  game: Pick<Game, 'platform' | 'platformId' | 'title'>,
  kind: ArtKind,
  fetch: Fetch = fetchJson,
): Promise<ArtCandidate[]> {
  const init: RequestInit = { headers: { Authorization: `Bearer ${apiKey}` } };
  if (game.platform === 'steam' && /^\d+$/.test(game.platformId)) {
    try {
      const r = await fetch<SgdbResponse<unknown>>(`${BASE}/${PATHS[kind]}/steam/${game.platformId}${QUERY[kind]}`, init);
      const found = toCandidates(r.data);
      if (found.length > 0) return found;
    } catch (e) {
      if (!(e instanceof HttpError && (e.status === 404 || e.status === 400))) throw e;
    }
  }
  const term = game.title.trim();
  if (!term) return [];
  let gameId: number | null = null;
  try {
    const s = await fetch<SgdbResponse<{ id?: unknown }[]>>(`${BASE}/search/autocomplete/${encodeURIComponent(term)}`, init);
    const first = Array.isArray(s.data) ? s.data.find((x) => typeof x?.id === 'number') : undefined;
    gameId = first ? (first.id as number) : null;
  } catch (e) {
    if (e instanceof HttpError && e.status === 404) return [];
    throw e;
  }
  if (gameId === null) return [];
  try {
    const r = await fetch<SgdbResponse<unknown>>(`${BASE}/${PATHS[kind]}/game/${gameId}${QUERY[kind]}`, init);
    return toCandidates(r.data);
  } catch (e) {
    if (e instanceof HttpError && e.status === 404) return [];
    throw e;
  }
}

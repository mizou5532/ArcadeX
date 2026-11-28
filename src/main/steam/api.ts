import type { Achievement, Game, GameMeta, NewsItem } from '@shared/types';
import { isTechnicalCategory } from '@shared/library';
import { fetchJson, HttpError, RateLimiter } from '../http';

const API = 'https://api.steampowered.com';
const STORE = 'https://store.steampowered.com/api/appdetails';
const CDN = 'https://cdn.cloudflare.steamstatic.com/steam/apps';

export interface OwnedGame { appId: string; name: string; playtimeMinutes: number; playtime2Weeks?: number; lastPlayed: string | null }

const storeLimiter = new RateLimiter(1600);
const iso = (sec: number) => new Date(sec * 1000).toISOString();
const qs = (o: Record<string, string | number>) => new URLSearchParams(Object.entries(o).map(([k, v]) => [k, String(v)])).toString();

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}
function cleanText(s: string): string {
  return decodeEntities(s.replace(/<\s*(?:br|\/p|\/div|\/li)[^>]*>/gi, ' ').replace(/<[^>]*>/g, '').replace(/\[\/?[a-z0-9_*]+(?:=[^\]]*)?\]/gi, ' ')).replace(/\s+/g, ' ').trim();
}

export async function resolveSteamId(apiKey: string, profile: string): Promise<{ steamId: string; personaName: string; avatarUrl?: string }> {
  const p = profile.trim();
  let steamId: string | null = null;
  let vanity: string | null = null;
  const prof = /\/profiles\/(\d{17})/.exec(p);
  const id = /\/id\/([^/?#]+)/.exec(p);
  if (/^\d{17}$/.test(p)) steamId = p;
  else if (prof) steamId = prof[1];
  else vanity = id ? decodeURIComponent(id[1]) : p;
  if (!steamId) {
    const r = await fetchJson<{ response: { success: number; steamid?: string } }>(
      `${API}/ISteamUser/ResolveVanityURL/v1/?${qs({ key: apiKey, vanityurl: vanity! })}`,
    );
    if (r.response.success !== 1 || !r.response.steamid) throw new Error('Profil Steam introuvable.');
    steamId = r.response.steamid;
  }
  const s = await fetchJson<{ response: { players?: { personaname?: string; avatarfull?: string; avatarmedium?: string }[] } }>(
    `${API}/ISteamUser/GetPlayerSummaries/v2/?${qs({ key: apiKey, steamids: steamId })}`,
  );
  const player = s.response.players?.[0];
  const avatarUrl = player?.avatarfull || player?.avatarmedium;
  const out: { steamId: string; personaName: string; avatarUrl?: string } = {
    steamId,
    personaName: player?.personaname ?? steamId,
  };
  if (avatarUrl) out.avatarUrl = avatarUrl;
  return out;
}

export async function getOwnedGames(apiKey: string, steamId: string): Promise<OwnedGame[] | 'private'> {
  const r = await fetchJson<{ response: { games?: { appid: number; name?: string; playtime_forever?: number; playtime_2weeks?: number; rtime_last_played?: number }[] } }>(
    `${API}/IPlayerService/GetOwnedGames/v1/?${qs({ key: apiKey, steamid: steamId, include_appinfo: 1, include_played_free_games: 1 })}`,
  );
  if (!r.response.games) return 'private';
  return r.response.games.map((g) => {
    const out: OwnedGame = {
      appId: String(g.appid),
      name: g.name ?? `App ${g.appid}`,
      playtimeMinutes: g.playtime_forever ?? 0,
      lastPlayed: g.rtime_last_played ? iso(g.rtime_last_played) : null,
    };
    if (g.playtime_2weeks && g.playtime_2weeks > 0) out.playtime2Weeks = g.playtime_2weeks;
    return out;
  });
}

export async function getAchievements(apiKey: string, steamId: string, appId: string): Promise<Achievement[] | null> {
  type Schema = { game?: { availableGameStats?: { achievements?: { name: string; displayName?: string; description?: string; icon?: string; icongray?: string; hidden?: number }[] } } };
  type Player = { playerstats?: { success?: boolean; achievements?: { apiname: string; achieved: number; unlocktime: number }[] } };
  type Global = { achievementpercentages?: { achievements?: { name: string; percent: number | string }[] } };
  try {
    const [player, schema, global] = await Promise.all([
      fetchJson<Player>(`${API}/ISteamUserStats/GetPlayerAchievements/v1/?${qs({ key: apiKey, steamid: steamId, appid: appId, l: 'french' })}`),
      fetchJson<Schema>(`${API}/ISteamUserStats/GetSchemaForGame/v2/?${qs({ key: apiKey, appid: appId, l: 'french' })}`),
      fetchJson<Global>(`${API}/ISteamUserStats/GetGlobalAchievementPercentagesForApp/v2/?${qs({ gameid: appId })}`).catch(() => null),
    ]);
    const list = player.playerstats?.achievements;
    if (!list?.length) return null;
    const defs = new Map((schema.game?.availableGameStats?.achievements ?? []).map((a) => [a.name, a]));
    const pcts = new Map<string, number>();
    for (const p of global?.achievementpercentages?.achievements ?? []) {
      const n = Number(p.percent);
      if (Number.isFinite(n)) pcts.set(p.name, Math.round(n * 10) / 10);
    }
    return list.map((a) => {
      const d = defs.get(a.apiname);
      const unlocked = a.achieved === 1;
      const out: Achievement = { id: a.apiname, name: d?.displayName ?? a.apiname, unlocked };
      if (d?.description) out.description = d.description;
      const icon = unlocked ? d?.icon : d?.icongray ?? d?.icon;
      if (icon) out.icon = icon;
      if (unlocked && a.unlocktime) out.unlockedAt = iso(a.unlocktime);
      if (d?.hidden === 1) out.hidden = true;
      const pct = pcts.get(a.apiname);
      if (pct !== undefined) out.globalPercent = pct;
      return out;
    });
  } catch (e) {
    if (e instanceof HttpError && (e.status === 400 || e.status === 403)) return null;
    throw e;
  }
}

export async function getNews(appId: string, count = 10): Promise<NewsItem[]> {
  const r = await fetchJson<{ appnews?: { newsitems?: { gid: string; title: string; url: string; contents?: string; feedlabel?: string; date: number; tags?: string[] }[] } }>(
    `${API}/ISteamNews/GetNewsForApp/v2/?${qs({ appid: appId, count, maxlength: 600 })}`,
  );
  return (r.appnews?.newsitems ?? []).map((n) => {
    const patch = [n.feedlabel ?? '', ...(n.tags ?? [])].some((t) => t.toLowerCase().replace(/[\s_-]/g, '').includes('patchnotes'));
    const text = cleanText(n.contents ?? '');
    return {
      id: String(n.gid), title: n.title, url: n.url, date: iso(n.date),
      excerpt: text.length > 300 ? text.slice(0, 299).trimEnd() + '…' : text,
      kind: patch ? 'patch' : 'news',
    };
  });
}

const REVIEW_LABELS_FR: Record<string, string> = {
  'overwhelmingly positive': 'Extrêmement positives',
  'very positive': 'Très positives',
  'mostly positive': 'Plutôt positives',
  positive: 'Positives',
  mixed: 'Variables',
  'mostly negative': 'Plutôt négatives',
  negative: 'Négatives',
  'very negative': 'Très négatives',
  'overwhelmingly negative': 'Extrêmement négatives',
};

/** N° 23 : traduit le libellé anglais des avis Steam en français. */
export function translateReviewDesc(desc: string): string {
  const key = desc.trim().toLowerCase();
  return REVIEW_LABELS_FR[key] ?? desc;
}

/** N° 23 : récupère le résumé des avis joueurs Steam (API publique, sans clé). */
export async function getSteamReviews(appId: string): Promise<GameMeta['steamReviews'] | null> {
  type ReviewResp = {
    success?: number;
    query_summary?: { review_score_desc?: string; total_positive?: number; total_reviews?: number };
  };
  try {
    const r = await fetchJson<ReviewResp>(
      `https://store.steampowered.com/appreviews/${encodeURIComponent(appId)}?${qs({ json: 1, language: 'all', purchase_type: 'all', num_per_page: 0 })}`,
    );
    const q = r.query_summary;
    const total = q?.total_reviews ?? 0;
    if (!q || total <= 0) return null;
    const score = Math.round(((q.total_positive ?? 0) / total) * 100);
    const label = translateReviewDesc(q.review_score_desc ?? '');
    return { score, label, total };
  } catch {
    return null;
  }
}

export async function getAppDetails(appId: string, limiter: RateLimiter = storeLimiter): Promise<GameMeta | null> {
  type Movie = { mp4?: { '480'?: string; max?: string }; webm?: { '480'?: string; max?: string } };
  type Entry = { success: boolean; data?: {
    short_description?: string; genres?: { description: string }[]; categories?: { description: string }[];
    metacritic?: { score: number }; developers?: string[]; publishers?: string[];
    screenshots?: { path_full: string }[]; release_date?: { date?: string };
    movies?: Movie[];
  } };
  const [r, reviews] = await Promise.all([
    limiter.schedule(() => fetchJson<Record<string, Entry>>(`${STORE}?${qs({ appids: appId, l: 'french', cc: 'FR' })}`)),
    getSteamReviews(appId).catch(() => null),
  ]);
  const e = r[appId];
  if (!e?.success || !e.data) return null;
  const d = e.data;
  const meta: GameMeta = {
    genres: (d.genres ?? []).map((g) => g.description),
    tags: (d.categories ?? []).map((c) => c.description).filter((c) => !isTechnicalCategory(c)),
    screenshots: (d.screenshots ?? []).map((s) => s.path_full),
    fetchedAt: new Date().toISOString(),
  };
  if (d.short_description) meta.description = cleanText(d.short_description);
  if (d.developers?.[0]) meta.developer = d.developers[0];
  if (d.publishers?.[0]) meta.publisher = d.publishers[0];
  const year = /\b(\d{4})\b/.exec(d.release_date?.date ?? '');
  if (year) meta.releaseYear = Number(year[1]);
  if (d.metacritic?.score !== undefined) { meta.criticScore = d.metacritic.score; meta.criticSource = 'metacritic'; }
  if (reviews) meta.steamReviews = reviews;
  const rawMovie = d.movies?.find((m) => m.mp4?.['480'] || m.mp4?.max || m.webm?.['480'] || m.webm?.max);
  const trailer = rawMovie?.mp4?.['480'] ?? rawMovie?.mp4?.max ?? rawMovie?.webm?.['480'] ?? rawMovie?.webm?.max;
  if (trailer) meta.trailerUrl = trailer.replace(/^http:\/\//i, 'https://');
  return meta;
}

/**
 * Ticket #6 : les jeux récents rangent leurs images sous des adresses « hachées »
 * (`store_item_assets/steam/apps/<id>/<hash>/library_capsule_2x.jpg`) que les chemins fixes
 * de `steamArt` ne trouvent pas. L'API publique de la boutique (sans clé) donne la vraie liste.
 */
const ASSETS_BASE = 'https://shared.akamai.steamstatic.com/store_item_assets/';
const ASSET_BATCH = 100;

interface StoreAssets {
  asset_url_format?: string;
  library_capsule?: string; library_capsule_2x?: string;
  library_hero?: string; library_logo?: string; header?: string;
}
interface StoreItems { response?: { store_items?: { appid?: number; success?: number; assets?: StoreAssets }[] } }

export async function getStoreAssets(
  appIds: readonly string[],
  fetch: <T>(url: string) => Promise<T> = (url) => fetchJson(url),
): Promise<Map<string, Partial<Game['art']>>> {
  const out = new Map<string, Partial<Game['art']>>();
  const ids = [...new Set(appIds.filter((id) => /^\d+$/.test(id)))];
  for (let i = 0; i < ids.length; i += ASSET_BATCH) {
    const batch = ids.slice(i, i + ASSET_BATCH);
    const input = { ids: batch.map((appid) => ({ appid: Number(appid) })), context: { language: 'french', country_code: 'FR' }, data_request: { include_assets: true } };
    let r: StoreItems;
    try {
      r = await fetch<StoreItems>(`${API}/IStoreBrowseService/GetItems/v1?${qs({ input_json: JSON.stringify(input) })}`);
    } catch {
      continue; // les chemins fixes restent utilisés
    }
    for (const item of r.response?.store_items ?? []) {
      const a = item.assets;
      if (!item.appid || item.success !== 1 || !a?.asset_url_format?.includes('${FILENAME}')) continue;
      const url = (file?: string) => (file && /^[\w./-]+$/.test(file) ? ASSETS_BASE + a.asset_url_format!.replace('${FILENAME}', file) : undefined);
      const art: Partial<Game['art']> = {};
      const cover = url(a.library_capsule_2x) ?? url(a.library_capsule);
      if (cover) art.cover = cover;
      const hero = url(a.library_hero);
      if (hero) art.hero = hero;
      const logo = url(a.library_logo);
      if (logo) art.logo = logo;
      const header = url(a.header);
      if (header) art.header = header;
      if (Object.keys(art).length > 0) out.set(String(item.appid), art);
    }
  }
  return out;
}

export function steamArt(appId: string): Game['art'] {
  return {
    hero: `${CDN}/${appId}/library_hero.jpg`,
    logo: `${CDN}/${appId}/logo.png`,
    cover: `${CDN}/${appId}/library_600x900_2x.jpg`,
    header: `${CDN}/${appId}/header.jpg`,
  };
}

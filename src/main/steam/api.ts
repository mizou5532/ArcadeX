import { reviewLabel } from '@shared/reviews';
import { steamLanguage } from '../content-language';
import type { Achievement, Dlc, Game, GameMeta, NewsItem, Price } from '@shared/types';
import { isTechnicalCategory } from '@shared/library';
import { fetchJson, HttpError, RateLimiter } from '../http';
import { t } from '@shared/i18n';

const API = 'https://api.steampowered.com';
const STORE = 'https://store.steampowered.com/api/appdetails';
/** Pays et devise utilisés pour interroger la boutique Steam (Canada / CAD). */
export const STORE_COUNTRY = 'CA';
export const STORE_CURRENCY = 'CAD';
const CDN = 'https://cdn.cloudflare.steamstatic.com/steam/apps';

export interface OwnedGame { appId: string; name: string; playtimeMinutes: number; playtime2Weeks?: number; lastPlayed: string | null }

/** Boutique Steam : 1 appel toutes les 1,6 s, partagé (fiches, genres des jeux des amis). */
// 4 appels « urgents » réservés à la fiche Boutique ouverte par la personne (elle n'attend plus derrière la bibliothèque).
export const storeLimiter = new RateLimiter(1600, 4);
const iso = (sec: number) => new Date(sec * 1000).toISOString();
const qs = (o: Record<string, string | number>) => new URLSearchParams(Object.entries(o).map(([k, v]) => [k, String(v)])).toString();

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      // Hors plage Unicode, fromCodePoint lève RangeError : on laisse l'entité telle quelle.
      return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}
function cleanText(s: string): string {
  return decodeEntities(s.replace(/<\s*(?:br|\/p|\/div|\/li)[^>]*>/gi, ' ').replace(/<[^>]*>/g, '').replace(/\[\/?[a-z0-9_*]+(?:=[^\]]*)?\]/gi, ' ')).replace(/\s+/g, ' ').trim();
}

function normalizeSteamImageUrl(url?: string): string | undefined {
  if (!url) return undefined;
  const trimmed = url.trim();
  if (!trimmed) return undefined;
  return trimmed.replace(/^http:\/\//i, 'https://');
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
  const s = await fetchJson<{ response: { players?: { personaname?: string; avatarfull?: string; avatarmedium?: string; avatar?: string }[] } }>(
    `${API}/ISteamUser/GetPlayerSummaries/v2/?${qs({ key: apiKey, steamids: steamId })}`,
  );
  const player = s.response.players?.[0];
  const avatarUrl = normalizeSteamImageUrl(player?.avatarfull || player?.avatarmedium || player?.avatar);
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
      name: g.name ?? t('App {appid}', { appid: g.appid }),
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
      fetchJson<Player>(`${API}/ISteamUserStats/GetPlayerAchievements/v1/?${qs({ key: apiKey, steamid: steamId, appid: appId, l: steamLanguage() })}`),
      fetchJson<Schema>(`${API}/ISteamUserStats/GetSchemaForGame/v2/?${qs({ key: apiKey, appid: appId, l: steamLanguage() })}`),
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
      const icon = normalizeSteamImageUrl(unlocked ? d?.icon : d?.icongray ?? d?.icon);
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

/** N° 23 : libellé des avis Steam dans la langue de l'appli. */
export function translateReviewDesc(desc: string): string {
  return reviewLabel(desc);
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

export async function getAppDetails(
  appId: string,
  limiter: RateLimiter = storeLimiter,
  opts: { urgent?: boolean } = {},
): Promise<GameMeta | null> {
  type Movie = { mp4?: { '480'?: string; max?: string }; webm?: { '480'?: string; max?: string } };
  type Entry = { success: boolean; data?: {
    name?: string;
    short_description?: string; genres?: { description: string }[]; categories?: { description: string }[];
    metacritic?: { score: number }; developers?: string[]; publishers?: string[];
    screenshots?: { path_full: string }[]; release_date?: { date?: string };
    movies?: Movie[];
    is_free?: boolean; price_overview?: PriceOverview;
    dlc?: number[];
    platforms?: { windows?: boolean; mac?: boolean; linux?: boolean };
    pc_requirements?: Requirements | unknown[]; mac_requirements?: Requirements | unknown[];
  } };
  const [r, reviews] = await Promise.all([
    limiter.schedule(() => fetchJson<Record<string, Entry>>(`${STORE}?${qs({ appids: appId, l: steamLanguage(), cc: STORE_COUNTRY })}`), opts),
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
  if (d.name) meta.name = d.name;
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
  const price = toPrice(d.price_overview, d.is_free);
  meta.price = price;
  if (Array.isArray(d.dlc) && d.dlc.length > 0) meta.dlcIds = d.dlc.filter((n) => typeof n === 'number').map(String);
  if (d.platforms) meta.platforms = { windows: d.platforms.windows === true, mac: d.platforms.mac === true, linux: d.platforms.linux === true };
  const disk: NonNullable<GameMeta['diskRequirement']> = {};
  const win = diskRequirementBytes(d.pc_requirements);
  if (win) disk.windows = win;
  const mac = diskRequirementBytes(d.mac_requirements);
  if (mac) disk.mac = mac;
  if (disk.windows || disk.mac) meta.diskRequirement = disk;
  return meta;
}

type Requirements = { minimum?: string; recommended?: string };
// Unités binaires, comme l'affichage d'ArcadeX et de l'Explorateur Windows : « 32 Go » s'affiche « 32 Go ».
const UNIT: Record<string, number> = { k: 1024, m: 1024 ** 2, g: 1024 ** 3, t: 1024 ** 4 };

/**
 * Espace disque des « configurations requises » de la boutique (HTML), en octets :
 * « <strong>Disque dur :</strong> 32 Go d'espace disque disponible », « Storage: 85 GB available space »…
 * La valeur recommandée (souvent plus grande) l'emporte sur la minimale.
 */
export function diskRequirementBytes(req: Requirements | unknown[] | undefined): number | undefined {
  if (!req || Array.isArray(req)) return undefined;
  let best: number | undefined;
  for (const html of [req.minimum, req.recommended]) {
    if (typeof html !== 'string') continue;
    const m = /<strong>\s*(?:Espace disque|Disque dur|Stockage|Espace de stockage|Storage|Hard Drive|Hard Disk(?: Space)?|Disk Space)[^<]*<\/strong>\s*([\d\s.,\u00a0]+)\s*([kKmMgGtT])(?:o|B|b)/i.exec(html);
    if (!m) continue;
    const n = Number(m[1].replace(/[\s\u00a0]/g, '').replace(',', '.'));
    if (!Number.isFinite(n) || n <= 0) continue;
    const bytes = Math.round(n * UNIT[m[2].toLowerCase()]);
    if (best === undefined || bytes > best) best = bytes;
  }
  return best;
}

// ---- n° 66 : prix et DLC ------------------------------------------------------------------------

interface PriceOverview { currency?: string; initial?: number; final?: number; discount_percent?: number }

function toPrice(p: PriceOverview | undefined, free?: boolean): Price | null {
  if (free) return { currency: STORE_CURRENCY, initial: 0, final: 0, discount: 0, free: true };
  if (!p || typeof p.final !== 'number' || typeof p.currency !== 'string') return null;
  // Jeu offert pour une durée limitée : Steam garde `final` au prix normal mais annonce −100 % (« Free »).
  const final = (p.discount_percent ?? 0) >= 100 ? 0 : p.final;
  return { currency: p.currency, initial: typeof p.initial === 'number' ? p.initial : p.final, final, discount: p.discount_percent ?? 0 };
}

/** Prix actuels de plusieurs jeux (100 par appel, filtre `price_overview` de la boutique). */
export async function getPrices(
  appIds: readonly string[],
  fetch: <T>(url: string) => Promise<T> = (url) => fetchJson(url),
  limiter: RateLimiter = storeLimiter,
  opts: { urgent?: boolean } = {},
): Promise<Map<string, Price | null>> {
  const out = new Map<string, Price | null>();
  const ids = [...new Set(appIds.filter((id) => /^\d+$/.test(id)))];
  for (let i = 0; i < ids.length; i += 100) {
    const batch = ids.slice(i, i + 100);
    type E = { success?: boolean; data?: { price_overview?: PriceOverview } | [] };
    let r: Record<string, E>;
    try {
      r = await limiter.schedule(() => fetch<Record<string, E>>(`${STORE}?${qs({ appids: batch.join(','), cc: STORE_COUNTRY, filters: 'price_overview' })}`), opts);
    } catch {
      continue;
    }
    for (const id of batch) {
      const e = r[id];
      if (!e?.success) continue;
      const data = Array.isArray(e.data) ? undefined : e.data;
      out.set(id, toPrice(data?.price_overview));
    }
  }
  return out;
}

/** DLC d'un jeu (nom, image, prix) depuis la boutique Steam. */
export async function getDlcs(appId: string, fetch: <T>(url: string) => Promise<T> = (url) => fetchJson(url)): Promise<Dlc[]> {
  type R = { status?: number; dlc?: { id?: number; name?: string; header_image?: string; price_overview?: PriceOverview; is_free?: boolean; release_date?: { steam?: string } }[] };
  const r = await fetch<R>(`https://store.steampowered.com/api/dlcforapp/?${qs({ appid: appId, cc: STORE_COUNTRY, l: steamLanguage() })}`);
  if (r.status !== 1 || !Array.isArray(r.dlc)) return [];
  return r.dlc
    .filter((d) => typeof d.id === 'number' && typeof d.name === 'string')
    .map((d) => {
      const out: Dlc = { id: String(d.id), name: decodeEntities(d.name!) };
      if (d.header_image?.startsWith('https://')) out.image = d.header_image;
      const price = toPrice(d.price_overview, d.is_free);
      if (price) out.price = price;
      const sec = Number(d.release_date?.steam);
      if (sec > 0) out.releaseDate = new Date(sec * 1000).toISOString();
      return out;
    });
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
    const input = { ids: batch.map((appid) => ({ appid: Number(appid) })), context: { language: steamLanguage(), country_code: STORE_COUNTRY }, data_request: { include_assets: true } };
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

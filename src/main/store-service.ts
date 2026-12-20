import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { EpicFreeGame, GameMeta, Price, SteamSpecialDeal } from '@shared/types';
import {
  bestOffer,
  compareOffers,
  hideOwned,
  normalizeStoreTitle,
  steamFallbackAppId,
  type StoreBundle,
  type StoreBundles,
  type StoreDealsPage,
  type StoreDealsQuery,
  type StoreFreeGame,
  type StoreFreeGames,
  type StoreFriendDeal,
  type StoreFriendDeals,
  type StoreGameDetail,
  type StoreGameSummary,
  type StoreOffer,
  type StoreSearchResult,
  type StoreShop,
} from '@shared/store';
import { fetchJson, RateLimiter } from './http';

/**
 * Boutique (maquette « Vitrine », 2026-12-20).
 *
 * Toutes les données de prix viennent d'IsThereAnyDeal (API v2, prix en dollars canadiens), avec la
 * clé que l'utilisateur colle dans les réglages. Sans clé, repli sur ce qui est public : recherche et
 * prix de la boutique Steam, soldes Steam, jeux gratuits Epic.
 *
 * Rien n'est chargé tant que la boutique n'est pas ouverte. Chaque réponse est gardée (mémoire et
 * disque `cache/store.json`) : prix 2 à 6 h, fiches 7 jours, correspondances AppID → jeu pour toujours.
 */

const API = 'https://api.isthereanydeal.com';
const COUNTRY = 'CA';
const H = 60 * 60_000;
const TTL = {
  search: 1 * H,
  prices: 2 * H,
  deals: 3 * H,
  free: 1 * H,
  bundles: 6 * H,
  info: 7 * 24 * H,
  shops: 7 * 24 * H,
  friends: 6 * H,
} as const;
const MAX_ENTRIES = 400;
const FRIEND_GAMES_MAX = 200;

export interface StoreFriendsInput {
  /** AppID Steam → amis qui le possèdent. */
  byApp: Map<string, string[]>;
  /** Nom du jeu (AppID → titre), quand connu. */
  names: Map<string, string>;
}

export interface StoreServiceDeps {
  cacheFile: string;
  apiKey: () => Promise<string | undefined>;
  /** Titres des jeux possédés (toutes plateformes) : cachés des soldes et de la recherche. */
  ownedTitles: () => Promise<string[]>;
  /** AppID Steam possédés. */
  ownedAppIds: () => Promise<string[]>;
  friends: () => Promise<StoreFriendsInput | null>;
  epicFree: () => Promise<EpicFreeGame[]>;
  steamSpecials: () => Promise<SteamSpecialDeal[]>;
  steamPrices: (appIds: string[]) => Promise<Map<string, Price | null>>;
  steamDetails: (appId: string) => Promise<GameMeta | null>;
  get?: <T>(url: string, headers: Record<string, string>) => Promise<T>;
  post?: <T>(url: string, body: unknown, headers: Record<string, string>) => Promise<T>;
  now?: () => number;
}

interface CacheEntry {
  at: number;
  value: unknown;
}

interface RawMoney {
  amount?: number;
  amountInt?: number;
  currency?: string;
}
interface RawDeal {
  shop?: { id?: number; name?: string };
  price?: RawMoney;
  regular?: RawMoney;
  cut?: number;
  url?: string;
  expiry?: string | null;
  storeLow?: RawMoney | null;
  historyLow?: RawMoney | null;
}
interface RawAssets {
  boxart?: string;
  banner145?: string;
  banner300?: string;
  banner400?: string;
  banner600?: string;
}
interface RawGame {
  id?: string;
  title?: string;
  type?: string | null;
  mature?: boolean;
  assets?: RawAssets;
}
interface RawPrices {
  id?: string;
  historyLow?: { all?: RawMoney | null } | null;
  deals?: RawDeal[];
}
interface RawInfo extends RawGame {
  appid?: number | null;
  tags?: string[];
  releaseDate?: string | null;
  developers?: { name?: string }[];
  publishers?: { name?: string }[];
  reviews?: { score?: number; source?: string; count?: number }[];
}
interface RawBundle {
  id?: number | string;
  title?: string;
  page?: { name?: string };
  url?: string;
  details?: string;
  isMature?: boolean;
  expiry?: string | null;
  counts?: { games?: number };
  tiers?: { price?: RawMoney; games?: { id?: string; title?: string }[] }[];
}

const cents = (m: RawMoney | null | undefined): number | null => {
  if (!m) return null;
  if (typeof m.amountInt === 'number' && Number.isFinite(m.amountInt)) return Math.round(m.amountInt);
  if (typeof m.amount === 'number' && Number.isFinite(m.amount)) return Math.round(m.amount * 100);
  return null;
};

const isHttps = (u: unknown): u is string => typeof u === 'string' && u.startsWith('https://');

export function pickAsset(a: RawAssets | undefined): string | undefined {
  if (!a) return undefined;
  for (const k of ['banner400', 'banner300', 'banner600', 'banner145', 'boxart'] as const) if (isHttps(a[k])) return a[k];
  return undefined;
}

/** Une offre IsThereAnyDeal → `StoreOffer` (null si incomplète). */
export function parseDeal(d: RawDeal | undefined): StoreOffer | null {
  if (!d?.shop || typeof d.shop.id !== 'number' || !d.shop.name || !isHttps(d.url)) return null;
  const price = cents(d.price);
  if (price == null || price < 0) return null;
  const regular = Math.max(cents(d.regular) ?? price, price);
  const offer: StoreOffer = {
    shopId: d.shop.id,
    shop: d.shop.name,
    price,
    regular,
    cut: typeof d.cut === 'number' ? Math.max(0, Math.min(100, Math.round(d.cut))) : regular > 0 ? Math.round((1 - price / regular) * 100) : 0,
    currency: d.price?.currency || 'CAD',
    url: d.url,
  };
  if (d.expiry) offer.expiry = d.expiry;
  const low = cents(d.storeLow);
  if (low != null) offer.storeLow = low;
  return offer;
}

/** Réponse de `games/prices/v3` → offres triées et plus bas historique, par jeu. */
export function parsePrices(raw: unknown): Map<string, { offers: StoreOffer[]; historyLow: number | null; currency: string }> {
  const out = new Map<string, { offers: StoreOffer[]; historyLow: number | null; currency: string }>();
  if (!Array.isArray(raw)) return out;
  for (const p of raw as RawPrices[]) {
    if (!p?.id) continue;
    // Une boutique en double (édition standard et deluxe) : on garde l'offre la moins chère.
    const byShop = new Map<number, StoreOffer>();
    for (const d of p.deals ?? []) {
      const o = parseDeal(d);
      if (!o) continue;
      const prev = byShop.get(o.shopId);
      if (!prev || compareOffers(o, prev) < 0) byShop.set(o.shopId, o);
    }
    const offers = [...byShop.values()].sort(compareOffers);
    out.set(p.id, { offers, historyLow: cents(p.historyLow?.all), currency: p.historyLow?.all?.currency || offers[0]?.currency || 'CAD' });
  }
  return out;
}

/** Réponse de `deals/v2` → jeux en solde. */
export function parseDealsList(raw: unknown): { games: StoreGameSummary[]; nextOffset: number | null } {
  const r = raw as { list?: (RawGame & { deal?: RawDeal })[]; hasMore?: boolean; nextOffset?: number };
  const games: StoreGameSummary[] = [];
  for (const it of r?.list ?? []) {
    if (!it?.id || !it.title || it.mature) continue;
    const best = parseDeal(it.deal);
    if (!best) continue;
    const g: StoreGameSummary = { id: it.id, title: it.title, best, historyLow: cents(it.deal?.historyLow) };
    const img = pickAsset(it.assets);
    if (img) g.image = img;
    games.push(g);
  }
  return { games, nextOffset: r?.hasMore && typeof r.nextOffset === 'number' ? r.nextOffset : null };
}

export function parseBundles(raw: unknown, nowMs: number): StoreBundle[] {
  if (!Array.isArray(raw)) return [];
  const out: StoreBundle[] = [];
  for (const b of raw as RawBundle[]) {
    if (b?.id == null || !b.title || b.isMature) continue;
    if (b.expiry && Date.parse(b.expiry) <= nowMs) continue;
    const url = isHttps(b.url) ? b.url : isHttps(b.details) ? b.details : null;
    if (!url) continue;
    const tiers = (b.tiers ?? [])
      .map((t) => ({
        price: cents(t.price) ?? 0,
        currency: t.price?.currency || 'CAD',
        games: (t.games ?? []).filter((g): g is { id: string; title: string } => !!g?.id && !!g.title).map((g) => ({ id: g.id, title: g.title })),
      }))
      .filter((t) => t.games.length > 0)
      .sort((a, b2) => a.price - b2.price);
    if (tiers.length === 0) continue;
    const ids = new Set(tiers.flatMap((t) => t.games.map((g) => g.id)));
    out.push({ id: String(b.id), title: b.title, shop: b.page?.name || '—', url, expiry: b.expiry ?? null, tiers, gameCount: b.counts?.games ?? ids.size });
  }
  return out;
}

const steamPriceToOffer = (appId: string, p: Price): StoreOffer => ({
  shopId: 61,
  shop: 'Steam',
  price: p.free ? 0 : p.final,
  regular: p.initial,
  cut: p.discount,
  currency: p.currency || 'CAD',
  url: `https://store.steampowered.com/app/${appId}`,
});

const steamHeader = (appId: string) => `https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/header.jpg`;

/** Réponse de la recherche publique Steam (`storesearch`) → résultats de repli sans clé. */
export function parseSteamSearch(raw: unknown): StoreGameSummary[] {
  const items = (raw as { items?: { id?: number; name?: string; type?: string; price?: { currency?: string; initial?: number; final?: number } }[] })?.items ?? [];
  const out: StoreGameSummary[] = [];
  for (const it of items) {
    if (typeof it.id !== 'number' || !it.name) continue;
    if (it.type && it.type !== 'app') continue;
    const appId = String(it.id);
    const g: StoreGameSummary = { id: `steam:${appId}`, title: it.name, appId, image: steamHeader(appId), offerCount: 1 };
    if (it.price && typeof it.price.final === 'number') {
      const initial = typeof it.price.initial === 'number' && it.price.initial >= it.price.final ? it.price.initial : it.price.final;
      g.best = steamPriceToOffer(appId, {
        currency: it.price.currency || 'CAD',
        initial,
        final: it.price.final,
        discount: initial > 0 ? Math.round((1 - it.price.final / initial) * 100) : 0,
      });
    }
    out.push(g);
  }
  return out;
}

export class StoreService {
  private cache: Record<string, CacheEntry> | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly limiter = new RateLimiter(120);
  private readonly now: () => number;
  private readonly inflight = new Map<string, Promise<unknown>>();

  constructor(private readonly deps: StoreServiceDeps) {
    this.now = deps.now ?? (() => Date.now());
  }

  // ---- outils --------------------------------------------------------------------------------

  private async loadCache(): Promise<Record<string, CacheEntry>> {
    if (this.cache) return this.cache;
    try {
      const raw = JSON.parse(await readFile(this.deps.cacheFile, 'utf8')) as unknown;
      this.cache = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, CacheEntry>) : {};
    } catch {
      this.cache = {};
    }
    return this.cache;
  }

  private scheduleSave(): void {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      void this.flush();
    }, 1500);
    this.saveTimer.unref?.();
  }

  /** Écrit le cache sur disque (appelé tout seul ; exposé pour les tests). */
  async flush(): Promise<void> {
    if (!this.cache) return;
    const entries = Object.entries(this.cache);
    if (entries.length > MAX_ENTRIES) {
      entries.sort((a, b) => b[1].at - a[1].at);
      this.cache = Object.fromEntries(entries.slice(0, MAX_ENTRIES));
    }
    try {
      await mkdir(path.dirname(this.deps.cacheFile), { recursive: true });
      const tmp = `${this.deps.cacheFile}.${process.pid}.tmp`;
      await writeFile(tmp, JSON.stringify(this.cache), 'utf8');
      await rename(tmp, this.deps.cacheFile);
    } catch {
      /* cache seulement : jamais bloquant */
    }
  }

  /** Valeur en cache si fraîche ; sinon `load()` (une seule requête à la fois par clé). Échec : ancienne valeur si elle existe. */
  private async cached<T>(key: string, ttl: number, load: () => Promise<T>): Promise<T> {
    const cache = await this.loadCache();
    const hit = cache[key];
    if (hit && this.now() - hit.at < ttl) return hit.value as T;
    const running = this.inflight.get(key);
    if (running) return running as Promise<T>;
    const p = (async () => {
      try {
        const value = await load();
        cache[key] = { at: this.now(), value };
        this.scheduleSave();
        return value;
      } catch (e) {
        if (hit) return hit.value as T;
        throw e;
      } finally {
        this.inflight.delete(key);
      }
    })();
    this.inflight.set(key, p);
    return p;
  }

  private headers(key: string): Record<string, string> {
    return { 'ITAD-API-Key': key };
  }

  private get<T>(url: string, key: string): Promise<T> {
    const h = this.headers(key);
    return this.limiter.schedule(() => (this.deps.get ? this.deps.get<T>(url, h) : fetchJson<T>(url, { headers: h })));
  }

  private post<T>(url: string, body: unknown, key: string): Promise<T> {
    const h = { ...this.headers(key), 'content-type': 'application/json' };
    return this.limiter.schedule(() =>
      this.deps.post ? this.deps.post<T>(url, body, h) : fetchJson<T>(url, { method: 'POST', headers: h, body: JSON.stringify(body) }),
    );
  }

  private async key(): Promise<string | undefined> {
    const k = (await this.deps.apiKey().catch(() => undefined))?.trim();
    return k || undefined;
  }

  private async ownedSet(): Promise<Set<string>> {
    const titles = await this.deps.ownedTitles().catch(() => [] as string[]);
    return new Set(titles.map(normalizeStoreTitle).filter(Boolean));
  }

  /** Prix de plusieurs jeux IsThereAnyDeal (par lots de 200), chacun gardé 2 h. */
  private async prices(ids: string[], key: string): Promise<Map<string, { offers: StoreOffer[]; historyLow: number | null; currency: string }>> {
    const cache = await this.loadCache();
    const out = new Map<string, { offers: StoreOffer[]; historyLow: number | null; currency: string }>();
    const missing: string[] = [];
    for (const id of new Set(ids)) {
      const hit = cache[`p:${id}`];
      if (hit && this.now() - hit.at < TTL.prices) out.set(id, hit.value as { offers: StoreOffer[]; historyLow: number | null; currency: string });
      else missing.push(id);
    }
    for (let i = 0; i < missing.length; i += 200) {
      const batch = missing.slice(i, i + 200);
      try {
        const parsed = parsePrices(await this.post<unknown>(`${API}/games/prices/v3?country=${COUNTRY}`, batch, key));
        for (const id of batch) {
          const v = parsed.get(id) ?? { offers: [], historyLow: null, currency: 'CAD' };
          cache[`p:${id}`] = { at: this.now(), value: v };
          out.set(id, v);
        }
        this.scheduleSave();
      } catch {
        for (const id of batch) {
          const old = cache[`p:${id}`];
          if (old) out.set(id, old.value as { offers: StoreOffer[]; historyLow: number | null; currency: string });
        }
      }
    }
    return out;
  }

  // ---- recherche -----------------------------------------------------------------------------

  async search(query: string): Promise<StoreSearchResult> {
    const q = query.trim().replace(/\s+/g, ' ').slice(0, 80);
    if (q.length < 2) return { status: 'ok', games: [] };
    const key = await this.key();
    const owned = await this.ownedSet();
    try {
      if (!key) {
        const games = await this.cached(`s:steam:${q.toLowerCase()}`, TTL.search, async () =>
          parseSteamSearch(await fetchJson(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(q)}&cc=${COUNTRY}&l=french`)),
        );
        return { status: 'no-key', games: hideOwned(games, owned).slice(0, 6) };
      }
      const found = await this.cached(`s:${q.toLowerCase()}`, TTL.search, async () => {
        const raw = await this.get<RawGame[]>(`${API}/games/search/v1?title=${encodeURIComponent(q)}&results=12`, key);
        return (Array.isArray(raw) ? raw : [])
          .filter((g) => g?.id && g.title && !g.mature)
          .map((g) => ({ id: g.id as string, title: g.title as string, type: g.type ?? 'game', image: pickAsset(g.assets) }));
      });
      // Les jeux d'abord, puis les DLC et le reste ; seulement ce qui n'est pas déjà dans la bibliothèque.
      const list = hideOwned(found, owned)
        .sort((a, b) => Number(a.type !== 'game') - Number(b.type !== 'game'))
        .slice(0, 6);
      const prices = await this.prices(
        list.map((g) => g.id),
        key,
      );
      const games = list.map((g) => {
        const p = prices.get(g.id);
        const s: StoreGameSummary = { id: g.id, title: g.title, best: p ? bestOffer(p.offers) : null, offerCount: p?.offers.length ?? 0, historyLow: p?.historyLow ?? null };
        if (g.image) s.image = g.image;
        return s;
      });
      return { status: 'ok', games };
    } catch {
      return { status: 'error', games: [] };
    }
  }

  // ---- fiche ---------------------------------------------------------------------------------

  async details(id: string): Promise<StoreGameDetail> {
    const empty = (status: StoreGameDetail['status'], title = ''): StoreGameDetail => ({
      status,
      id,
      title,
      screenshots: [],
      tags: [],
      developers: [],
      publishers: [],
      reviews: [],
      offers: [],
      bundles: [],
    });
    const fallbackApp = steamFallbackAppId(id);
    const key = await this.key();
    if (fallbackApp || !key) {
      if (!fallbackApp) return empty('no-key');
      return this.steamDetail(id, fallbackApp, key ? 'ok' : 'no-key');
    }
    try {
      const info = await this.cached(`i:${id}`, TTL.info, () => this.get<RawInfo>(`${API}/games/info/v2?id=${encodeURIComponent(id)}`, key));
      if (!info?.id || !info.title) return empty('error');
      const [prices, bundles] = await Promise.all([
        this.prices([id], key),
        this.cached(`gb:${id}`, TTL.bundles, async () =>
          parseBundles(await this.get<unknown>(`${API}/games/bundles/v2?id=${encodeURIComponent(id)}&country=${COUNTRY}`, key), this.now()),
        ).catch(() => [] as StoreBundle[]),
      ]);
      const appId = typeof info.appid === 'number' && info.appid > 0 ? String(info.appid) : undefined;
      const meta = appId ? await this.deps.steamDetails(appId).catch(() => null) : null;
      const p = prices.get(id);
      const detail: StoreGameDetail = {
        status: 'ok',
        id,
        title: info.title,
        screenshots: meta?.screenshots?.slice(0, 6) ?? [],
        tags: (info.tags ?? []).filter((t) => typeof t === 'string').slice(0, 6),
        developers: (info.developers ?? []).map((d) => d.name).filter((n): n is string => !!n),
        publishers: (info.publishers ?? []).map((d) => d.name).filter((n): n is string => !!n),
        reviews: (info.reviews ?? [])
          .filter((r) => typeof r.score === 'number' && !!r.source)
          .map((r) => ({ source: r.source as string, score: r.score as number, ...(typeof r.count === 'number' ? { count: r.count } : {}) })),
        offers: p?.offers ?? [],
        historyLow: p?.historyLow != null ? { price: p.historyLow, currency: p.currency } : null,
        bundles: bundles.map((b) => ({ id: b.id, title: b.title, shop: b.shop, url: b.url })),
      };
      const image = appId ? steamHeader(appId) : pickAsset(info.assets);
      if (image) detail.image = image;
      if (appId) detail.appId = appId;
      if (info.releaseDate) detail.releaseDate = info.releaseDate;
      if (meta?.description) detail.description = meta.description;
      return detail;
    } catch {
      return empty('error');
    }
  }

  private async steamDetail(id: string, appId: string, status: StoreGameDetail['status']): Promise<StoreGameDetail> {
    const meta = await this.deps.steamDetails(appId).catch(() => null);
    if (!meta) return { status: 'error', id, title: '', screenshots: [], tags: [], developers: [], publishers: [], reviews: [], offers: [], bundles: [] };
    const price = meta.price ?? null;
    const detail: StoreGameDetail = {
      status,
      id,
      appId,
      // Le titre vient de la liste (recherche, soldes) : la fiche Steam ne le donne pas ici.
      title: '',
      image: steamHeader(appId),
      screenshots: meta.screenshots.slice(0, 6),
      tags: [...meta.genres, ...meta.tags].slice(0, 6),
      developers: meta.developer ? [meta.developer] : [],
      publishers: meta.publisher ? [meta.publisher] : [],
      reviews: [],
      offers: price ? [steamPriceToOffer(appId, price)] : [],
      historyLow: null,
      bundles: [],
    };
    if (meta.description) detail.description = meta.description;
    if (meta.releaseYear) detail.releaseDate = String(meta.releaseYear);
    return detail;
  }

  // ---- soldes --------------------------------------------------------------------------------

  async shops(): Promise<StoreShop[]> {
    const key = await this.key();
    if (!key) return [];
    try {
      return await this.cached('shops', TTL.shops, async () => {
        const raw = await this.get<{ id?: number; title?: string; deals?: number }[]>(`${API}/service/shops/v1?country=${COUNTRY}`, key);
        return (Array.isArray(raw) ? raw : [])
          .filter((s) => typeof s.id === 'number' && !!s.title && (s.deals ?? 0) > 0)
          .map((s) => ({ id: s.id as number, title: s.title as string, deals: s.deals ?? 0 }))
          .sort((a, b) => b.deals - a.deals);
      });
    } catch {
      return [];
    }
  }

  async deals(query: StoreDealsQuery = {}): Promise<StoreDealsPage> {
    const key = await this.key();
    const owned = await this.ownedSet();
    const minCut = Math.max(0, Math.min(99, Math.round(query.minCut ?? 0)));
    if (!key) {
      const specials = await this.deps.steamSpecials().catch(() => [] as SteamSpecialDeal[]);
      const games = specials
        .map<StoreGameSummary>((d) => ({ id: `steam:${d.id}`, title: d.title, appId: d.id, image: d.image ?? steamHeader(d.id), best: steamPriceToOffer(d.id, d.price), offerCount: 1 }))
        .filter((g) => (g.best?.cut ?? 0) >= minCut);
      return { status: 'no-key', games: hideOwned(games, owned), nextOffset: null };
    }
    const offset = Math.max(0, Math.floor(query.offset ?? 0));
    const shops = [...new Set((query.shops ?? []).filter((n) => Number.isInteger(n) && n > 0))].sort((a, b) => a - b);
    const url = `${API}/deals/v2?country=${COUNTRY}&limit=60&offset=${offset}&sort=-cut${shops.length ? `&shops=${shops.join(',')}` : ''}`;
    try {
      const page = await this.cached(`d:${shops.join(',')}:${offset}`, TTL.deals, async () => parseDealsList(await this.get<unknown>(url, key)));
      const games = hideOwned(page.games, owned).filter((g) => (g.best?.cut ?? 0) >= minCut);
      // Tri par rabais décroissant : une page entière sous le minimum veut dire qu'il n'y a plus rien à charger.
      const lastCut = page.games[page.games.length - 1]?.best?.cut ?? 0;
      return { status: 'ok', games, nextOffset: lastCut < minCut ? null : page.nextOffset };
    } catch {
      return { status: 'error', games: [], nextOffset: null };
    }
  }

  /** Jeux en solde que des amis possèdent déjà (et pas toi), du plus partagé au moins partagé. */
  async friendDeals(): Promise<StoreFriendDeals> {
    const friends = await this.deps.friends().catch(() => null);
    if (!friends || friends.byApp.size === 0) return { status: 'no-friends', games: [] };
    const ownedApps = new Set(await this.deps.ownedAppIds().catch(() => [] as string[]));
    const owned = await this.ownedSet();
    const candidates = [...friends.byApp.entries()]
      .filter(([appId, ids]) => ids.length > 0 && !ownedApps.has(appId) && !owned.has(normalizeStoreTitle(friends.names.get(appId) ?? '')))
      .sort((a, b) => b[1].length - a[1].length)
      .slice(0, FRIEND_GAMES_MAX);
    if (candidates.length === 0) return { status: 'ok', games: [] };
    const key = await this.key();
    const status: StoreFriendDeals['status'] = key ? 'ok' : 'no-key';
    try {
      const games = await this.cached(`fd:${key ? 'itad' : 'steam'}:${candidates.map(([a]) => a).join(',').length}:${candidates[0][0]}`, TTL.friends, async () => {
        const out: StoreFriendDeal[] = [];
        if (key) {
          const ids = await this.lookupSteam(
            candidates.map(([a]) => a),
            key,
          );
          const prices = await this.prices([...ids.values()], key);
          for (const [appId, friendIds] of candidates) {
            const gid = ids.get(appId);
            const p = gid ? prices.get(gid) : undefined;
            const best = p ? bestOffer(p.offers) : null;
            if (!gid || !best || best.cut <= 0) continue;
            out.push({ id: gid, appId, title: friends.names.get(appId) ?? appId, image: steamHeader(appId), best, offerCount: p?.offers.length ?? 0, historyLow: p?.historyLow ?? null, friendIds });
          }
        } else {
          const prices = await this.deps.steamPrices(candidates.map(([a]) => a));
          for (const [appId, friendIds] of candidates) {
            const p = prices.get(appId);
            if (!p || p.discount <= 0) continue;
            out.push({ id: `steam:${appId}`, appId, title: friends.names.get(appId) ?? appId, image: steamHeader(appId), best: steamPriceToOffer(appId, p), offerCount: 1, friendIds });
          }
        }
        return out;
      });
      return { status, games: games.filter((g) => g.title !== g.appId) };
    } catch {
      return { status: 'error', games: [] };
    }
  }

  /** AppID Steam → jeu IsThereAnyDeal (correspondance gardée pour toujours). */
  private async lookupSteam(appIds: string[], key: string): Promise<Map<string, string>> {
    const cache = await this.loadCache();
    const out = new Map<string, string>();
    const missing: string[] = [];
    for (const a of appIds) {
      const hit = cache[`l:${a}`];
      if (hit) {
        if (typeof hit.value === 'string') out.set(a, hit.value);
      } else missing.push(a);
    }
    for (let i = 0; i < missing.length; i += 200) {
      const batch = missing.slice(i, i + 200);
      try {
        const r = await this.post<Record<string, string | null>>(`${API}/lookup/id/shop/61/v1`, batch.map((a) => `app/${a}`), key);
        for (const a of batch) {
          const v = r?.[`app/${a}`];
          cache[`l:${a}`] = { at: this.now(), value: typeof v === 'string' && v ? v : null };
          if (typeof v === 'string' && v) out.set(a, v);
        }
        this.scheduleSave();
      } catch {
        /* réessayé au prochain affichage */
      }
    }
    return out;
  }

  // ---- gratuits ------------------------------------------------------------------------------

  async freeGames(): Promise<StoreFreeGames> {
    const epic = await this.deps.epicFree().catch(() => [] as EpicFreeGame[]);
    const games: StoreFreeGame[] = epic.map((g) => {
      const f: StoreFreeGame = { id: `epic:${g.id}`, title: g.title, shop: 'Epic Games Store', url: g.url, startsAt: g.startsAt ?? null, endsAt: g.endsAt ?? null };
      if (g.image) f.image = g.image;
      if (g.upcoming) f.upcoming = true;
      return f;
    });
    const key = await this.key();
    if (!key) return { status: 'no-key', games };
    try {
      const others = await this.cached('free', TTL.free, async () => {
        const page = parseDealsList(await this.get<unknown>(`${API}/deals/v2?country=${COUNTRY}&limit=60&sort=price`, key));
        return page.games
          .filter((g) => g.best && g.best.price === 0 && g.best.regular > 0 && !/epic/i.test(g.best.shop))
          .map<StoreFreeGame>((g) => {
            const best = g.best as StoreOffer;
            const f: StoreFreeGame = { id: g.id, title: g.title, shop: best.shop, url: best.url, endsAt: best.expiry ?? null, regular: best.regular, currency: best.currency };
            if (g.image) f.image = g.image;
            return f;
          });
      });
      const seen = new Set(games.map((g) => normalizeStoreTitle(g.title)));
      for (const g of others) if (!seen.has(normalizeStoreTitle(g.title))) games.push(g);
      return { status: 'ok', games };
    } catch {
      return { status: 'error', games };
    }
  }

  // ---- bundles -------------------------------------------------------------------------------

  async bundles(): Promise<StoreBundles> {
    const key = await this.key();
    if (!key) return { status: 'no-key', bundles: [] };
    try {
      const bundles = await this.cached('bundles', TTL.bundles, async () =>
        parseBundles(await this.get<unknown>(`${API}/bundles/v1?country=${COUNTRY}&limit=50`, key), this.now()),
      );
      return { status: 'ok', bundles: bundles.filter((b) => !b.expiry || Date.parse(b.expiry) > this.now()) };
    } catch {
      return { status: 'error', bundles: [] };
    }
  }

  /** Jeux IsThereAnyDeal d'une liste d'AppID Steam (pour relier la liste de souhaits aux bundles et aux prix). */
  async idsForSteamApps(appIds: string[]): Promise<Map<string, string>> {
    const key = await this.key();
    if (!key) return new Map();
    return this.lookupSteam(
      appIds.filter((a) => /^\d+$/.test(a)),
      key,
    );
  }

  /** Meilleures offres, toutes boutiques, pour des jeux IsThereAnyDeal. */
  async bestOffers(ids: string[]): Promise<Map<string, StoreOffer | null>> {
    const key = await this.key();
    const out = new Map<string, StoreOffer | null>();
    if (!key || ids.length === 0) return out;
    const prices = await this.prices(ids, key);
    for (const id of ids) out.set(id, bestOffer(prices.get(id)?.offers ?? []));
    return out;
  }
}

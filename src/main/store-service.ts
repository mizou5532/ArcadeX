import { createHash } from 'node:crypto';
import { readFile, rm } from 'node:fs/promises';
import { getLanguage } from '@shared/i18n';
import type { EpicFreeGame, GameMeta, Price, SteamSpecialDeal } from '@shared/types';
import {
  bestOffer,
  bundleGames,
  cheapSharkGameId,
  compareOffers,
  compareOffersExactFirst,
  dedupeEditions,
  editionKey,
  hideOwned,
  isOfficialShop,
  normalizeOutlierRegulars,
  normalizeStoreTitle,
  titleMatchesQuery,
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
import { fetchJson, fetchText, RateLimiter } from './http';
import { isAllowedExternalLink } from './navigation';
import { writeFileAtomic } from './storage';
import {
  CHEAPSHARK_API,
  GAMERPOWER_FREE_URL,
  ITAD_BUNDLES_RSS_URL,
  PUBLIC_USER_AGENT,
  gogCatalogUrl,
  matchMicrosoftProduct,
  matchUbisoftProduct,
  microsoftProductsUrl,
  microsoftSearchUrl,
  parseMicrosoftProducts,
  parseMicrosoftSearch,
  type MicrosoftProduct,
  parseGogCatalogMatch,
  parseUbisoftSearch,
  ubisoftSearchQuery,
  ubisoftSearchUrl,
  type UbisoftProduct,
  type GogExactPrice,
  parseCheapSharkDeals,
  parseCheapSharkGameDetail,
  parseCheapSharkSearch,
  parseCheapSharkStores,
  parseGamerPowerGiveaways,
  parseItadBundlesRss,
  type ParsedCheapSharkGame,
  type RawCheapSharkDeal,
  type RawCheapSharkGameEntry,
  parseSteamItems,
  steamItemsUrl,
  type SteamItemInfo,
} from './store-public';
import { dealScore, hiddenReason } from '@shared/store-rank';
import { betterStoreArt, msArtProductsUrl, msArtSearchUrl, parseMsArtProducts, parseMsArtSearch, storeArtScore, MS_ART_BATCH_MAX } from './store-art';
import { FEED_DEALS_PAGES, FEED_FORMAT, applyEpicPrices, isFreshFeed, type FeedDealsPage, type FeedEpicPrices, type FeedMeta } from '@shared/store-feed';

/**
 * Boutique (maquette « Vitrine », 2026-12-20).
 *
 * Par défaut (sans aucune clé) :
 * - Soldes, recherche et comparaison multi-boutiques officielles via CheapShark (prix hors Steam
 *   convertis en CAD estimé au taux quotidien de la Banque du Canada ; Steam en vrais CAD)
 * - Jeux gratuits via Epic + GamerPower (Steam, GOG, Epic, Ubisoft, itch.io…)
 * - Bundles actifs via le fil RSS public en CAD d'IsThereAnyDeal (Humble, Fanatical…)
 *
 * Si une clé IsThereAnyDeal est configurée dans les Réglages, l'API v2 IsThereAnyDeal prend le
 * relais avec des prix canadiens exacts sur toutes les boutiques.
 *
 * Rien n'est chargé tant que la boutique n'a jamais été ouverte (ensuite, la 1re page des Soldes se prépare peu après le démarrage). Chaque réponse est gardée (mémoire et
 * disque `cache/store.json`) : prix 12 h, fiches 7 jours, correspondances AppID → jeu pour toujours.
 */

const API = 'https://api.isthereanydeal.com';
const COUNTRY = 'CA';
const H = 60 * 60_000;
const TTL = {
  search: 1 * H,
  prices: 12 * H,
  deals: 3 * H,
  free: 1 * H,
  bundles: 6 * H,
  info: 7 * 24 * H,
  shops: 7 * 24 * H,
  friends: 6 * H,
  steamItems: 3 * 24 * H,
} as const;
/** Soldes mises en commun pour trier une page de l'appli (3 pages CheapShark de 60). */
const DEALS_POOL = 180;
/** Une page de Soldes déjà préparée s'affiche tout de suite jusqu'à 48 h, puis se met à jour en arrière-plan. */
const DEALS_MAX_STALE = 48 * H;
/** Recherches Steam par titre au plus par page (jeux vendus hors Steam). */
const STEAM_TITLE_LOOKUP_MAX = 30;
/** Fichiers du serveur maison : relus après 20 min, montrés tels quels jusqu'à 8 h (validité vérifiée à part). */
const FEED_TTL = 20 * 60_000;
const FEED_MAX_STALE = 8 * H;
const STEAM_TITLE_DEADLINE_MS = 4000;
const STEAM_ITEMS_KEY = 'l:steam-items';
const STEAM_TITLES_KEY = 'l:steam-titles';
/** Images trouvées par titre (jeux hors Steam ou sans image nette), gardées 7 jours (1 jour si rien trouvé). */
const ART_TITLES_KEY = 'l:art-titles';
const ART_MISS_TTL = 24 * H;
/** Titres cherchés au plus par appel (Steam puis Microsoft) ; le reste attend le prochain affichage. */
const ART_LOOKUP_MAX = 24;
const ART_FAIL_COOLDOWN_MS = 10 * 60_000;
/** Attente maximale pour les images : Soldes 1,5 s, recherche 2 s, fiche 2,5 s (le reste se finit en arrière-plan). */
// Attente maximale de l'image la première fois (ensuite, le cache répond tout de suite). Court : la vitesse passe avant.
const ART_DEADLINE = { deals: 800, search: 1200, detail: 1500, wishlist: 4000 } as const;
const MAX_ENTRIES = 400;
/** À augmenter quand le contenu du cache change de sens (0.3.79 : lanceurs seulement ; 0.3.80 : tri et ménage des Soldes). */
const CACHE_SCHEMA = 3;
const CACHE_SCHEMA_KEY = '__schema';
const FRIEND_GAMES_MAX = 200;
const CHEAPSHARK_FRIEND_MAX = 60;
/** Recherches GOG au plus par appel (le reste garde le prix estimé jusqu'au prochain affichage). */
const GOG_EXACT_MAX = 40;
const GOG_FAIL_COOLDOWN_MS = 10 * 60_000;
const GOG_DEADLINE_MS = 4000;
const isSteamShop = (o: StoreOffer) => o.shop.toLowerCase() === 'steam';
const isGogShop = (o: StoreOffer) => o.shop.toLowerCase() === 'gog';
const isUbisoftShop = (o: StoreOffer) => /^(?:ubisoft|uplay)/i.test(o.shop);
/** Recherches Ubisoft au plus par appel (une page par jeu de base, ~1 Mo chacune). */
const UBISOFT_EXACT_MAX = 12;
const UBISOFT_DEADLINE_MS = 4000;
const isMicrosoftShop = (o: StoreOffer) => /^(?:microsoft|xbox)/i.test(o.shop);
/** Microsoft Store PC : 1 recherche + 1 appel de détails, au plus 4 s en tout. Numéro de boutique IsThereAnyDeal. */
const MICROSOFT_DEADLINE_MS = 4000;
const MICROSOFT_SHOP_ID = 48;

export interface StoreFriendsInput {
  /** AppID Steam → amis qui le possèdent. */
  byApp: Map<string, string[]>;
  /** Nom du jeu (AppID → titre), quand connu. */
  names: Map<string, string>;
}

export interface StoreServiceDeps {
  cacheFile: string;
  apiKey: () => Promise<string | undefined>;
  /** Taux quotidien USD → CAD (Banque du Canada), utilisé en mode sans clé. */
  usdToCad?: () => Promise<number | null>;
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
  getText?: (url: string, headers: Record<string, string>) => Promise<string>;
  post?: <T>(url: string, body: unknown, headers: Record<string, string>) => Promise<T>;
  now?: () => number;
  /**
   * Relais du serveur maison (https://arcadex-boutique.pages.dev) : Soldes préparées d'avance
   * et vrais prix Epic. Vide : l'appli prépare tout elle-même, comme avant.
   */
  feedUrl?: string;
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
const isAllowedStoreUrl = (u: unknown): u is string => typeof u === 'string' && isAllowedExternalLink(u);

export function pickAsset(a: RawAssets | undefined): string | undefined {
  if (!a) return undefined;
  for (const k of ['banner400', 'banner300', 'banner600', 'banner145', 'boxart'] as const) if (isHttps(a[k])) return a[k];
  return undefined;
}

/** Une offre IsThereAnyDeal → `StoreOffer` (null si incomplète ou hors boutiques officielles). */
export function parseDeal(d: RawDeal | undefined): StoreOffer | null {
  if (!d?.shop || typeof d.shop.id !== 'number' || !d.shop.name || !isAllowedStoreUrl(d.url)) return null;
  // Comparateur : boutiques des lanceurs seulement (aucun revendeur de clés).
  if (!isOfficialShop(d.shop.name)) return null;
  const price = cents(d.price);
  if (price == null || price < 0) return null;
  const regular = Math.max(cents(d.regular) ?? price, price);
  const cut =
    typeof d.cut === 'number' && Number.isFinite(d.cut)
      ? Math.max(0, Math.min(100, Math.round(d.cut)))
      : regular > 0
        ? Math.round((1 - price / regular) * 100)
        : 0;
  const offer: StoreOffer = {
    shopId: d.shop.id,
    shop: d.shop.name,
    price,
    regular,
    cut,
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
    const url = isAllowedStoreUrl(b.url) ? b.url : isAllowedStoreUrl(b.details) ? b.details : null;
    if (!url) continue;
    const tiers = (b.tiers ?? [])
      .map((t) => {
        const price = cents(t.price);
        if (price == null || price < 0) return null;
        return {
          price,
          currency: t.price?.currency || 'CAD',
          games: (t.games ?? []).filter((g): g is { id: string; title: string } => !!g?.id && !!g.title).map((g) => ({ id: g.id, title: g.title })),
        };
      })
      .filter((t): t is NonNullable<typeof t> => t !== null && t.games.length > 0)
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
  price: p.free || p.discount >= 100 ? 0 : p.final,
  regular: p.initial,
  cut: p.discount,
  currency: p.currency || 'CAD',
  url: `https://store.steampowered.com/app/${appId}`,
});

const steamHeader = (appId: string) => `https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/header.jpg`;

/**
 * Faux si l'AppID de CheapShark est en fait un lot Steam (`/steam/subs/`, `/steam/bundles/`) : l'en-tête de
 * l'application du même numéro serait celle d'un autre jeu.
 */
const steamHeaderUsable = (g: { image?: string }): boolean => !g.image || !/\/steam\/(?:subs|bundles)\//.test(g.image);

/** Remplace l'offre Steam estimée (CheapShark) par le vrai prix canadien Steam quand on l'a. */
function mergeExactSteamOffer(offers: StoreOffer[], appId: string | undefined, steamPrice: Price | null | undefined): StoreOffer[] {
  if (!appId || steamPrice === undefined) return offers;
  // Steam a répondu sans prix : le jeu n'est pas vendu sur Steam au Canada, on retire l'offre Steam estimée.
  if (steamPrice === null) return offers.filter((o) => o.shop.toLowerCase() !== 'steam');
  const exact = steamPriceToOffer(appId, steamPrice);
  const withoutSteam = offers.filter((o) => o.shop.toLowerCase() !== 'steam');
  return [...withoutSteam, exact].sort(compareOffers);
}

/** Réponse de la recherche publique Steam (`storesearch`) → résultats de repli hors ligne. */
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

/**
 * Séries renommées ou surnoms : si la recherche ne donne rien, on réessaie sous le nom actuel
 * (« fifa » → « EA SPORTS FC », vu le 21 déc. : 0 résultat). Seulement le début de la recherche.
 */
const SEARCH_ALIASES: [RegExp, string][] = [
  [/^fifa\b/i, 'EA SPORTS FC'],
  [/^(cod|call of duty)\b/i, 'Call of Duty'],
  [/^gta\b/i, 'Grand Theft Auto'],
  [/^rdr\s*2\b/i, 'Red Dead Redemption 2'],
];

export function searchAlias(q: string): string {
  for (const [re, to] of SEARCH_ALIASES) if (re.test(q)) return q.replace(re, to).replace(/\s+/g, ' ').trim();
  return q;
}

export class StoreService {
  private cache: Record<string, CacheEntry> | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly limiter = new RateLimiter(120);
  private readonly now: () => number;
  private readonly inflight = new Map<string, Promise<unknown>>();
  private _active = false;
  /** Dernier échec de lecture de chaque fichier du serveur maison. */
  private readonly feedFailedAt = new Map<string, number>();
  /** Dernier échec du catalogue GOG : pendant 10 min, on garde les prix estimés sans rien redemander. */
  private gogFailedAt = 0;
  private ubisoftFailedAt = 0;
  private microsoftFailedAt = 0;
  private artFailedAt = 0;
  /** Titres dont l'image est en train d'être cherchée (pas deux recherches à la fois). */
  private readonly artPending = new Set<string>();

  constructor(private readonly deps: StoreServiceDeps) {
    this.now = deps.now ?? (() => Date.now());
  }

  /** Vrai une fois que l'utilisateur a ouvert la Boutique ou cherché un prix en boutique dans cette session. */
  get hasActivity(): boolean {
    return this._active;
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
    // Cache d'une ancienne version (ex. liste de boutiques avec des revendeurs, gardée 7 jours) : on le jette,
    // sauf les correspondances permanentes AppID → jeu (l:*), qui ne changent pas.
    if (this.cache[CACHE_SCHEMA_KEY]?.value !== CACHE_SCHEMA) {
      const kept: Record<string, CacheEntry> = {};
      for (const [k, v] of Object.entries(this.cache)) if (k.startsWith('l:')) kept[k] = v;
      kept[CACHE_SCHEMA_KEY] = { at: this.now(), value: CACHE_SCHEMA };
      this.cache = kept;
      this.scheduleSave();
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

  /** Vide le cache mémoire et disque (quand la clé IsThereAnyDeal change ou que l'utilisateur vide le cache). */
  async clearCache(): Promise<void> {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.cache = {};
    this.inflight.clear();
    await rm(this.deps.cacheFile, { force: true }).catch(() => undefined);
  }

  /** Écrit le cache sur disque (appelé tout seul ; exposé pour les tests). */
  async flush(): Promise<void> {
    if (!this.cache) return;
    const cache = this.cache;
    const entries = Object.entries(cache);
    if (entries.length > MAX_ENTRIES) {
      // Garde en priorité les correspondances permanentes (l:*) et la liste des boutiques, puis les plus récentes.
      const keep = new Set(
        entries
          .sort((a, b) => {
            const keepFirst = (e: [string, CacheEntry]) =>
              (e[0].startsWith('l:') && e[1].value != null) || e[0] === 'shops' || e[0] === 'cs:shops' || e[0] === CACHE_SCHEMA_KEY ? 1 : 0;
            const pA = keepFirst(a);
            const pB = keepFirst(b);
            return pB - pA || b[1].at - a[1].at;
          })
          .slice(0, MAX_ENTRIES)
          .map(([k]) => k),
      );
      for (const k of Object.keys(cache)) if (!keep.has(k)) delete cache[k];
    }
    try {
      await writeFileAtomic(this.deps.cacheFile, JSON.stringify(cache));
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
      }
    })();
    this.inflight.set(key, p);
    const cleanup = () => {
      if (this.inflight.get(key) === p) this.inflight.delete(key);
    };
    p.then(cleanup, cleanup);
    return p;
  }

  /**
   * Comme `cached`, mais une valeur périmée (jusqu'à `maxStale`) est rendue tout de suite pendant que la
   * nouvelle se prépare en arrière-plan : la Boutique s'ouvre sans attendre.
   */
  private async swr<T>(key: string, ttl: number, maxStale: number, load: () => Promise<T>): Promise<T> {
    const cache = await this.loadCache();
    const hit = cache[key];
    const age = hit ? this.now() - hit.at : Infinity;
    if (hit && age >= ttl && age < maxStale) {
      void this.cached(key, ttl, load).catch(() => undefined);
      return hit.value as T;
    }
    return this.cached(key, ttl, load);
  }

  // ---- serveur maison -------------------------------------------------------------------------

  /** Un fichier du relais (3 s au plus), gardé 20 min ; null si pas de serveur, vieux ou illisible. */
  private async feedFile<T extends { format?: number; updatedAt?: string }>(name: string): Promise<T | null> {
    const base = this.deps.feedUrl?.replace(/\/$/, '');
    if (!base || !/^https:\/\//.test(base)) return null;
    // Relais vide ou injoignable : on ne redemande pas avant 20 min (aucune attente à chaque ouverture).
    const failed = this.feedFailedAt.get(name);
    if (failed && this.now() - failed < FEED_TTL) return null;
    try {
      const value = await this.swr(`feed:${name}`, FEED_TTL, FEED_MAX_STALE, async () => {
        const url = `${base}/v1/${name}.json`;
        const headers = { 'User-Agent': PUBLIC_USER_AGENT };
        return this.deps.get ? await this.deps.get<T>(url, headers) : await fetchJson<T>(url, { headers, timeoutMs: 3000 });
      });
      if (!value || value.format !== FEED_FORMAT || !isFreshFeed(value.updatedAt, this.now())) return null;
      return value;
    } catch {
      this.feedFailedAt.set(name, this.now());
      return null;
    }
  }

  /** Le serveur maison a-t-il fait un passage récent ? (sinon on ne lit aucun de ses fichiers) */
  private async feedAlive(): Promise<boolean> {
    return (await this.feedFile<FeedMeta>('meta')) !== null;
  }

  /** Vrais prix Epic au Canada lus par le serveur maison (null sans serveur récent). */
  private async epicPrices(): Promise<FeedEpicPrices | null> {
    if (!(await this.feedAlive())) return null;
    return this.feedFile<FeedEpicPrices>('epic-prices');
  }

  private headers(key: string): Record<string, string> {
    return { 'ITAD-API-Key': key };
  }

  private get<T>(url: string, key: string): Promise<T> {
    const h = this.headers(key);
    return this.limiter.schedule(() => (this.deps.get ? this.deps.get<T>(url, h) : fetchJson<T>(url, { headers: h })));
  }

  private publicGet<T>(url: string): Promise<T> {
    const h = { 'User-Agent': PUBLIC_USER_AGENT };
    return this.limiter.schedule(() => (this.deps.get ? this.deps.get<T>(url, h) : fetchJson<T>(url, { headers: h })));
  }

  private publicText(url: string): Promise<string> {
    const h = { 'User-Agent': PUBLIC_USER_AGENT };
    return this.limiter.schedule(() => (this.deps.getText ? this.deps.getText(url, h) : fetchText(url, { headers: h })));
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

  private async fxRate(): Promise<number | null> {
    return (await this.deps.usdToCad?.().catch(() => null)) ?? null;
  }

  private async ownedSet(): Promise<Set<string>> {
    const titles = await this.deps.ownedTitles().catch(() => [] as string[]);
    return new Set(titles.map(normalizeStoreTitle).filter(Boolean));
  }

  /** Index léger (zéro appel réseau) pour reconnaître les jeux que des amis Steam possèdent déjà. */
  private async friendLookup(): Promise<{
    byApp: Map<string, string[]>;
    byTitle: Map<string, { appId: string; friendIds: string[] }>;
  }> {
    const friends = await this.deps.friends().catch(() => null);
    const byApp = friends?.byApp ?? new Map<string, string[]>();
    const byTitle = new Map<string, { appId: string; friendIds: string[] }>();
    if (friends) {
      for (const [appId, ids] of friends.byApp.entries()) {
        if (ids.length === 0) continue;
        const raw = friends.names.get(appId);
        if (!raw) continue;
        const norm = normalizeStoreTitle(raw);
        if (!norm) continue;
        const prev = byTitle.get(norm);
        if (!prev || ids.length > prev.friendIds.length) byTitle.set(norm, { appId, friendIds: ids });
      }
    }
    return { byApp, byTitle };
  }

  private attachFriends<T extends { title: string; appId?: string; friendIds?: string[] }>(
    list: T[],
    lookup: { byApp: Map<string, string[]>; byTitle: Map<string, { appId: string; friendIds: string[] }> },
  ): T[] {
    if (lookup.byApp.size === 0) return list;
    return list.map((g) => {
      if (g.appId) {
        const ids = lookup.byApp.get(g.appId);
        if (ids && ids.length > 0) return { ...g, friendIds: ids };
      }
      const byName = lookup.byTitle.get(normalizeStoreTitle(g.title));
      if (!byName) return g;
      return { ...g, ...(g.appId ? {} : { appId: byName.appId }), friendIds: byName.friendIds };
    });
  }

  /** Boutiques officielles actives sur CheapShark (gardées 7 jours). */
  private async cheapSharkShops(): Promise<{ list: StoreShop[]; names: Map<number, string> }> {
    const list = await this.cached('cs:shops', TTL.shops, async () =>
      parseCheapSharkStores(await this.publicGet<unknown>(`${CHEAPSHARK_API}/stores`)),
    );
    return { list, names: new Map(list.map((s) => [s.id, s.title])) };
  }

  /** Détails multi-boutiques + plus bas historique CheapShark par lots de 25, gardés 12 h. */
  private async cheapSharkGames(gameIds: string[]): Promise<Map<string, ParsedCheapSharkGame & { checkedAt?: string }>> {
    const cache = await this.loadCache();
    const out = new Map<string, ParsedCheapSharkGame & { checkedAt?: string }>();
    const missing: string[] = [];
    for (const gid of new Set(gameIds.filter((g) => /^\d+$/.test(g)))) {
      const hit = cache[`p:cs:${gid}`];
      if (hit && this.now() - hit.at < TTL.prices) {
        if (hit.value) out.set(gid, { ...(hit.value as ParsedCheapSharkGame), checkedAt: new Date(hit.at).toISOString() });
      } else {
        missing.push(gid);
      }
    }
    if (missing.length === 0) return out;
    const [{ names }, fx] = await Promise.all([this.cheapSharkShops(), this.fxRate()]);

    for (let i = 0; i < missing.length; i += 25) {
      const batch = missing.slice(i, i + 25);
      try {
        const raw = await this.publicGet<Record<string, RawCheapSharkGameEntry>>(`${CHEAPSHARK_API}/games?ids=${batch.join(',')}`);
        const ts = this.now();
        const checkedAt = new Date(ts).toISOString();
        for (const gid of batch) {
          const parsed = parseCheapSharkGameDetail(gid, raw?.[gid], names, fx);
          cache[`p:cs:${gid}`] = { at: ts, value: parsed };
          if (parsed) out.set(gid, { ...parsed, checkedAt });
        }
        this.scheduleSave();
      } catch {
        for (const gid of batch) {
          const old = cache[`p:cs:${gid}`];
          if (old?.value) out.set(gid, { ...(old.value as ParsedCheapSharkGame), checkedAt: new Date(old.at).toISOString() });
        }
      }
    }
    return out;
  }

  /** AppID Steam → identifiant `cs:<gameID>` CheapShark (gardé en cache ; échecs 24 h). */
  private async cheapSharkLookupSteam(appIds: string[]): Promise<Map<string, string>> {
    const cache = await this.loadCache();
    const out = new Map<string, string>();
    const missing: string[] = [];
    for (const a of new Set(appIds.filter((id) => /^\d+$/.test(id)))) {
      const hit = cache[`l:cs:${a}`];
      if (hit) {
        if (typeof hit.value === 'string') {
          out.set(a, hit.value);
          continue;
        }
        // Un échec (`null`) expire après 24 h au cas où le jeu arrive ensuite sur CheapShark.
        if (this.now() - hit.at < 24 * H) continue;
      }
      missing.push(a);
    }
    // storeID=1 renvoie au plus 1 ligne par jeu Steam → 25 jeux tiennent sans troncature dans pageSize=60.
    for (let i = 0; i < missing.length; i += 25) {
      const batch = missing.slice(i, i + 25);
      try {
        const raw = await this.publicGet<RawCheapSharkDeal[]>(
          `${CHEAPSHARK_API}/deals?storeID=1&steamAppID=${batch.join(',')}&pageSize=60`,
        );
        const found = new Map<string, string>();
        if (Array.isArray(raw)) {
          for (const d of raw) {
            if (typeof d?.steamAppID === 'string' && /^\d+$/.test(d.steamAppID) && typeof d?.gameID === 'string' && /^\d+$/.test(d.gameID)) {
              if (!found.has(d.steamAppID)) found.set(d.steamAppID, `cs:${d.gameID}`);
            }
          }
        }
        for (const a of batch) {
          const v = found.get(a) ?? null;
          cache[`l:cs:${a}`] = { at: this.now(), value: v };
          if (v) out.set(a, v);
        }
        this.scheduleSave();
      } catch {
        /* réessayé au prochain affichage */
      }
    }
    return out;
  }

  /** Vrai prix Steam au Canada (un seul appel groupé), gardé 3 h. `null` = Steam ne le vend pas au Canada. */
  private async steamExact(appIds: string[]): Promise<Map<string, Price | null>> {
    const cache = await this.loadCache();
    const out = new Map<string, Price | null>();
    const missing: string[] = [];
    for (const a of new Set(appIds.filter((id) => /^\d+$/.test(id)))) {
      const hit = cache[`sx:${a}`];
      if (hit && this.now() - hit.at < TTL.deals) out.set(a, (hit.value as Price | null) ?? null);
      else missing.push(a);
    }
    if (missing.length > 0) {
      try {
        const got = await this.deps.steamPrices(missing);
        const ts = this.now();
        for (const a of missing) {
          if (!got.has(a)) continue; // réponse absente : on garde l'estimation
          const v = got.get(a) ?? null;
          cache[`sx:${a}`] = { at: ts, value: v };
          out.set(a, v);
        }
        this.scheduleSave();
      } catch {
        /* Steam ne répond pas : les prix estimés restent affichés */
      }
    }
    return out;
  }

  /** Vrai prix GOG au Canada (catalogue public, en CAD), par titre, gardé 3 h. */
  private async gogExact(titles: string[]): Promise<Map<string, GogExactPrice | null>> {
    const cache = await this.loadCache();
    const out = new Map<string, GogExactPrice | null>();
    const missing: { norm: string; title: string }[] = [];
    const seen = new Set<string>();
    for (const title of titles) {
      const norm = normalizeStoreTitle(title);
      if (!norm || seen.has(norm)) continue;
      seen.add(norm);
      const hit = cache[`gx:${norm}`];
      if (hit && this.now() - hit.at < TTL.deals) out.set(norm, (hit.value as GogExactPrice | null) ?? null);
      else missing.push({ norm, title });
    }
    if (missing.length === 0 || this.now() - this.gogFailedAt < GOG_FAIL_COOLDOWN_MS) return out;
    // GOG est un autre serveur que CheapShark : 6 recherches à la fois, sans attendre la file de CheapShark.
    // Au plus 4 s en tout et arrêt après 3 erreurs de suite : un GOG lent ne bloque jamais la Boutique.
    const queue = missing.slice(0, GOG_EXACT_MAX);
    const headers = { 'User-Agent': PUBLIC_USER_AGENT };
    let failures = 0;
    let stop = false;
    const worker = async () => {
      for (let job = queue.shift(); job && !stop; job = queue.shift()) {
        const { norm, title } = job;
        try {
          const url = gogCatalogUrl(title);
          const raw = this.deps.get ? await this.deps.get<unknown>(url, headers) : await fetchJson<unknown>(url, { headers, timeoutMs: 4000 });
          const v = parseGogCatalogMatch(raw, title);
          failures = 0;
          cache[`gx:${norm}`] = { at: this.now(), value: v };
          out.set(norm, v);
        } catch {
          if (++failures >= 3) {
            stop = true;
            this.gogFailedAt = this.now();
          }
        }
      }
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      Promise.all(Array.from({ length: Math.min(6, queue.length) }, worker)),
      new Promise<void>((resolve) => {
        timer = setTimeout(() => {
          stop = true;
          resolve();
        }, GOG_DEADLINE_MS);
      }),
    ]);
    if (timer) clearTimeout(timer);
    if (missing.length > 0) this.scheduleSave();
    return out;
  }

  /**
   * Vrais prix canadiens de la boutique Ubisoft (page de recherche publique), par titre compact.
   * Une recherche par jeu de base couvre toutes ses éditions ; gardée 3 h. Au plus 6 s, arrêt après 3 erreurs.
   */
  private async ubisoftExact(titles: string[]): Promise<Map<string, GogExactPrice | null>> {
    const cache = await this.loadCache();
    const out = new Map<string, GogExactPrice | null>();
    const byQuery = new Map<string, string[]>();
    for (const title of titles) {
      const q = ubisoftSearchQuery(title);
      if (!q) continue;
      const list = byQuery.get(q);
      if (list) list.push(title);
      else byQuery.set(q, [title]);
    }
    const resolve = (q: string, products: UbisoftProduct[]) => {
      for (const title of byQuery.get(q) ?? []) out.set(normalizeStoreTitle(title), matchUbisoftProduct(products, title));
    };
    const missing: string[] = [];
    for (const q of byQuery.keys()) {
      const hit = cache[`ux:${q}`];
      if (hit && this.now() - hit.at < TTL.deals) resolve(q, (hit.value as UbisoftProduct[]) ?? []);
      else missing.push(q);
    }
    if (missing.length === 0 || this.now() - this.ubisoftFailedAt < GOG_FAIL_COOLDOWN_MS) return out;
    const queue = missing.slice(0, UBISOFT_EXACT_MAX);
    const headers = { 'User-Agent': PUBLIC_USER_AGENT, Accept: 'text/html' };
    let failures = 0;
    let stop = false;
    const worker = async () => {
      for (let q = queue.shift(); q && !stop; q = queue.shift()) {
        try {
          const url = ubisoftSearchUrl(q);
          // En test (deps.get fourni sans getText), jamais de vrai réseau.
          const html = this.deps.getText
            ? await this.deps.getText(url, headers)
            : this.deps.get
              ? (() => { throw new Error('offline'); })()
              : await fetchText(url, { headers, timeoutMs: 4000 });
          const products = parseUbisoftSearch(html);
          failures = 0;
          cache[`ux:${q}`] = { at: this.now(), value: products };
          resolve(q, products);
        } catch {
          if (++failures >= 3) {
            stop = true;
            this.ubisoftFailedAt = this.now();
          }
        }
      }
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      Promise.all(Array.from({ length: Math.min(4, queue.length) }, worker)),
      new Promise<void>((done) => {
        timer = setTimeout(() => {
          stop = true;
          done();
        }, UBISOFT_DEADLINE_MS);
      }),
    ]);
    if (timer) clearTimeout(timer);
    this.scheduleSave();
    return out;
  }

  /**
   * Vrai prix PC canadien du Microsoft Store (catalogue public sans clé), gardé 3 h par jeu de base.
   * Au plus une recherche et un appel de détails, 4 s en tout ; une erreur met Microsoft en pause 10 min.
   * Le résultat est rangé par titre normalisé, comme pour GOG.
   */
  private async microsoftExact(titles: string[]): Promise<Map<string, GogExactPrice | null>> {
    const out = new Map<string, GogExactPrice | null>();
    const list = [...new Set(titles.filter((t) => normalizeStoreTitle(t)))];
    const base = list.map((t) => editionKey(t)).find(Boolean);
    if (!base) return out;
    const resolve = (products: MicrosoftProduct[]) => {
      for (const t of list) out.set(normalizeStoreTitle(t), matchMicrosoftProduct(products, t));
    };
    const cache = await this.loadCache();
    const hit = cache[`mx:${base}`];
    if (hit && this.now() - hit.at < TTL.deals) {
      resolve((hit.value as MicrosoftProduct[]) ?? []);
      return out;
    }
    if (this.now() - this.microsoftFailedAt < GOG_FAIL_COOLDOWN_MS) return out;
    const headers = { 'User-Agent': PUBLIC_USER_AGENT, Accept: 'application/json' };
    const get = (url: string) => (this.deps.get ? this.deps.get<unknown>(url, headers) : fetchJson<unknown>(url, { headers, timeoutMs: MICROSOFT_DEADLINE_MS }));
    const load = async (): Promise<MicrosoftProduct[]> => {
      const hits = parseMicrosoftSearch(await get(microsoftSearchUrl(base)), list);
      if (hits.length === 0) return [];
      return parseMicrosoftProducts(await get(microsoftProductsUrl(hits.map((h) => h.id))), this.now());
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const products = await Promise.race([
        load(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('timeout')), MICROSOFT_DEADLINE_MS);
        }),
      ]);
      cache[`mx:${base}`] = { at: this.now(), value: products };
      this.scheduleSave();
      resolve(products);
    } catch {
      this.microsoftFailedAt = this.now();
    } finally {
      if (timer) clearTimeout(timer);
    }
    return out;
  }

  /**
   * Remplace les offres Steam et GOG estimées (USD × taux) par les vrais prix canadiens.
   * Steam : une offre que Steam Canada ne vend pas est retirée. Les autres boutiques gardent l'estimation.
   */
  private async exactOffers(items: { title: string; appId?: string; offers: StoreOffer[] }[], opts: { steam?: boolean } = {}): Promise<StoreOffer[][]> {
    const wantSteam = opts.steam !== false;
    const steamIds = wantSteam ? items.filter((it) => it.appId && it.offers.some((o) => isSteamShop(o) && o.estimated)).map((it) => it.appId as string) : [];
    const gogTitles = items.filter((it) => it.offers.some((o) => isGogShop(o) && o.estimated)).map((it) => it.title);
    const ubiTitles = items.filter((it) => it.offers.some((o) => isUbisoftShop(o) && o.estimated)).map((it) => it.title);
    const [steam, gog, ubi] = await Promise.all([
      steamIds.length > 0 ? this.steamExact(steamIds) : Promise.resolve(new Map<string, Price | null>()),
      gogTitles.length > 0 ? this.gogExact(gogTitles) : Promise.resolve(new Map<string, GogExactPrice | null>()),
      ubiTitles.length > 0 ? this.ubisoftExact(ubiTitles) : Promise.resolve(new Map<string, GogExactPrice | null>()),
    ]);
    return items.map((it) => {
      const out: StoreOffer[] = [];
      for (const o of it.offers) {
        if (o.estimated && isSteamShop(o) && it.appId && steam.has(it.appId)) {
          const p = steam.get(it.appId);
          if (p) out.push({ ...steamPriceToOffer(it.appId, p), shopId: o.shopId });
          continue;
        }
        if (o.estimated && (isGogShop(o) || isUbisoftShop(o))) {
          const g = (isGogShop(o) ? gog : ubi).get(normalizeStoreTitle(it.title));
          if (g) {
            const { estimated: _e, ...rest } = o;
            out.push({ ...rest, price: g.price, regular: g.regular, cut: g.cut, currency: g.currency, url: g.url });
            continue;
          }
        }
        out.push(o);
      }
      return normalizeOutlierRegulars(out).sort(compareOffersExactFirst);
    });
  }

  /** Prix de plusieurs jeux IsThereAnyDeal (par lots de 200), chacun gardé 12 h. */
  private async prices(ids: string[], key: string): Promise<Map<string, { offers: StoreOffer[]; historyLow: number | null; currency: string; checkedAt?: string }>> {
    const cache = await this.loadCache();
    const out = new Map<string, { offers: StoreOffer[]; historyLow: number | null; currency: string; checkedAt?: string }>();
    const missing: string[] = [];
    for (const id of new Set(ids)) {
      const hit = cache[`p:${id}`];
      if (hit && this.now() - hit.at < TTL.prices) {
        out.set(id, { ...(hit.value as { offers: StoreOffer[]; historyLow: number | null; currency: string }), checkedAt: new Date(hit.at).toISOString() });
      } else {
        missing.push(id);
      }
    }
    for (let i = 0; i < missing.length; i += 200) {
      const batch = missing.slice(i, i + 200);
      try {
        const parsed = parsePrices(await this.post<unknown>(`${API}/games/prices/v3?country=${COUNTRY}`, batch, key));
        const ts = this.now();
        const checkedAt = new Date(ts).toISOString();
        for (const id of batch) {
          const v = parsed.get(id) ?? { offers: [], historyLow: null, currency: 'CAD' };
          cache[`p:${id}`] = { at: ts, value: v };
          out.set(id, { ...v, checkedAt });
        }
        this.scheduleSave();
      } catch {
        for (const id of batch) {
          const old = cache[`p:${id}`];
          if (old) out.set(id, { ...(old.value as { offers: StoreOffer[]; historyLow: number | null; currency: string }), checkedAt: new Date(old.at).toISOString() });
        }
      }
    }
    return out;
  }

  // ---- recherche -----------------------------------------------------------------------------

  async search(query: string): Promise<StoreSearchResult> {
    this._active = true;
    let q = query.trim().replace(/\s+/g, ' ').slice(0, 80);
    if (q.length < 2) return { status: 'ok', games: [] };
    const [key, owned, friends] = await Promise.all([this.key(), this.ownedSet(), this.friendLookup()]);
    try {
      if (!key) {
        try {
          const fx = await this.fxRate();
          const csHits = (term: string) =>
            this.cached(`s:cs:${term.toLowerCase()}`, TTL.search, async () =>
              parseCheapSharkSearch(await this.publicGet<unknown>(`${CHEAPSHARK_API}/games?title=${encodeURIComponent(term)}&limit=12`), fx),
            );
          let hits = await csHits(q);
          // Rien trouvé sous un ancien nom de série : on réessaie sous le nom actuel.
          const alias = searchAlias(q);
          if (hideOwned(hits, owned).length === 0 && alias !== q) {
            hits = await csHits(alias);
            q = alias;
          }
          // CheapShark cherche large (« hades » donne « Cool Shades ») : on garde les titres qui commencent par les mots tapés.
          const notOwned = hideOwned(hits, owned);
          const relevant = notOwned.filter((h) => titleMatchesQuery(h.title, q));
          const filtered = (relevant.length > 0 ? relevant : notOwned).slice(0, 6);
          const details = await this.cheapSharkGames(filtered.map((h) => h.gameId));
          const exact = await this.exactOffers(
            filtered.map((h) => {
              const d = details.get(h.gameId);
              const appId = d?.appId ?? h.appId;
              return { title: d?.title ?? h.title, ...(appId ? { appId } : {}), offers: d?.offers ?? [] };
            }),
          );
          const games: StoreGameSummary[] = filtered.map((h, i) => {
            const d = details.get(h.gameId);
            const offers = exact[i];
            const best = bestOffer(offers);
            const s: StoreGameSummary = {
              id: h.id,
              title: h.title,
              best,
              offerCount: offers.length || (best ? 1 : 0),
              historyLow: d?.historyLow?.price ?? null,
              ...(d?.historyLow?.estimated ? { historyLowEstimated: true } : {}),
              ...(h.appId ? { appId: h.appId } : {}),
              ...(d?.image ?? h.image ? { image: d?.image ?? h.image } : {}),
            };
            return s;
          });
          return { status: 'ok', games: this.attachFriends(await this.withArt(games, ART_DEADLINE.search), friends) };
        } catch {
          // Repli sur la recherche publique Steam si CheapShark est temporairement indisponible.
          const lang = getLanguage() === 'fr' ? 'french' : 'english';
          const games = await this.cached(`s:steam:${lang}:${q.toLowerCase()}`, TTL.search, async () =>
            parseSteamSearch(await fetchJson(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(q)}&cc=${COUNTRY}&l=${lang}`)),
          );
          return { status: 'ok', games: this.attachFriends(hideOwned(games, owned).slice(0, 6), friends) };
        }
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
      return { status: 'ok', games: this.attachFriends(games, friends) };
    } catch {
      return { status: 'error', games: [] };
    }
  }

  // ---- fiche ---------------------------------------------------------------------------------

  /**
   * Fiche d'un jeu. `quick` : version express (prix Steam exact seulement, sans les autres boutiques ni les
   * bundles) pour afficher la fiche tout de suite ; la fiche complète est demandée en parallèle par l'interface.
   */
  async details(id: string, opts: { quick?: boolean } = {}): Promise<StoreGameDetail> {
    this._active = true;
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

    const csId = cheapSharkGameId(id);
    if (csId) return this.cheapSharkDetail(id, csId, opts.quick);

    const fallbackApp = steamFallbackAppId(id);
    const key = await this.key();
    if (fallbackApp) {
      if (!key) {
        const mapped = (await this.cheapSharkLookupSteam([fallbackApp]).catch(() => new Map<string, string>())).get(fallbackApp);
        const mappedCs = mapped ? cheapSharkGameId(mapped) : null;
        if (mappedCs) return this.cheapSharkDetail(mapped!, mappedCs, opts.quick);
      }
      return this.steamDetail(id, fallbackApp, 'ok');
    }

    if (!key) return empty('no-key');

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
      const meta = appId ? await this.steamMeta(appId) : null;
      const p = prices.get(id);
      const reviews = (info.reviews ?? [])
        .filter((r) => typeof r.score === 'number' && Number.isFinite(r.score) && r.score > 0 && !!r.source)
        .map((r) => ({ source: r.source as string, score: r.score as number, ...(typeof r.count === 'number' && r.count > 0 ? { count: r.count } : {}) }));
      if (reviews.length === 0 && meta?.steamReviews && meta.steamReviews.score > 0) {
        reviews.push({ source: 'Steam', score: meta.steamReviews.score, count: meta.steamReviews.total });
      }
      const detail: StoreGameDetail = {
        status: 'ok',
        id,
        title: info.title,
        screenshots: meta?.screenshots?.slice(0, 6) ?? [],
        tags: (info.tags ?? []).filter((t) => typeof t === 'string').slice(0, 6),
        developers: (info.developers ?? []).map((d) => d.name).filter((n): n is string => !!n),
        publishers: (info.publishers ?? []).map((d) => d.name).filter((n): n is string => !!n),
        reviews,
        offers: p?.offers ?? [],
        historyLow: p?.historyLow != null ? { price: p.historyLow, currency: p.currency } : null,
        bundles: bundles.map((b) => ({ id: b.id, title: b.title, shop: b.shop, url: b.url })),
      };
      const image = appId ? steamHeader(appId) : pickAsset(info.assets);
      if (image) detail.image = image;
      if (appId) detail.appId = appId;
      if (info.releaseDate) detail.releaseDate = info.releaseDate;
      if (meta?.description) detail.description = meta.description;
      if (p?.checkedAt) detail.checkedAt = p.checkedAt;
      return detail;
    } catch {
      return empty('error');
    }
  }

  /**
   * Fiche : complète le tableau avec toutes les boutiques des lanceurs qui vendent ce jeu, pas seulement celles
   * de l'édition exacte trouvée par CheapShark. Une autre édition (ex. le jeu de base à côté d'une Deluxe) est
   * gardée avec son nom (`edition`) pour que la comparaison reste honnête. Rien ici ne bloque la fiche.
   */
  private async allStoreOffers(title: string, offers: StoreOffer[], opts: { ubisoft?: boolean } = {}): Promise<StoreOffer[]> {
    const base = editionKey(title);
    if (!base) return offers;
    const want = normalizeStoreTitle(title);
    const extra: StoreOffer[] = [];
    const withName = (o: StoreOffer, name: string): StoreOffer => (normalizeStoreTitle(name) === want ? o : { ...o, edition: name });

    const [csVariants, steamHits, ubi, gog, ms] = await Promise.all([
      // 1. Les autres fiches CheapShark du même jeu (autres éditions, autres boutiques).
      (async () => {
        const hits = await this.cached(`s:csv:${base}`, TTL.search, async () =>
          parseCheapSharkSearch(await this.publicGet<unknown>(`${CHEAPSHARK_API}/games?title=${encodeURIComponent(base)}&limit=20`), null),
        ).catch(() => []);
        const ids = hits.filter((h) => editionKey(h.title) === base).map((h) => h.gameId).slice(0, 8);
        const map = ids.length ? await this.cheapSharkGames(ids).catch(() => new Map<string, ParsedCheapSharkGame>()) : new Map<string, ParsedCheapSharkGame>();
        return [...map.values()].map((g) => ({ title: g.title, appId: g.appId, offers: g.offers }));
      })(),
      // 2. Steam Canada (prix exact) si aucune offre Steam.
      offers.some(isSteamShop)
        ? Promise.resolve([] as StoreGameSummary[])
        : this.cached(`s:steamca:${base}`, TTL.search, async () => {
              const url = `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(base)}&cc=${COUNTRY}&l=english`;
              const headers = { 'User-Agent': PUBLIC_USER_AGENT };
              return parseSteamSearch(this.deps.get ? await this.deps.get<unknown>(url, headers) : await fetchJson<unknown>(url, { headers, timeoutMs: 4000 }));
            }).catch(() => [] as StoreGameSummary[]),
      // 3. Ubisoft Canada et 4. GOG Canada (prix exacts) si absents.
      // Ubisoft seulement pour ses propres jeux (éditeur Ubisoft) : une recherche Ubisoft prend ~2 s.
      offers.some(isUbisoftShop) || !opts.ubisoft ? Promise.resolve(null) : this.ubisoftExact([title, base]).catch(() => null),
      offers.some(isGogShop) ? Promise.resolve(null) : this.gogExact([title, base]).catch(() => null),
      // 5. Microsoft Store PC Canada (prix exact, PC seulement, pas la console) si absent.
      offers.some(isMicrosoftShop) ? Promise.resolve(null) : this.microsoftExact([title, base]).catch(() => null),
    ]);

    // Un seul appel pour toutes les autres éditions (prix Steam, GOG et Ubisoft exacts en parallèle).
    const variantOffers = await this.exactOffers(csVariants).catch(() => csVariants.map((v) => v.offers));
    csVariants.forEach((v, i) => {
      for (const o of variantOffers[i] ?? []) extra.push(withName(o, v.title));
    });
    for (const h of steamHits) {
      if (h.best && editionKey(h.title) === base) extra.push(withName(h.best, h.title));
    }
    for (const [map, shopId, shop] of [
      [ubi, 13, 'Ubisoft Connect'],
      [gog, 7, 'GOG'],
      [ms, MICROSOFT_SHOP_ID, 'Microsoft Store'],
    ] as const) {
      if (!map) continue;
      const hit = map.get(want) ?? map.get(base);
      if (!hit) continue;
      // Microsoft donne déjà le bon nom (le titre demandé, ou celui de l'autre édition trouvée).
      const name = map === ms ? (hit.title ?? title) : map.get(want) ? title : (hit.title ?? title);
      extra.push(withName({ shopId, shop, price: hit.price, regular: hit.regular, cut: hit.cut, currency: hit.currency, url: hit.url }, name));
    }

    // Une ligne par boutique : l'édition exacte d'abord, sinon la moins chère des autres éditions.
    const byShop = new Map<string, StoreOffer>();
    // Ordre de préférence : même édition, puis prix exact (pas estimé), puis le moins cher.
    const better = (a: StoreOffer, b: StoreOffer) =>
      (a.edition ? 1 : 0) - (b.edition ? 1 : 0) || (a.estimated ? 1 : 0) - (b.estimated ? 1 : 0) || compareOffers(a, b);
    for (const o of [...offers, ...extra]) {
      if (!isOfficialShop(o.shop)) continue;
      const k = isUbisoftShop(o) ? 'ubisoft' : isMicrosoftShop(o) ? 'microsoft' : o.shop.toLowerCase();
      const cur = byShop.get(k);
      if (!cur || better(o, cur) < 0) byShop.set(k, o);
    }
    // Prix exacts d'abord : un prix estimé (affiché « Voir le prix ») ne passe jamais devant comme « meilleur prix ».
    const merged = normalizeOutlierRegulars([...byShop.values()]).sort(compareOffersExactFirst);
    // Vrais prix Epic du serveur maison (édition exacte seulement), sinon « Voir le prix ».
    return applyEpicPrices(merged, title, await this.epicPrices());
  }

  /** Fiche Steam d'un jeu, une seule requête à la fois par jeu (la fiche express et la complète la partagent). */
  private readonly steamMetaInFlight = new Map<string, Promise<GameMeta | null>>();
  private steamMeta(appId: string): Promise<GameMeta | null> {
    const cur = this.steamMetaInFlight.get(appId);
    if (cur) return cur;
    const p = this.deps.steamDetails(appId).catch(() => null);
    this.steamMetaInFlight.set(appId, p);
    // Gardée 60 s : la fiche complète, lancée en même temps, la réutilise.
    const t = setTimeout(() => this.steamMetaInFlight.delete(appId), 60_000);
    (t as { unref?: () => void }).unref?.();
    return p;
  }

  /** Fiche express : infos Steam et prix Steam exact, sans attendre les autres boutiques. */
  private async quickDetail(id: string, parsed: ParsedCheapSharkGame): Promise<StoreGameDetail> {
    const meta = parsed.appId ? await this.steamMeta(parsed.appId) : null;
    const offers = mergeExactSteamOffer(parsed.offers, parsed.appId, meta?.price).filter((o) => isSteamShop(o) && !o.estimated);
    const detail: StoreGameDetail = {
      status: 'ok',
      id,
      title: meta?.name || parsed.title,
      screenshots: meta?.screenshots?.slice(0, 6) ?? [],
      tags: [...(meta?.genres ?? []), ...(meta?.tags ?? [])].slice(0, 6),
      developers: meta?.developer ? [meta.developer] : [],
      publishers: meta?.publisher ? [meta.publisher] : [],
      reviews:
        meta?.steamReviews && meta.steamReviews.score > 0
          ? [{ source: 'Steam', score: meta.steamReviews.score, count: meta.steamReviews.total }]
          : [],
      offers,
      historyLow: null,
      bundles: [],
      partial: true,
    };
    const image = parsed.image ?? (parsed.appId ? steamHeader(parsed.appId) : undefined);
    if (image) detail.image = image;
    if (parsed.appId) detail.appId = parsed.appId;
    if (meta?.releaseYear) detail.releaseDate = String(meta.releaseYear);
    if (meta?.description) detail.description = meta.description;
    return detail;
  }

  private async cheapSharkDetail(id: string, gameId: string, quick = false): Promise<StoreGameDetail> {
    const empty = (status: StoreGameDetail['status']): StoreGameDetail => ({
      status,
      id,
      title: '',
      screenshots: [],
      tags: [],
      developers: [],
      publishers: [],
      reviews: [],
      offers: [],
      bundles: [],
    });
    try {
      const map = await this.cheapSharkGames([gameId]);
      const parsed = map.get(gameId);
      if (!parsed) return empty('error');
      // Image cherchée en même temps que les prix : elle n'ajoute pas d'attente à la fiche.
      const artP = this.withArt(
        [{ title: parsed.title, ...(parsed.appId ? { appId: parsed.appId } : {}), ...(parsed.image ? { image: parsed.image } : {}) }],
        ART_DEADLINE.detail,
      ).catch(() => [{ title: parsed.title, image: parsed.image }]);
      if (quick) return await this.quickDetail(id, parsed);
      const [meta, activeBundles] = await Promise.all([
        parsed.appId ? this.steamMeta(parsed.appId) : Promise.resolve(null),
        this.bundles().catch((): StoreBundles => ({ status: 'error', bundles: [] })),
      ]);

      const [exactOffers] = await this.exactOffers(
        [{ title: parsed.title, offers: mergeExactSteamOffer(parsed.offers, parsed.appId, meta?.price) }],
        { steam: false },
      );
      const offers = await this.allStoreOffers(parsed.title, exactOffers, {
        ubisoft: /ubisoft/i.test(`${meta?.publisher ?? ''} ${meta?.developer ?? ''}`),
      }).catch(() => exactOffers);
      const normTitle = normalizeStoreTitle(parsed.title);
      const matchedBundles =
        activeBundles.status === 'ok' && normTitle
          ? activeBundles.bundles
              .filter((b) => bundleGames(b).some((g) => normalizeStoreTitle(g.title) === normTitle))
              .map((b) => ({ id: b.id, title: b.title, shop: b.shop, url: b.url }))
          : [];

      const best = offers[0];
      let historyLow: StoreGameDetail['historyLow'] = parsed.historyLow
        ? {
            price: parsed.historyLow.price,
            currency: parsed.historyLow.currency,
            ...(parsed.historyLow.estimated ? { estimated: true } : {}),
          }
        : null;
      // Si le prix canadien exact (ex. Steam) est déjà sous le plus bas estimé depuis l'USD (même devise),
      // on évite d'afficher un « plus bas » plus élevé que le prix actuel.
      if (
        historyLow &&
        historyLow.estimated &&
        best &&
        !best.estimated &&
        best.currency === historyLow.currency &&
        best.price > 0 &&
        best.price < historyLow.price
      ) {
        historyLow = { price: best.price, currency: best.currency };
      }

      const detail: StoreGameDetail = {
        status: 'ok',
        id,
        title: meta?.name || parsed.title,
        screenshots: meta?.screenshots?.slice(0, 6) ?? [],
        tags: [...(meta?.genres ?? []), ...(meta?.tags ?? [])].slice(0, 6),
        developers: meta?.developer ? [meta.developer] : [],
        publishers: meta?.publisher ? [meta.publisher] : [],
        reviews:
          meta?.steamReviews && meta.steamReviews.score > 0
            ? [{ source: 'Steam', score: meta.steamReviews.score, count: meta.steamReviews.total }]
            : [],
        offers,
        historyLow,
        bundles: matchedBundles,
      };
      const [withImage] = await artP;
      const image = withImage?.image ?? (parsed.appId ? steamHeader(parsed.appId) : undefined);
      if (image) detail.image = image;
      if (parsed.appId) detail.appId = parsed.appId;
      if (meta?.releaseYear) detail.releaseDate = String(meta.releaseYear);
      if (meta?.description) detail.description = meta.description;
      if (parsed.checkedAt) detail.checkedAt = parsed.checkedAt;
      return detail;
    } catch {
      return empty('error');
    }
  }

  private async steamDetail(id: string, appId: string, status: StoreGameDetail['status']): Promise<StoreGameDetail> {
    const meta = await this.steamMeta(appId);
    if (!meta) return { status: 'error', id, title: '', screenshots: [], tags: [], developers: [], publishers: [], reviews: [], offers: [], bundles: [] };
    const price = meta.price ?? null;
    const detail: StoreGameDetail = {
      status,
      id,
      appId,
      title: meta.name ?? '',
      image: steamHeader(appId),
      screenshots: meta.screenshots.slice(0, 6),
      tags: [...meta.genres, ...meta.tags].slice(0, 6),
      developers: meta.developer ? [meta.developer] : [],
      publishers: meta.publisher ? [meta.publisher] : [],
      reviews: meta.steamReviews && meta.steamReviews.score > 0 ? [{ source: 'Steam', score: meta.steamReviews.score, count: meta.steamReviews.total }] : [],
      offers: price ? [steamPriceToOffer(appId, price)] : [],
      historyLow: null,
      bundles: [],
      checkedAt: meta.fetchedAt,
    };
    if (meta.description) detail.description = meta.description;
    if (meta.releaseYear) detail.releaseDate = String(meta.releaseYear);
    return detail;
  }

  // ---- soldes --------------------------------------------------------------------------------

  async shops(): Promise<StoreShop[]> {
    this._active = true;
    const key = await this.key();
    try {
      if (!key) return (await this.cheapSharkShops()).list;
      return await this.cached('shops', TTL.shops, async () => {
        const raw = await this.get<{ id?: number; title?: string; deals?: number }[]>(`${API}/service/shops/v1?country=${COUNTRY}`, key);
        return (Array.isArray(raw) ? raw : [])
          .filter((s) => typeof s.id === 'number' && !!s.title && (s.deals ?? 0) > 0 && isOfficialShop(s.title))
          .map((s) => ({ id: s.id as number, title: s.title as string, deals: s.deals ?? 0 }))
          .sort((a, b) => b.deals - a.deals);
      });
    } catch {
      return [];
    }
  }

  async deals(query: StoreDealsQuery = {}): Promise<StoreDealsPage> {
    this._active = true;
    return this.dealsPage(query);
  }

  /** Prépare la 1re page des Soldes en arrière-plan (peu après le démarrage) : la Boutique s'ouvre ensuite tout de suite. */
  async warmDeals(): Promise<void> {
    // Seulement pour qui a déjà ouvert la Boutique (une page de Soldes déjà en cache) : sinon rien n'est chargé.
    const cache = await this.loadCache();
    if (!Object.keys(cache).some((k) => k.startsWith('dv:') || k.startsWith('d:'))) return;
    await this.dealsPage({}).catch(() => undefined);
  }

  private async dealsPage(query: StoreDealsQuery): Promise<StoreDealsPage> {
    const [key, owned, friends] = await Promise.all([this.key(), this.ownedSet(), this.friendLookup()]);
    const minCut = Math.max(0, Math.min(99, Math.round(query.minCut ?? 0)));
    const offset = Math.max(0, Math.floor(query.offset ?? 0));
    const shops = [...new Set((query.shops ?? []).filter((n) => Number.isInteger(n) && n > 0))].sort((a, b) => a - b);

    if (!key) {
      const pageNum = Math.floor(offset / DEALS_POOL);
      try {
        // Serveur maison : Soldes préparées d'avance, avec les vrais prix Epic (sans filtre de boutique).
        if (shops.length === 0 && pageNum < FEED_DEALS_PAGES && (await this.feedAlive())) {
          const fed = await this.feedFile<FeedDealsPage>(`deals-${pageNum}`);
          if (fed && Array.isArray(fed.games)) {
            const kept = await this.withArt(
              hideOwned(fed.games, owned).filter((g) => (g.best?.cut ?? 0) > 0 && (g.best?.cut ?? 0) >= minCut),
              ART_DEADLINE.deals,
            );
            return { status: 'ok', games: this.attachFriends(kept, friends), nextOffset: typeof fed.nextOffset === 'number' ? fed.nextOffset : null, source: 'cheapshark' };
          }
        }
        const { list } = await this.cheapSharkShops();
        // Sans filtre, on demande seulement les boutiques des lanceurs : sinon les revendeurs (retirés ensuite)
        // rempliraient les pages et il ne resterait qu'une poignée de soldes.
        const storeIds = shops.length ? shops : list.map((sh) => sh.id).sort((a, b) => a - b);
        // Ouverture rapide : la page déjà préparée s'affiche tout de suite, même vieille de quelques jours,
        // et se met à jour en arrière-plan (la suivante sera fraîche).
        const dvKey = `dv:${storeIds.join(',')}:${pageNum}`;
        const page = await this.swr(dvKey, TTL.deals, DEALS_MAX_STALE, () => this.buildCheapSharkDeals(storeIds, pageNum));
        // Page incomplète (une page CheapShark n'a pas répondu) : gardée 10 min seulement.
        if (page.partial) {
          const entry = (await this.loadCache())[dvKey];
          if (entry) entry.at = Math.min(entry.at, this.now() - TTL.deals + 10 * 60_000);
        }
        // Vrais prix Epic du serveur maison, s'il tourne (sinon « Voir le prix »).
        const epic = await this.epicPrices();
        const priced = page.games.map((g) => (g.best ? { ...g, best: applyEpicPrices([g.best], g.title, epic)[0] } : g));
        // Images nettes pour les jeux hors Steam (cache d'abord ; court délai la première fois).
        const kept = await this.withArt(
          hideOwned(priced, owned).filter((g) => (g.best?.cut ?? 0) > 0 && (g.best?.cut ?? 0) >= minCut),
          ART_DEADLINE.deals,
        );
        const nextOffset = page.hasMore ? (pageNum + 1) * DEALS_POOL : null;
        return { status: 'ok', games: this.attachFriends(kept, friends), nextOffset, source: 'cheapshark' };
      } catch {
        // Repli sur les soldes Steam si CheapShark ne répond pas (seulement sur la première page sans filtre boutique).
        if (offset === 0 && shops.length === 0) {
          const specials = await this.deps.steamSpecials().catch(() => [] as SteamSpecialDeal[]);
          if (specials.length > 0) {
            const games = specials
              .map<StoreGameSummary>((d) => ({ id: `steam:${d.id}`, title: d.title, appId: d.id, image: d.image ?? steamHeader(d.id), best: steamPriceToOffer(d.id, d.price), offerCount: 1 }))
              .filter((g) => (g.best?.cut ?? 0) >= minCut);
            return { status: 'ok', games: this.attachFriends(hideOwned(games, owned), friends), nextOffset: null, source: 'steam' };
          }
        }
        return { status: 'error', games: [], nextOffset: null };
      }
    }

    // Même règle avec la clé : sans filtre, seulement les boutiques des lanceurs (liste déjà filtrée par shops()).
    const shopIds = shops.length ? shops : (await this.shops()).map((sh) => sh.id).sort((a, b) => a - b);
    const url = `${API}/deals/v2?country=${COUNTRY}&limit=60&offset=${offset}&sort=-cut${shopIds.length ? `&shops=${shopIds.join(',')}` : ''}`;
    try {
      const page = await this.cached(`d:${shopIds.join(',')}:${offset}`, TTL.deals, async () => parseDealsList(await this.get<unknown>(url, key)));
      const games = this.attachFriends(
        hideOwned(page.games, owned).filter((g) => (g.best?.cut ?? 0) >= minCut),
        friends,
      );
      // Tri par rabais décroissant : une page entière sous le minimum veut dire qu'il n'y a plus rien à charger.
      const lastCut = page.games[page.games.length - 1]?.best?.cut ?? 0;
      return { status: 'ok', games, nextOffset: lastCut < minCut ? null : page.nextOffset, source: 'itad' };
    } catch {
      return { status: 'error', games: [], nextOffset: null };
    }
  }

  /**
   * Une page de Soldes sans clé : 3 pages CheapShark (180 soldes) mises en commun, vrais prix Steam / GOG /
   * Ubisoft au Canada, puis le tri « connus et bien notés d'abord » et le ménage (moins de 500 avis,
   * extensions et bandes-son, jeux pour adultes).
   */
  private async buildCheapSharkDeals(storeIds: number[], pageNum: number): Promise<{ games: StoreGameSummary[]; hasMore: boolean; partial?: boolean }> {
    const fx = await this.fxRate();
    const { names } = await this.cheapSharkShops();
    const csPages = Array.from({ length: DEALS_POOL / 60 }, (_, i) => pageNum * (DEALS_POOL / 60) + i);
    const raws = await Promise.all(
      csPages.map((p, i) => {
        // sortBy=Deal Rating remonte les vrais bons rabais (évite les promos 0 $ déjà dans l'onglet Gratuits).
        const url = `${CHEAPSHARK_API}/deals?onSale=1&lowerPrice=0.01&pageSize=60&pageNumber=${p}&sortBy=Deal%20Rating${storeIds.length ? `&storeID=${storeIds.join(',')}` : ''}`;
        const load = this.cached(`d:cs:${storeIds.join(',')}:${p}`, TTL.deals, async () => {
          const raw = await this.publicGet<RawCheapSharkDeal[]>(url);
          return { games: parseCheapSharkDeals(raw, names, fx), rawCount: Array.isArray(raw) ? raw.length : 0 };
        });
        // La 1re page doit répondre ; les 2 autres sont un bonus.
        return i === 0 ? load : load.catch(() => ({ games: [] as StoreGameSummary[], rawCount: -1 }));
      }),
    );
    const seenIds = new Set<string>();
    const pool = raws.flatMap((r) => r.games).filter((g) => (seenIds.has(g.id) ? false : (seenIds.add(g.id), true)));
    // Une page qui n'a pas répondu ne veut pas dire « plus rien » : on laisse « Afficher plus ».
    const partial = raws.some((r) => r.rawCount < 0);
    const hasMore = partial || (raws[raws.length - 1]?.rawCount ?? 0) >= 60;

    // Vrais prix Steam, GOG et Ubisoft au Canada : retire les fausses soldes (ex. un pack Steam confondu avec le jeu).
    const exact = await this.exactOffers(pool.map((g) => ({ title: g.title, ...(g.appId ? { appId: g.appId } : {}), offers: g.best ? [g.best] : [] })));
    const checked = pool.map((g, i) => ({ ...g, best: exact[i][0] ?? null })).filter((g) => g.best && g.best.cut > 0 && g.best.price > 0);
    const rated = await this.rateGames(checked);
    const visible = dedupeEditions(rated.filter((g) => hiddenReason(g) === null).sort((a, b) => dealScore(b) - dealScore(a)));

    // Un seul lot de 25 jeux pour enrichir les badges « Plus bas historique » sans ralentir.
    const enrichIds = visible
      .slice(0, 25)
      .map((g) => cheapSharkGameId(g.id))
      .filter((x): x is string => x !== null);
    const batchInfo = enrichIds.length > 0 ? await this.cheapSharkGames(enrichIds).catch(() => new Map<string, ParsedCheapSharkGame>()) : new Map<string, ParsedCheapSharkGame>();
    const enriched = visible.map((g) => {
      const cid = cheapSharkGameId(g.id);
      const info = cid ? batchInfo.get(cid) : undefined;
      if (!info) return g;
      const sameCurrency = !g.best || !info.historyLow || g.best.currency === info.historyLow.currency;
      // Prix normal aberrant (vieux prix de lancement d'une seule boutique) : rabais recalculé sur le prix normal courant.
      const best = g.best ? normalizeOutlierRegulars([g.best, ...info.offers.filter((o) => o.shopId !== g.best?.shopId)])[0] : g.best;
      return {
        ...g,
        best,
        offerCount: Math.max(g.offerCount ?? 1, info.offers.length),
        ...(info.historyLow && sameCurrency
          ? {
              historyLow: info.historyLow.price,
              ...(info.historyLow.estimated ? { historyLowEstimated: true } : {}),
            }
          : {}),
      };
    });
    // Le rabais peut baisser après la correction du prix normal : on refiltre.
    return { games: enriched.filter((g) => (g.best?.cut ?? 0) > 0), hasMore, ...(partial ? { partial: true } : {}) };
  }

  /**
   * Avis, type, genres et classement d'âge Steam pour chaque solde. Un jeu vendu hors Steam (édition EA,
   * Ubisoft…) reprend les avis du même jeu sur Steam (même titre sans l'édition), sinon ses avis restent inconnus.
   */
  private async rateGames(games: StoreGameSummary[]): Promise<StoreGameSummary[]> {
    const byBase = new Map<string, string>();
    for (const g of games) if (g.appId) byBase.set(editionKey(g.title), g.appId);
    const missing = [...new Set(games.filter((g) => !g.appId && !byBase.has(editionKey(g.title))).map((g) => editionKey(g.title)))].filter(Boolean);
    const found = await this.steamAppsForTitles(missing.slice(0, STEAM_TITLE_LOOKUP_MAX)).catch(() => new Map<string, string | null>());
    for (const [base, appId] of found) if (appId) byBase.set(base, appId);
    const appFor = (g: StoreGameSummary) => g.appId ?? byBase.get(editionKey(g.title));
    const ids = [...new Set(games.map(appFor).filter((x): x is string => !!x))];
    const items = await this.steamItems(ids).catch(() => new Map<string, SteamItemInfo>());
    return games.map((g) => {
      const own = g.appId ? items.get(g.appId) : undefined;
      const info = own ?? items.get(appFor(g) ?? '');
      if (!info) return g;
      // Vrai en-tête Steam du jeu (ou du même jeu sur Steam) si la vignette est petite, en portrait ou absente.
      const header = steamHeaderUsable(g) ? info.header : undefined;
      const image = betterStoreArt(g.image, header);
      return {
        ...g,
        ...(image ? { image } : {}),
        ...(info.reviews ? { reviews: info.reviews } : {}),
        ...(info.tagIds.length ? { tagIds: info.tagIds } : {}),
        // Le type ne vaut que pour la fiche Steam du jeu lui-même (pas celle du jeu de base empruntée).
        ...(own && info.type != null ? { steamType: info.type } : {}),
        ...(info.adult ? { adult: true } : {}),
      };
    });
  }

  /** Infos Steam par AppID, gardées 3 jours dans une seule entrée du cache (lots de 50). */
  private async steamItems(appIds: string[]): Promise<Map<string, SteamItemInfo>> {
    const cache = await this.loadCache();
    const store = ((cache[STEAM_ITEMS_KEY]?.value as Record<string, { at: number; info: SteamItemInfo | null; a?: 1 }> | undefined) ?? {});
    const out = new Map<string, SteamItemInfo>();
    const want: string[] = [];
    for (const id of [...new Set(appIds)]) {
      if (!/^\d+$/.test(id)) continue;
      const hit = store[id];
      // `a` : entrée lue avec les images (les plus vieilles, sans en-tête, sont relues une fois).
      if (hit && hit.a === 1 && this.now() - hit.at < TTL.steamItems) {
        if (hit.info) out.set(id, hit.info);
      } else want.push(id);
    }
    if (want.length === 0) return out;
    const batches: string[][] = [];
    for (let i = 0; i < want.length; i += 50) batches.push(want.slice(i, i + 50));
    const results = await Promise.all(batches.map((b) => this.publicGet<unknown>(steamItemsUrl(b)).then(parseSteamItems).catch(() => null)));
    const at = this.now();
    results.forEach((res, i) => {
      if (!res) {
        // Steam ne répond pas : on garde l'ancienne valeur si elle existe, sans rien écrire.
        for (const id of batches[i]) if (store[id]?.info) out.set(id, store[id].info as SteamItemInfo);
        return;
      }
      for (const id of batches[i]) {
        const info = res.get(id) ?? null;
        store[id] = { at, info, a: 1 };
        if (info) out.set(id, info);
      }
    });
    // On garde les 4 000 plus récents.
    const entries = Object.entries(store);
    const trimmed = entries.length > 4000 ? Object.fromEntries(entries.sort((a, b) => b[1].at - a[1].at).slice(0, 4000)) : store;
    cache[STEAM_ITEMS_KEY] = { at, value: trimmed };
    this.scheduleSave();
    return out;
  }

  /** AppID Steam d'un jeu vendu hors Steam, par son titre sans édition (recherche Steam Canada, gardée 7 jours). */
  private async steamAppsForTitles(bases: string[]): Promise<Map<string, string | null>> {
    const cache = await this.loadCache();
    const store = ((cache[STEAM_TITLES_KEY]?.value as Record<string, { at: number; appId: string | null }> | undefined) ?? {});
    const out = new Map<string, string | null>();
    const want = bases.filter((b) => {
      const hit = store[b];
      if (hit && this.now() - hit.at < TTL.info) {
        out.set(b, hit.appId);
        return false;
      }
      return true;
    });
    let i = 0;
    const worker = async () => {
      while (i < want.length) {
        const base = want[i++];
        try {
          const url = `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(base)}&cc=${COUNTRY}&l=english`;
          const hits = parseSteamSearch(await this.publicGet<unknown>(url));
          const hit = hits.find((h) => editionKey(h.title) === base);
          store[base] = { at: this.now(), appId: hit?.appId ?? null };
          out.set(base, hit?.appId ?? null);
        } catch {
          /* inconnu : on réessaiera la prochaine fois */
        }
      }
    };
    // 4 s au plus : un titre pas encore trouvé garde ses avis inconnus (il n'est pas caché pour autant).
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      Promise.all(Array.from({ length: Math.min(4, want.length) }, worker)),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, STEAM_TITLE_DEADLINE_MS);
        timer.unref?.();
      }),
    ]);
    if (timer) clearTimeout(timer);
    i = want.length; // les recherches en cours finissent, aucune nouvelle ne part
    if (want.length) {
      cache[STEAM_TITLES_KEY] = { at: this.now(), value: store };
      this.scheduleSave();
    }
    return out;
  }

  // ---- images des cartes ---------------------------------------------------------------------

  /**
   * Remplace les images absentes, floues (petites vignettes) ou en portrait par une meilleure : vrai en-tête
   * Steam du jeu, sinon image du même jeu trouvée par son titre (Steam, puis catalogue Microsoft).
   * Attend au plus `deadlineMs` ; les recherches pas finies continuent en arrière-plan et servent la fois suivante.
   */
  private async withArt<T extends { title: string; appId?: string; image?: string }>(games: T[], deadlineMs: number): Promise<T[]> {
    const weak = games.filter((g) => storeArtScore(g.image) < 3);
    if (weak.length === 0) return games;
    const lookup = this.lookupArt(weak).catch(() => undefined);
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      lookup,
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, deadlineMs);
        timer.unref?.();
      }),
    ]);
    if (timer) clearTimeout(timer);
    const known = await this.knownArt(weak);
    if (known.size === 0) return games;
    return games.map((g) => {
      const found = known.get(g);
      const image = found ? betterStoreArt(g.image, found) : g.image;
      return image && image !== g.image ? { ...g, image } : g;
    });
  }

  /** Meilleure image déjà connue (caches seulement, aucune requête) pour chaque jeu. */
  private async knownArt<T extends { title: string; appId?: string; image?: string }>(games: T[]): Promise<Map<T, string>> {
    const cache = await this.loadCache();
    const items = (cache[STEAM_ITEMS_KEY]?.value as Record<string, { info: SteamItemInfo | null }> | undefined) ?? {};
    const art = (cache[ART_TITLES_KEY]?.value as Record<string, { at: number; url: string | null }> | undefined) ?? {};
    const out = new Map<T, string>();
    for (const g of games) {
      const header = g.appId && steamHeaderUsable(g) ? items[g.appId]?.info?.header : undefined;
      const byTitle = art[editionKey(g.title)]?.url ?? undefined;
      const best = betterStoreArt(header, byTitle);
      if (best) out.set(g, best);
    }
    return out;
  }

  /** Recherches bornées : en-têtes Steam par AppID (1 requête par lot de 50), puis par titre. */
  private async lookupArt(games: { title: string; appId?: string; image?: string }[]): Promise<void> {
    const appIds = [...new Set(games.filter((g) => g.appId && steamHeaderUsable(g)).map((g) => g.appId as string))];
    const items = appIds.length > 0 ? await this.steamItems(appIds).catch(() => new Map<string, SteamItemInfo>()) : new Map<string, SteamItemInfo>();
    const titles = games.filter((g) => !(g.appId && items.get(g.appId)?.header)).map((g) => g.title);
    if (titles.length > 0) await this.artByTitle(titles);
  }

  /**
   * Image par titre (sans l'édition), gardée 7 jours : en-tête Steam du même jeu, sinon grande image du
   * catalogue public Microsoft. Rien trouvé : noté 1 jour pour ne pas chercher à chaque affichage.
   */
  private async artByTitle(titles: string[]): Promise<void> {
    const cache = await this.loadCache();
    const store = ((cache[ART_TITLES_KEY]?.value as Record<string, { at: number; url: string | null }> | undefined) ?? {});
    cache[ART_TITLES_KEY] = { at: this.now(), value: store };
    const keys = [...new Set(titles.map((t) => editionKey(t)).filter(Boolean))];
    const want = keys
      .filter((k) => {
        if (this.artPending.has(k)) return false;
        const hit = store[k];
        return !(hit && this.now() - hit.at < (hit.url ? TTL.info : ART_MISS_TTL));
      })
      .slice(0, ART_LOOKUP_MAX);
    if (want.length === 0) return;
    for (const k of want) this.artPending.add(k);
    const save = (k: string, url: string | null) => {
      store[k] = { at: this.now(), url };
      this.scheduleSave();
    };
    try {
      // 1. Même jeu sur Steam (recherche déjà faite pour les avis des Soldes : souvent en cache).
      const apps = await this.steamAppsForTitles(want).catch(() => new Map<string, string | null>());
      const ids = [...new Set([...apps.values()].filter((x): x is string => !!x))];
      const items = ids.length > 0 ? await this.steamItems(ids).catch(() => new Map<string, SteamItemInfo>()) : new Map<string, SteamItemInfo>();
      const rest: string[] = [];
      for (const k of want) {
        const appId = apps.get(k);
        const header = appId ? items.get(appId)?.header : undefined;
        if (header) save(k, header);
        // Steam pas encore répondu pour ce titre : on ne conclut rien (réessayé la prochaine fois).
        else if (apps.has(k)) rest.push(k);
      }
      // 2. Catalogue Microsoft (jeux aussi vendus sur Xbox / PC : exclusivités Epic, EA, Ubisoft…).
      if (rest.length === 0 || this.now() - this.artFailedAt < ART_FAIL_COOLDOWN_MS) return;
      const msIds = new Map<string, string>();
      const searched = new Set<string>();
      let i = 0;
      const worker = async () => {
        while (i < rest.length) {
          const k = rest[i++];
          try {
            const id = parseMsArtSearch(await this.publicGet<unknown>(msArtSearchUrl(k)), k);
            searched.add(k);
            if (id) msIds.set(k, id);
          } catch {
            this.artFailedAt = this.now();
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(3, rest.length) }, worker));
      const idList = [...new Set(msIds.values())].slice(0, MS_ART_BATCH_MAX);
      let images = new Map<string, string>();
      if (idList.length > 0) {
        try {
          images = parseMsArtProducts(await this.publicGet<unknown>(msArtProductsUrl(idList)));
        } catch {
          this.artFailedAt = this.now();
          return;
        }
      }
      for (const k of searched) {
        const id = msIds.get(k);
        save(k, (id && images.get(id)) || null);
      }
    } finally {
      for (const k of want) this.artPending.delete(k);
    }
  }

  /** Meilleure image connue ou trouvée pour des jeux suivis (liste de souhaits), par titre. */
  async artFor(items: { title: string; appId?: string; image?: string }[]): Promise<Map<string, string>> {
    const games = items.filter((g) => g.title?.trim()).slice(0, ART_LOOKUP_MAX);
    const better = await this.withArt(games, ART_DEADLINE.wishlist).catch(() => games);
    const out = new Map<string, string>();
    better.forEach((g, i) => {
      if (g.image && g.image !== games[i].image) out.set(g.title, g.image);
    });
    return out;
  }

  /** Jeux en solde que des amis possèdent déjà (et pas toi), du plus partagé au moins partagé. */
  async friendDeals(): Promise<StoreFriendDeals> {
    this._active = true;
    const friends = await this.deps.friends().catch(() => null);
    if (!friends || friends.byApp.size === 0) return { status: 'no-friends', games: [] };
    const ownedApps = new Set(await this.deps.ownedAppIds().catch(() => [] as string[]));
    const owned = await this.ownedSet();
    const candidates = [...friends.byApp.entries()]
      .filter(([appId, ids]) => {
        if (ids.length === 0 || ownedApps.has(appId)) return false;
        const name = friends.names.get(appId);
        return Boolean(name && name !== appId && !owned.has(normalizeStoreTitle(name)));
      })
      .sort((a, b) => b[1].length - a[1].length)
      .slice(0, FRIEND_GAMES_MAX);
    if (candidates.length === 0) return { status: 'ok', games: [] };
    const key = await this.key();
    const sig = createHash('sha256')
      .update(candidates.map(([a]) => a).join(','))
      .digest('hex')
      .slice(0, 16);
    try {
      const games = await this.cached(`fd:${key ? 'itad' : 'cs'}:${sig}`, TTL.friends, async () => {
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
          const [steamPrices, csIds] = await Promise.all([
            this.deps.steamPrices(candidates.map(([a]) => a)).catch(() => new Map<string, Price | null>()),
            this.cheapSharkLookupSteam(candidates.slice(0, CHEAPSHARK_FRIEND_MAX).map(([a]) => a)).catch(() => new Map<string, string>()),
          ]);
          const csGameNums = [...csIds.values()].map((id) => cheapSharkGameId(id)).filter((x): x is string => x !== null);
          const csDetails = csGameNums.length > 0 ? await this.cheapSharkGames(csGameNums).catch(() => new Map<string, ParsedCheapSharkGame>()) : new Map<string, ParsedCheapSharkGame>();

          for (const [appId, friendIds] of candidates) {
            const steamP = steamPrices.get(appId);
            const csKey = csIds.get(appId);
            const csNum = csKey ? cheapSharkGameId(csKey) : null;
            const csInfo = csNum ? csDetails.get(csNum) : undefined;
            const offers = normalizeOutlierRegulars(mergeExactSteamOffer(csInfo?.offers ?? [], appId, steamP));
            const best = bestOffer(offers);
            if (!best || best.cut <= 0) continue;
            out.push({
              id: csKey ?? `steam:${appId}`,
              appId,
              title: friends.names.get(appId) ?? appId,
              image: betterStoreArt(csInfo?.image, steamHeader(appId)) ?? steamHeader(appId),
              best,
              offerCount: offers.length,
              historyLow: csInfo?.historyLow?.price ?? null,
              ...(csInfo?.historyLow?.estimated ? { historyLowEstimated: true } : {}),
              friendIds,
            });
          }
        }
        return out;
      });
      return { status: 'ok', games };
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
    this._active = true;
    const [epic, owned, friends] = await Promise.all([
      this.deps.epicFree().catch(() => [] as EpicFreeGame[]),
      this.ownedSet(),
      this.friendLookup(),
    ]);
    const markOwned = (list: StoreFreeGame[]): StoreFreeGame[] =>
      this.attachFriends(
        list.map((g) => (owned.has(normalizeStoreTitle(g.title)) ? { ...g, owned: true } : g)),
        friends,
      );

    const games: StoreFreeGame[] = epic.map((g) => {
      const f: StoreFreeGame = {
        id: `epic:${g.id}`,
        title: g.title,
        shop: 'Epic Games Store',
        url: g.url,
        startsAt: g.startsAt ?? null,
        endsAt: g.endsAt ?? null,
        kind: 'keep',
      };
      if (g.image) f.image = g.image;
      if (g.upcoming) f.upcoming = true;
      return f;
    });
    const key = await this.key();
    if (!key) {
      try {
        const fx = await this.fxRate();
        const gpGames = await this.cached('free:gp', TTL.free, async () =>
          parseGamerPowerGiveaways(await this.publicGet<unknown>(GAMERPOWER_FREE_URL), fx, this.now()),
        );
        const seen = new Set(games.map((g) => normalizeStoreTitle(g.title)));
        let added = 0;
        for (const g of gpGames) {
          const norm = normalizeStoreTitle(g.title);
          if (!norm || seen.has(norm)) continue;
          seen.add(norm);
          games.push(g);
          added++;
        }
        return { status: 'ok', games: markOwned(games), ...(added > 0 || gpGames.length > 0 ? { hasGamerPower: true } : {}) };
      } catch {
        // Les jeux gratuits Epic restent affichés même si GamerPower échoue.
        return { status: games.length > 0 ? 'ok' : 'error', games: markOwned(games) };
      }
    }
    try {
      const others = await this.cached('free', TTL.free, async () => {
        const page = parseDealsList(await this.get<unknown>(`${API}/deals/v2?country=${COUNTRY}&limit=60&sort=price`, key));
        return page.games
          .filter((g) => g.best && g.best.price === 0 && g.best.regular > 0 && !/epic/i.test(g.best.shop))
          .map<StoreFreeGame>((g) => {
            const best = g.best as StoreOffer;
            const f: StoreFreeGame = { id: g.id, title: g.title, shop: best.shop, url: best.url, endsAt: best.expiry ?? null, regular: best.regular, currency: best.currency, kind: 'keep' };
            if (g.image) f.image = g.image;
            return f;
          });
      });
      const seen = new Set(games.map((g) => normalizeStoreTitle(g.title)));
      for (const g of others) if (!seen.has(normalizeStoreTitle(g.title))) games.push(g);
      return { status: 'ok', games: markOwned(games) };
    } catch {
      return { status: 'error', games: markOwned(games) };
    }
  }

  // ---- bundles -------------------------------------------------------------------------------

  async bundles(): Promise<StoreBundles> {
    this._active = true;
    const key = await this.key();
    if (!key) {
      try {
        const bundles = await this.cached('bundles:rss', TTL.bundles, async () =>
          parseItadBundlesRss(await this.publicText(ITAD_BUNDLES_RSS_URL), this.now()),
        );
        return { status: 'ok', bundles: bundles.filter((b) => !b.expiry || Date.parse(b.expiry) > this.now()) };
      } catch {
        return { status: 'error', bundles: [] };
      }
    }
    try {
      const bundles = await this.cached('bundles', TTL.bundles, async () =>
        parseBundles(await this.get<unknown>(`${API}/bundles/v1?country=${COUNTRY}&limit=50`, key), this.now()),
      );
      return { status: 'ok', bundles: bundles.filter((b) => !b.expiry || Date.parse(b.expiry) > this.now()) };
    } catch {
      return { status: 'error', bundles: [] };
    }
  }

  /** Jeux boutique d'une liste d'AppID Steam (pour relier la liste de souhaits aux bundles et aux prix). */
  async idsForSteamApps(appIds: string[]): Promise<Map<string, string>> {
    const clean = appIds.filter((a) => /^\d+$/.test(a));
    if (clean.length === 0) return new Map();
    const key = await this.key();
    if (!key) return this.cheapSharkLookupSteam(clean.slice(0, CHEAPSHARK_FRIEND_MAX));
    return this.lookupSteam(clean, key);
  }

  /** Meilleures offres, toutes boutiques, pour des jeux boutique (ITAD ou CheapShark). */
  async bestOffers(ids: string[]): Promise<Map<string, StoreOffer | null>> {
    const details = await this.priceDetailsForIds(ids);
    const out = new Map<string, StoreOffer | null>();
    for (const id of ids) out.set(id, bestOffer(details.get(id)?.offers ?? []));
    return out;
  }

  /** Offres complètes et plus bas historique, toutes boutiques, pour un lot de jeux (liste de souhaits). */
  async priceDetailsForIds(
    ids: string[],
  ): Promise<Map<string, { offers: StoreOffer[]; historyLow: number | null; historyLowEstimated?: boolean; currency: string }>> {
    if (ids.length === 0) return new Map();
    const out = new Map<string, { offers: StoreOffer[]; historyLow: number | null; historyLowEstimated?: boolean; currency: string }>();
    const csIds: string[] = [];
    const itadIds: string[] = [];
    for (const id of ids) {
      const cs = cheapSharkGameId(id);
      if (cs) csIds.push(cs);
      else itadIds.push(id);
    }

    if (csIds.length > 0) {
      const csMap = await this.cheapSharkGames(csIds);
      const found = csIds.filter((gid) => csMap.has(gid));
      const exact = await this.exactOffers(
        found.map((gid) => {
          const p = csMap.get(gid) as ParsedCheapSharkGame;
          return { title: p.title, ...(p.appId ? { appId: p.appId } : {}), offers: p.offers };
        }),
      );
      for (const [i, gid] of found.entries()) {
        const p = csMap.get(gid);
        if (!p) continue;
        out.set(`cs:${gid}`, {
          offers: exact[i].filter((o) => isOfficialShop(o.shop)),
          historyLow: p.historyLow?.price ?? null,
          ...(p.historyLow?.estimated ? { historyLowEstimated: true } : {}),
          currency: p.historyLow?.currency ?? p.offers[0]?.currency ?? 'CAD',
        });
      }
    }

    const key = await this.key();
    if (key && itadIds.length > 0) {
      const prices = await this.prices(itadIds, key);
      for (const [id, p] of prices) out.set(id, { offers: p.offers, historyLow: p.historyLow, currency: p.currency });
    }
    return out;
  }
}

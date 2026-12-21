import { readFile, rm } from 'node:fs/promises';
import {
  compareOffers,
  editionKey,
  normalizeStoreTitle,
  sameStoreTitle,
  type StoreBundle,
  type StoreBundleTier,
  type StoreFreeGame,
  type StoreGameSummary,
  type StoreOffer,
  type StoreShop,
} from '@shared/store';
import { fetchJson } from './http';
import { isAllowedImageUrl } from './image-cache';
import { storeArtScore, upgradeStoreImage } from './store-art';
import { isAdultGame } from '@shared/store-rank';
import { isAllowedExternalLink } from './navigation';
import { writeFileAtomic } from './storage';

/**
 * Sources publiques gratuites et sans clé pour la Boutique (option A, 2026-12-20) :
 * - Banque du Canada (Valet FXUSDCAD) : taux de change quotidien USD → CAD estimé (cache 24 h)
 * - CheapShark API v1 : soldes, recherche, comparaison multi-boutiques officielles et plus bas historique
 * - GamerPower API : jeux gratuits temporaires PC (Steam, GOG, Epic, Ubisoft, itch.io…)
 * - Fil RSS public IsThereAnyDeal (CA/CAD) : bundles actifs Humble, Fanatical, GreenManGaming…
 */

export const PUBLIC_USER_AGENT = 'ArcadeX/1.0';
export const BOC_FX_URL = 'https://www.bankofcanada.ca/valet/observations/FXUSDCAD/json?recent=1';
export const CHEAPSHARK_API = 'https://www.cheapshark.com/api/1.0';
export const GAMERPOWER_FREE_URL = 'https://www.gamerpower.com/api/giveaways?platform=pc&type=game';
export const ITAD_BUNDLES_RSS_URL = 'https://isthereanydeal.com/feeds/CA/CAD/bundles.rss';
export const GOG_CATALOG_API = 'https://catalog.gog.com/v1/catalog';

const FX_TTL_MS = 24 * 60 * 60_000;
const FX_FAIL_COOLDOWN_MS = 5 * 60_000;

/** Boutiques des lanceurs sur CheapShark (aucun revendeur de clés, choix du 20 déc. 2026) + ordre d'affichage préféré. */
export const CHEAPSHARK_OFFICIAL_STORE_IDS = new Set([
  1, // Steam
  7, // GOG
  8, // Origin / EA
  13, // Uplay / Ubisoft Connect
  25, // Epic Games Store
  31, // Blizzard Shop
]);

const SHOP_PRIORITY = new Map<number, number>([
  [1, 1], // Steam
  [7, 2], // GOG
  [25, 3], // Epic Games Store
  [13, 4], // Ubisoft Connect
  [8, 5], // EA app (Origin)
  [31, 6], // Blizzard (Battle.net)
]);

/** Convertit un montant USD (en centimes) en CAD estimé si un taux est connu, sinon garde USD. */
export function convertUsdCents(
  usdCents: number,
  fxRate: number | null,
): { amount: number; currency: 'CAD' | 'USD'; estimated: boolean } {
  if (fxRate != null && Number.isFinite(fxRate) && fxRate > 0) {
    return { amount: Math.round(usdCents * fxRate), currency: 'CAD', estimated: true };
  }
  return { amount: Math.round(usdCents), currency: 'USD', estimated: false };
}

function parseDollarCents(raw: string | number | null | undefined): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) && raw >= 0 ? Math.round(raw * 100) : null;
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/^(?:CA\$|US\$|\$)\s*/i, '').replace(/,/g, '');
  if (!cleaned || !/^\d+(?:\.\d{1,4})?$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
}

// ---- 1. Banque du Canada (FXUSDCAD) ------------------------------------------------------------

export interface BankOfCanadaRate {
  rate: number;
  date: string;
}

export function parseBankOfCanadaRate(raw: unknown): BankOfCanadaRate | null {
  const obs = (raw as { observations?: { d?: string; FXUSDCAD?: { v?: string } }[] } | null)?.observations;
  if (!Array.isArray(obs) || obs.length === 0) return null;
  for (let i = obs.length - 1; i >= 0; i--) {
    const row = obs[i];
    const v = row?.FXUSDCAD?.v;
    if (typeof v !== 'string') continue;
    const trimmed = v.trim();
    if (!/^\d+(?:\.\d+)?$/.test(trimmed)) continue;
    const rate = Number(trimmed);
    if (Number.isFinite(rate) && rate >= 0.5 && rate <= 3.0) {
      return { rate, date: typeof row.d === 'string' ? row.d : '' };
    }
  }
  return null;
}

export interface ExchangeRateDeps {
  cacheFile: string;
  get?: <T>(url: string, headers: Record<string, string>) => Promise<T>;
  now?: () => number;
}

interface FxCache {
  at: number;
  rate: number;
  date: string;
}

export class ExchangeRateService {
  private cache: FxCache | null | undefined = undefined;
  private failedAt = 0;
  private inflight: Promise<number | null> | null = null;
  private readonly now: () => number;

  constructor(private readonly deps: ExchangeRateDeps) {
    this.now = deps.now ?? (() => Date.now());
  }

  private async loadCache(): Promise<FxCache | null> {
    if (this.cache !== undefined) return this.cache;
    try {
      const raw = JSON.parse(await readFile(this.deps.cacheFile, 'utf8')) as Partial<FxCache>;
      if (typeof raw?.at === 'number' && typeof raw?.rate === 'number' && raw.rate >= 0.5 && raw.rate <= 3.0) {
        this.cache = { at: raw.at, rate: raw.rate, date: typeof raw.date === 'string' ? raw.date : '' };
        return this.cache;
      }
    } catch {
      /* cache absent ou illisible */
    }
    this.cache = null;
    return null;
  }

  /** Vide le cache mémoire et disque du taux de change. */
  async clearCache(): Promise<void> {
    this.cache = undefined;
    this.failedAt = 0;
    this.inflight = null;
    await rm(this.deps.cacheFile, { force: true }).catch(() => undefined);
  }

  async getUsdToCad(): Promise<number | null> {
    const cached = await this.loadCache();
    if (cached && this.now() - cached.at < FX_TTL_MS) return cached.rate;
    if (this.failedAt > 0 && this.now() - this.failedAt < FX_FAIL_COOLDOWN_MS) return cached?.rate ?? null;
    if (this.inflight) return this.inflight;
    const run = (async () => {
      try {
        const headers = { 'User-Agent': PUBLIC_USER_AGENT };
        const raw = this.deps.get
          ? await this.deps.get<unknown>(BOC_FX_URL, headers)
          : await fetchJson<unknown>(BOC_FX_URL, { headers, timeoutMs: 8000 });
        const parsed = parseBankOfCanadaRate(raw);
        if (parsed) {
          this.failedAt = 0;
          this.cache = { at: this.now(), rate: parsed.rate, date: parsed.date };
          await writeFileAtomic(this.deps.cacheFile, JSON.stringify(this.cache)).catch(() => undefined);
          return parsed.rate;
        }
      } catch {
        /* repli silencieux sur le dernier taux connu ou USD exact */
      }
      this.failedAt = this.now();
      return cached?.rate ?? null;
    })();
    this.inflight = run;
    const clear = () => {
      if (this.inflight === run) this.inflight = null;
    };
    run.then(clear, clear);
    return run;
  }
}

// ---- 2. CheapShark -----------------------------------------------------------------------------

export function cheapSharkShopName(rawName: string): string {
  const n = rawName.trim();
  if (/^uplay$/i.test(n)) return 'Ubisoft Connect';
  if (/^origin$/i.test(n)) return 'EA App';
  return n;
}

/** Construit un lien de redirection CheapShark sûr (sans double-encoder un dealID déjà encodé). */
export function cheapSharkDealUrl(dealId: string | null | undefined): string | null {
  if (typeof dealId !== 'string') return null;
  const trimmed = dealId.trim();
  if (!/^[A-Za-z0-9%_~.-]{4,256}$/.test(trimmed)) return null;
  const url = `https://www.cheapshark.com/redirect?dealID=${trimmed}`;
  return isAllowedExternalLink(url) ? url : null;
}

const steamHeader = (appId: string) => `https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/header.jpg`;

export function pickCheapSharkImage(steamAppId: string | null | undefined, thumb: string | null | undefined): string | undefined {
  const cleanApp = typeof steamAppId === 'string' && /^\d+$/.test(steamAppId) ? steamAppId : undefined;
  // CheapShark renvoie parfois l'URL avec « &amp; » (vignettes Ubisoft) : on la décode avant de la vérifier.
  const decoded = typeof thumb === 'string' ? thumb.replace(/&amp;/g, '&') : undefined;
  // Vignette agrandie quand la boutique le permet (GOG, Ubisoft, vieilles capsules Steam → en-tête 460 × 215).
  const upgraded = decoded ? upgradeStoreImage(decoded) : undefined;
  const cleanThumb = upgraded && isAllowedImageUrl(upgraded) ? upgraded : undefined;
  // Les jeux Steam récents utilisent des URLs hachées (`/store_item_assets/...`) qui ne répondent pas sur l'ancien header fixe.
  // (Leur petite capsule est remplacée ensuite par le vrai en-tête donné par Steam, voir `parseSteamItems`.)
  if (cleanThumb && cleanThumb.includes('/store_item_assets/')) return cleanThumb;
  if (cleanApp) return steamHeader(cleanApp);
  return cleanThumb;
}

export interface RawCheapSharkStore {
  storeID?: string;
  storeName?: string;
  isActive?: number | boolean;
}

export function parseCheapSharkStores(raw: unknown): StoreShop[] {
  if (!Array.isArray(raw)) return [];
  const out: StoreShop[] = [];
  for (const s of raw as RawCheapSharkStore[]) {
    const id = Number.parseInt(String(s?.storeID ?? ''), 10);
    if (!Number.isInteger(id) || !CHEAPSHARK_OFFICIAL_STORE_IDS.has(id)) continue;
    if (s?.isActive !== 1 && s?.isActive !== true) continue;
    if (typeof s?.storeName !== 'string' || !s.storeName.trim()) continue;
    out.push({ id, title: cheapSharkShopName(s.storeName), deals: 1 });
  }
  out.sort((a, b) => (SHOP_PRIORITY.get(a.id) ?? 99) - (SHOP_PRIORITY.get(b.id) ?? 99) || a.title.localeCompare(b.title));
  return out;
}

export interface RawCheapSharkDeal {
  gameID?: string;
  title?: string;
  storeID?: string;
  dealID?: string;
  salePrice?: string;
  normalPrice?: string;
  isOnSale?: string;
  savings?: string;
  steamAppID?: string | null;
  thumb?: string;
  steamRatingCount?: string;
  steamRatingPercent?: string;
  metacriticScore?: string;
}

export function parseCheapSharkDeals(
  raw: unknown,
  storeNames: ReadonlyMap<number, string>,
  fxRate: number | null,
): StoreGameSummary[] {
  if (!Array.isArray(raw)) return [];
  const byGame = new Map<string, StoreGameSummary>();

  for (const d of raw as RawCheapSharkDeal[]) {
    if (!d?.gameID || !/^\d+$/.test(d.gameID) || !d.title?.trim()) continue;
    if (d.isOnSale !== '1') continue;
    const shopId = Number.parseInt(String(d.storeID ?? ''), 10);
    if (!CHEAPSHARK_OFFICIAL_STORE_IDS.has(shopId)) continue;
    const shop = storeNames.get(shopId);
    if (!shop) continue;
    const url = cheapSharkDealUrl(d.dealID);
    if (!url) continue;
    const saleUsd = parseDollarCents(d.salePrice);
    const normalUsd = parseDollarCents(d.normalPrice);
    if (saleUsd == null || normalUsd == null) continue;

    const saleConv = convertUsdCents(saleUsd, fxRate);
    const normalConv = convertUsdCents(Math.max(normalUsd, saleUsd), fxRate);
    const parsedSavings = typeof d.savings === 'string' ? Number.parseFloat(d.savings) : NaN;
    const cut = Number.isFinite(parsedSavings)
      ? Math.max(0, Math.min(100, Math.round(parsedSavings)))
      : normalUsd > 0
        ? Math.max(0, Math.min(100, Math.round((1 - saleUsd / normalUsd) * 100)))
        : 0;

    const offer: StoreOffer = {
      shopId,
      shop,
      price: saleConv.amount,
      regular: Math.max(normalConv.amount, saleConv.amount),
      cut,
      currency: saleConv.currency,
      url,
      ...(saleConv.estimated ? { estimated: true } : {}),
    };

    const existing = byGame.get(d.gameID);
    const appId = typeof d.steamAppID === 'string' && /^\d+$/.test(d.steamAppID) ? d.steamAppID : undefined;
    const ownImage = pickCheapSharkImage(appId, d.thumb);
    if (existing?.best && compareOffers(offer, existing.best) >= 0) {
      // Offre plus chère, mais sa vignette peut être meilleure (ex. jaquette Epic au lieu d'une vignette de revendeur).
      if (storeArtScore(ownImage) > storeArtScore(existing.image)) existing.image = ownImage;
      continue;
    }
    const image = storeArtScore(existing?.image) > storeArtScore(ownImage) ? existing?.image : ownImage;
    const ratingCount = Number.parseInt(String(d.steamRatingCount ?? ''), 10);
    const ratingPct = Number.parseInt(String(d.steamRatingPercent ?? ''), 10);
    const metacritic = Number.parseInt(String(d.metacriticScore ?? ''), 10);
    const summary: StoreGameSummary = {
      id: `cs:${d.gameID}`,
      title: d.title.trim(),
      best: offer,
      offerCount: 1,
      ...(appId ? { appId } : {}),
      ...(image ? { image } : {}),
      // 0 avis chez CheapShark = inconnu (jeu hors Steam), pas « 0 avis ».
      ...(appId && ratingCount > 0 && ratingPct >= 0 ? { reviews: { count: ratingCount, percent: ratingPct } } : {}),
      ...(metacritic > 0 && metacritic <= 100 ? { metacritic } : {}),
    };
    byGame.set(d.gameID, summary);
  }

  return [...byGame.values()];
}

export interface RawCheapSharkSearchHit {
  gameID?: string;
  steamAppID?: string | null;
  external?: string;
  cheapest?: string;
  cheapestDealID?: string;
  thumb?: string;
}

export interface CheapSharkSearchItem {
  id: string;
  gameId: string;
  title: string;
  appId?: string;
  image?: string;
  cheapestCents: number | null;
  currency: 'CAD' | 'USD';
  estimated: boolean;
  dealUrl: string | null;
}

export function parseCheapSharkSearch(raw: unknown, fxRate: number | null): CheapSharkSearchItem[] {
  if (!Array.isArray(raw)) return [];
  const out: CheapSharkSearchItem[] = [];
  for (const h of raw as RawCheapSharkSearchHit[]) {
    if (!h?.gameID || !/^\d+$/.test(h.gameID) || !h.external?.trim()) continue;
    const appId = typeof h.steamAppID === 'string' && /^\d+$/.test(h.steamAppID) ? h.steamAppID : undefined;
    const image = pickCheapSharkImage(appId, h.thumb);
    const usd = parseDollarCents(h.cheapest);
    const conv = usd != null ? convertUsdCents(usd, fxRate) : null;
    out.push({
      id: `cs:${h.gameID}`,
      gameId: h.gameID,
      title: h.external.trim(),
      ...(appId ? { appId } : {}),
      ...(image ? { image } : {}),
      cheapestCents: conv ? conv.amount : null,
      currency: conv?.currency ?? (fxRate ? 'CAD' : 'USD'),
      estimated: Boolean(conv?.estimated && conv.amount > 0),
      dealUrl: cheapSharkDealUrl(h.cheapestDealID),
    });
  }
  return out;
}

export interface RawCheapSharkGameEntry {
  info?: { title?: string; steamAppID?: string | null; thumb?: string };
  cheapestPriceEver?: { price?: string; date?: number };
  deals?: { storeID?: string; dealID?: string; price?: string; retailPrice?: string; savings?: string }[];
}

export interface ParsedCheapSharkGame {
  id: string;
  gameId: string;
  title: string;
  appId?: string;
  image?: string;
  offers: StoreOffer[];
  historyLow: { price: number; currency: string; estimated?: boolean; at?: string } | null;
}

export function parseCheapSharkGameDetail(
  gameId: string,
  raw: unknown,
  storeNames: ReadonlyMap<number, string>,
  fxRate: number | null,
): ParsedCheapSharkGame | null {
  const entry = raw as RawCheapSharkGameEntry | null;
  const title = entry?.info?.title?.trim();
  if (!title) return null;

  const byShop = new Map<number, StoreOffer>();
  for (const d of entry?.deals ?? []) {
    const shopId = Number.parseInt(String(d?.storeID ?? ''), 10);
    if (!CHEAPSHARK_OFFICIAL_STORE_IDS.has(shopId)) continue;
    const shop = storeNames.get(shopId);
    if (!shop) continue;
    const url = cheapSharkDealUrl(d?.dealID);
    if (!url) continue;
    const priceUsd = parseDollarCents(d?.price);
    if (priceUsd == null) continue;
    const retailUsd = Math.max(parseDollarCents(d?.retailPrice) ?? priceUsd, priceUsd);
    const convPrice = convertUsdCents(priceUsd, fxRate);
    const convRetail = convertUsdCents(retailUsd, fxRate);
    const parsedSavings = typeof d?.savings === 'string' ? Number.parseFloat(d.savings) : NaN;
    const cut = Number.isFinite(parsedSavings)
      ? Math.max(0, Math.min(100, Math.round(parsedSavings)))
      : retailUsd > 0
        ? Math.max(0, Math.min(100, Math.round((1 - priceUsd / retailUsd) * 100)))
        : 0;

    const offer: StoreOffer = {
      shopId,
      shop,
      price: convPrice.amount,
      regular: Math.max(convRetail.amount, convPrice.amount),
      cut,
      currency: convPrice.currency,
      url,
      ...(convPrice.estimated ? { estimated: true } : {}),
    };
    const prev = byShop.get(shopId);
    if (!prev || compareOffers(offer, prev) < 0) byShop.set(shopId, offer);
  }

  const offers = [...byShop.values()].sort(compareOffers);
  let historyLow: ParsedCheapSharkGame['historyLow'] = null;
  const lowUsd = parseDollarCents(entry?.cheapestPriceEver?.price);
  if (lowUsd != null && lowUsd > 0) {
    const conv = convertUsdCents(lowUsd, fxRate);
    const ts = entry?.cheapestPriceEver?.date;
    historyLow = {
      price: conv.amount,
      currency: conv.currency,
      ...(conv.estimated ? { estimated: true } : {}),
      ...(typeof ts === 'number' && ts > 0 ? { at: new Date(ts * 1000).toISOString() } : {}),
    };
  }

  const appId = typeof entry?.info?.steamAppID === 'string' && /^\d+$/.test(entry.info.steamAppID) ? entry.info.steamAppID : undefined;
  const image = pickCheapSharkImage(appId, entry?.info?.thumb);
  return {
    id: `cs:${gameId}`,
    gameId,
    title,
    ...(appId ? { appId } : {}),
    ...(image ? { image } : {}),
    offers,
    historyLow,
  };
}

// ---- 2 bis. GOG (vrai prix canadien en CAD, catalogue public sans clé) ------------------------

/** Recherche d'un titre dans le catalogue public GOG, prix canadiens en CAD. */
export function gogCatalogUrl(title: string): string {
  return `${GOG_CATALOG_API}?query=like:${encodeURIComponent(title.trim().slice(0, 120))}&countryCode=CA&currencyCode=CAD&locale=en-US&limit=10&productType=in:game,pack`;
}

export interface GogExactPrice {
  price: number;
  regular: number;
  cut: number;
  currency: 'CAD';
  url: string;
  /** Nom du produit dans la boutique (sert d'étiquette quand l'édition diffère). */
  title?: string;
}

interface RawGogProduct {
  title?: string;
  productType?: string;
  storeLink?: string;
  price?: { finalMoney?: { amount?: string; currency?: string }; baseMoney?: { amount?: string; currency?: string } } | null;
}

/** Trouve le produit GOG au titre identique et rend son vrai prix canadien (null si absent ou pas en CAD). */
export function parseGogCatalogMatch(raw: unknown, title: string): GogExactPrice | null {
  const products = (raw as { products?: RawGogProduct[] } | null)?.products;
  if (!Array.isArray(products)) return null;
  const want = normalizeStoreTitle(title);
  if (!want) return null;
  for (const p of products) {
    if (typeof p?.title !== 'string' || normalizeStoreTitle(p.title) !== want) continue;
    const fin = p.price?.finalMoney;
    const base = p.price?.baseMoney;
    if (fin?.currency !== 'CAD' || base?.currency !== 'CAD') continue;
    const price = parseDollarCents(fin.amount);
    const regular = parseDollarCents(base.amount);
    if (price == null || regular == null) continue;
    const reg = Math.max(regular, price);
    const url = typeof p.storeLink === 'string' && isAllowedExternalLink(p.storeLink) ? p.storeLink : null;
    if (!url) continue;
    const cut = reg > 0 ? Math.max(0, Math.min(100, Math.round((1 - price / reg) * 100))) : 0;
    return { price, regular: reg, cut, currency: 'CAD', url, title: p.title };
  }
  return null;
}

// ---- 2 ter. Boutique Ubisoft (vrais prix CAD) ---------------------------------------------------
// La page de recherche publique de store.ubisoft.com/ca affiche les prix en dollars canadiens dans le HTML
// (une carte par édition : titre, édition, prix soldé, prix normal, lien). Aucune clé, aucun compte.

export interface UbisoftProduct {
  title: string;
  edition: string;
  price: number;
  regular: number;
  url: string;
}

/** Recherche sur le jeu « de base » (sans l'édition) : une seule page couvre toutes ses éditions. */
export function ubisoftSearchQuery(title: string): string {
  let t = normalizeStoreTitle(title);
  for (let i = 0; i < 2; i++) t = t.replace(/\s+(?:\S+\s+)?(?:edition|pack|bundle)$/, '').trim();
  return t.split(' ').slice(0, 6).join(' ');
}

export function ubisoftSearchUrl(title: string): string {
  return `https://store.ubisoft.com/ca/search?q=${encodeURIComponent(ubisoftSearchQuery(title))}&lang=en_CA`;
}

const decodeEntities = (s: string): string =>
  s
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&([a-z]+);/gi, (m, n: string) => {
      const map: Record<string, string> = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ', rsquo: '’', lsquo: '‘', ouml: 'ö', eacute: 'é', egrave: 'è', uuml: 'ü', auml: 'ä', reg: '®', trade: '™' };
      return map[n.toLowerCase()] ?? m;
    });

const ubiCents = (raw: string | undefined): number | null => {
  const m = raw?.replace(/\s+/g, ' ').match(/C\$\s*([0-9][0-9,]*(?:\.[0-9]{2})?)/);
  if (!m) return null;
  return parseDollarCents(m[1].replace(/,/g, ''));
};

/** Lit les cartes produit d'une page de recherche Ubisoft Canada (prix exacts en CAD). */
export function parseUbisoftSearch(html: string): UbisoftProduct[] {
  const out: UbisoftProduct[] = [];
  const seen = new Set<string>();
  for (const part of html.split('class="product-tile card').slice(1)) {
    const chunk = part.slice(0, 20000);
    const title = chunk.match(/class="prod-title"[^>]*>\s*([^<]+?)\s*</)?.[1];
    const edition = chunk.match(/class="(?:card-subtitle|prod-edition)[^"]*"[^>]*>\s*([^<]*?)\s*</)?.[1] ?? '';
    const price = ubiCents(chunk.match(/class="price-sales[^"]*"[^>]*>([^<]+)</)?.[1]);
    const regularRaw = ubiCents(chunk.match(/class="price-item"[^>]*>([^<]+)</)?.[1]);
    const href = chunk.match(/href="(\/ca\/[^"]+\.html[^"]*)"/)?.[1];
    if (!title || price == null || !href) continue;
    const url = `https://store.ubisoft.com${decodeEntities(href)}`;
    if (!isAllowedExternalLink(url)) continue;
    const t = decodeEntities(title).trim();
    const e = decodeEntities(edition).trim();
    const key = `${t}|${e}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ title: t, edition: e, price, regular: Math.max(regularRaw ?? price, price), url });
  }
  return out;
}

/** Trouve l'édition qui porte le même nom (« Valhalla » + « Standard Edition » = « Valhalla »). */
export function matchUbisoftProduct(products: readonly UbisoftProduct[], title: string): GogExactPrice | null {
  for (const p of products) {
    const names = [`${p.title} ${p.edition}`];
    if (!p.edition || /^standard(?: edition)?$/i.test(p.edition)) names.push(p.title);
    if (!names.some((n) => sameStoreTitle(n, title))) continue;
    const cut = p.regular > 0 ? Math.max(0, Math.min(100, Math.round((1 - p.price / p.regular) * 100))) : 0;
    return { price: p.price, regular: p.regular, cut, currency: 'CAD', url: p.url, title: p.edition && !/^standard(?: edition)?$/i.test(p.edition) ? `${p.title} ${p.edition}` : p.title };
  }
  return null;
}

// ---- 2 quater. Microsoft Store PC (vrais prix CAD, catalogue public sans clé) -------------------
// Deux appels publics : la recherche (« autosuggest ») donne les identifiants, puis la fiche détaillée donne
// les prix par plateforme. Seul un prix achetable sur PC (Windows.Desktop) compte : beaucoup de jeux ne sont
// vendus que pour la console (ex. Battlefield V Definitive Edition, déc. 2026).

const MS_CATALOG = 'https://displaycatalog.mp.microsoft.com/v7.0';
const MS_PRODUCT_ID = /^[A-Z0-9]{12}$/;
/** Identifiants au plus dans l'appel de détails (un seul appel, quelques éditions du même jeu). */
export const MICROSOFT_DETAILS_MAX = 6;

export function microsoftSearchUrl(title: string): string {
  return `${MS_CATALOG}/productFamilies/autosuggest?market=CA&languages=en-CA&query=${encodeURIComponent(title.trim().slice(0, 120))}&productFamilyNames=Games&mediaType=games`;
}

export function microsoftProductsUrl(ids: readonly string[]): string {
  return `${MS_CATALOG}/products?bigIds=${ids.filter((id) => MS_PRODUCT_ID.test(id)).join(',')}&market=CA&languages=en-CA`;
}

/** Page du produit sur la boutique Xbox canadienne (achat PC ou console). */
export function microsoftProductUrl(id: string): string | null {
  return MS_PRODUCT_ID.test(id) ? `https://www.xbox.com/en-CA/games/store/p/${id}` : null;
}

export interface MicrosoftSearchHit {
  id: string;
  title: string;
}

/**
 * Jeux de la recherche Microsoft qui sont le même jeu que l'un des titres demandés (toutes éditions confondues).
 * Les extensions (« Durable »), les objets (« Consumable »), les suites et les lots de plusieurs jeux sont écartés.
 */
export function parseMicrosoftSearch(raw: unknown, titles: readonly string[]): MicrosoftSearchHit[] {
  const results = (raw as { Results?: { Products?: { ProductId?: unknown; Title?: unknown; Type?: unknown }[] }[] } | null)?.Results;
  if (!Array.isArray(results)) return [];
  const keys = new Set(titles.map((t) => editionKey(t)).filter(Boolean));
  const out: MicrosoftSearchHit[] = [];
  const seen = new Set<string>();
  for (const r of results) {
    for (const p of Array.isArray(r?.Products) ? r.Products : []) {
      if (p?.Type !== 'Game' || typeof p.ProductId !== 'string' || typeof p.Title !== 'string') continue;
      if (!MS_PRODUCT_ID.test(p.ProductId) || seen.has(p.ProductId)) continue;
      if (!keys.has(editionKey(p.Title)) && !titles.some((t) => sameStoreTitle(t, p.Title as string))) continue;
      seen.add(p.ProductId);
      out.push({ id: p.ProductId, title: p.Title });
    }
  }
  return out.slice(0, MICROSOFT_DETAILS_MAX);
}

export interface MicrosoftProduct {
  id: string;
  title: string;
  /** Prix actuel et prix normal (centimes, CAD). */
  price: number;
  regular: number;
  url: string;
}

interface RawMsAvailability {
  Actions?: unknown;
  RemediationRequired?: unknown;
  Conditions?: { StartDate?: unknown; EndDate?: unknown; ClientConditions?: { AllowedPlatforms?: { PlatformName?: unknown }[] } };
  OrderManagementData?: { Price?: { CurrencyCode?: unknown; ListPrice?: unknown; MSRP?: unknown } };
}

const msCents = (n: unknown): number | null => (typeof n === 'number' && Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null);

/**
 * Prix PC canadien de chaque produit de la fiche Microsoft. Une offre compte seulement si elle est :
 * achetable (« Purchase »), pour PC (Windows.Desktop), en CAD, en cours, et ouverte à tous (les prix
 * réservés aux abonnés Game Pass portent « RemediationRequired »). Gratuit seulement si le prix normal
 * est aussi 0 (vrai jeu gratuit). Plusieurs offres : la moins chère.
 */
export function parseMicrosoftProducts(raw: unknown, nowMs: number): MicrosoftProduct[] {
  const products = (raw as { Products?: unknown[] } | null)?.Products;
  if (!Array.isArray(products)) return [];
  const out: MicrosoftProduct[] = [];
  for (const p of products as {
    ProductId?: unknown;
    LocalizedProperties?: { ProductTitle?: unknown }[];
    DisplaySkuAvailabilities?: { Sku?: { Properties?: { IsTrial?: unknown } }; Availabilities?: RawMsAvailability[] }[];
  }[]) {
    const id = typeof p?.ProductId === 'string' ? p.ProductId : '';
    const url = microsoftProductUrl(id);
    const title = p?.LocalizedProperties?.[0]?.ProductTitle;
    if (!url || typeof title !== 'string' || !title.trim() || !isAllowedExternalLink(url)) continue;
    let best: { price: number; regular: number } | null = null;
    for (const sku of Array.isArray(p.DisplaySkuAvailabilities) ? p.DisplaySkuAvailabilities : []) {
      if (sku?.Sku?.Properties?.IsTrial === true) continue;
      for (const a of Array.isArray(sku?.Availabilities) ? sku.Availabilities : []) {
        if (!Array.isArray(a?.Actions) || !a.Actions.includes('Purchase')) continue;
        if (a.RemediationRequired === true) continue;
        const platforms = a.Conditions?.ClientConditions?.AllowedPlatforms;
        if (!Array.isArray(platforms) || !platforms.some((x) => x?.PlatformName === 'Windows.Desktop')) continue;
        const start = typeof a.Conditions?.StartDate === 'string' ? Date.parse(a.Conditions.StartDate) : NaN;
        const end = typeof a.Conditions?.EndDate === 'string' ? Date.parse(a.Conditions.EndDate) : NaN;
        if ((Number.isFinite(start) && start > nowMs) || (Number.isFinite(end) && end < nowMs)) continue;
        const pr = a.OrderManagementData?.Price;
        if (pr?.CurrencyCode !== 'CAD') continue;
        const price = msCents(pr.ListPrice);
        const msrp = msCents(pr.MSRP) ?? price;
        if (price == null || msrp == null) continue;
        if (price === 0 && msrp !== 0) continue; // 0 $ sans être gratuit : offre spéciale, pas le vrai prix
        if (!best || price < best.price) best = { price, regular: Math.max(msrp, price) };
      }
    }
    if (best) out.push({ id, title: title.trim(), ...best, url });
  }
  return out;
}

/**
 * Prix Microsoft du jeu demandé : l'édition au même nom d'abord (« X Standard Edition » vaut « X »),
 * sinon la moins chère des autres éditions du même jeu, avec son nom. Jamais une suite ni un autre jeu.
 */
export function matchMicrosoftProduct(products: readonly MicrosoftProduct[], title: string): GogExactPrice | null {
  const toPrice = (p: MicrosoftProduct, name: string): GogExactPrice => {
    const cut = p.regular > 0 ? Math.max(0, Math.min(100, Math.round((1 - p.price / p.regular) * 100))) : 0;
    return { price: p.price, regular: p.regular, cut, currency: 'CAD', url: p.url, title: name };
  };
  const plain = (t: string) => t.replace(/\s*(?:[-–—:(]\s*)?standard(?:\s+edition)?\s*\)?\s*$/i, '').trim();
  const exact = products.filter((p) => sameStoreTitle(p.title, title) || sameStoreTitle(plain(p.title), title));
  if (exact.length > 0) {
    const p = [...exact].sort((a, b) => a.price - b.price)[0];
    return toPrice(p, title);
  }
  const key = editionKey(title);
  if (!key) return null;
  const same = products.filter((p) => editionKey(p.title) === key).sort((a, b) => a.price - b.price);
  return same[0] ? toPrice(same[0], same[0].title) : null;
}

// ---- 3. GamerPower (jeux gratuits PC) ----------------------------------------------------------

export interface RawGamerPowerItem {
  id?: number;
  title?: string;
  worth?: string;
  platforms?: string;
  type?: string;
  status?: string;
  end_date?: string;
  published_date?: string;
  open_giveaway_url?: string;
  gamerpower_url?: string;
  image?: string;
  thumbnail?: string;
}

function gamerPowerShop(platforms: string, rawTitle: string): string | null {
  const p = platforms.toLowerCase();
  const t = rawTitle.toLowerCase();
  if (t.includes('(stove)')) return null;
  if (p.includes('epic games')) return 'Epic Games Store';
  if (p.includes('steam')) return 'Steam';
  if (p.includes('gog')) return 'GOG';
  if (p.includes('ubisoft')) return 'Ubisoft Connect';
  if (p.includes('xbox')) return 'Xbox';
  if (p.includes('itch.io') || p.includes('itchio') || t.includes('(itch.io)') || t.includes('(itchio)')) return 'itch.io';
  if (t.includes('(indiegala)')) return 'IndieGala';
  if (p.includes('drm-free') || p.includes('pc')) return 'PC';
  return null;
}

const GAMERPOWER_STALE_MS = 30 * 24 * 60 * 60_000;

function cleanGiveawayTitle(rawTitle: string): string {
  return rawTitle
    .replace(/\s*\([^)]+\)\s*(?:key\s+)?giveaway\s*$/i, '')
    .replace(/\s+(?:key\s+)?giveaway\s*$/i, '')
    .trim();
}

function parseGamerPowerEndDate(raw: string | undefined): string | null {
  if (!raw || raw.trim().toUpperCase() === 'N/A') return null;
  const trimmed = raw.trim();
  const m = /^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}:\d{2})$/.exec(trimmed);
  const iso = m ? `${m[1]}T${m[2]}Z` : trimmed;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

export function parseGamerPowerGiveaways(raw: unknown, fxRate: number | null, nowMs: number): StoreFreeGame[] {
  if (!Array.isArray(raw)) return [];
  const out: StoreFreeGame[] = [];
  for (const it of raw as RawGamerPowerItem[]) {
    if (typeof it?.id !== 'number' || !it.title?.trim()) continue;
    if (it.status && it.status.toLowerCase() !== 'active') continue;
    if (it.type && it.type.toLowerCase() !== 'game') continue;
    // Écarte les tirages / clés à débloquer sur des sites tiers (ex. Alienware ARP).
    if (/\bkey\s+giveaway\b/i.test(it.title)) continue;

    const shop = gamerPowerShop(it.platforms ?? '', it.title);
    if (!shop) continue;

    const endsAt = parseGamerPowerEndDate(it.end_date);
    if (endsAt && Date.parse(endsAt) <= nowMs) continue;
    // Sans date de fin et publié il y a plus de 30 jours : souvent fini depuis longtemps, on ne le montre plus.
    if (!endsAt) {
      const published = parseGamerPowerEndDate(it.published_date);
      if (published && nowMs - Date.parse(published) > GAMERPOWER_STALE_MS) continue;
    }

    const url = isAllowedExternalLink(it.open_giveaway_url ?? '')
      ? (it.open_giveaway_url as string)
      : isAllowedExternalLink(it.gamerpower_url ?? '')
        ? (it.gamerpower_url as string)
        : null;
    if (!url) continue;

    const title = cleanGiveawayTitle(it.title);
    if (!title) continue;

    const worthUsd = parseDollarCents(it.worth);
    const conv = worthUsd != null && worthUsd > 0 ? convertUsdCents(worthUsd, fxRate) : null;
    const image =
      it.image && isAllowedImageUrl(it.image)
        ? it.image
        : it.thumbnail && isAllowedImageUrl(it.thumbnail)
          ? it.thumbnail
          : undefined;

    out.push({
      id: `gp:${it.id}`,
      title,
      shop,
      url,
      endsAt,
      // GamerPower ne donne pas de fuseau horaire : l'heure de fin n'est qu'une approximation.
      ...(endsAt ? { endsApprox: true } : {}),
      kind: 'keep',
      ...(image ? { image } : {}),
      ...(conv ? { regular: conv.amount, currency: conv.currency, ...(conv.estimated ? { regularEstimated: true } : {}) } : {}),
    });
  }
  return out;
}

// ---- 4. IsThereAnyDeal RSS public (bundles en CAD sans clé) ------------------------------------

/** Décodage sûr et en une passe des entités HTML usuelles (aucune expansion récursive ni DTD). */
function decodeHtmlEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (m, code: string) => {
    const lower = code.toLowerCase();
    if (lower === 'amp') return '&';
    if (lower === 'lt') return '<';
    if (lower === 'gt') return '>';
    if (lower === 'quot') return '"';
    if (lower === 'apos') return "'";
    if (lower === 'nbsp') return ' ';
    if (lower.startsWith('#x')) {
      const cp = Number.parseInt(lower.slice(2), 16);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
    }
    if (lower.startsWith('#')) {
      const cp = Number.parseInt(lower.slice(1), 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
    }
    return m;
  });
}

function extractTag(block: string, tag: string): string {
  const m = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i').exec(block);
  if (!m) return '';
  return m[1].replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/i, '$1').trim();
}

export function parseItadBundlesRss(xml: string, nowMs: number): StoreBundle[] {
  if (typeof xml !== 'string' || !/<item>/i.test(xml)) return [];
  const items = xml.match(/<item>[\s\S]*?<\/item>/gi) ?? [];
  const out: StoreBundle[] = [];

  for (const item of items) {
    const guid = decodeHtmlEntities(extractTag(item, 'guid'));
    const link = decodeHtmlEntities(extractTag(item, 'link'));
    const rawTitle = decodeHtmlEntities(extractTag(item, 'title'));
    const desc = extractTag(item, 'description');
    if (!rawTitle || !desc) continue;

    // Titre de la forme « Nom du bundle by Boutique »
    const byIdx = rawTitle.lastIndexOf(' by ');
    const title = (byIdx > 0 ? rawTitle.slice(0, byIdx) : rawTitle).trim();
    const shop = (byIdx > 0 ? rawTitle.slice(byIdx + 4) : '—').trim();
    if (!title) continue;

    // Date d'expiration (« expires on Sat, 09 Jan 2027 06:00:36 +0100 »)
    let expiry: string | null = null;
    const expMatch = /expires on\s+([^|<\n]+)/i.exec(desc);
    if (expMatch) {
      const ms = Date.parse(expMatch[1].trim());
      if (!Number.isNaN(ms)) {
        if (ms <= nowMs) continue;
        expiry = new Date(ms).toISOString();
      }
    }

    // Lien direct de la boutique (« <a href=https://...>go to bundle</a> ») ou repli sur la fiche ITAD
    const goMatch = /<a\s+href=(?:"([^"]+)"|'([^']+)'|([^\s>]+))[^>]*>\s*go to bundle\s*<\/a>/i.exec(desc);
    const directUrl = decodeHtmlEntities(goMatch?.[1] ?? goMatch?.[2] ?? goMatch?.[3] ?? '');
    const url = isAllowedExternalLink(directUrl)
      ? directUrl
      : isAllowedExternalLink(link)
        ? link
        : isAllowedExternalLink(guid)
          ? guid
          : null;
    if (!url) continue;

    // Paliers (`<b>Tier N</b>` suivis éventuellement de `Price: $7.22` et des liens de jeux)
    const tierChunks = desc.split(/<b>\s*Tier\s+\d+\s*<\/b>/i).slice(1);
    const tiers: StoreBundleTier[] = [];
    for (const chunk of tierChunks) {
      const priceMatch = /Price:\s*(CA\$|US\$|\$)\s*(\d+(?:\.\d{1,2})?)/i.exec(chunk);
      const price = priceMatch ? Math.round(Number(priceMatch[2]) * 100) : null;
      const tierCurrency = priceMatch && /^US\$$/i.test(priceMatch[1]) ? 'USD' : 'CAD';
      const games: { id: string; title: string }[] = [];
      const gameRe = /<a\s+href="https:\/\/isthereanydeal\.com\/game\/([^"/]+)\/info\/"[^>]*>([\s\S]*?)<\/a>/gi;
      let gm: RegExpExecArray | null;
      while ((gm = gameRe.exec(chunk)) !== null) {
        const gTitle = decodeHtmlEntities(gm[2].replace(/<[^>]+>/g, '')).trim();
        if (!gTitle) continue;
        games.push({ id: `itad-slug:${gm[1]}`, title: gTitle });
      }
      if (games.length > 0) {
        tiers.push({ price, currency: tierCurrency, games });
      }
    }
    if (tiers.length === 0) continue;

    tiers.sort((a, b) => (a.price ?? Number.MAX_SAFE_INTEGER) - (b.price ?? Number.MAX_SAFE_INTEGER));
    const uniqueTitles = new Set(tiers.flatMap((t) => t.games.map((g) => g.title.toLowerCase())));
    const idMatch = /\/bundles\/(\d+)/.exec(guid || link);
    const id = idMatch ? `itad-rss:${idMatch[1]}` : `itad-rss:${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48)}`;

    out.push({
      id,
      title,
      shop,
      url,
      expiry,
      tiers,
      gameCount: uniqueTitles.size,
    });
  }

  return out;
}

// ---- Steam : avis, type, étiquettes et classement d'âge (IStoreBrowseService/GetItems, public, sans clé) ----

export interface SteamItemInfo {
  /** 0 = jeu ; 1 = démo ; 4 = contenu téléchargeable ; 6 = musique… */
  type?: number;
  reviews?: { count: number; percent: number };
  tagIds: number[];
  adult: boolean;
  /** Vrai en-tête 460 × 215 de la boutique (adresse hachée des jeux récents), quand Steam le donne. */
  header?: string;
}

export function steamItemsUrl(appIds: readonly string[]): string {
  const input = {
    ids: appIds.map((a) => ({ appid: Number(a) })),
    context: { country_code: 'CA', language: 'english' },
    data_request: { include_tag_count: 12, include_reviews: true, include_assets: true },
  };
  return `https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=${encodeURIComponent(JSON.stringify(input))}`;
}

interface RawSteamItem {
  appid?: number;
  success?: number;
  type?: number;
  content_descriptorids?: number[];
  tagids?: number[];
  reviews?: { summary_filtered?: { review_count?: number; percent_positive?: number } };
  assets?: { asset_url_format?: string; header?: string };
}

const STEAM_ASSETS_BASE = 'https://shared.akamai.steamstatic.com/store_item_assets/';

function steamItemHeader(assets: RawSteamItem['assets']): string | undefined {
  const fmt = assets?.asset_url_format;
  const file = assets?.header;
  if (typeof fmt !== 'string' || !fmt.includes('${FILENAME}') || typeof file !== 'string' || !/^[\w./-]+$/.test(file)) return undefined;
  // Ex. « steam/apps/620/${FILENAME}?t=1790187113 » (le ?t= sert de version à l'image).
  if (!/^[\w./${}-]+(?:\?t=\d+)?$/.test(fmt)) return undefined;
  const url = STEAM_ASSETS_BASE + fmt.replace('${FILENAME}', file);
  return isAllowedImageUrl(url) ? url : undefined;
}

export function parseSteamItems(raw: unknown): Map<string, SteamItemInfo> {
  const out = new Map<string, SteamItemInfo>();
  const items = (raw as { response?: { store_items?: RawSteamItem[] } })?.response?.store_items;
  if (!Array.isArray(items)) return out;
  for (const it of items) {
    if (typeof it?.appid !== 'number' || it.success !== 1) continue;
    const tagIds = Array.isArray(it.tagids) ? it.tagids.filter((n) => Number.isInteger(n)) : [];
    const r = it.reviews?.summary_filtered;
    const header = steamItemHeader(it.assets);
    const info: SteamItemInfo = {
      tagIds,
      adult: isAdultGame(it.content_descriptorids, tagIds),
      ...(typeof it.type === 'number' ? { type: it.type } : {}),
      ...(r && typeof r.review_count === 'number' && typeof r.percent_positive === 'number'
        ? { reviews: { count: r.review_count, percent: r.percent_positive } }
        : {}),
      ...(header ? { header } : {}),
    };
    out.set(String(it.appid), info);
  }
  return out;
}

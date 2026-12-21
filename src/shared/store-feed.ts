/**
 * Serveur maison de la Boutique (choix du 20 déc. 2026) : le MacBook prépare la Boutique toutes les 3 h,
 * avec les vrais prix Epic au Canada lus dans un vrai navigateur, et la dépose sur le relais Cloudflare.
 * Toutes les applis ArcadeX (la tienne, celle de ton ami) la lisent ; sans serveur, l'appli fait comme avant.
 *
 * Ce fichier : le format des fichiers déposés et la lecture des réponses de la boutique Epic.
 */
import { compareOffersExactFirst, editionKey, normalizeStoreTitle, sameStoreTitle, type StoreDealsPage, type StoreOffer } from './store';

/** Relais Cloudflare (Pages + KV, gratuit) : lecture publique, dépôt réservé au MacBook. Code : `server/worker/index.js`. */
export const STORE_FEED_URL = 'https://arcadex-boutique.pages.dev';

/** Version du format : l'appli ignore un fichier d'un format qu'elle ne connaît pas. */
export const FEED_FORMAT = 1;
/** Au-delà de 8 h sans mise à jour (2 passages manqués), l'appli ne se fie plus au serveur. */
export const FEED_MAX_AGE_MS = 8 * 60 * 60_000;
/** Pages de Soldes préparées d'avance (180 soldes chacune). */
export const FEED_DEALS_PAGES = 3;

export interface FeedEpicPrice {
  title: string;
  price: number;
  regular: number;
  cut: number;
  currency: string;
  url: string;
}

export interface FeedEpicPrices {
  format: number;
  updatedAt: string;
  /** Clé : titre normalisé (`normalizeStoreTitle`). */
  prices: Record<string, FeedEpicPrice>;
}

export interface FeedDealsPage extends Pick<StoreDealsPage, 'games' | 'nextOffset'> {
  format: number;
  updatedAt: string;
}

export interface FeedMeta {
  format: number;
  updatedAt: string;
  /** Combien de prix Epic exacts le serveur a lus à ce passage. */
  epicPrices: number;
  deals: number;
}

export function isFreshFeed(updatedAt: unknown, now: number): boolean {
  if (typeof updatedAt !== 'string') return false;
  const t = Date.parse(updatedAt);
  return Number.isFinite(t) && now - t < FEED_MAX_AGE_MS && t - now < 10 * 60_000;
}

// ---- Boutique Epic : réponses « searchStore » que la page de recherche reçoit elle-même ---------------

interface RawEpicElement {
  title?: string;
  productSlug?: string | null;
  urlSlug?: string | null;
  offerType?: string;
  catalogNs?: { mappings?: { pageSlug?: string; pageType?: string }[] | null } | null;
  offerMappings?: { pageSlug?: string; pageType?: string }[] | null;
  price?: { totalPrice?: { discountPrice?: number; originalPrice?: number; currencyCode?: string } } | null;
}

function epicSlug(e: RawEpicElement): string | null {
  const pick = (list?: { pageSlug?: string; pageType?: string }[] | null) =>
    (list ?? []).find((m) => m?.pageSlug && (m.pageType === 'productHome' || !m.pageType))?.pageSlug ?? (list ?? []).find((m) => m?.pageSlug)?.pageSlug;
  const raw = pick(e.catalogNs?.mappings) ?? pick(e.offerMappings) ?? e.productSlug ?? e.urlSlug ?? null;
  if (!raw) return null;
  const slug = raw.replace(/\/home$/, '');
  return /^[a-z0-9][a-z0-9-]*(\/[a-z0-9-]+)?$/i.test(slug) ? slug : null;
}

/**
 * Fiches de jeu Epic (titre + `price.totalPrice`) cachées n'importe où dans une réponse : la réponse GraphQL
 * classique (`data.Catalog.searchStore.elements`) comme les données que la page embarque elle-même.
 */
export function findEpicElements(raw: unknown): RawEpicElement[] {
  const out: RawEpicElement[] = [];
  const seen = new Set<unknown>();
  let budget = 200_000;
  const walk = (v: unknown, depth: number): void => {
    if (!v || typeof v !== 'object' || depth > 14 || budget-- <= 0 || seen.has(v)) return;
    seen.add(v);
    if (Array.isArray(v)) {
      for (const x of v) walk(x, depth + 1);
      return;
    }
    const o = v as RawEpicElement & Record<string, unknown>;
    if (typeof o.title === 'string' && o.price && typeof o.price === 'object' && o.price.totalPrice && typeof o.price.totalPrice === 'object') {
      out.push(o);
      return;
    }
    for (const k of Object.keys(o)) walk(o[k], depth + 1);
  };
  walk(raw, 0);
  return out;
}

/**
 * Lit les jeux et leurs prix dans une réponse de la boutique Epic (voir `findEpicElements`).
 * Seulement les prix en dollars canadiens : un autre pays ne donne rien.
 */
export function parseEpicSearch(raw: unknown): FeedEpicPrice[] {
  const out: FeedEpicPrice[] = [];
  for (const e of findEpicElements(raw)) {
    const title = e?.title?.trim();
    const tp = e?.price?.totalPrice;
    if (!title || !tp || tp.currencyCode !== 'CAD') continue;
    const price = tp.discountPrice;
    const regular = tp.originalPrice;
    if (typeof price !== 'number' || typeof regular !== 'number' || price < 0 || regular < price) continue;
    const slug = epicSlug(e);
    if (!slug) continue;
    out.push({
      title,
      price,
      regular,
      cut: regular > 0 ? Math.round((1 - price / regular) * 100) : 0,
      currency: 'CAD',
      url: `https://store.epicgames.com/en-CA/p/${slug}`,
    });
  }
  return out;
}

/** Monnaies vues dans une réponse Epic (pour le journal du serveur quand aucun prix n'est trouvé). */
export function epicCurrencies(raw: unknown): string[] {
  return [...new Set(findEpicElements(raw).map((e) => e.price?.totalPrice?.currencyCode).filter((c): c is string => typeof c === 'string'))];
}

/** Le bon jeu dans les résultats Epic : même titre (accents et ™ ignorés), jamais une suite ou un autre jeu. */
export function matchEpicPrice(list: readonly FeedEpicPrice[], title: string): FeedEpicPrice | null {
  return list.find((p) => sameStoreTitle(p.title, title)) ?? null;
}

/** Mot-clé de recherche Epic pour un titre (le jeu sans l'édition, pour voir toutes ses éditions d'un coup). */
export function epicSearchKeywords(title: string): string {
  return editionKey(title) || normalizeStoreTitle(title);
}

export function isEpicShop(shop: string): boolean {
  return /^epic/i.test(shop);
}

/**
 * Remplace une offre Epic estimée (« Voir le prix ») par le vrai prix Epic lu par le serveur, si le titre
 * correspond exactement. Les autres offres ne changent pas.
 */
export function applyEpicPrices(offers: readonly StoreOffer[], title: string, prices: FeedEpicPrices | null): StoreOffer[] {
  let changed = false;
  const out = offers.map((o) => {
    if (!isEpicShop(o.shop) || !o.estimated) return o;
    const hit = prices?.prices[normalizeStoreTitle(o.edition ?? title)];
    // Sans vrai prix : « Voir le prix » mène à la recherche Epic, toujours valide. Le lien CheapShark peut
    // tomber sur une fiche Epic disparue (« Page not found », vu sur EA SPORTS FC 26 le 21 déc.).
    if (!hit) return { ...o, url: epicSearchUrl(o.edition ?? title) };
    changed = true;
    const { estimated: _e, ...rest } = o;
    return { ...rest, price: hit.price, regular: hit.regular, cut: hit.cut, currency: hit.currency, url: hit.url };
  });
  return changed ? out.sort(compareOffersExactFirst) : out;
}

/** Page de recherche de la boutique Epic au Canada pour un titre (sans ™ ni ®, que la recherche Epic gère mal). */
export function epicSearchUrl(title: string): string {
  const q = title.replace(/[™®©]/g, '').replace(/\s+/g, ' ').trim();
  return `https://store.epicgames.com/en-CA/browse?q=${encodeURIComponent(q)}&sortBy=relevancy&sortDir=DESC`;
}

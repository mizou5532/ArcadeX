/**
 * Boutique (spec 2026-12-20, maquette « Vitrine ») : types et calculs partagés.
 *
 * Les prix sont en centimes, comme `Price` (« 30,34 $ » = 3034). Un jeu de la boutique a pour
 * identifiant l'UUID IsThereAnyDeal, ou `steam:<appid>` quand la clé IsThereAnyDeal n'est pas
 * réglée (repli sur la boutique Steam seule).
 */

/** Une offre d'une boutique pour un jeu. */
export interface StoreOffer {
  shopId: number;
  shop: string;
  /** Prix actuel (centimes). */
  price: number;
  /** Prix normal (centimes). */
  regular: number;
  /** Rabais en %. */
  cut: number;
  currency: string;
  url: string;
  /** Fin de l'offre (ISO), si la boutique la donne. */
  expiry?: string | null;
  /** Plus bas prix jamais vu dans cette boutique (centimes). */
  storeLow?: number | null;
}

/** Un jeu dans une liste (recherche, soldes). */
export interface StoreGameSummary {
  id: string;
  title: string;
  image?: string;
  /** AppID Steam quand il est connu (images, amis). */
  appId?: string;
  best?: StoreOffer | null;
  /** Nombre de boutiques qui le vendent (quand connu). */
  offerCount?: number;
  /** Plus bas prix jamais vu, toutes boutiques (centimes). */
  historyLow?: number | null;
}

/** Pourquoi une liste est vide ou partielle. */
export type StoreStatus = 'ok' | 'no-key' | 'error';

export interface StoreSearchResult {
  status: StoreStatus;
  games: StoreGameSummary[];
}

export interface StoreDealsQuery {
  /** Boutiques à garder (identifiants IsThereAnyDeal) ; vide = toutes. */
  shops?: number[];
  /** Rabais minimum en %. */
  minCut?: number;
  offset?: number;
}

export interface StoreDealsPage {
  status: StoreStatus;
  games: StoreGameSummary[];
  nextOffset: number | null;
}

/** Jeu en solde que des amis possèdent déjà. */
export interface StoreFriendDeal extends StoreGameSummary {
  appId: string;
  friendIds: string[];
}

export interface StoreFriendDeals {
  status: StoreStatus | 'no-friends';
  games: StoreFriendDeal[];
}

/** Jeu gratuit à récupérer (ou bientôt gratuit). */
export interface StoreFreeGame {
  id: string;
  title: string;
  image?: string;
  shop: string;
  url: string;
  /** Début et fin de l'offre (ISO). */
  startsAt?: string | null;
  endsAt?: string | null;
  upcoming?: boolean;
  /** Prix normal (centimes), si connu. */
  regular?: number | null;
  currency?: string;
}

export interface StoreFreeGames {
  /** `no-key` : seuls les gratuits Epic sont connus (les autres boutiques passent par IsThereAnyDeal). */
  status: StoreStatus;
  games: StoreFreeGame[];
}

export interface StoreBundleTier {
  price: number;
  currency: string;
  games: { id: string; title: string }[];
}

export interface StoreBundle {
  id: string;
  title: string;
  shop: string;
  url: string;
  expiry?: string | null;
  tiers: StoreBundleTier[];
  gameCount: number;
}

export interface StoreBundles {
  status: StoreStatus;
  bundles: StoreBundle[];
}

export interface StoreReview {
  source: string;
  score: number;
  count?: number;
}

export interface StoreGameDetail {
  status: StoreStatus;
  id: string;
  title: string;
  image?: string;
  appId?: string;
  description?: string;
  screenshots: string[];
  tags: string[];
  releaseDate?: string;
  developers: string[];
  publishers: string[];
  reviews: StoreReview[];
  /** Offres triées du moins cher au plus cher. */
  offers: StoreOffer[];
  historyLow?: { price: number; currency: string } | null;
  /** Bundles en cours qui contiennent ce jeu. */
  bundles: { id: string; title: string; shop: string; url: string }[];
}

/** Titre réduit pour comparer des jeux entre boutiques : « Hades II™ » et « HADES 2 » restent différents, mais pas la ponctuation. */
export function normalizeStoreTitle(title: string): string {
  return title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[™®©]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Meilleure offre : la moins chère, puis le plus gros rabais, puis le nom de la boutique. */
export function bestOffer(offers: readonly StoreOffer[]): StoreOffer | null {
  if (offers.length === 0) return null;
  return [...offers].sort(compareOffers)[0];
}

export function compareOffers(a: StoreOffer, b: StoreOffer): number {
  return a.price - b.price || b.cut - a.cut || a.shop.localeCompare(b.shop);
}

/** Vrai si le prix actuel est au plus bas jamais vu (tolérance 2 % + 5 cts, comme le badge n° 86). */
export function isAtHistoryLow(price: number, low: number | null | undefined): boolean {
  if (low == null || low <= 0 || price <= 0) return false;
  return price <= Math.round(low * 1.02) + 5;
}

/** Retire les jeux déjà possédés (comparaison par titre, toutes plateformes confondues). */
export function hideOwned<T extends { title: string }>(games: readonly T[], ownedTitles: ReadonlySet<string>): T[] {
  if (ownedTitles.size === 0) return [...games];
  return games.filter((g) => !ownedTitles.has(normalizeStoreTitle(g.title)));
}

/** Temps restant avant une date, en jours et heures (« 4 j 8 h », « 10 h », « 25 min »). */
export function timeLeft(endIso: string | null | undefined, nowMs: number): { days: number; hours: number; minutes: number } | null {
  if (!endIso) return null;
  const end = Date.parse(endIso);
  if (Number.isNaN(end) || end <= nowMs) return null;
  const totalMin = Math.floor((end - nowMs) / 60_000);
  return { days: Math.floor(totalMin / 1440), hours: Math.floor((totalMin % 1440) / 60), minutes: totalMin % 60 };
}

/** Identifiant de repli Steam (`steam:<appid>`) → appid, sinon null. */
export function steamFallbackAppId(id: string): string | null {
  const m = /^steam:(\d+)$/.exec(id);
  return m ? m[1] : null;
}

/** Boutique suivie par IsThereAnyDeal (liste lue au besoin, triée par nombre de soldes). */
export interface StoreShop {
  id: number;
  title: string;
  deals: number;
}

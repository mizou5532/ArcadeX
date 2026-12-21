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
  /** Vrai si le prix en CAD est estimé depuis un prix en USD (taux Banque du Canada). */
  estimated?: boolean;
  /** Nom du produit dans cette boutique quand ce n'est pas la même édition (ex. « Need for Speed Heat » à côté d'une Deluxe). */
  edition?: string;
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
  /** Vrai si `historyLow` est une estimation convertie de USD en CAD. */
  historyLowEstimated?: boolean;
  /** Amis Steam qui possèdent déjà ce jeu (si connus). */
  friendIds?: string[];
  /** Avis Steam (nombre et % positifs), quand connus. */
  reviews?: { count: number; percent: number } | null;
  /** Note de la presse (Metacritic), quand connue. */
  metacritic?: number;
  /** Étiquettes Steam (genres), pour la rangée « Pour toi ». */
  tagIds?: number[];
  /** Type Steam (0 = jeu ; autre = démo, extension, musique…). */
  steamType?: number;
  /** Jeu pour adultes (classement Steam). */
  adult?: boolean;
}

/** Pourquoi une liste est vide ou partielle. */
export type StoreStatus = 'ok' | 'no-key' | 'error';

export interface StoreSearchResult {
  status: StoreStatus;
  games: StoreGameSummary[];
}

export interface StoreDealsQuery {
  /** Boutiques à garder (identifiants IsThereAnyDeal ou CheapShark) ; vide = toutes. */
  shops?: number[];
  /** Rabais minimum en %. */
  minCut?: number;
  offset?: number;
}

export interface StoreDealsPage {
  status: StoreStatus;
  games: StoreGameSummary[];
  nextOffset: number | null;
  /** Source des prix (ex. `cheapshark` en mode sans clé, `itad` avec clé, `steam` en repli). */
  source?: 'cheapshark' | 'itad' | 'steam';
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
  /** Vrai si `regular` est estimé de USD en CAD. */
  regularEstimated?: boolean;
  /** Vrai si l'heure de fin est approximative (source sans fuseau horaire, ex. GamerPower). */
  endsApprox?: boolean;
  /** À garder pour toujours ou à essayer gratuitement (week-end gratuit). */
  kind?: 'keep' | 'try';
  /** Déjà présent dans la bibliothèque de l'utilisateur. */
  owned?: boolean;
  /** AppID Steam quand connu. */
  appId?: string;
  /** Amis Steam qui l'ont déjà. */
  friendIds?: string[];
}

export interface StoreFreeGames {
  status: StoreStatus;
  games: StoreFreeGame[];
  /** Vrai si GamerPower a complété la liste (attribution requise par leurs conditions). */
  hasGamerPower?: boolean;
}

/** Moment du rappel avant la fin d'un jeu gratuit. */
export type StoreReminderLead = 'eve-19' | '24h' | '6h';

export interface StoreReminder {
  id: string;
  title: string;
  shop: string;
  url: string;
  endsAt: string | null;
  notifyAt: string;
  upcoming?: boolean;
  notifiedAt?: string;
}

export interface StoreReminderInput {
  id: string;
  title: string;
  shop: string;
  url: string;
  endsAt?: string | null;
  startsAt?: string | null;
  upcoming?: boolean;
}

export interface StoreClaimedFreeGame {
  id: string;
  title: string;
  shop: string;
  regular?: number | null;
  currency?: string;
  claimedAt: string;
}

export interface StoreClaimInput {
  id: string;
  title: string;
  shop: string;
  regular?: number | null;
  currency?: string;
}

export interface StoreFreeState {
  lead: StoreReminderLead;
  reminders: StoreReminder[];
  claimed: StoreClaimedFreeGame[];
}

export interface StoreBundleTier {
  /** Prix du palier en centimes, ou null pour un bundle « au choix » sans prix fixe. */
  price: number | null;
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
  historyLow?: { price: number; currency: string; estimated?: boolean } | null;
  /** Bundles en cours qui contiennent ce jeu. */
  bundles: { id: string; title: string; shop: string; url: string }[];
  /** Date ISO du dernier relevé des prix en cache. */
  checkedAt?: string;
  /** Fiche express : seulement le prix Steam, les autres boutiques arrivent avec la fiche complète. */
  partial?: boolean;
}

/** Titre réduit pour comparer des jeux entre boutiques : « Hades II™ » et « HADES 2 » restent différents, mais pas la ponctuation. */
export function normalizeStoreTitle(title: string): string {
  return title
    .replace(/[™®©]/g, '')
    .replace(/['’`]/g, '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Titre compact pour comparer deux boutiques : « Assassin's Creed® Valhalla » → « assassinscreedvalhalla ». */
export function compactStoreTitle(title: string): string {
  return normalizeStoreTitle(title).replace(/\s+/g, '');
}

/** Comme CheapShark : les lettres hors ASCII (ö, é…) sont retirées, pas remplacées (« Ragnarök » → « ragnark »). */
function droppedAccentsTitle(title: string): string {
  return compactStoreTitle(title.replace(/['’`]/g, '').replace(/[^\x00-\x7f]/g, ''));
}

/**
 * Même jeu dans deux boutiques ? Titres identiques une fois compactés, ou identiques quand on retire les lettres
 * accentuées comme le fait CheapShark. Jamais d'à-peu-près : « Division » et « Division 2 » restent différents.
 */
export function sameStoreTitle(a: string, b: string): boolean {
  const x = compactStoreTitle(a);
  const y = compactStoreTitle(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const dx = droppedAccentsTitle(a);
  const dy = droppedAccentsTitle(b);
  return dx.length > 0 && (dx === y || dy === x || dx === dy);
}

/** Boutiques dont l'appli lit un vrai prix canadien (Steam, GOG, Ubisoft, Microsoft Store PC). Les autres : « Voir le prix ». */
export function hasExactCadPriceSource(shop: string): boolean {
  return /^(?:steam|gog|ubisoft|uplay|microsoft|xbox)/i.test(shop);
}

/** Meilleure offre en mettant les prix exacts devant les prix estimés (affichés « Voir le prix »). */
export function compareOffersExactFirst(a: StoreOffer, b: StoreOffer): number {
  return (a.estimated ? 1 : 0) - (b.estimated ? 1 : 0) || compareOffers(a, b);
}

/**
 * Boutiques gardées dans le comparateur de prix : seulement les boutiques des lanceurs eux-mêmes
 * (choix du propriétaire du 20 déc. 2026 : aucun site qui revend des clés).
 */
const OFFICIAL_SHOP_PATTERNS: readonly RegExp[] = [
  /^steam$/,
  /^gog(?: com)?$/,
  /^epic(?: games?)?(?: store)?$/, // « Epic Game Store » chez IsThereAnyDeal
  /^(?:ubisoft(?: connect| store)?|uplay)$/,
  /^(?:ea(?: app| store)?|origin)$/, // « EA Store » chez IsThereAnyDeal
  /^(?:blizzard(?: shop)?|battle net)$/,
  /^(?:microsoft(?: store)?|xbox(?: store)?)$/,
];

/** Vrai si la boutique est celle d'un lanceur (Steam, GOG, Epic, Ubisoft, EA, Blizzard, Microsoft). */
export function isOfficialShop(shop: string): boolean {
  const n = normalizeStoreTitle(shop);
  return OFFICIAL_SHOP_PATTERNS.some((re) => re.test(n));
}

/** Meilleure offre : la moins chère, puis le plus gros rabais, puis le nom de la boutique. */
export function bestOffer(offers: readonly StoreOffer[]): StoreOffer | null {
  if (offers.length === 0) return null;
  return [...offers].sort(compareOffersExactFirst)[0];
}

export function compareOffers(a: StoreOffer, b: StoreOffer): number {
  if (a.currency !== b.currency) {
    if (a.currency === 'CAD') return -1;
    if (b.currency === 'CAD') return 1;
  }
  return a.price - b.price || b.cut - a.cut || a.shop.localeCompare(b.shop);
}

/** Vrai si le prix actuel est au plus bas jamais vu (tolérance 2 % + 5 cts, comme le badge n° 86). */
export function isAtHistoryLow(price: number, low: number | null | undefined): boolean {
  if (low == null || low <= 0 || price <= 0) return false;
  return price <= Math.round(low * 1.02) + 5;
}

/** Vrai si le prix actuel est proche du plus bas jamais vu (≤ +15 %), sans l'atteindre tout à fait. */
export function isNearHistoryLow(price: number, low: number | null | undefined): boolean {
  if (low == null || low <= 0 || price <= 0) return false;
  if (isAtHistoryLow(price, low)) return false;
  return price <= Math.round(low * 1.15);
}

const EDITION_SUFFIX =
  /\s*(?:[-–—:(]\s*)?(?:(?:digital|standard|deluxe|ultimate|gold|premium|complete|definitive|legendary|special|collectors?|enhanced|elite|super deluxe|game of the year|goty)\s*)+(?:edition|version|bundle)?\s*\)?\s*$/i;

/**
 * Clé d'un jeu toutes éditions confondues : « Back 4 Blood: Deluxe Edition » et « Back 4 Blood Ultimate »
 * donnent « back 4 blood ». Sert à ne montrer qu'une carte par jeu dans les soldes.
 */
export function editionKey(title: string): string {
  let t = normalizeStoreTitle(title);
  for (let i = 0; i < 3; i++) {
    const next = t.replace(EDITION_SUFFIX, '').trim();
    if (next === t || !next) break;
    t = next;
  }
  return t;
}

/** Ne garde qu'une carte par jeu (toutes éditions) : la moins chère, l'ordre d'arrivée est conservé. */
export function dedupeEditions<T extends { title: string; best?: StoreOffer | null }>(games: readonly T[], seen: Map<string, number> = new Map()): T[] {
  const out: T[] = [];
  const pos = new Map<string, number>();
  for (const g of games) {
    const key = editionKey(g.title);
    if (!key) {
      out.push(g);
      continue;
    }
    if (seen.has(key) && !pos.has(key)) continue; // déjà montré sur une page précédente
    const i = pos.get(key);
    if (i === undefined) {
      pos.set(key, out.length);
      seen.set(key, 1);
      out.push(g);
    } else if ((g.best?.price ?? Infinity) < (out[i].best?.price ?? Infinity)) {
      out[i] = g;
    }
  }
  return out;
}

/** Vrai si chaque mot tapé commence un mot du titre (« hades » trouve « Hades II », pas « Cool Shades »). */
export function titleMatchesQuery(title: string, query: string): boolean {
  const words = normalizeStoreTitle(title).split(' ').filter(Boolean);
  const joined = words.join('');
  const tokens = normalizeStoreTitle(query).split(' ').filter(Boolean);
  if (tokens.length === 0) return true;
  return tokens.every((tok) => words.some((w) => w.startsWith(tok)) || (tok.length >= 4 && joined.includes(tok) && words.some((w) => tok.startsWith(w))));
}

/**
 * Prix normal aberrant : si une boutique annonce un prix normal bien plus haut que les autres
 * (vieux prix de lancement), on prend le prix normal le plus courant et on recalcule le rabais.
 */
export function normalizeOutlierRegulars(offers: readonly StoreOffer[]): StoreOffer[] {
  const regs = offers.filter((o) => o.regular > 0).map((o) => o.regular).sort((a, b) => a - b);
  if (regs.length < 3) return [...offers];
  const median = regs[Math.floor(regs.length / 2)];
  return offers.map((o) => {
    if (o.regular <= median * 1.5 || o.price > median) return o;
    const cut = median > 0 ? Math.max(0, Math.min(100, Math.round((1 - o.price / median) * 100))) : o.cut;
    return { ...o, regular: median, cut };
  });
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

/** Calcule l'heure d'envoi d'un rappel pour un jeu gratuit (la veille à 19:00 par défaut, ou 24 h / 6 h avant la fin). */
export function computeReminderTime(
  opts: { endsAt?: string | null; startsAt?: string | null; upcoming?: boolean },
  lead: StoreReminderLead,
  nowMs: number,
): string | null {
  if (opts.upcoming && opts.startsAt) {
    const start = Date.parse(opts.startsAt);
    if (!Number.isNaN(start) && start > nowMs) return new Date(start).toISOString();
  }
  if (!opts.endsAt) return null;
  const end = Date.parse(opts.endsAt);
  if (Number.isNaN(end) || end <= nowMs) return null;

  let target: number;
  if (lead === '6h') {
    target = end - 6 * 60 * 60_000;
  } else if (lead === '24h') {
    target = end - 24 * 60 * 60_000;
  } else {
    // La veille à 19:00 (heure locale).
    const d = new Date(end);
    d.setDate(d.getDate() - 1);
    d.setHours(19, 0, 0, 0);
    target = d.getTime();
    // Si la fin est tard le soir et que « la veille 19:00 » est déjà plus de 36 h avant, garder le soir d'avant reste clair.
    if (target >= end) target = end - 6 * 60 * 60_000;
  }

  // Si l'heure prévue est déjà passée mais que l'offre court toujours, rappeler 1 h avant la fin (ou dans 15 min si < 1 h).
  if (target <= nowMs) {
    const fallback = end - 60 * 60_000;
    target = fallback > nowMs ? fallback : Math.min(end - 60_000, nowMs + 15 * 60_000);
  }
  return new Date(Math.max(nowMs + 60_000, Math.min(target, end))).toISOString();
}

/** Tous les jeux uniques d'un bundle (tous paliers confondus). */
export function bundleGames(bundle: StoreBundle): { id: string; title: string }[] {
  const seen = new Set<string>();
  const out: { id: string; title: string }[] = [];
  for (const tier of bundle.tiers) {
    for (const g of tier.games) {
      const k = normalizeStoreTitle(g.title) || g.id;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(g);
    }
  }
  return out;
}

/** Jeux de la liste de souhaits présents dans un bundle (par ID IsThereAnyDeal ou par titre normalisé). */
export function bundleWishlistMatches<T extends { id: string; title: string; itadId?: string }>(
  bundle: StoreBundle,
  wishlistItems: readonly T[],
): T[] {
  if (wishlistItems.length === 0) return [];
  const games = bundleGames(bundle);
  const ids = new Set(games.map((g) => g.id));
  const titles = new Set(games.map((g) => normalizeStoreTitle(g.title)).filter(Boolean));
  return wishlistItems.filter((w) => (w.itadId && ids.has(w.itadId)) || titles.has(normalizeStoreTitle(w.title)));
}

/** Identifiant de repli Steam (`steam:<appid>`) → appid, sinon null. */
export function steamFallbackAppId(id: string): string | null {
  const m = /^steam:(\d+)$/.exec(id);
  return m ? m[1] : null;
}

/** Identifiant CheapShark (`cs:<gameId>`) → gameId, sinon null. */
export function cheapSharkGameId(id: string): string | null {
  const m = /^cs:(\d+)$/.exec(id);
  return m ? m[1] : null;
}

/** Boutique suivie par IsThereAnyDeal ou CheapShark (liste lue au besoin). */
export interface StoreShop {
  id: number;
  title: string;
  deals: number;
}

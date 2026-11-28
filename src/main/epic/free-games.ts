import type { EpicFreeGame } from '@shared/types';
import { fetchJson } from '../http';

const FREE_GAMES_URL =
  'https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=fr&country=FR&allowCountries=FR';

interface RawPromoOffer {
  startDate?: string;
  endDate?: string;
  discountSetting?: { discountType?: string; discountPercentage?: number };
}

interface RawElement {
  id?: string;
  title?: string;
  productSlug?: string | null;
  urlSlug?: string | null;
  catalogNs?: { mappings?: { pageSlug?: string; pageType?: string }[] };
  offerMappings?: { pageSlug?: string; pageType?: string }[];
  keyImages?: { type?: string; url?: string }[];
  price?: { totalPrice?: { discountPrice?: number; originalPrice?: number } };
  promotions?: {
    promotionalOffers?: { promotionalOffers?: RawPromoOffer[] }[];
  } | null;
}

interface RawResponse {
  data?: { Catalog?: { searchStore?: { elements?: RawElement[] } } };
}

const IMAGE_PREF = ['OfferImageWide', 'DieselStoreFrontWide', 'FeaturedMedia', 'Thumbnail', 'OfferImageTall'];

function pickImage(images?: { type?: string; url?: string }[]): string | undefined {
  if (!images?.length) return undefined;
  for (const pref of IMAGE_PREF) {
    const found = images.find((i) => i.type === pref && i.url);
    if (found?.url) return found.url;
  }
  return images.find((i) => i.url)?.url;
}

function pickSlug(el: RawElement): string | null {
  const m = el.offerMappings?.[0]?.pageSlug ?? el.catalogNs?.mappings?.[0]?.pageSlug;
  const raw = m || el.productSlug || el.urlSlug;
  if (!raw) return null;
  return raw.replace(/\/home$/, '').replace(/^\/+/, '');
}

/** Parse la réponse publique `freeGamesPromotions` d'Epic et garde les jeux gratuits en ce moment. */
export function parseEpicFreeGames(raw: RawResponse, nowMs = Date.now()): EpicFreeGame[] {
  const elements = raw?.data?.Catalog?.searchStore?.elements ?? [];
  const out: EpicFreeGame[] = [];

  for (const el of elements) {
    if (!el.id || !el.title) continue;
    const offers = (el.promotions?.promotionalOffers ?? []).flatMap((g) => g.promotionalOffers ?? []);
    const activeFree = offers.find((o) => {
      if (o.discountSetting?.discountPercentage !== 0) return false;
      const start = o.startDate ? Date.parse(o.startDate) : NaN;
      const end = o.endDate ? Date.parse(o.endDate) : NaN;
      if (Number.isNaN(start) || Number.isNaN(end)) return false;
      return start <= nowMs && nowMs < end;
    });
    if (!activeFree) continue;
    // Ignorer les articles qui sont gratuits en permanence (originalPrice === 0) sauf si promo explicite
    const discountPrice = el.price?.totalPrice?.discountPrice;
    if (discountPrice !== undefined && discountPrice !== 0) continue;

    const slug = pickSlug(el);
    const url = slug
      ? `https://store.epicgames.com/fr/p/${encodeURIComponent(slug)}`
      : 'https://store.epicgames.com/fr/free-games';
    const image = pickImage(el.keyImages);
    const item: EpicFreeGame = { id: el.id, title: el.title, url };
    if (image) item.image = image;
    if (activeFree.endDate) item.endsAt = activeFree.endDate;
    out.push(item);
  }
  return out;
}

let cached: { at: number; games: EpicFreeGame[] } | null = null;
const CACHE_TTL_MS = 60 * 60_000;

export async function getEpicFreeGames(nowMs = Date.now()): Promise<EpicFreeGame[]> {
  if (cached && nowMs - cached.at < CACHE_TTL_MS) return cached.games;
  try {
    const raw = await fetchJson<RawResponse>(FREE_GAMES_URL);
    const games = parseEpicFreeGames(raw, nowMs);
    cached = { at: nowMs, games };
    return games;
  } catch {
    return cached?.games ?? [];
  }
}

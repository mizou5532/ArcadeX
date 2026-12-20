import { epicLocale, epicStorePath } from '../content-language';
import type { EpicFreeGame } from '@shared/types';
import { fetchJson } from '../http';

const freeGamesUrl = () =>
  `https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=${epicLocale()}&country=FR&allowCountries=FR`;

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
    upcomingPromotionalOffers?: { promotionalOffers?: RawPromoOffer[] }[];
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

/** Un vrai identifiant de page Epic (« hades-2 ») ; Epic met parfois « [] » pour un jeu mystère pas encore dévoilé. */
const VALID_SLUG = /^[a-z0-9][a-z0-9._-]*$/i;

function pickSlug(el: RawElement): string | null {
  // Jeu mystère pas encore dévoilé : sa page n'existe pas encore, on envoie vers la page des jeux gratuits.
  if (/\bmystery game\b/i.test(el.title ?? '')) return null;
  const candidates = [el.offerMappings?.[0]?.pageSlug, el.catalogNs?.mappings?.[0]?.pageSlug, el.productSlug, el.urlSlug];
  for (const raw of candidates) {
    if (!raw) continue;
    const slug = raw.replace(/\/home$/, '').replace(/^\/+/, '');
    if (VALID_SLUG.test(slug)) return slug;
  }
  return null;
}

function buildUrl(el: RawElement): string {
  const slug = pickSlug(el);
  return slug
    ? `https://store.epicgames.com/${epicStorePath()}/p/${encodeURIComponent(slug)}`
    : `https://store.epicgames.com/${epicStorePath()}/free-games`;
}

/** Parse la réponse publique `freeGamesPromotions` d'Epic : jeux gratuits en ce moment puis prochains gratuits (n° 48 et 84). */
export function parseEpicFreeGames(raw: RawResponse, nowMs = Date.now()): EpicFreeGame[] {
  const elements = raw?.data?.Catalog?.searchStore?.elements ?? [];
  const active: EpicFreeGame[] = [];
  const upcoming: { startMs: number; item: EpicFreeGame }[] = [];

  for (const el of elements) {
    if (!el.id || !el.title) continue;
    const promoOffers = (el.promotions?.promotionalOffers ?? []).flatMap((g) => g.promotionalOffers ?? []);
    const activeFree = promoOffers.find((o) => {
      if (o.discountSetting?.discountPercentage !== 0) return false;
      const start = o.startDate ? Date.parse(o.startDate) : NaN;
      const end = o.endDate ? Date.parse(o.endDate) : NaN;
      if (Number.isNaN(start) || Number.isNaN(end)) return false;
      return start <= nowMs && nowMs < end;
    });

    if (activeFree) {
      // Ignorer les articles qui sont gratuits en permanence (originalPrice === 0) sauf si promo explicite
      const discountPrice = el.price?.totalPrice?.discountPrice;
      if (discountPrice !== undefined && discountPrice !== 0) continue;

      const image = pickImage(el.keyImages);
      const item: EpicFreeGame = { id: el.id, title: el.title, url: buildUrl(el) };
      if (image) item.image = image;
      if (activeFree.startDate) item.startsAt = activeFree.startDate;
      if (activeFree.endDate) item.endsAt = activeFree.endDate;
      active.push(item);
      continue;
    }

    const upcomingOffers = [
      ...(el.promotions?.upcomingPromotionalOffers ?? []).flatMap((g) => g.promotionalOffers ?? []),
      ...promoOffers,
    ];
    let earliest: { startMs: number; offer: RawPromoOffer } | null = null;
    for (const o of upcomingOffers) {
      if (o.discountSetting?.discountPercentage !== 0) continue;
      const start = o.startDate ? Date.parse(o.startDate) : NaN;
      const end = o.endDate ? Date.parse(o.endDate) : NaN;
      if (Number.isNaN(start) || Number.isNaN(end)) continue;
      if (start <= nowMs || end <= start) continue;
      if (!earliest || start < earliest.startMs) earliest = { startMs: start, offer: o };
    }

    if (earliest) {
      const image = pickImage(el.keyImages);
      const item: EpicFreeGame = {
        id: el.id,
        title: el.title,
        url: buildUrl(el),
        upcoming: true,
      };
      if (image) item.image = image;
      if (earliest.offer.startDate) item.startsAt = earliest.offer.startDate;
      if (earliest.offer.endDate) item.endsAt = earliest.offer.endDate;
      upcoming.push({ startMs: earliest.startMs, item });
    }
  }

  upcoming.sort((a, b) => a.startMs - b.startMs);
  return [...active, ...upcoming.map((u) => u.item)];
}

let cached: { at: number; games: EpicFreeGame[] } | null = null;
const CACHE_TTL_MS = 60 * 60_000;

export async function getEpicFreeGames(nowMs = Date.now()): Promise<EpicFreeGame[]> {
  if (cached && nowMs - cached.at < CACHE_TTL_MS) return cached.games;
  try {
    const raw = await fetchJson<RawResponse>(freeGamesUrl());
    const games = parseEpicFreeGames(raw, nowMs);
    cached = { at: nowMs, games };
    return games;
  } catch {
    return cached?.games ?? [];
  }
}

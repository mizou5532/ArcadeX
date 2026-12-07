import { steamLanguage } from '../content-language';
import type { SteamSpecialDeal } from '@shared/types';
import { fetchJson } from '../http';

/**
 * N° 82 : « Meilleures offres du moment » — une seule requête groupée sur l'endpoint public
 * Steam `featuredcategories?cc=CA&l=french` (prix en dollars canadiens), mise en cache 6 h
 * (rafraîchie au lancement seulement).
 */

const specialsUrl = () => `https://store.steampowered.com/api/featuredcategories?cc=CA&l=${steamLanguage()}`;
const CACHE_TTL_MS = 6 * 60 * 60_000;

interface RawSpecialItem {
  id?: number;
  name?: string;
  discounted?: boolean;
  discount_percent?: number;
  original_price?: number;
  final_price?: number;
  currency?: string;
  large_capsule_image?: string;
  header_image?: string;
}

interface RawFeaturedCategories {
  specials?: { items?: RawSpecialItem[] };
}

export function parseSteamSpecials(raw: RawFeaturedCategories): SteamSpecialDeal[] {
  const items = raw?.specials?.items ?? [];
  const seen = new Set<string>();
  const out: SteamSpecialDeal[] = [];

  for (const it of items) {
    if (typeof it.id !== 'number' || it.id <= 0 || typeof it.name !== 'string' || !it.name.trim()) continue;
    const discount = typeof it.discount_percent === 'number' ? it.discount_percent : 0;
    const final = typeof it.final_price === 'number' ? it.final_price : -1;
    if (discount <= 0 || final < 0) continue;
    const id = String(it.id);
    if (seen.has(id)) continue;
    seen.add(id);

    const initial = typeof it.original_price === 'number' && it.original_price >= final ? it.original_price : final;
    const image =
      (it.header_image?.startsWith('https://') ? it.header_image : undefined) ??
      (it.large_capsule_image?.startsWith('https://') ? it.large_capsule_image : undefined);

    const deal: SteamSpecialDeal = {
      id,
      title: it.name.trim(),
      price: {
        currency: typeof it.currency === 'string' && it.currency ? it.currency : 'CAD',
        initial,
        final,
        discount,
      },
      url: `https://store.steampowered.com/app/${encodeURIComponent(id)}`,
    };
    if (image) deal.image = image;
    out.push(deal);
  }

  out.sort((a, b) => b.price.discount - a.price.discount || a.price.final - b.price.final || a.title.localeCompare(b.title, 'fr'));
  return out;
}

let cached: { at: number; deals: SteamSpecialDeal[] } | null = null;

export async function getSteamSpecials(
  nowMs = Date.now(),
  fetchFn: <T>(url: string) => Promise<T> = (url) => fetchJson(url),
): Promise<SteamSpecialDeal[]> {
  if (cached && nowMs - cached.at < CACHE_TTL_MS) return cached.deals;
  try {
    const raw = await fetchFn<RawFeaturedCategories>(specialsUrl());
    const deals = parseSteamSpecials(raw);
    cached = { at: nowMs, deals };
    return deals;
  } catch {
    return cached?.deals ?? [];
  }
}

export function resetSteamSpecialsCache(): void {
  cached = null;
}

import type { Platform, Price, WishlistItem, WishlistSettings } from './types';

export const DEFAULT_WISHLIST_SETTINGS: WishlistSettings = {
  defaultDiscountThreshold: 50,
};

/** Retourne la meilleure offre active (prix le plus bas, ou rabais le plus fort) entre Steam et Epic. */
export function bestWishlistOffer(item: WishlistItem): { platform: Platform; price: Price } | null {
  const candidates: { platform: Platform; price: Price }[] = [];
  if (item.steamPrice && !item.steamPrice.free) candidates.push({ platform: 'steam', price: item.steamPrice });
  if (item.epicPrice && !item.epicPrice.free) candidates.push({ platform: 'epic', price: item.epicPrice });
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a.price.final - b.price.final || b.price.discount - a.price.discount);
  return candidates[0];
}

/** Retourne le plus fort pourcentage de réduction disponible sur Steam ou Epic. */
export function maxWishlistDiscount(item: WishlistItem): number {
  const s = item.steamPrice && !item.steamPrice.free ? item.steamPrice.discount : 0;
  const e = item.epicPrice && !item.epicPrice.free ? item.epicPrice.discount : 0;
  return Math.max(s, e);
}

/** Vrai si le jeu suivi déclenche une alerte de rabais (seuil % ou prix cible atteint). */
export function isWishlistAlert(item: WishlistItem, settings: WishlistSettings = DEFAULT_WISHLIST_SETTINGS): boolean {
  const best = bestWishlistOffer(item);
  if (!best) return false;
  const maxDiscount = maxWishlistDiscount(item);
  const threshold = item.targetDiscount ?? settings.defaultDiscountThreshold;
  if (maxDiscount > 0 && threshold > 0 && maxDiscount >= threshold) return true;
  if (item.targetPrice != null && item.targetPrice > 0 && best.price.final <= item.targetPrice) return true;
  return false;
}

export function countWishlistAlerts(items: readonly WishlistItem[], settings: WishlistSettings = DEFAULT_WISHLIST_SETTINGS): number {
  let count = 0;
  for (const item of items) if (isWishlistAlert(item, settings)) count++;
  return count;
}

/** N° 83 : jeux de la wishlist présentement en rabais, triés par % de réduction décroissant. */
export function discountedWishlistItems(items: readonly WishlistItem[]): WishlistItem[] {
  return items
    .filter((i) => maxWishlistDiscount(i) > 0)
    .sort((a, b) => {
      const diff = maxWishlistDiscount(b) - maxWishlistDiscount(a);
      if (diff !== 0) return diff;
      const fa = bestWishlistOffer(a)?.price.final ?? Number.MAX_SAFE_INTEGER;
      const fb = bestWishlistOffer(b)?.price.final ?? Number.MAX_SAFE_INTEGER;
      return fa - fb || a.title.localeCompare(b.title, 'fr');
    });
}

/** Lien de recherche IsThereAnyDeal pour comparer l'historique de prix (réutilise la convention n° 52). */
export function isThereAnyDealUrl(title: string): string {
  return `https://isthereanydeal.com/search/?q=${encodeURIComponent(title)}`;
}

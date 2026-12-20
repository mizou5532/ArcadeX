import type { StoreOffer } from './store';
import type { Platform, Price, WishlistItem, WishlistSettings } from './types';

export const DEFAULT_WISHLIST_SETTINGS: WishlistSettings = {
  defaultDiscountThreshold: 50,
};

/** Convertit une offre de boutique (`StoreOffer`) en `Price` affichable et comparable. */
export function storeOfferToPrice(o: StoreOffer): Price {
  return {
    currency: o.currency || 'CAD',
    initial: o.regular,
    final: o.price,
    discount: o.cut,
    ...(o.price === 0 ? { free: true } : {}),
    ...(o.estimated ? { estimated: true } : {}),
  };
}

function shopToPlatform(shop: string): Platform {
  const s = shop.toLowerCase();
  if (s.includes('steam')) return 'steam';
  if (s.includes('epic')) return 'epic';
  if (s.includes('gog')) return 'gog';
  if (s.includes('ubisoft') || s.includes('uplay')) return 'ubisoft';
  if (s.includes('xbox') || s.includes('microsoft')) return 'xbox';
  if (s.includes('ea ') || s === 'ea' || s.includes('origin')) return 'ea';
  if (s.includes('battle.net') || s.includes('blizzard')) return 'battlenet';
  if (s.includes('amazon')) return 'amazon';
  if (s.includes('rockstar')) return 'rockstar';
  return 'manual';
}

export interface WishlistOfferMatch {
  platform: Platform;
  price: Price;
  shop?: string;
  url?: string;
}

/**
 * Retourne la meilleure offre active (prix le plus bas, ou rabais le plus fort) parmi Steam, Epic
 * et toutes les boutiques officielles suivies via IsThereAnyDeal.
 * Une offre gratuite (0 $) est une offre comme une autre : c'est même la meilleure possible.
 */
export function bestWishlistOffer(item: WishlistItem): WishlistOfferMatch | null {
  const candidates: WishlistOfferMatch[] = [];
  if (item.steamPrice) candidates.push({ platform: 'steam', price: item.steamPrice });
  if (item.epicPrice) candidates.push({ platform: 'epic', price: item.epicPrice });
  if (item.bestStoreOffer) {
    candidates.push({
      platform: shopToPlatform(item.bestStoreOffer.shop),
      price: storeOfferToPrice(item.bestStoreOffer),
      shop: item.bestStoreOffer.shop,
      url: item.bestStoreOffer.url,
    });
  }
  if (candidates.length === 0) return null;
  const preferredCurrency = item.steamPrice?.currency ?? item.epicPrice?.currency ?? 'CAD';
  candidates.sort((a, b) => {
    if (a.price.currency !== b.price.currency) {
      if (a.price.currency === preferredCurrency) return -1;
      if (b.price.currency === preferredCurrency) return 1;
    }
    return a.price.final - b.price.final || b.price.discount - a.price.discount;
  });
  return candidates[0];
}

/** Meilleure offre avec nom de boutique et lien prêts à afficher dans la liste de souhaits. */
export function bestWishlistStorePrice(item: WishlistItem): { shop: string; price: Price; url?: string } | null {
  const best = bestWishlistOffer(item);
  if (!best) return null;
  if (best.shop) return { shop: best.shop, price: best.price, url: best.url };
  if (best.platform === 'steam') return { shop: 'Steam', price: best.price, url: item.steamUrl };
  if (best.platform === 'epic') return { shop: 'Epic Games', price: best.price, url: item.epicUrl };
  return { shop: best.platform, price: best.price, url: best.url };
}

/** Rabais effectif d'un prix : un jeu devenu gratuit vaut 100 % de rabais. */
const effectiveDiscount = (p: Price): number => ((p.free || p.final === 0) && p.initial > 0 ? 100 : p.discount);

/** Retourne le plus fort pourcentage de réduction disponible sur Steam, Epic ou toute autre boutique. */
export function maxWishlistDiscount(item: WishlistItem): number {
  const s = item.steamPrice ? effectiveDiscount(item.steamPrice) : 0;
  const e = item.epicPrice ? effectiveDiscount(item.epicPrice) : 0;
  const b = item.bestStoreOffer ? effectiveDiscount(storeOfferToPrice(item.bestStoreOffer)) : 0;
  return Math.max(s, e, b);
}

/** Vrai si le jeu suivi déclenche une alerte de rabais (seuil % ou prix cible atteint dans n'importe quelle boutique). */
export function isWishlistAlert(item: WishlistItem, settings: WishlistSettings = DEFAULT_WISHLIST_SETTINGS): boolean {
  const best = bestWishlistOffer(item);
  if (!best) return false;
  const maxDiscount = maxWishlistDiscount(item);
  const threshold = item.targetDiscount ?? settings.defaultDiscountThreshold;
  if (maxDiscount > 0 && threshold > 0 && maxDiscount >= threshold) return true;
  const expectedCurrency = item.steamPrice?.currency ?? item.epicPrice?.currency;
  const currencyCompatible = expectedCurrency ? best.price.currency === expectedCurrency : best.price.currency !== 'USD';
  if (item.targetPrice != null && item.targetPrice > 0 && currencyCompatible && best.price.final <= item.targetPrice) {
    return true;
  }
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

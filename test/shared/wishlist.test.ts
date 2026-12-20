import { describe, expect, it } from 'vitest';
import type { WishlistItem } from '@shared/types';
import {
  bestWishlistOffer,
  countWishlistAlerts,
  discountedWishlistItems,
  isThereAnyDealUrl,
  isWishlistAlert,
} from '@shared/wishlist';

const itemA: WishlistItem = {
  id: 'steam:1',
  title: 'Red Dead Redemption 2',
  platform: 'steam',
  platformId: '1',
  steamPrice: { currency: 'EUR', initial: 5999, final: 1979, discount: 67 },
  epicPrice: { currency: 'EUR', initial: 5999, final: 2999, discount: 50 },
};

const itemB: WishlistItem = {
  id: 'steam:2',
  title: 'Monster Hunter Wilds',
  platform: 'steam',
  platformId: '2',
  steamPrice: { currency: 'EUR', initial: 6999, final: 6999, discount: 0 },
  targetPrice: 4500,
};

const itemC: WishlistItem = {
  id: 'epic:3',
  title: 'Alan Wake 2',
  platform: 'epic',
  platformId: '3',
  epicPrice: { currency: 'EUR', initial: 4999, final: 2999, discount: 40 },
  targetPrice: 3000,
};

describe('logique pure wishlist (n° 72 et 83)', () => {
  it('choisit le meilleur prix entre Steam et Epic', () => {
    expect(bestWishlistOffer(itemA)).toEqual({
      platform: 'steam',
      price: { currency: 'EUR', initial: 5999, final: 1979, discount: 67 },
    });
  });

  it('une offre gratuite est candidate, gagne et déclenche l’alerte (audit m11)', () => {
    const itemFree: WishlistItem = {
      id: 'epic:9',
      title: 'Jeu devenu gratuit',
      platform: 'epic',
      platformId: '9',
      steamPrice: { currency: 'EUR', initial: 2999, final: 2999, discount: 0 },
      epicPrice: { currency: 'EUR', initial: 2999, final: 0, discount: 100, free: true },
    };
    expect(bestWishlistOffer(itemFree)?.platform).toBe('epic');
    expect(bestWishlistOffer(itemFree)?.price.final).toBe(0);
    expect(isWishlistAlert(itemFree, { defaultDiscountThreshold: 50 })).toBe(true);
  });

  it('déclenche une alerte selon le seuil % ou le prix cible', () => {
    expect(isWishlistAlert(itemA, { defaultDiscountThreshold: 50 })).toBe(true);
    expect(isWishlistAlert(itemB, { defaultDiscountThreshold: 50 })).toBe(false);
    // itemC est à −40 % (< 50 %), mais son prix cible de 30 € est atteint (29,99 €)
    expect(isWishlistAlert(itemC, { defaultDiscountThreshold: 50 })).toBe(true);
    expect(countWishlistAlerts([itemA, itemB, itemC], { defaultDiscountThreshold: 50 })).toBe(2);
  });

  it('trie les jeux en promo par pourcentage de rabais décroissant (n° 83)', () => {
    expect(discountedWishlistItems([itemB, itemC, itemA]).map((i) => i.id)).toEqual(['steam:1', 'epic:3']);
  });

  it('construit le lien IsThereAnyDeal', () => {
    expect(isThereAnyDealUrl('Alan Wake 2')).toBe('https://isthereanydeal.com/search/?q=Alan%20Wake%202');
  });

  it('prend en compte la meilleure offre multi-boutiques (GOG, Fanatical…) pour le prix et les alertes', () => {
    const multi: WishlistItem = {
      id: 'steam:1145350',
      title: 'Hades II',
      platform: 'steam',
      platformId: '1145350',
      steamPrice: { currency: 'CAD', initial: 3899, final: 3899, discount: 0 },
      bestStoreOffer: {
        shopId: 16,
        shop: 'Fanatical',
        price: 2599,
        regular: 3899,
        cut: 33,
        currency: 'CAD',
        url: 'https://www.fanatical.com/en/game/hades-ii',
      },
      targetPrice: 2800,
    };
    const best = bestWishlistOffer(multi);
    expect(best?.platform).toBe('manual');
    expect(best?.shop).toBe('Fanatical');
    expect(best?.price.final).toBe(2599);
    expect(best?.price.discount).toBe(33);
    expect(best?.url).toBe('https://www.fanatical.com/en/game/hades-ii');
    // Cible 28 $ atteinte chez Fanatical (25,99 $) même si Steam est plein prix
    expect(isWishlistAlert(multi, { defaultDiscountThreshold: 50 })).toBe(true);
    expect(discountedWishlistItems([itemB, multi]).map((i) => i.id)).toEqual(['steam:1145350']);
  });
});

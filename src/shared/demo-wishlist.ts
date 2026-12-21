import type { WishlistItem, WishlistSnapshot } from './types';
import { isOfficialShop } from './store';
import { DEFAULT_WISHLIST_SETTINGS, countWishlistAlerts } from './wishlist';

/** Données démo réalistes pour la wishlist multi-boutiques (n° 72, 83 et Boutique). */
export function demoWishlistItems(): WishlistItem[] {
  return officialOnly([
    {
      id: 'steam:1174180',
      title: 'Red Dead Redemption 2',
      platform: 'steam',
      platformId: '1174180',
      itadId: 'demo-itad-rdr2',
      image: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1174180/header.jpg',
      steamPrice: { currency: 'CAD', initial: 5999, final: 1979, discount: 67 },
      epicPrice: { currency: 'CAD', initial: 5999, final: 2999, discount: 50 },
      bestStoreOffer: { shopId: 61, shop: 'Steam', price: 1979, regular: 5999, cut: 67, currency: 'CAD', url: 'https://store.steampowered.com/app/1174180' },
      otherOffers: [
        { shopId: 16, shop: 'Epic Games Store', price: 2639, regular: 5999, cut: 56, currency: 'CAD', url: 'https://store.epicgames.com/fr/p/red-dead-redemption-2' },
        { shopId: 36, shop: 'Green Man Gaming', price: 2799, regular: 5999, cut: 53, currency: 'CAD', url: 'https://www.greenmangaming.com/games/red-dead-redemption-2-pc/' },
      ],
      offerCount: 4,
      historyLow: { price: 1979, currency: 'CAD' },
      inBundles: [{ id: 'demo-bundle-choice', title: 'Humble Choice du mois', shop: 'Humble', url: 'https://www.humblebundle.com/membership' }],
      targetPrice: 2500,
      steamUrl: 'https://store.steampowered.com/app/1174180',
      epicUrl: 'https://store.epicgames.com/fr/p/red-dead-redemption-2',
      addedAt: '2026-10-12T18:00:00Z',
    },
    {
      id: 'steam:2215430',
      title: 'Ghost of Tsushima DIRECTOR’S CUT',
      platform: 'steam',
      platformId: '2215430',
      itadId: 'demo-itad-got',
      image: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2215430/header.jpg',
      steamPrice: { currency: 'CAD', initial: 5999, final: 2999, discount: 50 },
      epicPrice: { currency: 'CAD', initial: 5999, final: 4199, discount: 30 },
      bestStoreOffer: { shopId: 6, shop: 'Fanatical', price: 2799, regular: 5999, cut: 53, currency: 'CAD', url: 'https://www.fanatical.com/en/game/ghost-of-tsushima-directors-cut' },
      otherOffers: [
        { shopId: 61, shop: 'Steam', price: 2999, regular: 5999, cut: 50, currency: 'CAD', url: 'https://store.steampowered.com/app/2215430' },
        { shopId: 16, shop: 'Epic Games Store', price: 4199, regular: 5999, cut: 30, currency: 'CAD', url: 'https://store.epicgames.com/fr/p/ghost-of-tsushima' },
      ],
      offerCount: 4,
      historyLow: { price: 2799, currency: 'CAD' },
      inBundles: [{ id: 'demo-bundle-indie', title: 'Bundle indie de l’hiver', shop: 'Humble', url: 'https://www.humblebundle.com/games' }],
      steamUrl: 'https://store.steampowered.com/app/2215430',
      epicUrl: 'https://store.epicgames.com/fr/p/ghost-of-tsushima',
      addedAt: '2026-11-01T14:00:00Z',
    },
    {
      id: 'steam:2246340',
      title: 'Monster Hunter Wilds',
      platform: 'steam',
      platformId: '2246340',
      itadId: 'demo-itad-mhw',
      image: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2246340/header.jpg',
      steamPrice: { currency: 'CAD', initial: 6999, final: 6999, discount: 0 },
      epicPrice: null,
      bestStoreOffer: { shopId: 61, shop: 'Steam', price: 6999, regular: 6999, cut: 0, currency: 'CAD', url: 'https://store.steampowered.com/app/2246340' },
      otherOffers: [
        { shopId: 36, shop: 'Green Man Gaming', price: 6999, regular: 6999, cut: 0, currency: 'CAD', url: 'https://www.greenmangaming.com/games/monster-hunter-wilds-pc/' },
      ],
      offerCount: 3,
      historyLow: { price: 5999, currency: 'CAD' },
      targetPrice: 4500,
      steamUrl: 'https://store.steampowered.com/app/2246340',
      addedAt: '2026-11-18T10:00:00Z',
    },
    {
      id: 'epic:alan-wake-2',
      title: 'Alan Wake 2',
      // Image officielle (catalogue Microsoft) : le jeu n'est pas sur Steam.
      image: 'https://store-images.s-microsoft.com/image/apps.50837.14335040691238971.69596c0b-00e0-49eb-a6ce-2535ef602b5e.87a90dd1-e52d-4335-9d9b-f8837efca002?w=640',
      platform: 'epic',
      platformId: 'alan-wake-2',
      itadId: 'demo-itad-alanwake2',
      steamPrice: null,
      epicPrice: { currency: 'CAD', initial: 4999, final: 2999, discount: 40, estimated: true },
      bestStoreOffer: { shopId: 16, shop: 'Epic Games Store', price: 2999, regular: 4999, cut: 40, currency: 'CAD', url: 'https://store.epicgames.com/fr/p/alan-wake-2', estimated: true },
      offerCount: 1,
      historyLow: { price: 2999, currency: 'CAD', estimated: true },
      epicUrl: 'https://store.epicgames.com/fr/p/alan-wake-2',
      addedAt: '2026-11-20T09:00:00Z',
      manual: true,
    },
  ]);
}

/** Boutiques des lanceurs seulement (choix du propriétaire) : retire les revendeurs des offres démo. */
function officialOnly(items: WishlistItem[]): WishlistItem[] {
  return items.map((it) => {
    const offers = [it.bestStoreOffer, ...(it.otherOffers ?? [])].filter(
      (o): o is NonNullable<typeof o> => !!o && isOfficialShop(o.shop),
    );
    offers.sort((a, b) => a.price - b.price);
    return { ...it, bestStoreOffer: offers[0] ?? null, otherOffers: offers.slice(1), offerCount: offers.length };
  });
}

export function demoWishlistSnapshot(): WishlistSnapshot {
  const items = demoWishlistItems();
  const settings = { ...DEFAULT_WISHLIST_SETTINGS };
  return {
    items,
    settings,
    updatedAt: new Date().toISOString(),
    alertCount: countWishlistAlerts(items, settings),
  };
}

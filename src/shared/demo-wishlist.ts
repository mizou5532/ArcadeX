import type { WishlistItem, WishlistSnapshot } from './types';
import { DEFAULT_WISHLIST_SETTINGS, countWishlistAlerts } from './wishlist';

/** Données démo réalistes pour la wishlist unifiée Steam + Epic (n° 72 et 83). */
export function demoWishlistItems(): WishlistItem[] {
  return [
    {
      id: 'steam:1174180',
      title: 'Red Dead Redemption 2',
      platform: 'steam',
      platformId: '1174180',
      image: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1174180/header.jpg',
      steamPrice: { currency: 'CAD', initial: 5999, final: 1979, discount: 67 },
      epicPrice: { currency: 'CAD', initial: 5999, final: 2999, discount: 50 },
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
      image: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2215430/header.jpg',
      steamPrice: { currency: 'CAD', initial: 5999, final: 2999, discount: 50 },
      epicPrice: { currency: 'CAD', initial: 5999, final: 4199, discount: 30 },
      steamUrl: 'https://store.steampowered.com/app/2215430',
      epicUrl: 'https://store.epicgames.com/fr/p/ghost-of-tsushima',
      addedAt: '2026-11-01T14:00:00Z',
    },
    {
      id: 'steam:2246340',
      title: 'Monster Hunter Wilds',
      platform: 'steam',
      platformId: '2246340',
      image: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2246340/header.jpg',
      steamPrice: { currency: 'CAD', initial: 6999, final: 6999, discount: 0 },
      epicPrice: null,
      targetPrice: 4500,
      steamUrl: 'https://store.steampowered.com/app/2246340',
      addedAt: '2026-11-18T10:00:00Z',
    },
    {
      id: 'epic:alan-wake-2',
      title: 'Alan Wake 2',
      platform: 'epic',
      platformId: 'alan-wake-2',
      steamPrice: null,
      epicPrice: { currency: 'CAD', initial: 4999, final: 2999, discount: 40 },
      epicUrl: 'https://store.epicgames.com/fr/p/alan-wake-2',
      addedAt: '2026-11-20T09:00:00Z',
      manual: true,
    },
  ];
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

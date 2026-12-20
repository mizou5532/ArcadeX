import { describe, expect, it } from 'vitest';
import { bestOffer, hasExactCadPriceSource, isOfficialShop } from '../../src/shared/store';
import { DEMO_STORE_SHOPS } from '../../src/shared/demo-store';
import { demoWishlistItems } from '../../src/shared/demo-wishlist';
import { parseCheapSharkDeals, parseCheapSharkStores } from '../../src/main/store-public';

describe('Boutiques officielles seulement (lanceurs)', () => {
  it('garde les boutiques des lanceurs, quelle que soit l’écriture du nom', () => {
    for (const name of [
      'Steam',
      'GOG',
      'GOG.com',
      'Epic Games Store',
      'Epic Games',
      'Epic Game Store',
      'EA Store',
      'Ubisoft Connect',
      'Ubisoft Store',
      'Uplay',
      'EA app',
      'Origin',
      'Blizzard',
      'Battle.net',
      'Blizzard Shop',
      'Microsoft Store',
      'Xbox',
    ]) {
      expect(isOfficialShop(name), name).toBe(true);
    }
  });

  it('refuse les revendeurs de clés et les sites tiers', () => {
    for (const name of [
      'Fanatical',
      'Green Man Gaming',
      'GameBillet',
      'GamersGate',
      'Humble Store',
      'IndieGala Store',
      'WinGameStore',
      'Gamesplanet',
      'Voidu',
      'Kinguin',
      'G2A',
      'Eneba',
      'Instant Gaming',
      'Steam Key Store',
      'Epic Deals Reseller',
      '',
    ]) {
      expect(isOfficialShop(name), name).toBe(false);
    }
  });

  it('CheapShark : les soldes des revendeurs sont ignorées, même moins chères', () => {
    const shops = parseCheapSharkStores([
      { storeID: '1', storeName: 'Steam', isActive: 1 },
      { storeID: '15', storeName: 'Fanatical', isActive: 1 },
      { storeID: '3', storeName: 'GreenManGaming', isActive: 1 },
    ]);
    expect(shops.map((s) => s.title)).toEqual(['Steam']);
    const deals = parseCheapSharkDeals(
      [
        { gameID: '1', title: 'Jeu', storeID: '15', dealID: 'fanatical0001', salePrice: '1.00', normalPrice: '20.00', isOnSale: '1', savings: '95' },
        { gameID: '1', title: 'Jeu', storeID: '1', dealID: 'steamDeal0001', salePrice: '10.00', normalPrice: '20.00', isOnSale: '1', savings: '50' },
      ],
      new Map([
        [1, 'Steam'],
        [15, 'Fanatical'],
      ]),
      1.4,
    );
    expect(deals).toHaveLength(1);
    expect(deals[0].best?.shop).toBe('Steam');
  });

  it('les données démo ne montrent aucun revendeur (Boutique et liste de souhaits)', () => {
    expect(DEMO_STORE_SHOPS.every((s) => isOfficialShop(s.title))).toBe(true);
    for (const it of demoWishlistItems()) {
      const offers = [it.bestStoreOffer, ...(it.otherOffers ?? [])].filter((o) => !!o);
      expect(offers.every((o) => isOfficialShop(o!.shop)), it.title).toBe(true);
      if (offers.length > 1) expect(it.bestStoreOffer!.price).toBeLessThanOrEqual(Math.min(...offers.map((o) => o!.price)));
    }
  });
});


describe('Prix exacts devant les estimations', () => {
  it('la meilleure offre est le moins cher des prix exacts, une estimation ne passe jamais devant', () => {
    const o = (shop: string, price: number, estimated?: boolean) => ({ shopId: 1, shop, price, regular: 5000, cut: 10, currency: 'CAD', url: 'https://x.test', ...(estimated ? { estimated } : {}) });
    expect(bestOffer([o('Epic Games Store', 500, true), o('Steam', 900)])?.shop).toBe('Steam');
    expect(bestOffer([o('Epic Games Store', 500, true)])?.shop).toBe('Epic Games Store');
    expect(hasExactCadPriceSource('Ubisoft Connect')).toBe(true);
    expect(hasExactCadPriceSource('Epic Games Store')).toBe(false);
  });
});

import { readFileSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StoreService, type StoreServiceDeps } from '../../src/main/store-service';
import type { GameMeta, Price } from '../../src/shared/types';
import { matchUbisoftProduct, parseUbisoftSearch, pickCheapSharkImage, ubisoftSearchQuery, ubisoftSearchUrl } from '../../src/main/store-public';
import { sameStoreTitle } from '../../src/shared/store';

const html = readFileSync(path.join(__dirname, '../fixtures/store/ubisoft-search-valhalla.html'), 'utf8');

describe('Boutique Ubisoft : vrais prix canadiens', () => {
  it('lit titre, édition, prix soldé, prix normal et lien dans la page de recherche publique', () => {
    const prods = parseUbisoftSearch(html);
    expect(prods.length).toBeGreaterThan(1);
    const ragnarok = prods.find((p) => /Ragnar/.test(p.edition));
    expect(ragnarok).toMatchObject({ title: 'Assassin\'s Creed Valhalla', edition: 'Ragnarök Edition', price: 1300, regular: 12999 });
    expect(ragnarok?.url).toMatch(/^https:\/\/store\.ubisoft\.com\/ca\//);
  });

  it('associe le titre abîmé de CheapShark (« Ragnark ») à la bonne édition, au prix exact', () => {
    const exact = matchUbisoftProduct(parseUbisoftSearch(html), 'Assassins Creed Valhalla Ragnark Edition');
    expect(exact).toMatchObject({ price: 1300, regular: 12999, cut: 90, currency: 'CAD' });
  });

  it('cherche le jeu de base pour couvrir toutes ses éditions en une seule page', () => {
    expect(ubisoftSearchQuery('Assassins Creed Valhalla Ragnark Edition')).toBe('assassins creed valhalla');
    expect(ubisoftSearchQuery('Far Cry 5 Gold Edition')).toBe('far cry 5');
    expect(ubisoftSearchUrl('Far Cry 5')).toBe('https://store.ubisoft.com/ca/search?q=far%20cry%205&lang=en_CA');
  });

  it('ne confond pas deux jeux différents', () => {
    expect(matchUbisoftProduct(parseUbisoftSearch(html), 'Assassins Creed Valhalla Deluxe Edition')).toMatchObject({ price: 1000 });
    expect(matchUbisoftProduct(parseUbisoftSearch(html), 'Assassins Creed Valhalla')).toMatchObject({ price: 800 });
    expect(matchUbisoftProduct(parseUbisoftSearch(html), 'Assassins Creed Odyssey')).toBeNull();
    expect(sameStoreTitle('Far Cry 5', 'Far Cry 4')).toBe(false);
    expect(sameStoreTitle('Assassins Creed Origins', 'Assassins Creed Odyssey')).toBe(false);
    expect(sameStoreTitle('Assassin’s Creed® Valhalla', 'Assassins Creed Valhalla')).toBe(true);
  });

  it('page vide ou cassée : aucune offre', () => {
    expect(parseUbisoftSearch('')).toEqual([]);
    expect(parseUbisoftSearch('<div class="product-tile card"><span class="prod-title">X</span></div>')).toEqual([]);
  });
});

// ---- Service : prix Ubisoft exacts, toutes les boutiques sur la fiche, vieux cache jeté ----------------

const dirs: string[] = [];
afterEach(async () => {
  for (const d of dirs.splice(0)) await rm(d, { recursive: true, force: true });
});

const STORES = [
  { storeID: '1', storeName: 'Steam', isActive: 1 },
  { storeID: '13', storeName: 'Uplay', isActive: 1 },
  { storeID: '25', storeName: 'Epic Games Store', isActive: 1 },
];

async function makeService(o: {
  get: (url: string) => Promise<unknown>;
  getText?: (url: string) => Promise<string>;
  steamPrices?: (ids: string[]) => Promise<Map<string, Price | null>>;
  steamDetails?: (appId: string) => Promise<GameMeta | null>;
  cache?: unknown;
}) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'arcadex-store-ubi-'));
  dirs.push(dir);
  const cacheFile = path.join(dir, 'store.json');
  if (o.cache) await writeFile(cacheFile, JSON.stringify(o.cache));
  const deps: StoreServiceDeps = {
    cacheFile,
    apiKey: async () => undefined,
    usdToCad: async () => 1.4,
    ownedTitles: async () => [],
    ownedAppIds: async () => [],
    friends: async () => null,
    epicFree: async () => [],
    steamSpecials: async () => [],
    steamPrices: o.steamPrices ?? (async () => new Map()),
    steamDetails: o.steamDetails ?? (async () => null),
    get: vi.fn(o.get) as never,
    ...(o.getText ? { getText: vi.fn(o.getText) as never } : {}),
  };
  return new StoreService(deps);
}

describe('Boutique : prix exacts partout et toutes les boutiques', () => {
  it('soldes : le prix Ubisoft estimé (USD × taux) est remplacé par le vrai prix canadien d’Ubisoft', async () => {
    const svc = await makeService({
      get: async (url) => {
        if (url.includes('/api/1.0/stores')) return STORES;
        if (url.includes('/api/1.0/deals')) {
          return [{ gameID: '9', title: 'Assassins Creed Valhalla Ragnark Edition', storeID: '13', dealID: 'ubiRagnarok01', salePrice: '10.00', normalPrice: '99.99', savings: '90', isOnSale: '1' }];
        }
        return {};
      },
      getText: async (url) => {
        expect(url).toBe('https://store.ubisoft.com/ca/search?q=assassins%20creed%20valhalla&lang=en_CA');
        return html;
      },
    });
    const page = await svc.deals({ minCut: 20 });
    expect(page.games[0].best).toMatchObject({ shop: 'Ubisoft Connect', price: 1300, regular: 12999, cut: 90, currency: 'CAD' });
    expect(page.games[0].best?.estimated).toBeUndefined();
    expect(page.games[0].best?.url).toMatch(/^https:\/\/store\.ubisoft\.com\/ca\//);
  });

  it('fiche : ajoute Steam (autre édition, prix exact, nommée) quand CheapShark ne voit que la Deluxe chez Epic', async () => {
    const svc = await makeService({
      get: async (url) => {
        if (url.includes('/api/1.0/stores')) return STORES;
        if (url.includes('/api/1.0/games?ids=')) {
          return { '50': { info: { title: 'Need for Speed Heat Deluxe Edition' }, deals: [{ storeID: '25', dealID: 'epicNfsDeluxe', price: '3.50', retailPrice: '69.99', savings: '95' }] } };
        }
        if (url.includes('/api/1.0/games?title=')) return [];
        if (url.includes('store.steampowered.com/api/storesearch')) {
          expect(url).toContain('cc=CA');
          return { items: [{ id: 1222680, name: 'Need for Speed™ Heat', type: 'app', price: { currency: 'CAD', initial: 8999, final: 449 } }] };
        }
        return [];
      },
    });
    const detail = await svc.details('cs:50');
    expect(detail.offers.map((o) => o.shop)).toEqual(['Steam', 'Epic Games Store']);
    expect(detail.offers[0]).toMatchObject({ price: 449, currency: 'CAD', edition: 'Need for Speed™ Heat' });
    expect(detail.offers[0].estimated).toBeUndefined();
    // Epic : pas de prix canadien public → marqué estimé, affiché « Voir le prix » dans l’appli
    expect(detail.offers[1]).toMatchObject({ estimated: true });
    expect(detail.offers[1].edition).toBeUndefined();
  });

  it('fiche d’un jeu Ubisoft : ajoute la boutique Ubisoft au vrai prix même si CheapShark ne l’a pas', async () => {
    const svc = await makeService({
      get: async (url) => {
        if (url.includes('/api/1.0/stores')) return STORES;
        if (url.includes('/api/1.0/games?ids=')) {
          return { '60': { info: { title: 'Assassins Creed Valhalla Deluxe Edition', steamAppID: '2208920' }, deals: [{ storeID: '1', dealID: 'steamValDeluxe', price: '9.00', retailPrice: '99.99', savings: '91' }] } };
        }
        return [];
      },
      getText: async () => html,
      steamDetails: async () => ({ name: 'Assassin’s Creed Valhalla Deluxe Edition', genres: [], tags: [], screenshots: [], publisher: 'Ubisoft', price: { currency: 'CAD', initial: 9999, final: 1099, discount: 89 }, fetchedAt: '2026-12-20T22:00:00Z' }),
    });
    const detail = await svc.details('cs:60');
    expect(detail.offers.map((o) => [o.shop, o.price])).toEqual([
      ['Ubisoft Connect', 1000],
      ['Steam', 1099],
    ]);
  });

  it('jette le cache d’une ancienne version (ex. liste de boutiques avec des revendeurs gardée 7 jours)', async () => {
    const svc = await makeService({
      cache: { 'cs:shops': { at: Date.now(), value: [{ id: 15, title: 'Fanatical', deals: 1 }, { id: 1, title: 'Steam', deals: 1 }] } },
      get: async (url) => (url.includes('/api/1.0/stores') ? STORES : []),
    });
    expect((await svc.shops()).map((s) => s.title)).toEqual(['Steam', 'Epic Games Store', 'Ubisoft Connect']);
  });
});

describe('Relecture : pas de jeu confondu, pas de « ~ »', () => {
  it('les suites et les années ne sont jamais confondues', () => {
    expect(sameStoreTitle("Tom Clancy's The Division", "Tom Clancy's The Division 2")).toBe(false);
    expect(sameStoreTitle('Total War Warhammer II', 'Total War Warhammer III')).toBe(false);
    expect(sameStoreTitle('Just Dance 2023 Edition', 'Just Dance 2024 Edition')).toBe(false);
    expect(sameStoreTitle('Assassins Creed Valhalla Ragnark Edition', 'Assassin’s Creed Valhalla Ragnarök Edition')).toBe(true);
  });
});


describe('Images manquantes de la Boutique', () => {
  it('garde la jaquette Ubisoft renvoyée par CheapShark avec « &amp; » dans l’adresse', () => {
    const thumb = 'https://store.ubisoft.com/dw/image/v2/ABBS_PRD/on/demandware.static/-/Sites-masterCatalog/default/dw4e1602ee/images/large/616eda300d253c42d49fa64b.jpg?sw=197&amp;sh=261&amp;sm=fit';
    // Adresse décodée (« & ») et agrandie à 600 px de large (même image, même proportion).
    expect(pickCheapSharkImage(null, thumb)).toBe(
      'https://store.ubisoft.com/dw/image/v2/ABBS_PRD/on/demandware.static/-/Sites-masterCatalog/default/dw4e1602ee/images/large/616eda300d253c42d49fa64b.jpg?sw=600&sh=795&sm=fit',
    );
  });
});

import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StoreService, type StoreServiceDeps } from '../../src/main/store-service';
import { gogCatalogUrl, parseGamerPowerGiveaways, parseGogCatalogMatch } from '../../src/main/store-public';
import { parseEpicFreeGames } from '../../src/main/epic/free-games';
import type { Price } from '../../src/shared/types';

/**
 * Bogues trouvés au test réel de la Boutique (20 déc. 2026) : fausses soldes Steam (pack confondu avec le jeu),
 * prix « ~ » trop hauts quand Steam et GOG ont un vrai prix canadien, éditions en double, recherche trop floue,
 * prix normal aberrant, lien du jeu mystère Epic, gratuits GamerPower périmés.
 */

const dirs: string[] = [];
afterEach(async () => {
  for (const d of dirs.splice(0)) await rm(d, { recursive: true, force: true });
});

const csDeal = (o: Record<string, string>) => ({ isOnSale: '1', dealID: `deal${o.gameID}xyz`, ...o });

const gogProduct = (title: string, final: string, base: string, slug: string) => ({
  title,
  productType: 'game',
  storeLink: `https://www.gog.com/en/game/${slug}`,
  price: { finalMoney: { amount: final, currency: 'CAD' }, baseMoney: { amount: base, currency: 'CAD' } },
});

async function makeService(get: (url: string) => Promise<unknown>, steamPrices: (ids: string[]) => Promise<Map<string, Price | null>>) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'arcadex-store-exact-'));
  dirs.push(dir);
  const deps: StoreServiceDeps = {
    cacheFile: path.join(dir, 'store.json'),
    apiKey: async () => undefined,
    usdToCad: async () => 1.44,
    ownedTitles: async () => [],
    ownedAppIds: async () => [],
    friends: async () => null,
    epicFree: async () => [],
    steamSpecials: async () => [],
    steamPrices: vi.fn(steamPrices),
    steamDetails: async () => null,
    get: vi.fn(get) as never,
  };
  return { svc: new StoreService(deps), deps };
}

const STORES = [
  { storeID: '1', storeName: 'Steam', isActive: 1 },
  { storeID: '7', storeName: 'GOG', isActive: 1 },
  { storeID: '25', storeName: 'Epic Games Store', isActive: 1 },
];

describe('Boutique : vrais prix canadiens et fausses soldes', () => {
  it('retire une fausse solde Steam, remplace Steam et GOG par le vrai prix CAD et ne garde qu’une édition', async () => {
    const get = async (url: string) => {
      if (url.includes('/api/1.0/stores')) return STORES;
      if (url.includes('catalog.gog.com')) {
        expect(url).toContain('countryCode=CA');
        expect(url).toContain('currencyCode=CAD');
        return { products: [gogProduct('Divinity: Original Sin - Enhanced Edition', '6.59', '43.99', 'dos_ee')] };
      }
      if (url.includes('/api/1.0/games?ids=')) return {};
      if (url.includes('/api/1.0/deals')) {
        return [
          // Pack Steam (jeu + extras) confondu avec le jeu : Steam Canada ne le solde pas.
          csDeal({ gameID: '1', title: 'Waltz and Jam', storeID: '1', salePrice: '24.10', normalPrice: '42.98', savings: '43.9', steamAppID: '2686570' }),
          csDeal({ gameID: '2', title: 'Hoodies Squad', storeID: '1', salePrice: '12.56', normalPrice: '37.98', savings: '66.9', steamAppID: '2845310' }),
          csDeal({ gameID: '3', title: 'Divinity: Original Sin - Enhanced Edition', storeID: '7', salePrice: '4.49', normalPrice: '29.99', savings: '85' }),
          csDeal({ gameID: '4', title: 'Back 4 Blood: Deluxe Edition', storeID: '25', salePrice: '7.44', normalPrice: '89.99', savings: '92' }),
          csDeal({ gameID: '5', title: 'Back 4 Blood: Ultimate Edition', storeID: '25', salePrice: '8.28', normalPrice: '99.99', savings: '92' }),
        ];
      }
      return [];
    };
    const steamPrices = async (ids: string[]) =>
      new Map<string, Price | null>(
        ids.map((id) => [id, id === '2686570' ? { currency: 'CAD', initial: 3149, final: 3149, discount: 0 } : { currency: 'CAD', initial: 2249, final: 1596, discount: 29 }]),
      );
    const { svc, deps } = await makeService(get, steamPrices);
    const page = await svc.deals({});
    const titles = page.games.map((g) => g.title);
    expect(titles).not.toContain('Waltz and Jam');
    expect(titles.filter((t) => t.startsWith('Back 4 Blood'))).toEqual(['Back 4 Blood: Deluxe Edition']);
    const hoodies = page.games.find((g) => g.title === 'Hoodies Squad');
    expect(hoodies?.best).toMatchObject({ shop: 'Steam', price: 1596, regular: 2249, cut: 29, currency: 'CAD' });
    expect(hoodies?.best?.estimated).toBeUndefined();
    const dos = page.games.find((g) => g.title.startsWith('Divinity'));
    expect(dos?.best).toMatchObject({ shop: 'GOG', price: 659, regular: 4399, cut: 85, url: 'https://www.gog.com/en/game/dos_ee' });
    expect(dos?.best?.estimated).toBeUndefined();
    // Une seule requête groupée vers Steam pour toute la page.
    expect(deps.steamPrices).toHaveBeenCalledTimes(1);

    // Deuxième affichage : tout vient du cache (aucun nouvel appel Steam).
    await svc.deals({});
    expect(deps.steamPrices).toHaveBeenCalledTimes(1);
  });

  it('garde le prix estimé si Steam ne répond pas, et retire l’offre Steam si Steam Canada ne vend pas le jeu', async () => {
    const get = async (url: string) => {
      if (url.includes('/api/1.0/stores')) return STORES;
      if (url.includes('/api/1.0/games?ids=')) return {};
      if (url.includes('/api/1.0/deals')) {
        return [
          csDeal({ gameID: '10', title: 'Jeu A', storeID: '1', salePrice: '5.00', normalPrice: '10.00', savings: '50', steamAppID: '100' }),
          csDeal({ gameID: '11', title: 'Jeu B', storeID: '1', salePrice: '5.00', normalPrice: '10.00', savings: '50', steamAppID: '101' }),
        ];
      }
      return [];
    };
    // 100 : pas de réponse (Steam muet) ; 101 : Steam répond sans prix (pas vendu au Canada).
    const { svc } = await makeService(get, async () => new Map<string, Price | null>([['101', null]]));
    const page = await svc.deals({});
    expect(page.games.map((g) => g.title)).toEqual(['Jeu A']);
    expect(page.games[0].best).toMatchObject({ price: 720, estimated: true });
  });

  it('la recherche garde les titres qui commencent par les mots tapés et montre le vrai prix Steam', async () => {
    const get = async (url: string) => {
      if (url.includes('/api/1.0/stores')) return STORES;
      if (url.includes('/api/1.0/games?title=')) {
        return [
          { gameID: '20', steamAppID: '200', external: 'Cool Shades', cheapest: '2.99', cheapestDealID: 'dealCool1' },
          { gameID: '21', steamAppID: '1091500', external: 'Cyberpunk 2077', cheapest: '17.99', cheapestDealID: 'dealCp2077' },
        ];
      }
      if (url.includes('/api/1.0/games?ids=')) {
        return {
          '21': {
            info: { title: 'Cyberpunk 2077', steamAppID: '1091500' },
            deals: [
              { storeID: '7', dealID: 'gogCp2077x', price: '17.99', retailPrice: '59.99', savings: '70' },
              { storeID: '1', dealID: 'stmCp2077x', price: '17.99', retailPrice: '59.99', savings: '70' },
            ],
          },
        };
      }
      if (url.includes('catalog.gog.com')) return { products: [gogProduct('Cyberpunk 2077', '23.99', '79.99', 'cyberpunk_2077')] };
      return [];
    };
    const { svc } = await makeService(get, async () => new Map([['1091500', { currency: 'CAD', initial: 7999, final: 2399, discount: 70 }]]));
    const res = await svc.search('cyberpunk');
    expect(res.games.map((g) => g.title)).toEqual(['Cyberpunk 2077']);
    expect(res.games[0].best).toMatchObject({ price: 2399, currency: 'CAD' });
    expect(res.games[0].best?.estimated).toBeUndefined();

    const fuzzy = await svc.search('hades');
    // Aucun titre ne commence par « hades » : on garde quand même les résultats plutôt qu'une liste vide.
    expect(fuzzy.games.length).toBeGreaterThan(0);
  });
});

describe('Boutique : relecture (GOG en panne, rabais minimum, fiche)', () => {
  it('GOG en panne : 3 erreurs de suite arrêtent les recherches et rien n’est redemandé pendant 10 min', async () => {
    let gogCalls = 0;
    const deals = Array.from({ length: 12 }, (_, i) =>
      csDeal({ gameID: String(100 + i), title: `Jeu GOG ${i}`, storeID: '7', salePrice: '5.00', normalPrice: '10.00', savings: '50' }),
    );
    const get = async (url: string) => {
      if (url.includes('/api/1.0/stores')) return STORES;
      if (url.includes('catalog.gog.com')) {
        gogCalls++;
        throw new Error('GOG hors ligne');
      }
      if (url.includes('/api/1.0/games?ids=')) return {};
      if (url.includes('/api/1.0/deals')) return deals;
      return [];
    };
    const { svc } = await makeService(get, async () => new Map());
    const page = await svc.deals({});
    expect(page.games).toHaveLength(12);
    expect(page.games.every((g) => g.best?.estimated)).toBe(true);
    expect(gogCalls).toBeLessThanOrEqual(8); // 6 en parallèle, arrêt après 3 erreurs de suite
    const before = gogCalls;
    await svc.search('jeu gog');
    await svc.deals({ offset: 60 });
    expect(gogCalls).toBe(before);
  });

  it('le rabais minimum est respecté après la correction d’un prix normal aberrant', async () => {
    const get = async (url: string) => {
      if (url.includes('/api/1.0/stores')) return STORES;
      if (url.includes('/api/1.0/games?ids=')) {
        return {
          '30': {
            info: { title: 'Destiny Like' },
            deals: [
              { storeID: '25', dealID: 'gbDestiny1', price: '1.62', retailPrice: '49.99', savings: '96.8' },
              { storeID: '1', dealID: 'stDestiny1', price: '1.66', retailPrice: '2.00', savings: '17' },
              { storeID: '7', dealID: 'goDestiny1', price: '1.90', retailPrice: '2.00', savings: '5' },
            ],
          },
        };
      }
      if (url.includes('/api/1.0/deals')) {
        return [csDeal({ gameID: '30', title: 'Destiny Like', storeID: '25', salePrice: '1.62', normalPrice: '49.99', savings: '96.8' })];
      }
      return [];
    };
    const { svc } = await makeService(get, async () => new Map());
    expect((await svc.deals({ minCut: 50 })).games).toHaveLength(0);
  });

  it('fiche : l’offre Steam estimée disparaît si Steam Canada ne vend pas le jeu', async () => {
    const get = async (url: string) => {
      if (url.includes('/api/1.0/stores')) return STORES;
      if (url.includes('/api/1.0/games?ids=')) {
        return {
          '40': {
            info: { title: 'Pas au Canada', steamAppID: '400' },
            deals: [
              { storeID: '1', dealID: 'stPasCa01', price: '5.00', retailPrice: '10.00', savings: '50' },
              { storeID: '25', dealID: 'gbPasCa01', price: '6.00', retailPrice: '10.00', savings: '40' },
            ],
          },
        };
      }
      return [];
    };
    const dir = await mkdtemp(path.join(os.tmpdir(), 'arcadex-store-exact-'));
    dirs.push(dir);
    const svc = new StoreService({
      cacheFile: path.join(dir, 'store.json'),
      apiKey: async () => undefined,
      usdToCad: async () => 1.44,
      ownedTitles: async () => [],
      ownedAppIds: async () => [],
      friends: async () => null,
      epicFree: async () => [],
      steamSpecials: async () => [],
      steamPrices: async () => new Map(),
      steamDetails: async () => ({ name: 'Pas au Canada', genres: [], tags: [], screenshots: [], price: null, fetchedAt: '2026-12-20T07:00:00Z' }),
      get: vi.fn(get) as never,
    });
    const detail = await svc.details('cs:40');
    expect(detail.offers.map((o) => o.shop)).toEqual(['Epic Games Store']);
  });
});

describe('Sources publiques : GOG, GamerPower et Epic', () => {
  it('lit le vrai prix GOG canadien seulement pour le titre identique et en CAD', () => {
    const raw = {
      products: [
        gogProduct('Divinity: Original Sin - Enhanced Edition Collector’s Edition', '27.15', '77.59', 'dos_ce'),
        gogProduct('Divinity: Original Sin - Enhanced Edition', '6.59', '43.99', 'dos_ee'),
      ],
    };
    expect(parseGogCatalogMatch(raw, 'Divinity: Original Sin - Enhanced Edition')).toEqual({
      price: 659,
      regular: 4399,
      cut: 85,
      currency: 'CAD',
      url: 'https://www.gog.com/en/game/dos_ee',
      title: 'Divinity: Original Sin - Enhanced Edition',
    });
    expect(parseGogCatalogMatch(raw, 'Divinity')).toBeNull();
    expect(parseGogCatalogMatch({ products: [{ ...raw.products[1], price: { finalMoney: { amount: '4.49', currency: 'USD' }, baseMoney: { amount: '29.99', currency: 'USD' } } }] }, 'Divinity: Original Sin - Enhanced Edition')).toBeNull();
    expect(parseGogCatalogMatch({ products: [{ ...raw.products[1], storeLink: 'https://evil.example/x' }] }, 'Divinity: Original Sin - Enhanced Edition')).toBeNull();
    expect(gogCatalogUrl('Baldur’s Gate 3')).toMatch(/^https:\/\/catalog\.gog\.com\/v1\/catalog\?query=like:Baldur/);
  });

  it('GamerPower : heure de fin marquée approximative, vieux gratuits sans date de fin retirés', () => {
    const now = Date.parse('2026-12-20T07:00:00Z');
    const base = { type: 'Game', status: 'Active', worth: '$4.99', platforms: 'PC, DRM-Free' };
    const games = parseGamerPowerGiveaways(
      [
        { ...base, id: 1, title: 'Vampire Party (Steam) Giveaway', platforms: 'PC, Steam', end_date: '2026-12-20 23:59:00', published_date: '2026-12-18 12:18:18', open_giveaway_url: 'https://www.gamerpower.com/open/vampire-party' },
        { ...base, id: 2, title: 'Battle Ram (IndieGala) Giveaway', end_date: 'N/A', published_date: '2026-09-02 09:51:31', open_giveaway_url: 'https://www.gamerpower.com/open/battle-ram' },
        { ...base, id: 3, title: 'Mysterious House (IndieGala) Giveaway', end_date: 'N/A', published_date: '2026-12-10 08:53:52', open_giveaway_url: 'https://www.gamerpower.com/open/mysterious-house' },
      ],
      1.44,
      now,
    );
    expect(games.map((g) => g.title)).toEqual(['Vampire Party', 'Mysterious House']);
    expect(games[0].endsApprox).toBe(true);
    expect(games[1].endsApprox).toBeUndefined();
  });

  it('Epic : un jeu mystère pas encore dévoilé envoie vers la page des jeux gratuits, pas vers /p/[]', () => {
    const now = Date.parse('2026-12-20T07:00:00Z');
    const promo = (start: string, end: string) => ({ promotionalOffers: [{ startDate: start, endDate: end, discountSetting: { discountPercentage: 0 } }] });
    const games = parseEpicFreeGames(
      {
        data: {
          Catalog: {
            searchStore: {
              elements: [
                { id: 'm5', title: 'Mystery Game 5 - Holiday Sale 2026', productSlug: '[]', urlSlug: 'holidaysale-mysterygame5-2026', promotions: { upcomingPromotionalOffers: [promo('2026-12-20T16:00:00Z', '2026-12-21T16:00:00Z')] } },
                { id: 'x', title: 'Jeu bizarre', productSlug: '[]', urlSlug: 'jeu-bizarre', promotions: { promotionalOffers: [promo('2026-12-19T16:00:00Z', '2026-12-20T16:00:00Z')] } },
              ],
            },
          },
        },
      } as never,
      now,
    );
    const mystery = games.find((g) => g.id === 'm5');
    expect(mystery?.url).toMatch(/^https:\/\/store\.epicgames\.com\/[a-zA-Z-]+\/free-games$/);
    expect(games.find((g) => g.id === 'x')?.url).toMatch(/\/p\/jeu-bizarre$/);
  });
});

describe('Boutique : boutiques des lanceurs seulement', () => {
  it('sans filtre, demande à CheapShark seulement les boutiques des lanceurs (pas une page remplie de revendeurs)', async () => {
    const urls: string[] = [];
    const get = async (url: string) => {
      urls.push(url);
      if (url.includes('/api/1.0/stores')) {
        return [
          { storeID: '1', storeName: 'Steam', isActive: 1 },
          { storeID: '15', storeName: 'Fanatical', isActive: 1 },
          { storeID: '25', storeName: 'Epic Games Store', isActive: 1 },
          { storeID: '7', storeName: 'GOG', isActive: 1 },
        ];
      }
      return [];
    };
    const { svc } = await makeService(get, async () => new Map());
    await svc.deals({ minCut: 20 });
    const dealsUrl = urls.find((u) => u.includes('/api/1.0/deals?onSale=1'));
    expect(dealsUrl).toContain('storeID=1,7,25');
    expect(dealsUrl).not.toMatch(/storeID=[^&]*\b15\b/);
  });
});

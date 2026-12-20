import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  StoreService,
  parseBundles,
  parseDeal,
  parseDealsList,
  parsePrices,
  parseSteamSearch,
  pickAsset,
  type StoreServiceDeps,
} from '../../src/main/store-service';

const dirs: string[] = [];
afterEach(async () => {
  for (const d of dirs.splice(0)) await rm(d, { recursive: true, force: true });
});

async function makeDeps(overrides: Partial<StoreServiceDeps> = {}): Promise<{ dir: string; deps: StoreServiceDeps }> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'arcadex-store-'));
  dirs.push(dir);
  const deps: StoreServiceDeps = {
    cacheFile: path.join(dir, 'store.json'),
    apiKey: async () => 'test-itad-key',
    ownedTitles: async () => ['Hollow Knight'],
    ownedAppIds: async () => ['367520'],
    friends: async () => ({
      byApp: new Map([
        ['1145350', ['friend-1', 'friend-2']],
        ['367520', ['friend-1']],
      ]),
      names: new Map([
        ['1145350', 'Hades II'],
        ['367520', 'Hollow Knight'],
      ]),
    }),
    epicFree: async () => [
      {
        id: 'epic-1',
        title: 'Control',
        url: 'https://store.epicgames.com/p/control',
        startsAt: '2026-12-18T16:00:00Z',
        endsAt: '2026-12-25T16:00:00Z',
        upcoming: false,
      },
      {
        id: 'epic-owned',
        title: 'Hollow Knight',
        url: 'https://store.epicgames.com/p/hollow-knight',
        startsAt: '2026-12-18T16:00:00Z',
        endsAt: '2026-12-25T16:00:00Z',
        upcoming: false,
      },
    ],
    steamSpecials: async () => [
      {
        id: '1145350',
        title: 'Hades II',
        url: 'https://store.steampowered.com/app/1145350',
        price: { currency: 'CAD', initial: 3899, final: 2924, discount: 25 },
      },
      {
        id: '367520',
        title: 'Hollow Knight',
        url: 'https://store.steampowered.com/app/367520',
        price: { currency: 'CAD', initial: 1949, final: 974, discount: 50 },
      },
    ],
    steamPrices: async () =>
      new Map([['1145350', { currency: 'CAD', initial: 3899, final: 2924, discount: 25 }]]),
    steamDetails: async (appId) => ({
      name: appId === '1145350' ? 'Hades II' : 'Jeu Steam',
      description: 'Un roguelite mythologique.',
      genres: ['Action', 'Roguelite'],
      tags: ['Solo'],
      screenshots: ['https://shared.akamai.steamstatic.com/1.jpg'],
      developer: 'Supergiant Games',
      publisher: 'Supergiant Games',
      releaseYear: 2025,
      price: { currency: 'CAD', initial: 3899, final: 2924, discount: 25 },
      steamReviews: { score: 96, total: 80000, label: 'Overwhelmingly Positive' },
      fetchedAt: '2026-12-20T00:00:00Z',
    }),
    now: () => Date.parse('2026-12-20T12:00:00Z'),
    ...overrides,
  };
  return { dir, deps };
}

describe('parseurs IsThereAnyDeal / Steam (store-service)', () => {
  it('choisit la meilleure image https et ignore les liens non https', () => {
    expect(pickAsset({ banner400: 'http://bad', banner300: 'https://ok/300.jpg' })).toBe('https://ok/300.jpg');
    expect(pickAsset(undefined)).toBeUndefined();
  });

  it('parseDeal calcule le rabais et filtre les offres invalides', () => {
    expect(
      parseDeal({
        shop: { id: 61, name: 'Steam' },
        price: { amountInt: 2000, currency: 'CAD' },
        regular: { amountInt: 4000, currency: 'CAD' },
        url: 'https://store.steampowered.com/app/1',
      }),
    ).toMatchObject({ shopId: 61, shop: 'Steam', price: 2000, regular: 4000, cut: 50 });

    expect(parseDeal({ shop: { id: 61, name: 'Steam' }, price: { amountInt: 100 }, url: 'http://insecure' })).toBeNull();
  });

  it('parsePrices déduplique par boutique (garde la moins chère) et trie', () => {
    const map = parsePrices([
      {
        id: 'g1',
        historyLow: { all: { amountInt: 1500, currency: 'CAD' } },
        deals: [
          { shop: { id: 61, name: 'Steam' }, price: { amountInt: 3000, currency: 'CAD' }, regular: { amountInt: 4000 }, cut: 25, url: 'https://store.steampowered.com/app/1' },
          { shop: { id: 61, name: 'Steam' }, price: { amountInt: 2500, currency: 'CAD' }, regular: { amountInt: 4000 }, cut: 38, url: 'https://store.steampowered.com/app/1?deluxe=0' },
          { shop: { id: 35, name: 'GOG' }, price: { amountInt: 2200, currency: 'CAD' }, regular: { amountInt: 4000 }, cut: 45, url: 'https://www.gog.com/game/1' },
        ],
      },
    ]);
    const g1 = map.get('g1');
    expect(g1?.historyLow).toBe(1500);
    expect(g1?.offers.map((o) => `${o.shop}:${o.price}`)).toEqual(['GOG:2200', 'Steam:2500']);
  });

  it('parseDealsList filtre le contenu mature et conserve la pagination', () => {
    const res = parseDealsList({
      list: [
        { id: 'g1', title: 'Jeu OK', deal: { shop: { id: 61, name: 'Steam' }, price: { amountInt: 999 }, regular: { amountInt: 1999 }, cut: 50, url: 'https://store.steampowered.com/app/1' } },
        { id: 'g2', title: 'Mature', mature: true, deal: { shop: { id: 61, name: 'Steam' }, price: { amountInt: 999 }, regular: { amountInt: 1999 }, cut: 50, url: 'https://store.steampowered.com/app/2' } },
      ],
      hasMore: true,
      nextOffset: 60,
    });
    expect(res.games.map((g) => g.id)).toEqual(['g1']);
    expect(res.nextOffset).toBe(60);
  });

  it('parseBundles ignore les bundles expirés ou matures et trie les paliers', () => {
    const now = Date.parse('2026-12-20T12:00:00Z');
    const bundles = parseBundles(
      [
        {
          id: 10,
          title: 'Actif',
          page: { name: 'Humble Bundle' },
          url: 'https://www.humblebundle.com/games/x',
          expiry: '2026-12-25T00:00:00Z',
          tiers: [
            { price: { amountInt: 2000, currency: 'CAD' }, games: [{ id: 'g2', title: 'B' }] },
            { price: { amountInt: 1000, currency: 'CAD' }, games: [{ id: 'g1', title: 'A' }] },
          ],
        },
        {
          id: 11,
          title: 'Expiré',
          page: { name: 'Fanatical' },
          url: 'https://www.fanatical.com/bundle/old',
          expiry: '2026-12-19T00:00:00Z',
          tiers: [{ price: { amountInt: 500 }, games: [{ id: 'g3', title: 'C' }] }],
        },
      ],
      now,
    );
    expect(bundles).toHaveLength(1);
    expect(bundles[0].tiers.map((t) => t.price)).toEqual([1000, 2000]);
  });

  it('parseSteamSearch convertit les jeux Steam et calcule le rabais', () => {
    const res = parseSteamSearch({
      items: [
        { id: 1145350, name: 'Hades II', type: 'app', price: { currency: 'CAD', initial: 4000, final: 3000 } },
        { id: 999, name: 'DLC ignore', type: 'dlc', price: { currency: 'CAD', initial: 1000, final: 500 } },
      ],
    });
    expect(res).toHaveLength(1);
    expect(res[0]).toMatchObject({ id: 'steam:1145350', appId: '1145350', best: { shop: 'Steam', price: 3000, cut: 25 } });
  });
});

describe('StoreService (avec et sans clé IsThereAnyDeal)', () => {
  it('recherche avec clé : masque les jeux possédés, joint prix + amis et met en cache 12 h', async () => {
    let clock = Date.parse('2026-12-20T12:00:00Z');
    const get = vi.fn(async () => [
      { id: 'itad-hk', title: 'Hollow Knight', type: 'game' },
      { id: 'itad-h2', title: 'Hades II', type: 'game', assets: { banner400: 'https://assets.isthereanydeal.com/h2.jpg' } },
    ]);
    const post = vi.fn(async () => [
      {
        id: 'itad-h2',
        historyLow: { all: { amountInt: 2499, currency: 'CAD' } },
        deals: [
          { shop: { id: 16, name: 'Fanatical' }, price: { amountInt: 2699, currency: 'CAD' }, regular: { amountInt: 3899 }, cut: 31, url: 'https://www.fanatical.com/h2' },
          { shop: { id: 61, name: 'Steam' }, price: { amountInt: 3899, currency: 'CAD' }, regular: { amountInt: 3899 }, cut: 0, url: 'https://store.steampowered.com/app/1145350' },
        ],
      },
    ]);
    const { deps } = await makeDeps({ get: get as never, post: post as never, now: () => clock });
    const svc = new StoreService(deps);

    const r1 = await svc.search('hades');
    expect(r1.status).toBe('ok');
    expect(r1.games).toHaveLength(1); // Hollow Knight masqué car possédé
    expect(r1.games[0].title).toBe('Hades II');
    expect(r1.games[0].best?.shop).toBe('Fanatical');
    expect(r1.games[0].offerCount).toBe(2);
    expect(r1.games[0].historyLow).toBe(2499);
    expect(r1.games[0].friendIds).toEqual(['friend-1', 'friend-2']);
    expect(post).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledWith(expect.stringContaining('/games/search/v1'), { 'ITAD-API-Key': 'test-itad-key' });

    // 2e recherche différente dans les 12 h qui renvoie le même jeu : prix réutilisé du cache
    clock += 2 * 3600_000;
    await svc.search('hades ii');
    expect(post).toHaveBeenCalledTimes(1);

    // Après 13 h : le prix est expiré et redemandé
    clock += 11 * 3600_000;
    await svc.search('hades 2');
    expect(post).toHaveBeenCalledTimes(2);

    // clearCache efface mémoire et disque
    await svc.flush();
    await svc.clearCache();
    await svc.search('hades');
    expect(post).toHaveBeenCalledTimes(3);
  });

  it('sans clé : repli sur les soldes Steam, jeux gratuits Epic (avec badge possédé) et fiche Steam', async () => {
    const { deps } = await makeDeps({ apiKey: async () => undefined });
    const svc = new StoreService(deps);

    const deals = await svc.deals({ minCut: 20 });
    expect(deals.status).toBe('no-key');
    expect(deals.games.map((g) => g.title)).toEqual(['Hades II']); // Hollow Knight caché
    expect(deals.games[0].friendIds).toEqual(['friend-1', 'friend-2']);

    const free = await svc.freeGames();
    expect(free.status).toBe('no-key');
    expect(free.games.find((g) => g.title === 'Control')?.owned).toBeUndefined();
    expect(free.games.find((g) => g.title === 'Hollow Knight')?.owned).toBe(true);

    const bundles = await svc.bundles();
    expect(bundles).toEqual({ status: 'no-key', bundles: [] });

    const detail = await svc.details('steam:1145350');
    expect(detail.status).toBe('no-key');
    expect(detail.title).toBe('Hades II');
    expect(detail.offers).toHaveLength(1);
    expect(detail.reviews[0]).toMatchObject({ source: 'Steam', score: 96 });
  });

  it('fiche complète avec clé : réunit infos ITAD, prix, bundles actifs et captures Steam', async () => {
    const get = vi.fn(async (url: string) => {
      if (url.includes('/games/info/v2')) {
        return {
          id: 'itad-h2',
          title: 'Hades II',
          appid: 1145350,
          tags: ['Roguelite', 'Action'],
          developers: [{ name: 'Supergiant Games' }],
          publishers: [{ name: 'Supergiant Games' }],
          releaseDate: '2025-09-25',
        };
      }
      if (url.includes('/games/bundles/v2')) {
        return [
          {
            id: 77,
            title: 'Humble Indie Gems',
            page: { name: 'Humble Bundle' },
            url: 'https://www.humblebundle.com/games/indie',
            expiry: '2026-12-28T00:00:00Z',
            tiers: [{ price: { amountInt: 1800, currency: 'CAD' }, games: [{ id: 'itad-h2', title: 'Hades II' }] }],
          },
        ];
      }
      return [];
    });
    const post = vi.fn(async () => [
      {
        id: 'itad-h2',
        historyLow: { all: { amountInt: 2699, currency: 'CAD' } },
        deals: [
          { shop: { id: 35, name: 'GOG' }, price: { amountInt: 2699, currency: 'CAD' }, regular: { amountInt: 3899 }, cut: 31, url: 'https://www.gog.com/h2' },
        ],
      },
    ]);
    const { deps } = await makeDeps({ get: get as never, post: post as never });
    const svc = new StoreService(deps);

    const detail = await svc.details('itad-h2');
    expect(detail.status).toBe('ok');
    expect(detail.appId).toBe('1145350');
    expect(detail.offers[0].shop).toBe('GOG');
    expect(detail.historyLow).toEqual({ price: 2699, currency: 'CAD' });
    expect(detail.bundles).toHaveLength(1);
    expect(detail.screenshots).toEqual(['https://shared.akamai.steamstatic.com/1.jpg']);
    expect(detail.checkedAt).toBe('2026-12-20T12:00:00.000Z');
  });

  it('soldes d’amis et jeux gratuits multi-boutiques avec clé', async () => {
    const get = vi.fn(async (url: string) => {
      if (url.includes('/deals/v2') && url.includes('sort=price')) {
        return {
          list: [
            {
              id: 'gog-free',
              title: 'Dredge',
              deal: {
                shop: { id: 35, name: 'GOG' },
                price: { amountInt: 0, currency: 'CAD' },
                regular: { amountInt: 3299, currency: 'CAD' },
                cut: 100,
                url: 'https://www.gog.com/game/dredge',
                expiry: '2026-12-23T15:00:00Z',
              },
            },
          ],
        };
      }
      return { list: [] };
    });
    const post = vi.fn(async (url: string) => {
      if (url.includes('/lookup/id/shop/61/v1')) return { 'app/1145350': 'itad-h2' };
      return [
        {
          id: 'itad-h2',
          historyLow: { all: { amountInt: 2500, currency: 'CAD' } },
          deals: [
            { shop: { id: 16, name: 'Fanatical' }, price: { amountInt: 2900, currency: 'CAD' }, regular: { amountInt: 3899 }, cut: 26, url: 'https://www.fanatical.com/h2' },
          ],
        },
      ];
    });
    const { deps } = await makeDeps({ get: get as never, post: post as never });
    const svc = new StoreService(deps);

    const fd = await svc.friendDeals();
    expect(fd.status).toBe('ok');
    expect(fd.games).toHaveLength(1);
    expect(fd.games[0]).toMatchObject({ id: 'itad-h2', appId: '1145350', friendIds: ['friend-1', 'friend-2'] });

    const free = await svc.freeGames();
    expect(free.status).toBe('ok');
    expect(free.games.map((g) => `${g.shop}:${g.title}`)).toContain('GOG:Dredge');
  });

  it('résiste à une erreur réseau sans planter et renvoie un statut error', async () => {
    const get = vi.fn(async () => {
      throw new Error('network down');
    });
    const { deps } = await makeDeps({ get: get as never });
    const svc = new StoreService(deps);

    expect(await svc.deals()).toEqual({ status: 'error', games: [], nextOffset: null });
    expect(await svc.bundles()).toEqual({ status: 'error', bundles: [] });
    // Les gratuits Epic restent affichés même si ITAD échoue
    const free = await svc.freeGames();
    expect(free.status).toBe('error');
    expect(free.games.some((g) => g.title === 'Control')).toBe(true);
  });

  it('filtre les liens hors boutiques officielles et ignore les paliers de bundle sans prix', async () => {
    const get = vi.fn(async (url: string) => {
      if (url.includes('/deals/v2')) {
        return {
          list: [
            {
              id: 'bad-url',
              title: 'Suspicious Offer',
              deal: {
                shop: { id: 61, name: 'Steam' },
                price: { amountInt: 500, currency: 'CAD' },
                regular: { amountInt: 2000, currency: 'CAD' },
                cut: 75,
                url: 'https://evil.example.com/phish',
              },
            },
            {
              id: 'good-url',
              title: 'Safe Offer',
              deal: {
                shop: { id: 35, name: 'GOG' },
                price: { amountInt: 999, currency: 'CAD' },
                regular: { amountInt: 1999, currency: 'CAD' },
                cut: 50,
                url: 'https://www.gog.com/game/safe-offer',
              },
            },
          ],
        };
      }
      if (url.includes('/bundles/v1')) {
        return [
          {
            id: 99,
            title: 'Humble Mixed Tiers',
            page: { name: 'Humble Bundle' },
            url: 'https://www.humblebundle.com/games/mixed',
            tiers: [
              // Palier sans prix → ne doit pas devenir 0 $ (« Gratuit »)
              { games: [{ id: 'g1', title: 'Unknown Price Game' }] },
              { price: { amountInt: 1500, currency: 'CAD' }, games: [{ id: 'g2', title: 'Priced Game' }] },
            ],
          },
          {
            id: 100,
            title: 'Untrusted Bundle',
            page: { name: 'Shady' },
            url: 'https://shady-keys.example.net/bundle',
            tiers: [{ price: { amountInt: 100, currency: 'CAD' }, games: [{ id: 'g3', title: 'Nope' }] }],
          },
        ];
      }
      return [];
    });
    const { deps } = await makeDeps({ get: get as never });
    const svc = new StoreService(deps);

    const deals = await svc.deals();
    expect(deals.games.map((g) => g.id)).toEqual(['good-url']);

    const bundles = await svc.bundles();
    expect(bundles.bundles).toHaveLength(1);
    expect(bundles.bundles[0].tiers).toHaveLength(1);
    expect(bundles.bundles[0].tiers[0].price).toBe(1500);
  });
});

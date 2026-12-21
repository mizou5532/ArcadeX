import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StoreService, type StoreServiceDeps } from '../../src/main/store-service';
import { parseSteamItems, steamItemsUrl } from '../../src/main/store-public';
import type { Price } from '../../src/shared/types';

const dirs: string[] = [];
afterEach(async () => {
  for (const d of dirs.splice(0)) await rm(d, { recursive: true, force: true });
});

const STORES = [
  { storeID: '1', storeName: 'Steam', isActive: 1 },
  { storeID: '25', storeName: 'Epic Games Store', isActive: 1 },
];
const deal = (gameID: string, title: string, appId: string | null, over: Record<string, string> = {}) => ({
  gameID,
  title,
  storeID: '1',
  dealID: `deal${gameID}abcdef`,
  salePrice: '4.99',
  normalPrice: '19.99',
  savings: '75',
  isOnSale: '1',
  steamAppID: appId,
  ...over,
});
const item = (appid: number, count: number, percent: number, over: Record<string, unknown> = {}) => ({
  appid,
  success: 1,
  type: 0,
  tagids: [19, 1716],
  reviews: { summary_filtered: { review_count: count, percent_positive: percent } },
  ...over,
});
const price = (final: number): Price => ({ currency: 'CAD', initial: 1999, final, discount: Math.round((1 - final / 1999) * 100) });

async function makeService(get: (url: string) => Promise<unknown>, now = () => Date.now()) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'arcadex-store-rank-'));
  dirs.push(dir);
  const getMock = vi.fn(get);
  const deps: StoreServiceDeps = {
    cacheFile: path.join(dir, 'store.json'),
    apiKey: async () => undefined,
    usdToCad: async () => 1.4,
    ownedTitles: async () => [],
    ownedAppIds: async () => [],
    friends: async () => null,
    epicFree: async () => [],
    steamSpecials: async () => [],
    steamPrices: async (ids) => new Map(ids.map((id) => [id, price(499)])),
    steamDetails: async () => null,
    get: getMock as never,
    now,
  };
  return { svc: new StoreService(deps), getMock };
}

describe('Steam : avis, type et classement d’âge', () => {
  it('lit les avis, les étiquettes et repère un jeu pour adultes', () => {
    const map = parseSteamItems({
      response: {
        store_items: [
          item(4893850, 730, 96, { content_descriptorids: [1, 5], tagids: [12095, 4486, 3799] }),
          item(620, 394119, 98),
          { appid: 9, success: 2 },
        ],
      },
    });
    expect(map.get('4893850')).toMatchObject({ adult: true, reviews: { count: 730, percent: 96 } });
    expect(map.get('620')).toMatchObject({ adult: false, type: 0, tagIds: [19, 1716] });
    expect(map.has('9')).toBe(false);
    expect(parseSteamItems(null).size).toBe(0);
    expect(decodeURIComponent(steamItemsUrl(['620']))).toContain('"country_code":"CA"');
  });
});

describe('Soldes : tri et ménage', () => {
  const steamItems = {
    response: {
      store_items: [
        item(620, 394119, 98),
        item(111, 139, 70),
        item(4893850, 730, 96, { content_descriptorids: [1, 5], tagids: [12095, 4486] }),
        item(222, 509, 93),
        item(333, 5000, 90, { type: 4 }),
        item(1222680, 132251, 84),
      ],
    },
  };
  const get = async (url: string) => {
    if (url.includes('/api/1.0/stores')) return STORES;
    if (url.includes('/api/1.0/deals') && url.includes('pageNumber=0')) {
      return [
        deal('1', 'Hoodies Squad: Alcoholypse', '111', { savings: '90' }),
        deal('2', 'The Serena Villa Files', '4893850', { savings: '53' }),
        deal('3', 'Waltz and Jam', '222', { savings: '44' }),
        deal('4', 'Portal 2', '620', { savings: '80' }),
        deal('5', 'Un jeu: Season Pass', '333'),
        deal('6', 'Need for Speed Heat Deluxe Edition', null, { storeID: '25', savings: '95' }),
      ];
    }
    if (url.includes('/api/1.0/deals')) return [];
    if (url.includes('IStoreBrowseService/GetItems')) return steamItems;
    if (url.includes('store.steampowered.com/api/storesearch')) {
      return { items: [{ id: 1222680, name: 'Need for Speed™ Heat', type: 'app', price: { currency: 'CAD', initial: 8999, final: 449 } }] };
    }
    return {};
  };

  it('cache moins de 500 avis, les extensions et les jeux pour adultes ; les classiques d’abord', async () => {
    const { svc } = await makeService(get);
    const page = await svc.deals();
    const titles = page.games.map((g) => g.title);
    expect(titles).not.toContain('Hoodies Squad: Alcoholypse');
    expect(titles).not.toContain('The Serena Villa Files');
    expect(titles).not.toContain('Un jeu: Season Pass');
    expect(titles[0]).toBe('Portal 2');
    expect(titles).toContain('Waltz and Jam');
    // Édition vendue hors Steam : elle reprend les avis du jeu sur Steam (même titre sans l'édition)
    const nfs = page.games.find((g) => g.title.startsWith('Need for Speed'));
    expect(nfs?.reviews).toEqual({ count: 132251, percent: 84 });
    expect(titles.indexOf('Need for Speed Heat Deluxe Edition')).toBeLessThan(titles.indexOf('Waltz and Jam'));
    // 3 pages CheapShark mises en commun pour une page de l'appli
    expect(page.nextOffset).toBeNull();
  });

  it('ouverture rapide : une page déjà préparée revient tout de suite, puis se met à jour en arrière-plan', async () => {
    let t = 1_000_000;
    const { svc, getMock } = await makeService(get, () => t);
    await svc.deals();
    const calls = getMock.mock.calls.length;
    t += 5 * 60 * 60_000; // 5 h plus tard : périmée (3 h), mais moins de 7 jours
    const slowGet = async (url: string) => {
      await new Promise((r) => setTimeout(r, 30));
      return get(url);
    };
    getMock.mockImplementation(slowGet);
    const started = Date.now();
    const page = await svc.deals();
    expect(Date.now() - started).toBeLessThan(25);
    expect(page.games[0].title).toBe('Portal 2');
    await new Promise((r) => setTimeout(r, 200));
    expect(getMock.mock.calls.length).toBeGreaterThan(calls);
  });

  it('préparation au démarrage : rien si la Boutique n’a jamais été ouverte', async () => {
    const { svc, getMock } = await makeService(get);
    await svc.warmDeals();
    expect(getMock).not.toHaveBeenCalled();
    expect(svc.hasActivity).toBe(false);
  });

  it('préparation au démarrage : remet à jour la 1re page de qui a déjà ouvert la Boutique', async () => {
    let t = 1_000_000;
    const { svc, getMock } = await makeService(get, () => t);
    await svc.deals();
    t += 4 * 60 * 60_000;
    const n = getMock.mock.calls.length;
    await svc.warmDeals();
    await new Promise((r) => setTimeout(r, 600));
    expect(getMock.mock.calls.length).toBeGreaterThan(n);
  });

  it('une page CheapShark qui ne répond pas : « Afficher plus » reste, la page n’est gardée que 10 min', async () => {
    let t = 1_000_000;
    const flaky = async (url: string) => {
      if (url.includes('/api/1.0/deals') && url.includes('pageNumber=2')) throw new Error('503');
      return get(url);
    };
    const { svc, getMock } = await makeService(flaky, () => t);
    const page = await svc.deals();
    expect(page.nextOffset).toBe(180);
    t += 15 * 60_000;
    getMock.mockImplementation(get);
    const n = getMock.mock.calls.length;
    await svc.deals();
    await new Promise((r) => setTimeout(r, 600));
    expect(getMock.mock.calls.length).toBeGreaterThan(n);
  });
});

describe('Serveur maison : l’appli lit les Soldes préparées et les vrais prix Epic', () => {
  const FEED = 'https://arcadex-boutique.pages.dev';
  const fresh = () => new Date().toISOString();
  const portalDeal = {
    id: 'cs:4',
    title: 'Portal 2',
    appId: '620',
    best: { shopId: 1, shop: 'Steam', price: 249, regular: 1249, cut: 80, currency: 'CAD', url: 'https://store.steampowered.com/app/620' },
  };
  async function feedService(files: Record<string, unknown>) {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'arcadex-store-feed-'));
    dirs.push(dir);
    const getMock = vi.fn(async (url: string) => {
      for (const [name, body] of Object.entries(files)) if (url === `${FEED}/v1/${name}.json`) return body;
      if (url.startsWith(FEED)) throw new Error('404');
      if (url.includes('/api/1.0/stores')) return STORES;
      if (url.includes('/api/1.0/deals')) return [deal('9', 'Jeu local', '999')];
      return {};
    });
    const deps: StoreServiceDeps = {
      cacheFile: path.join(dir, 'store.json'),
      apiKey: async () => undefined,
      usdToCad: async () => 1.4,
      ownedTitles: async () => [],
      ownedAppIds: async () => [],
      friends: async () => null,
      epicFree: async () => [],
      steamSpecials: async () => [],
      steamPrices: async (ids) => new Map(ids.map((id) => [id, price(499)])),
      steamDetails: async () => null,
      get: getMock as never,
      feedUrl: FEED,
    };
    return { svc: new StoreService(deps), getMock };
  }

  it('serveur récent : la page vient du serveur, sans rien préparer dans l’appli', async () => {
    const { svc, getMock } = await feedService({
      meta: { format: 1, updatedAt: fresh(), epicPrices: 0, deals: 1 },
      'deals-0': { format: 1, updatedAt: fresh(), games: [portalDeal], nextOffset: 180 },
    });
    const page = await svc.deals();
    expect(page.games.map((g) => g.title)).toEqual(['Portal 2']);
    expect(page.nextOffset).toBe(180);
    expect(getMock.mock.calls.some((c) => String(c[0]).includes('cheapshark'))).toBe(false);
  });

  it('serveur arrêté (plus de 8 h) ou absent : l’appli fait comme avant', async () => {
    const old = new Date(Date.now() - 10 * 60 * 60_000).toISOString();
    const { svc } = await feedService({
      meta: { format: 1, updatedAt: old, epicPrices: 0, deals: 1 },
      'deals-0': { format: 1, updatedAt: old, games: [portalDeal], nextOffset: 180 },
    });
    const page = await svc.deals();
    expect(page.games.map((g) => g.title)).toEqual(['Jeu local']);
    const { svc: none } = await feedService({});
    expect((await none.deals()).games.map((g) => g.title)).toEqual(['Jeu local']);
  });

  it('fiche d’un jeu : le prix Epic « Voir le prix » devient le vrai prix lu par le serveur', async () => {
    const { svc } = await feedService({
      meta: { format: 1, updatedAt: fresh(), epicPrices: 1, deals: 0 },
      'epic-prices': {
        format: 1,
        updatedAt: fresh(),
        prices: { 'need for speed heat deluxe edition': { title: 'Need for Speed™ Heat Deluxe Edition', price: 449, regular: 8999, cut: 95, currency: 'CAD', url: 'https://store.epicgames.com/en-CA/p/need-for-speed-heat' } },
      },
    });
    const svcAny = svc as unknown as { allStoreOffers: (t: string, o: unknown[]) => Promise<{ shop: string; price: number; estimated?: boolean }[]> };
    const offers = await svcAny.allStoreOffers('Need for Speed Heat Deluxe Edition', [
      { shopId: 25, shop: 'Epic Games Store', price: 490, regular: 9798, cut: 95, currency: 'CAD', url: 'https://www.cheapshark.com/redirect?dealID=x', estimated: true },
    ]);
    const epic = offers.find((o) => o.shop === 'Epic Games Store');
    expect(epic).toMatchObject({ price: 449 });
    expect(epic?.estimated).toBeUndefined();
  });
});

describe('Serveur maison absent : aucune attente répétée', () => {
  it('un relais vide n’est redemandé qu’après 20 min', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'arcadex-store-feed-off-'));
    dirs.push(dir);
    let t = 1_000_000;
    const feedCalls: string[] = [];
    const svc = new StoreService({
      cacheFile: path.join(dir, 'store.json'),
      apiKey: async () => undefined,
      usdToCad: async () => 1.4,
      ownedTitles: async () => [],
      ownedAppIds: async () => [],
      friends: async () => null,
      epicFree: async () => [],
      steamSpecials: async () => [],
      steamPrices: async () => new Map(),
      steamDetails: async () => null,
      get: (async (url: string) => {
        if (url.startsWith('https://arcadex-boutique.pages.dev')) {
          feedCalls.push(url);
          throw new Error('404');
        }
        if (url.includes('/api/1.0/stores')) return STORES;
        return [];
      }) as never,
      feedUrl: 'https://arcadex-boutique.pages.dev',
      now: () => t,
    });
    await svc.deals();
    await svc.deals({ minCut: 50 });
    expect(feedCalls).toHaveLength(1);
    t += 21 * 60_000;
    await svc.deals({ minCut: 25 });
    expect(feedCalls).toHaveLength(2);
  });
});

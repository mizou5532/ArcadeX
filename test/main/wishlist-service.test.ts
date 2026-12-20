import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Price } from '@shared/types';
import { WishlistService } from '../../src/main/wishlist-service';

const dirs: string[] = [];
afterEach(async () => {
  for (const d of dirs.splice(0)) await rm(d, { recursive: true, force: true });
});

describe('WishlistService (n° 72)', () => {
  it('importe la wishlist Steam en requêtes groupées, met en cache 6 h et persiste ajouts et cibles', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'steammm-wl-'));
    dirs.push(dir);

    const fetchFn = vi.fn(async (url: string) => {
      if (url.includes('IWishlistService')) {
        return { response: { items: [{ appid: 1174180, date_added: 1700000000 }] } };
      }
      if (url.includes('IStoreBrowseService')) {
        return { response: { store_items: [{ appid: 1174180, name: 'Red Dead Redemption 2' }] } };
      }
      return {};
    });

    const pricesFn = vi.fn(async (ids: string[]) => {
      const m = new Map<string, Price | null>();
      if (ids.includes('1174180')) {
        m.set('1174180', { currency: 'EUR', initial: 5999, final: 1979, discount: 67 });
      }
      return m;
    });

    const svc = new WishlistService({
      dir,
      getSteamId: async () => '76561198000000000',
      isDemo: async () => false,
      fetch: fetchFn as never,
      steamPrices: pricesFn,
      now: () => new Date('2026-11-29T12:00:00Z'),
    });

    const snap1 = await svc.get();
    expect(snap1.items).toHaveLength(1);
    expect(snap1.items[0].title).toBe('Red Dead Redemption 2');
    expect(snap1.alertCount).toBe(1);
    expect(pricesFn).toHaveBeenCalledTimes(1);

    // 2e get() dans le TTL 6 h : servi du cache sans appel réseau
    await svc.get();
    expect(pricesFn).toHaveBeenCalledTimes(1);

    // Ajout manuel Epic + réglage seuil à −75 %
    const snap2 = await svc.addItem({ title: 'Alan Wake 2', platform: 'epic', platformId: 'alan-wake-2' });
    expect(snap2.items).toHaveLength(2);

    const snap3 = await svc.setSettings({ defaultDiscountThreshold: 75 });
    expect(snap3.alertCount).toBe(0); // −67 % < −75 %

    const snap4 = await svc.updateTarget('steam:1174180', 2500);
    expect(snap4.alertCount).toBe(1); // 19,79 € ≤ 25 €

    const snap5 = await svc.removeItem('epic:alan-wake-2');
    expect(snap5.items).toHaveLength(1);
  });

  it('remplace les images Steam introuvables par les vraies adresses « hachées » de la boutique', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'steammm-wl-'));
    dirs.push(dir);
    const HASHED = 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/5185750/cba1/header.jpg?t=1';
    const fetchFn = vi.fn(async (url: string) => {
      if (url.includes('IWishlistService')) return { response: { items: [{ appid: 5185750 }, { appid: 730 }] } };
      if (url.includes('IStoreBrowseService')) {
        return { response: { store_items: [{ appid: 5185750, name: 'Trafficity' }, { appid: 730, name: 'Counter-Strike 2' }] } };
      }
      return {};
    });
    const storeAssets = vi.fn(async (ids: readonly string[]) => new Map<string, { header: string }>(ids.filter((id) => id === '5185750').map((id) => [id, { header: HASHED }])));
    const svc = new WishlistService({
      dir,
      getSteamId: async () => '76561198000000000',
      isDemo: async () => false,
      fetch: fetchFn as never,
      steamPrices: async () => new Map(),
      storeAssets,
      now: () => new Date('2026-11-29T12:00:00Z'),
    });

    const snap = await svc.get();
    const byId = new Map(snap.items.map((i) => [i.id, i]));
    expect(byId.get('steam:5185750')?.image).toBe(HASHED);
    // Sans réponse de la boutique, l'ancienne adresse reste (repli).
    expect(byId.get('steam:730')?.image).toContain('/730/header.jpg');
    expect(storeAssets).toHaveBeenCalledTimes(1);
    expect([...storeAssets.mock.calls[0][0]].sort()).toEqual(['5185750', '730']);

    // Même session : on ne redemande pas les jeux déjà essayés.
    await svc.get();
    expect(storeAssets).toHaveBeenCalledTimes(1);

    // Ajout manuel d'un jeu Steam : image résolue aussi.
    storeAssets.mockImplementation(async (ids: readonly string[]) => new Map(ids.map((id) => [id, { header: `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${id}/h/header.jpg` }])));
    const added = await svc.addItem({ title: 'Norland', platform: 'steam', platformId: '1857090' });
    expect(added.items.find((i) => i.id === 'steam:1857090')?.image).toContain('/store_item_assets/steam/apps/1857090/h/header.jpg');

    // Un cache déjà enregistré avec d'anciennes adresses est corrigé au lancement suivant (même dans les 6 h).
    const svc2 = new WishlistService({
      dir,
      getSteamId: async () => '76561198000000000',
      isDemo: async () => false,
      fetch: fetchFn as never,
      steamPrices: async () => new Map(),
      storeAssets: async (ids) => new Map(ids.map((id) => [id, { header: `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${id}/z/header.jpg` }])),
      now: () => new Date('2026-11-29T13:00:00Z'),
    });
    const snap2 = await svc2.get();
    expect(snap2.items.find((i) => i.id === 'steam:730')?.image).toContain('/730/z/header.jpg');
  });

  it('appels concurrents dès la création : aucune erreur, les deux modifications sont sur le disque', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'steammm-wl-'));
    dirs.push(dir);

    const svc = new WishlistService({
      dir,
      getSteamId: async () => null,
      isDemo: async () => false,
      fetch: (async () => ({})) as never,
      steamPrices: async () => new Map(),
      now: () => new Date('2026-11-29T12:00:00Z'),
    });

    // Les deux opérations partent dans le même tick, avant la fin du premier chargement.
    const [snapAdd, snapTarget] = await Promise.all([
      svc.addItem({ title: 'Alan Wake 2', platform: 'epic', platformId: 'alan-wake-2' }),
      svc.updateTarget('epic:alan-wake-2', 1999),
    ]);
    expect(snapAdd.items.map((i) => i.id)).toContain('epic:alan-wake-2');
    expect(snapTarget.items.find((i) => i.id === 'epic:alan-wake-2')?.targetPrice).toBe(1999);

    const { readFile } = await import('node:fs/promises');
    const persisted = JSON.parse(await readFile(path.join(dir, 'wishlist-user.json'), 'utf8')) as {
      manualItems: { id: string }[];
      targets: Record<string, { targetPrice?: number }>;
    };
    expect(persisted.manualItems.map((i) => i.id)).toContain('epic:alan-wake-2');
    expect(persisted.targets['epic:alan-wake-2']?.targetPrice).toBe(1999);
  });

  it('enrichit la liste de souhaits avec toutes les boutiques officielles et signale les bundles actifs', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'steammm-wl-'));
    dirs.push(dir);

    const fetchFn = vi.fn(async (url: string) => {
      if (url.includes('IWishlistService')) return { response: { items: [{ appid: 1145350 }] } };
      if (url.includes('IStoreBrowseService')) return { response: { store_items: [{ appid: 1145350, name: 'Hades II' }] } };
      return {};
    });

    const svc = new WishlistService({
      dir,
      getSteamId: async () => '76561198000000000',
      isDemo: async () => false,
      fetch: fetchFn as never,
      steamPrices: async () => new Map([['1145350', { currency: 'CAD', initial: 3899, final: 3899, discount: 0 }]]),
      store: {
        idsForSteamApps: async () => new Map([['1145350', 'itad-hades-2']]),
        priceDetailsForIds: async () =>
          new Map([
            [
              'itad-hades-2',
              {
                offers: [
                  { shopId: 16, shop: 'Fanatical', price: 2499, regular: 3899, cut: 36, currency: 'CAD', url: 'https://www.fanatical.com/hades-ii' },
                  { shopId: 35, shop: 'GOG', price: 2799, regular: 3899, cut: 28, currency: 'CAD', url: 'https://www.gog.com/hades-ii' },
                  { shopId: 61, shop: 'Steam', price: 3899, regular: 3899, cut: 0, currency: 'CAD', url: 'https://store.steampowered.com/app/1145350' },
                ],
                historyLow: 2499,
                currency: 'CAD',
              },
            ],
          ]),
        bundles: async () => ({
          status: 'ok',
          bundles: [
            {
              id: 'b-roguelite',
              title: 'Humble Roguelites',
              shop: 'Humble Bundle',
              url: 'https://www.humblebundle.com/games/roguelites',
              expiry: '2026-12-30T00:00:00Z',
              gameCount: 5,
              tiers: [{ price: 1500, currency: 'CAD', games: [{ id: 'itad-hades-2', title: 'Hades II' }] }],
            },
          ],
        }),
      },
      now: () => new Date('2026-12-19T12:00:00Z'),
    });

    const snap = await svc.get();
    const item = snap.items.find((i) => i.id === 'steam:1145350');
    expect(item?.itadId).toBe('itad-hades-2');
    // Boutiques des lanceurs seulement : le revendeur (Fanatical) est écarté même s’il est le moins cher
    expect(item?.bestStoreOffer?.shop).toBe('GOG');
    expect(item?.bestStoreOffer?.price).toBe(2799);
    expect(item?.otherOffers?.map((o) => o.shop)).toEqual(['Steam']);
    expect(item?.offerCount).toBe(2);
    expect(item?.historyLow).toEqual({ price: 2499, currency: 'CAD' });
    expect(item?.inBundles).toEqual([{ id: 'b-roguelite', title: 'Humble Roguelites', shop: 'Humble Bundle', url: 'https://www.humblebundle.com/games/roguelites' }]);
  });

  it('n’interroge pas la Boutique sur get() au démarrage quand shouldEnrichStoreOnGet renvoie false, mais enrichit sur refresh()', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'steammm-wl-'));
    dirs.push(dir);

    const priceDetailsForIds = vi.fn(async () => new Map());
    const bundles = vi.fn(async () => ({ status: 'ok' as const, bundles: [] }));
    const fetchFn = vi.fn(async (url: string) => {
      if (url.includes('IWishlistService')) return { response: { items: [{ appid: 1145350 }] } };
      if (url.includes('IStoreBrowseService')) return { response: { store_items: [{ appid: 1145350, name: 'Hades II' }] } };
      return {};
    });

    const svc = new WishlistService({
      dir,
      getSteamId: async () => '76561198000000000',
      isDemo: async () => false,
      fetch: fetchFn as never,
      steamPrices: async () => new Map([['1145350', { currency: 'CAD', initial: 3899, final: 3899, discount: 0 }]]),
      store: {
        idsForSteamApps: vi.fn(async () => new Map([['1145350', 'itad-hades-2']])),
        priceDetailsForIds,
        bundles,
      },
      shouldEnrichStoreOnGet: () => false,
      now: () => new Date('2026-12-19T12:00:00Z'),
    });

    await svc.get();
    expect(priceDetailsForIds).not.toHaveBeenCalled();
    expect(bundles).not.toHaveBeenCalled();

    await svc.refresh();
    expect(priceDetailsForIds).toHaveBeenCalledTimes(1);
    expect(bundles).toHaveBeenCalledTimes(1);
  });

  it('nettoie une offre ou une image non autorisée passée à addItem()', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'steammm-wl-'));
    dirs.push(dir);

    const svc = new WishlistService({
      dir,
      getSteamId: async () => null,
      isDemo: async () => false,
      fetch: (async () => ({})) as never,
      steamPrices: async () => new Map(),
      now: () => new Date('2026-12-19T12:00:00Z'),
    });

    const snap = await svc.addItem({
      title: 'Test Game',
      platform: 'manual',
      image: 'https://evil.example.com/x.png',
      bestStoreOffer: {
        shopId: 35,
        shop: 'GOG',
        price: 999,
        regular: 1999,
        cut: 50,
        currency: 'CAD',
        url: 'https://evil.example.com/phish',
      },
    });
    expect(snap.items).toHaveLength(1);
    expect(snap.items[0].image).toBeUndefined();
    expect(snap.items[0].bestStoreOffer).toBeUndefined();
  });

  it('retire une ancienne offre de revendeur déjà enregistrée et garde la meilleure offre officielle', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'steammm-wl-'));
    const svc = new WishlistService({
      dir,
      getSteamId: async () => null,
      isDemo: async () => false,
      fetch: (async () => ({})) as never,
      steamPrices: async () => new Map(),
      now: () => new Date('2026-12-19T12:00:00Z'),
    });
    const snap = await svc.addItem({
      title: 'Vieux jeu suivi',
      platform: 'manual',
      bestStoreOffer: { shopId: 36, shop: 'Green Man Gaming', price: 999, regular: 1999, cut: 50, currency: 'CAD', url: 'https://www.greenmangaming.com/games/x/' },
      otherOffers: [
        { shopId: 61, shop: 'Steam', price: 1499, regular: 1999, cut: 25, currency: 'CAD', url: 'https://store.steampowered.com/app/1' },
        { shopId: 35, shop: 'GOG', price: 1299, regular: 1999, cut: 35, currency: 'CAD', url: 'https://www.gog.com/en/game/x' },
      ],
    });
    expect(snap.items[0].bestStoreOffer?.shop).toBe('GOG');
    expect(snap.items[0].otherOffers?.map((o) => o.shop)).toEqual(['Steam']);
  });
});

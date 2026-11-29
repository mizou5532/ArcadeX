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
});

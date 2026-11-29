import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Dlc, Game, Price } from '@shared/types';
import { LibraryService } from '../../src/main/library-service';
import { Storage, type Crypto } from '../../src/main/storage';

const plainCrypto: Crypto = {
  encrypt: (s) => Buffer.from(s, 'utf8'),
  decrypt: (b) => b.toString('utf8'),
};

const dirs: string[] = [];
afterEach(async () => {
  for (const d of dirs.splice(0)) await rm(d, { recursive: true, force: true });
});

function makeGame(id: string, title: string, installed = true): Game {
  const platformId = id.split(':')[1] ?? id;
  return {
    id,
    platform: 'steam',
    platformId,
    title,
    installed,
    playtimeMinutes: 120,
    lastPlayed: '2026-11-28T10:00:00Z',
    achievements: null,
    art: {},
    meta: null,
    collections: [],
    favorite: false,
    update: null,
  };
}

describe('LibraryService.discountedDlcs (n° 85)', () => {
  it('croise les jeux possédés avec les DLC en promo, groupe les prix et met en cache la session', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'steammm-dlc-'));
    dirs.push(dir);
    const storage = new Storage(dir, plainCrypto);
    const g1 = makeGame('steam:1091500', 'Cyberpunk 2077');
    const g2 = makeGame('steam:367520', 'Hollow Knight');
    const gHidden = makeGame('steam:999', 'Jeu masqué');
    await storage.writeCache({ games: [g1, g2, gHidden], refreshedAt: '2026-11-28T10:00:00Z' });
    await storage.writeUserData({
      favorites: [],
      hidden: ['steam:999'],
      collections: {},
      demo: false,
      collectionOrder: [],
      collectionStyles: {},
    });

    const steamDlc = vi.fn(async (appId: string): Promise<Dlc[]> => {
      if (appId === '1091500') {
        return [
          { id: '2138330', name: 'Phantom Liberty', price: { currency: 'EUR', initial: 2999, final: 2999, discount: 0 } },
        ];
      }
      if (appId === '367520') {
        return [
          { id: '598190', name: 'Official Soundtrack', price: { currency: 'EUR', initial: 999, final: 499, discount: 50 } },
          { id: '916000', name: 'Gods & Nightmares', price: { currency: 'EUR', initial: 0, final: 0, discount: 0, free: true } },
        ];
      }
      return [];
    });

    const steamPrices = vi.fn(async (ids: string[]) => {
      const m = new Map<string, Price | null>();
      if (ids.includes('2138330')) {
        m.set('2138330', { currency: 'EUR', initial: 2999, final: 1949, discount: 35 });
      }
      if (ids.includes('598190')) {
        m.set('598190', { currency: 'EUR', initial: 999, final: 499, discount: 50 });
      }
      return m;
    });

    const service = new LibraryService({
      storage,
      loadSteam: async () => ({ games: [], errors: [] }),
      loadEpic: async () => ({ games: [], errors: [], session: null }),
      enrich: async (g) => g,
      igdbFactory: () => ({ search: async () => null, timeToBeat: async () => null }) as never,
      steamPath: async () => null,
      isSteamRunning: async () => false,
      steamDlc,
      steamPrices,
      now: () => new Date('2026-11-29T12:00:00Z'),
    });

    const deals = await service.discountedDlcs();
    expect(deals.map((d) => ({ id: d.id, discount: d.price.discount, gameId: d.gameId }))).toEqual([
      { id: '598190', discount: 50, gameId: 'steam:367520' },
      { id: '2138330', discount: 35, gameId: 'steam:1091500' },
    ]);
    expect(steamDlc).toHaveBeenCalledTimes(2); // jeu masqué ignoré
    expect(steamPrices).toHaveBeenCalledTimes(1); // un seul appel groupé

    // 2e appel dans la même session : servi depuis le cache mémoire, aucun nouvel appel réseau
    const cachedDeals = await service.discountedDlcs();
    expect(cachedDeals).toEqual(deals);
    expect(steamDlc).toHaveBeenCalledTimes(2);
    expect(steamPrices).toHaveBeenCalledTimes(1);
  });
});

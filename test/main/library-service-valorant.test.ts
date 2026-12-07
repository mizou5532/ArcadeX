import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORE_PLATFORMS } from '@shared/platforms';
import type { IgdbClient } from '../../src/main/igdb/client';
import { LibraryService, type LibraryDeps } from '../../src/main/library-service';
import { Storage } from '../../src/main/storage';
import { storeGame } from '../../src/main/stores/game';

const crypto = { encrypt: (s: string) => Buffer.from(s, 'utf8'), decrypt: (b: Buffer) => b.toString('utf8') };
const valorant = storeGame('riot', 'valorant', 'VALORANT', { installPath: 'C:\\Riot Games\\VALORANT\\live' });
let dir: string;
let services: LibraryService[] = [];
beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'arcadex-valo-'));
});
afterEach(async () => {
  for (const s of services) {
    s.stopWatching();
    await s.idle();
  }
  services = [];
  await rm(dir, { recursive: true, force: true });
});

let n = 0;
async function playtime(chrono: number, valorantMinutes: number | null) {
  const storage = new Storage(path.join(dir, String(++n)), crypto);
  if (chrono) await storage.writeHistory({ lastSeen: {}, epicLastPlayed: {}, days: {}, perGame: { 'riot:valorant': { '2026-12-06': chrono } } });
  const service = new LibraryService({
    storage,
    loadSteam: vi.fn<LibraryDeps['loadSteam']>(async () => ({ games: [], errors: [] })),
    loadEpic: vi.fn<LibraryDeps['loadEpic']>(async () => ({ games: [], errors: [], session: null })),
    enrich: vi.fn<LibraryDeps['enrich']>(async (g) => g),
    igdbFactory: vi.fn<LibraryDeps['igdbFactory']>(() => ({ findGame: async () => null }) as unknown as IgdbClient),
    steamPath: async () => null,
    isSteamRunning: async () => false,
    steamAchievements: async () => null,
    steamPrices: async () => new Map(),
    steamDlc: async () => [],
    now: () => new Date('2026-12-07T12:00:00.000Z'),
    loadStores: async () => ({ games: [valorant], errors: [], status: STORE_PLATFORMS.map((platform) => ({ platform, enabled: true, detected: true, games: platform === 'riot' ? 1 : 0 })) }),
    valorantMinutes: () => valorantMinutes,
  });
  services.push(service);
  const s = await service.refresh();
  return s.games.find((g) => g.id === 'riot:valorant')!.playtimeMinutes;
}

describe('bibliothèque : heures de Valorant', () => {
  it('le plus grand du chronomètre et du temps en partie connu', async () => {
    expect(await playtime(300, 420)).toBe(420);
    expect(await playtime(500, 420)).toBe(500);
    expect(await playtime(0, 420)).toBe(420);
    expect(await playtime(300, null)).toBe(300);
  });
});

import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORE_PLATFORMS } from '@shared/platforms';
import type { Game } from '@shared/types';
import type { IgdbClient } from '../../src/main/igdb/client';
import { LibraryService, type LibraryDeps } from '../../src/main/library-service';
import { Storage } from '../../src/main/storage';
import { storeGame } from '../../src/main/stores/game';
import type { StoreLoadResult } from '../../src/main/stores/index';
import type { XboxTitle } from '../../src/main/xbox/api';
import { withXboxAccount } from '../../src/main/xbox/library';

const NOW = new Date('2026-12-07T12:00:00.000Z');
const crypto = { encrypt: (s: string) => Buffer.from(s, 'utf8'), decrypt: (b: Buffer) => b.toString('utf8') };
const FORZA = 'xbox:Microsoft.624F8B84B80';
const forza = storeGame('xbox', 'Microsoft.624F8B84B80', 'Forza Horizon 5', { installPath: 'D:\\XboxGames\\FH5' });
const t = (o: Partial<XboxTitle>): XboxTitle => ({ titleId: '1', name: 'Jeu', pfn: null, productId: null, devices: [], lastPlayed: null, achievements: null, gamerscore: null, ...o });
const titles = [
  t({ titleId: '2030093255', name: 'Forza Horizon 5', pfn: 'Microsoft.624F8B84B80_8wekyb3d8bbwe', devices: ['PC'], lastPlayed: '2026-12-01T20:00:00.000Z' }),
  t({ titleId: '42', name: 'Halo', devices: ['XboxSeries'] }),
];
const scan = (games: Game[]): StoreLoadResult => ({
  games,
  errors: [],
  status: STORE_PLATFORMS.map((platform) => ({ platform, enabled: true, detected: true, games: games.filter((g) => g.platform === platform).length })),
});

let dir: string;
let services: LibraryService[] = [];
beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'arcadex-xbox-'));
});
afterEach(async () => {
  for (const s of services) {
    s.stopWatching();
    await s.idle();
  }
  services = [];
  await rm(dir, { recursive: true, force: true });
});

function setup(over: Partial<LibraryDeps>) {
  const storage = new Storage(dir, crypto);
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
    now: () => NOW,
    ...over,
  });
  services.push(service);
  return { storage, service };
}

describe('bibliothèque : compte Xbox', () => {
  it('se déconnecter retire les jeux du compte et les heures Xbox', async () => {
    let account: { titles: XboxTitle[]; minutes: Map<string, number> } | null = { titles, minutes: new Map([['2030093255', 600], ['42', 90]]) };
    const { service } = setup({ loadStores: async () => withXboxAccount(scan([forza]), account) });
    let s = await service.refresh();
    expect(s.games.map((g) => g.id).sort()).toEqual([FORZA, 'xbox:t42']);
    expect(s.games.find((g) => g.id === FORZA)).toMatchObject({ playtimeMinutes: 600, xbox: { titleId: '2030093255' } });
    account = null;
    s = await service.refresh();
    expect(s.games.map((g) => g.id)).toEqual([FORZA]);
    const f = s.games.find((g) => g.id === FORZA)!;
    expect(f.playtimeMinutes).toBeNull();
    expect(f.xbox).toBeUndefined();
  });

  it('heures Xbox prioritaires, dernière partie = la plus récente avec le chronomètre', async () => {
    const { storage, service } = setup({ loadStores: async () => withXboxAccount(scan([forza]), { titles, minutes: new Map([['2030093255', 600]]) }) });
    await storage.writeHistory({
      lastSeen: {}, epicLastPlayed: {}, days: {},
      perGame: { [FORZA]: { '2026-12-06': 30 } },
      sessions: { [FORZA]: [{ start: '2026-12-06T21:30:00.000Z', minutes: 30, live: true }] },
    });
    const s = await service.refresh();
    expect(s.games.find((g) => g.id === FORZA)).toMatchObject({ playtimeMinutes: 600, lastPlayed: '2026-12-06T22:00:00.000Z' });
  });
});

describe('compte Xbox sur un Mac', () => {
  it('ajoute les jeux du compte même si aucun jeu PC Xbox n’est trouvé sur l’ordinateur', () => {
    // Sur Mac, le connecteur local Xbox ne trouve rien (detected: false) : le compte doit quand même compter.
    const macScan: StoreLoadResult = { ...scan([]), status: scan([]).status.map((s) => (s.platform === 'xbox' ? { ...s, detected: false } : s)) };
    const res = withXboxAccount(macScan, { titles, minutes: new Map([['2030093255', 600]]) });
    const xbox = res.games.filter((g) => g.platform === 'xbox');
    expect(xbox.map((g) => g.title).sort()).toEqual(['Forza Horizon 5', 'Halo']);
    expect(xbox.every((g) => !g.installed)).toBe(true);
    expect(res.status.find((s) => s.platform === 'xbox')?.games).toBe(2);
  });
});

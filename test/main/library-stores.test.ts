import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEMO_GAMES } from '@shared/demo';
import { STORE_PLATFORMS, storeStatusFromGames } from '@shared/platforms';
import type { Game, LibrarySnapshot, StorePlatform, StoreStatus } from '@shared/types';
import type { IgdbClient } from '../../src/main/igdb/client';
import { LibraryService, type LibraryDeps } from '../../src/main/library-service';
import { Storage } from '../../src/main/storage';
import { storeGame } from '../../src/main/stores/game';
import type { StoreLoadResult } from '../../src/main/stores/index';

const NOW = new Date('2026-11-28T12:00:00.000Z');
const crypto = { encrypt: (s: string) => Buffer.from(s, 'utf8'), decrypt: (b: Buffer) => b.toString('utf8') };

const VALORANT_DIR = 'C:\\Riot Games\\VALORANT\\live';
const RIOT_CLIENT = 'C:\\Riot Games\\Riot Client\\RiotClientServices.exe';
const valorant = (over: Partial<Game> = {}) =>
  storeGame('riot', 'valorant', 'VALORANT', {
    installPath: VALORANT_DIR,
    launch: { play: { exe: RIOT_CLIENT, args: ['--launch-product=valorant', '--launch-patchline=live'] }, processNames: ['VALORANT-Win64-Shipping'] },
    ...over,
  });
const FORZA = 'xbox:Microsoft.624F8B84B80';
const forza = (over: Partial<Game> = {}) =>
  storeGame('xbox', 'Microsoft.624F8B84B80', 'Forza Horizon 5', {
    installPath: 'D:\\XboxGames\\Forza Horizon 5\\Content',
    launch: { play: { exe: 'C:\\Windows\\explorer.exe', args: ['shell:AppsFolder\\Microsoft.624F8B84B80_8wekyb3d8bbwe!ForzaHorizon5'] } },
    ...over,
  });
const hades = storeGame('manual', '0123456789ab', 'Hades', {
  installPath: 'C:\\Games\\Hades',
  launch: { play: { exe: 'C:\\Games\\Hades\\Hades.exe', cwd: 'C:\\Games\\Hades' } },
});

/** Résultat du chargement groupé : chaque plateforme activée, sauf indication contraire. */
function scan(games: Game[], over: Partial<Record<StorePlatform, Partial<StoreStatus>>> = {}): StoreLoadResult {
  return {
    games,
    errors: Object.entries(over).flatMap(([p, s]) => (s?.error ? [{ source: p as StorePlatform, code: 'unknown' as const, message: s.error }] : [])),
    status: STORE_PLATFORMS.map((platform) => {
      const n = games.filter((g) => g.platform === platform).length;
      return { platform, enabled: true, detected: n > 0, games: n, ...over[platform] };
    }),
  };
}

let dir: string;
let services: LibraryService[] = [];

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'arcadex-stores-'));
});
afterEach(async () => {
  for (const s of services) {
    s.stopWatching();
    await s.idle();
  }
  services = [];
  await rm(dir, { recursive: true, force: true });
});

function setup(over: Partial<LibraryDeps> = {}) {
  const storage = new Storage(dir, crypto);
  const deps = {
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
    steamStoreSearch: async () => [],
    now: () => NOW,
    ...over,
  } satisfies LibraryDeps;
  const service = new LibraryService(deps);
  services.push(service);
  return { storage, deps, service };
}

const ids = (s: LibrarySnapshot) => s.games.map((g) => g.id).sort();
const find = (s: LibrarySnapshot, id: string) => s.games.find((g) => g.id === id);

describe('bibliothèque : jeux des connecteurs', () => {
  it('ajoute les jeux Riot et Xbox et garde l’état de chaque plateforme', async () => {
    const { storage, service } = setup({ loadStores: async () => scan([valorant(), forza()]) });
    expect(service.storeStatus()).toEqual([]);
    const s = await service.refresh();
    expect(ids(s)).toEqual(['riot:valorant', FORZA]);
    expect(find(s, 'riot:valorant')).toMatchObject({ platform: 'riot', installed: true, installPath: VALORANT_DIR, playtimeMinutes: null });
    expect(service.storeStatus().map((x) => x.platform)).toEqual([...STORE_PLATFORMS]);
    expect(service.storeStatus().find((x) => x.platform === 'xbox')).toEqual({ platform: 'xbox', enabled: true, detected: true, games: 1 });
    expect((await storage.readCache())!.games.map((g) => g.id).sort()).toEqual(['riot:valorant', FORZA]);
  });

  it('garde un jeu Riot disparu comme « non installé », avec son temps de jeu', async () => {
    let res = scan([valorant(), forza()]);
    const { storage, service } = setup({ loadStores: async () => res });
    await storage.writeHistory({ lastSeen: {}, epicLastPlayed: {}, days: {}, perGame: { 'riot:valorant': { '2026-11-27': 90 } } });
    await service.refresh();
    res = scan([forza()]);
    const s = await service.refresh();
    const v = find(s, 'riot:valorant')!;
    expect(v).toMatchObject({ installed: false, playtimeMinutes: 90 });
    expect(v.installPath).toBeUndefined();
    expect(find(s, FORZA)).toMatchObject({ installed: true });
  });

  it('retire un jeu ajouté à la main quand il quitte la liste', async () => {
    let res = scan([hades, valorant()]);
    const { service } = setup({ loadStores: async () => res });
    expect(ids(await service.refresh())).toEqual(['manual:0123456789ab', 'riot:valorant']);
    res = scan([valorant()]);
    expect(ids(await service.refresh())).toEqual(['riot:valorant']);
  });

  it('garde les jeux d’un connecteur illisible et signale l’erreur', async () => {
    let res = scan([valorant(), forza()]);
    const { service } = setup({ loadStores: async () => res });
    await service.refresh();
    res = scan([forza()], { riot: { detected: true, error: 'Impossible de lire les jeux Riot Games.' } });
    const s = await service.refresh();
    expect(find(s, 'riot:valorant')).toMatchObject({ installed: true, installPath: VALORANT_DIR });
    expect(s.errors).toEqual([{ source: 'riot', code: 'unknown', message: 'Impossible de lire les jeux Riot Games.' }]);
    expect(service.storeStatus().find((x) => x.platform === 'riot')).toMatchObject({ error: 'Impossible de lire les jeux Riot Games.' });
  });

  it('garde les jeux connus et actualise Steam quand le chargement des connecteurs échoue', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    let fail = false;
    const steamOne: Game = { ...storeGame('manual', 'x', 'Jeu 1'), id: 'steam:1', platform: 'steam', platformId: '1', installed: false };
    const { service } = setup({
      loadSteam: async () => ({ games: fail ? [steamOne] : [], errors: [] }),
      loadStores: async () => (fail ? Promise.reject(new Error('registre')) : scan([valorant()])),
    });
    await service.refresh();
    fail = true;
    const s = await service.refresh();
    expect(ids(s)).toEqual(['riot:valorant', 'steam:1']);
    expect(find(s, 'riot:valorant')).toMatchObject({ installed: true });
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('garde les jeux des connecteurs du cache quand il n’y a pas de chargement des connecteurs', async () => {
    const { storage, service } = setup();
    await storage.writeCache({ games: [valorant(), hades], refreshedAt: null });
    const s = await service.refresh();
    expect(ids(s)).toEqual(['manual:0123456789ab', 'riot:valorant']);
    expect(find(s, 'riot:valorant')).toMatchObject({ installed: true });
  });

  it('cache les jeux d’un connecteur désactivé sans perdre les données perso', async () => {
    let res = scan([valorant(), forza()]);
    const { service } = setup({ loadStores: async () => res });
    await service.refresh();
    await service.setFavorite(FORZA, true);
    res = scan([valorant()], { xbox: { enabled: false } });
    expect(ids(await service.refresh())).toEqual(['riot:valorant']);
    res = scan([valorant(), forza()]);
    expect(find(await service.refresh(), FORZA)).toMatchObject({ favorite: true });
  });
});

describe('bibliothèque : réglages des connecteurs', () => {
  it('après un changement de réglage, attend l’actualisation en cours puis relit les connecteurs', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    let xboxOn = true;
    const loadStores = vi.fn(async () => {
      const on = xboxOn;
      await gate;
      return scan([forza()], on ? {} : { xbox: { enabled: false } });
    });
    const { service } = setup({ loadStores });
    const first = service.refresh();
    await vi.waitFor(() => expect(loadStores).toHaveBeenCalledTimes(1));
    xboxOn = false;
    let second: Promise<LibrarySnapshot>;
    try {
      second = service.refreshAfterSettingsChange();
    } finally {
      release(); // jamais d'actualisation bloquée, même si l'appel échoue
    }
    expect(ids(await first)).toEqual([FORZA]);
    expect(ids(await second)).toEqual([]);
    expect(loadStores).toHaveBeenCalledTimes(2);
    expect(service.storeStatus().find((x) => x.platform === 'xbox')).toMatchObject({ enabled: false });
  });

  it('en mode démo, donne l’état des connecteurs d’après les jeux de démonstration', async () => {
    const loadStores = vi.fn(async () => scan([valorant()]));
    const { service } = setup({ forceDemo: true, loadStores });
    await service.refresh();
    expect(service.storeStatus()).toEqual(storeStatusFromGames(DEMO_GAMES));
    expect(loadStores).not.toHaveBeenCalled();
  });
});

describe('bibliothèque : temps de jeu hors Steam', () => {
  it('chronomètre VALORANT lancé (chemin écrit autrement) et en fait son temps de jeu', async () => {
    let procs: { name: string; path?: string }[] = [
      { name: 'explorer', path: 'C:\\Windows\\explorer.exe' },
      { name: 'ShooterGame', path: 'c:/riot games/VALORANT/live/ShooterGame/Binaries/Win64/VALORANT-Win64-Shipping.exe' },
    ];
    let clock = new Date('2026-11-28T14:00:00.000Z');
    const { storage, service } = setup({ runningSteamAppId: async () => null, runningProcesses: async () => procs, now: () => clock });
    await storage.writeCache({ games: [valorant({ launch: { play: { exe: RIOT_CLIENT } } }), forza()], refreshedAt: null });
    await service.pollRunningGame();
    expect((await service.snapshot()).activeSession?.gameId).toBe('riot:valorant');
    clock = new Date('2026-11-28T14:45:00.000Z');
    procs = [{ name: 'explorer', path: 'C:\\Windows\\explorer.exe' }];
    await service.pollRunningGame();
    const s = await service.snapshot();
    expect(s.activeSession).toBeUndefined();
    expect(find(s, 'riot:valorant')).toMatchObject({ playtimeMinutes: 45, lastPlayed: '2026-11-28T14:45:00.000Z' });
    expect(find(s, FORZA)!.playtimeMinutes).toBeNull();
  });

  it('reconnaît aussi un jeu par le seul nom de son programme', async () => {
    const { storage, service } = setup({ runningSteamAppId: async () => null, runningProcesses: async () => [{ name: 'VALORANT-Win64-Shipping' }] });
    await storage.writeCache({ games: [valorant({ installPath: undefined })], refreshedAt: null });
    await service.pollRunningGame();
    expect((await service.snapshot()).activeSession?.gameId).toBe('riot:valorant');
  });

  it('ne chronomètre pas un jeu non installé', async () => {
    const { storage, service } = setup({ runningSteamAppId: async () => null, runningProcesses: async () => [{ name: 'VALORANT-Win64-Shipping' }] });
    await storage.writeCache({ games: [valorant({ installed: false })], refreshedAt: null });
    await service.pollRunningGame();
    expect((await service.snapshot()).activeSession).toBeUndefined();
  });

  it('donne une date de dernière session à un jeu Xbox lancé', async () => {
    const { storage, service } = setup();
    await storage.writeCache({ games: [forza()], refreshedAt: null });
    await service.markLaunched(FORZA);
    expect(find(await service.snapshot(), FORZA)!.lastPlayed).toBe(NOW.toISOString());
    expect((await storage.readCache())!.games[0].lastPlayed).toBe(NOW.toISOString());
  });
});

describe('bibliothèque : jaquettes hors Steam', () => {
  it('Forza Horizon 5 (Xbox) reprend la jaquette de son jumeau Steam', async () => {
    const steamForza: Game = { ...storeGame('manual', 'x', 'Forza Horizon 5'), id: 'steam:1551360', platform: 'steam', platformId: '1551360', installed: false, art: { cover: 'fh5-cover.jpg', hero: 'fh5-hero.jpg' } };
    const { service } = setup({ loadSteam: async () => ({ games: [steamForza], errors: [] }), loadStores: async () => scan([forza()]) });
    const s = await service.refresh();
    expect(find(s, FORZA)!.art).toEqual({ cover: 'fh5-cover.jpg', hero: 'fh5-hero.jpg' });
  });

  it('cherche une fois dans la boutique Steam la jaquette d’un jeu Battle.net ou ajouté à la main', async () => {
    const steamStoreSearch = vi.fn(async (term: string) => (term === 'Overwatch 2' ? [{ id: 2357570, name: 'Overwatch® 2' }] : []));
    const { storage, service } = setup({ steamStoreSearch });
    const overwatch = storeGame('battlenet', 'prometheus', 'Overwatch 2', { installPath: 'C:\\Program Files (x86)\\Overwatch' });
    await storage.writeCache({ games: [overwatch, hades], refreshedAt: null });
    await service.snapshot();
    await service.fillMissingArt();
    await service.fillMissingArt();
    expect(steamStoreSearch.mock.calls.map((c) => c[0])).toEqual(['Overwatch 2', 'Hades']);
    const ow = find(await service.snapshot(), 'battlenet:prometheus')!;
    expect(ow.art.cover).toContain('/2357570/');
  });
});

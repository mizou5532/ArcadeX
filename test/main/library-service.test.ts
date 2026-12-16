import { access, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Achievement, Game, LibrarySnapshot, NewsItem } from '@shared/types';
import { DEMO_GAMES } from '@shared/demo';
import { HttpError } from '../../src/main/http';
import type { EpicSession } from '../../src/main/epic/auth';
import type { IgdbClient } from '../../src/main/igdb/client';
import { cleanHistory, cleanUserData, Storage, type UserData } from '../../src/main/storage';
import type { CefDownloadsSnapshot } from '../../src/main/steam/cef-bridge';
import { LibraryService, type LibraryDeps } from '../../src/main/library-service';

const NOW = new Date('2026-11-28T12:00:00.000Z');
const crypto = { encrypt: (s: string) => Buffer.from(s, 'utf8'), decrypt: (b: Buffer) => b.toString('utf8') };
const STEAM = { apiKey: 'KEY', steamId: '76561198000000001', personaName: 'Benj' };
const session = (n: number): EpicSession => ({
  accessToken: `ACC${n}`, refreshToken: `REF${n}`, expiresAt: '2030-01-01T00:00:00.000Z',
  refreshExpiresAt: '2030-02-01T00:00:00.000Z', accountId: 'acct', displayName: 'Joueur',
});
const meta = (fetchedAt = NOW.toISOString()) => ({ genres: ['RPG'], tags: [], screenshots: [], fetchedAt });

function game(id: string, p: Partial<Game> = {}): Game {
  const [platform, platformId] = id.split(':') as [Game['platform'], string];
  return {
    id, platform, platformId, title: `Jeu ${platformId}`, installed: false, playtimeMinutes: null, lastPlayed: null,
    achievements: null, art: {}, meta: null, collections: [], favorite: false, update: null, ...p,
  };
}

let dir: string;
let services: LibraryService[] = [];

beforeEach(async () => { dir = await mkdtemp(path.join(os.tmpdir(), 'steammm-')); });
afterEach(async () => {
  for (const s of services) { s.stopWatching(); await s.idle(); }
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
    steamAchievements: async () => null, // never reach the real Steam API from tests
    steamPrices: async () => new Map(),
    steamDlc: async () => [],
    // Ni la boutique Steam (jaquettes des jeux hors Steam) ni ses actualités : idle() attend ces requêtes.
    steamStoreSearch: async () => [],
    steamNews: async () => [],
    now: () => NOW,
    ...over,
  } satisfies LibraryDeps;
  const service = new LibraryService(deps);
  services.push(service);
  return { storage, deps, service };
}

const ids = (s: LibrarySnapshot) => s.games.map((g) => g.id).sort();

describe('LibraryService — cache', () => {
  it('(a) serves the cache from snapshot() without calling providers', async () => {
    const { storage, deps, service } = setup();
    await storage.writeCache({ games: [game('steam:1'), game('epic:A')], refreshedAt: '2026-11-27T10:00:00.000Z' });
    const s = await service.snapshot();
    expect(ids(s)).toEqual(['epic:A', 'steam:1']);
    expect(s.refreshedAt).toBe('2026-11-27T10:00:00.000Z');
    expect(s.demo).toBe(false);
    expect(s.refreshing).toBe(false);
    expect(deps.loadSteam).not.toHaveBeenCalled();
    expect(deps.loadEpic).not.toHaveBeenCalled();
  });

  it('returns an empty library when there is no cache', async () => {
    const { service } = setup();
    expect(await service.snapshot()).toEqual({ games: [], refreshedAt: null, refreshing: false, errors: [], steamRunning: false, demo: false, enrichment: null, collections: [] });
  });

  it('(e) clearCache() removes the cache but keeps user-data.json', async () => {
    const { storage, service } = setup();
    const ud: UserData = { favorites: ['steam:1'], hidden: [], collections: { 'steam:1': ['À finir'] }, demo: false, collectionOrder: [], collectionStyles: {} };
    await storage.writeUserData(ud);
    await storage.writeCache({ games: [game('steam:1')], refreshedAt: NOW.toISOString() });
    await service.clearCache();
    await service.idle();
    expect(await storage.readCache()).toEqual({ games: [], refreshedAt: NOW.toISOString() }); // rewritten by the refresh that follows
    expect(await storage.readUserData()).toEqual(ud);
    await storage.clearCache();
    expect(await storage.readCache()).toBeNull();
    await expect(access(path.join(dir, 'user-data.json'))).resolves.toBeUndefined();
  });
});

describe('LibraryService — refresh', () => {
  it('(b) offline: keeps cached Steam games and reports a network error', async () => {
    const loadSteam = vi.fn<LibraryDeps['loadSteam']>(async () => { throw new HttpError(0, 'Network error (timeout)'); });
    const { storage, service } = setup({ loadSteam });
    await storage.writeSecrets({ steam: STEAM });
    const cached = [game('steam:1', { playtimeMinutes: 120 }), game('steam:2', { installed: true })];
    await storage.writeCache({ games: cached, refreshedAt: '2026-11-27T10:00:00.000Z' });
    const s = await service.refresh();
    expect(loadSteam).toHaveBeenCalledWith({ apiKey: 'KEY', steamId: STEAM.steamId }, null);
    const noAdded = (gs: Game[]) => gs.map(({ addedAt: _a, ...g }) => g);
    expect(noAdded(s.games)).toEqual(cached);
    expect(s.games[0].addedAt).toMatch(/^2026-/); // n° 51 : date de première détection
    expect(s.errors).toEqual([expect.objectContaining({ source: 'steam', code: 'network' })]);
    expect(noAdded((await storage.readCache())!.games)).toEqual(cached);
  });

  it('keeps cached owned games when only the Steam API failed', async () => {
    const loadSteam = vi.fn<LibraryDeps['loadSteam']>(async () => ({
      games: [game('steam:1', { installed: true, update: { status: 'up-to-date' } })],
      errors: [{ source: 'steam', code: 'network', message: 'x' }],
    }));
    const { storage, service } = setup({ loadSteam, steamPath: async () => '/steam' });
    await storage.writeSecrets({ steam: STEAM });
    await storage.writeCache({
      games: [game('steam:1', { playtimeMinutes: 120, lastPlayed: '2026-11-01T00:00:00.000Z', meta: meta() }), game('steam:2', { installed: true, playtimeMinutes: 30, update: { status: 'available' }, installPath: 'X', sizeOnDisk: 9 })],
      refreshedAt: null,
    });
    const s = await service.refresh();
    const one = s.games.find((g) => g.id === 'steam:1')!;
    expect(one).toMatchObject({ installed: true, playtimeMinutes: 120, lastPlayed: '2026-11-01T00:00:00.000Z', meta: meta() });
    const two = s.games.find((g) => g.id === 'steam:2')!;
    expect(two).toMatchObject({ installed: false, playtimeMinutes: 30, update: null });
    expect(two.installPath).toBeUndefined();
  });

  it('drops games no longer owned after a successful load but keeps their metadata otherwise', async () => {
    const loadSteam = vi.fn<LibraryDeps['loadSteam']>(async () => ({ games: [game('steam:1', { playtimeMinutes: 200 })], errors: [] }));
    const { storage, deps, service } = setup({ loadSteam });
    await storage.writeSecrets({ steam: STEAM });
    await storage.writeCache({ games: [game('steam:1', { meta: meta(), achievements: { unlocked: 1, total: 2, recent: [] } }), game('steam:2')], refreshedAt: null });
    const s = await service.refresh();
    expect(ids(s)).toEqual(['steam:1']);
    expect(s.games[0]).toMatchObject({ playtimeMinutes: 200, meta: meta(), achievements: { unlocked: 1, total: 2 } });
    expect(s.refreshedAt).toBe(NOW.toISOString());
    await service.idle();
    expect(deps.enrich).not.toHaveBeenCalled(); // metadata fresh
  });

  it('(c) expired Epic login: falls back to installed Epic games, keeps Steam, clears the Epic secret', async () => {
    const steamGames = [game('steam:1', { playtimeMinutes: 60 })];
    const loadSteam = vi.fn<LibraryDeps['loadSteam']>(async () => ({ games: steamGames, errors: [] }));
    const loadEpic = vi.fn<LibraryDeps['loadEpic']>(async () => ({
      games: [game('epic:A', { installed: true })],
      errors: [{ source: 'epic', code: 'auth', message: 'Reconnecte-toi à Epic pour voir toute ta bibliothèque.' }],
      session: null,
    }));
    const { storage, service } = setup({ loadSteam, loadEpic });
    await storage.writeSecrets({ steam: STEAM, epic: session(1) });
    await storage.writeCache({ games: [game('steam:1'), game('epic:A'), game('epic:B')], refreshedAt: null });
    const s = await service.refresh();
    expect(loadEpic).toHaveBeenCalledWith(session(1));
    expect(s.games.find((g) => g.id === 'steam:1')).toMatchObject({ playtimeMinutes: 60 });
    expect(s.games.find((g) => g.id === 'epic:A')).toMatchObject({ installed: true });
    expect(s.errors).toEqual([expect.objectContaining({ source: 'epic', code: 'auth' })]);
    expect(await storage.readSecrets()).toEqual({ steam: STEAM, epicExpired: true });

    // Still reported (and owned games still kept) on the next refresh, until the user logs in again.
    const again = await service.refresh();
    expect(loadEpic).toHaveBeenLastCalledWith(null);
    expect(again.errors).toEqual([expect.objectContaining({ source: 'epic', code: 'auth' })]);
    expect(ids(again)).toEqual(['epic:A', 'epic:B', 'steam:1']);
    expect(again.games.find((g) => g.id === 'epic:B')).toMatchObject({ installed: false });
  });

  it('persists a refreshed Epic session', async () => {
    const loadEpic = vi.fn<LibraryDeps['loadEpic']>(async () => ({ games: [], errors: [], session: session(2) }));
    const { storage, service } = setup({ loadEpic });
    await storage.writeSecrets({ epic: session(1) });
    await service.refresh();
    expect((await storage.readSecrets()).epic).toEqual(session(2));
  });

  it('keeps a metadata patch made by background enrichment while the Epic session is being stored', async () => {
    let releaseEnrich!: () => void;
    const enrich = vi.fn<LibraryDeps['enrich']>((g) => new Promise((r) => { releaseEnrich = () => r({ ...g, meta: meta() }); }));
    const loadSteam = vi.fn<LibraryDeps['loadSteam']>(async () => ({ games: [game('steam:1')], errors: [] }));
    let n = 1;
    const loadEpic = vi.fn<LibraryDeps['loadEpic']>(async () => ({ games: [], errors: [], session: session(++n) }));
    const { storage, service } = setup({ enrich, loadSteam, loadEpic });
    await storage.writeSecrets({ epic: session(1) });

    await service.refresh(); // stores session(2), then enrichment of steam:1 starts and waits
    await vi.waitFor(() => expect(enrich).toHaveBeenCalledTimes(1));

    let releaseWrite!: () => void;
    let writeGated = false;
    const write = storage.writeSecrets.bind(storage);
    vi.spyOn(storage, 'writeSecrets').mockImplementation(async (s) => {
      writeGated = true;
      await new Promise<void>((r) => { releaseWrite = r; });
      return write(s);
    });
    const second = service.refresh(); // will store session(3)
    await vi.waitFor(() => expect(writeGated).toBe(true));
    releaseEnrich(); // enrichment patches steam:1 while the session write is pending
    await vi.waitFor(async () => expect((await service.snapshot()).games[0].meta).not.toBeNull());
    releaseWrite();
    await second;
    await service.idle();

    expect((await service.snapshot()).games[0].meta).toEqual(meta());
    expect((await storage.readSecrets()).epic).toEqual(session(3));
  });

  it('ignores the Epic "auth" error when Epic was never connected', async () => {
    const loadEpic = vi.fn<LibraryDeps['loadEpic']>(async () => ({
      games: [game('epic:A', { installed: true })],
      errors: [{ source: 'epic', code: 'auth', message: 'x' }],
      session: null,
    }));
    const { storage, service } = setup({ loadEpic });
    await storage.writeCache({ games: [game('epic:Old')], refreshedAt: null });
    const s = await service.refresh();
    expect(loadEpic).toHaveBeenCalledWith(null);
    expect(s.errors).toEqual([]);
    expect(ids(s)).toEqual(['epic:A']);
  });

  it('(d) applies favorites and collections from user-data.json', async () => {
    const loadSteam = vi.fn<LibraryDeps['loadSteam']>(async () => ({ games: [game('steam:1'), game('steam:2')], errors: [] }));
    const loadEpic = vi.fn<LibraryDeps['loadEpic']>(async () => ({ games: [game('epic:A')], errors: [], session: null }));
    const { storage, service } = setup({ loadSteam, loadEpic });
    await storage.writeUserData({ favorites: ['steam:1'], hidden: [], collections: { 'epic:A': ['À finir'] }, demo: false, collectionOrder: [], collectionStyles: {} });
    const s = await service.refresh();
    const byId = new Map(s.games.map((g) => [g.id, g]));
    expect(byId.get('steam:1')).toMatchObject({ favorite: true, collections: [] });
    expect(byId.get('steam:2')).toMatchObject({ favorite: false, collections: [] });
    expect(byId.get('epic:A')).toMatchObject({ favorite: false, collections: ['À finir'] });
  });

  it('setFavorite / setCollections persist to user-data.json and emit changed', async () => {
    const { storage, service } = setup();
    await storage.writeCache({ games: [game('steam:1')], refreshedAt: null });
    const seen: LibrarySnapshot[] = [];
    service.on('changed', (s: LibrarySnapshot) => seen.push(s));
    await service.setFavorite('steam:1', true);
    await service.setHidden('steam:1', true);
    await service.setCollections('steam:1', ['À finir', 'Coop']);
    expect(await storage.readUserData()).toEqual({ favorites: ['steam:1'], hidden: ['steam:1'], collections: { 'steam:1': ['À finir', 'Coop'] }, demo: false, collectionOrder: [], collectionStyles: {} });
    expect(seen.at(-1)!.games[0]).toMatchObject({ favorite: true, hidden: true, collections: ['À finir', 'Coop'] });
    await service.setFavorite('steam:1', false);
    await service.setHidden('steam:1', false);
    await service.setCollections('steam:1', []);
    expect(await storage.readUserData()).toEqual({ favorites: [], hidden: [], collections: {}, demo: false, collectionOrder: [], collectionStyles: {} });
  });

  it('shares one in-flight refresh and flags refreshing', async () => {
    let release!: () => void;
    const loadSteam = vi.fn<LibraryDeps['loadSteam']>(() => new Promise((r) => { release = () => r({ games: [], errors: [] }); }));
    const { service } = setup({ loadSteam });
    const seen: boolean[] = [];
    service.on('changed', (s: LibrarySnapshot) => seen.push(s.refreshing));
    const p1 = service.refresh();
    const p2 = service.refresh();
    await vi.waitFor(() => expect(loadSteam).toHaveBeenCalled());
    expect((await service.snapshot()).refreshing).toBe(true);
    release();
    await Promise.all([p1, p2]);
    expect(loadSteam).toHaveBeenCalledTimes(1);
    expect(seen[0]).toBe(true);
    expect(seen.at(-1)).toBe(false);
  });

  it('enriches in the background, emitting changed every 10 games', async () => {
    const games = Array.from({ length: 12 }, (_, i) => game(`steam:${i + 1}`));
    const loadSteam = vi.fn<LibraryDeps['loadSteam']>(async () => ({ games, errors: [] }));
    const client = { findGame: async () => null } as unknown as IgdbClient;
    const igdbFactory = vi.fn<LibraryDeps['igdbFactory']>(() => client);
    const enrich = vi.fn<LibraryDeps['enrich']>(async (g) => ({ ...g, meta: meta() }));
    const { storage, service } = setup({ loadSteam, enrich, igdbFactory });
    await storage.writeSecrets({ igdb: { clientId: 'cid', clientSecret: 'sec' } });
    const counts: number[] = [];
    service.on('changed', (s: LibrarySnapshot) => counts.push(s.games.filter((g) => g.meta).length));
    await service.refresh();
    await service.idle();
    expect(igdbFactory).toHaveBeenCalledWith({ clientId: 'cid', clientSecret: 'sec' });
    expect(enrich).toHaveBeenCalledTimes(12);
    expect(enrich.mock.calls[0][1].igdb).toBe(client);
    expect(counts.filter((n) => n > 0)).toEqual([10, 12]);
    expect((await storage.readCache())!.games.every((g) => g.meta)).toBe(true);
  });

  it('n° 10 : annonce l\'avancement de l\'enrichissement puis l\'efface', async () => {
    const games = Array.from({ length: 12 }, (_, i) => game(`steam:${i + 1}`));
    const loadSteam = vi.fn<LibraryDeps['loadSteam']>(async () => ({ games, errors: [] }));
    const enrich = vi.fn<LibraryDeps['enrich']>(async (g) => ({ ...g, meta: meta() }));
    const { service } = setup({ loadSteam, enrich });
    const seen: (LibrarySnapshot['enrichment'] | undefined)[] = [];
    service.on('changed', (s: LibrarySnapshot) => seen.push(s.enrichment));
    await service.refresh();
    await service.idle();
    expect(seen).toContainEqual({ done: 10, total: 12 });
    expect((await service.snapshot()).enrichment ?? null).toBeNull();
  });

  it('n° 10 : refreshIfStale n\'actualise que si la dernière actualisation est trop ancienne', async () => {
    let now = NOW;
    const { deps, service } = setup({ now: () => now });
    await service.refresh();
    expect(deps.loadSteam).toHaveBeenCalledTimes(1);
    now = new Date(NOW.getTime() + 4 * 60_000);
    await service.refreshIfStale(5 * 60_000);
    expect(deps.loadSteam).toHaveBeenCalledTimes(1);
    now = new Date(NOW.getTime() + 6 * 60_000);
    await service.refreshIfStale(5 * 60_000);
    expect(deps.loadSteam).toHaveBeenCalledTimes(2);
  });

  it('does not retry a game whose enrichment found nothing in the same session', async () => {
    const loadSteam = vi.fn<LibraryDeps['loadSteam']>(async () => ({ games: [game('steam:1')], errors: [] }));
    const { deps, service } = setup({ loadSteam });
    await service.refresh();
    await service.idle();
    await service.refresh();
    await service.idle();
    expect(deps.enrich).toHaveBeenCalledTimes(1);
  });
});

describe('LibraryService — collections (n° 14)', () => {
  async function withCollections() {
    const games = [game('steam:1'), game('steam:2'), game('epic:3')];
    const loadSteam = vi.fn<LibraryDeps['loadSteam']>(async () => ({ games: games.filter((g) => g.platform === 'steam'), errors: [] }));
    const loadEpic = vi.fn<LibraryDeps['loadEpic']>(async () => ({ games: games.filter((g) => g.platform === 'epic'), errors: [], session: null }));
    const ctx = setup({ loadSteam, loadEpic });
    await ctx.service.refresh();
    await ctx.service.setCollections('steam:1', ['À finir', 'Coop']);
    await ctx.service.setCollections('steam:2', ['Coop']);
    return ctx;
  }
  const byId = async (service: LibraryService) => Object.fromEntries((await service.snapshot()).games.map((g) => [g.id, g.collections]));

  it('renomme une collection partout (et fusionne avec une existante)', async () => {
    const { service, storage } = await withCollections();
    await service.renameCollection('Coop', 'Entre amis');
    expect(await byId(service)).toMatchObject({ 'steam:1': ['À finir', 'Entre amis'], 'steam:2': ['Entre amis'] });
    await service.renameCollection('À finir', 'Entre amis');
    expect((await byId(service))['steam:1']).toEqual(['Entre amis']);
    expect((await storage.readUserData()).collections['steam:1']).toEqual(['Entre amis']);
  });

  it('supprime une collection de tous les jeux', async () => {
    const { service } = await withCollections();
    await service.deleteCollection('Coop');
    expect(await byId(service)).toMatchObject({ 'steam:1': ['À finir'], 'steam:2': [] });
  });

  it('ajoute ou retire plusieurs jeux d\'un coup', async () => {
    const { service } = await withCollections();
    await service.editCollection(['steam:2', 'epic:3'], 'À finir', true);
    expect(await byId(service)).toMatchObject({ 'steam:1': ['À finir', 'Coop'], 'steam:2': ['Coop', 'À finir'], 'epic:3': ['À finir'] });
    await service.editCollection(['steam:1', 'steam:2'], 'Coop', false);
    expect(await byId(service)).toMatchObject({ 'steam:1': ['À finir'], 'steam:2': ['À finir'] });
  });

  it("garde l'ordre et la couleur des collections, annoncés dans l'instantané", async () => {
    const { service, storage } = await withCollections();
    await service.setCollectionLayout(['Coop', 'À finir'], { Coop: { color: 'cyan' } });
    const snap = await service.snapshot();
    expect(snap.collections).toEqual([
      { name: 'Coop', count: 2, color: 'cyan' },
      { name: 'À finir', count: 1 },
    ]);
    await service.renameCollection('Coop', 'Amis');
    expect((await service.snapshot()).collections?.[0]).toEqual({ name: 'Amis', count: 2, color: 'cyan' });
    const ud = await storage.readUserData();
    expect(ud.collectionOrder).toEqual(['Amis', 'À finir']);
  });
});

describe('LibraryService — demo', () => {
  it('(f) demo mode serves DEMO_GAMES without calling providers', async () => {
    const { storage, deps, service } = setup();
    await storage.writeUserData({ favorites: [], hidden: [], collections: {}, demo: true, collectionOrder: [], collectionStyles: {} });
    const s = await service.snapshot();
    expect(s.games).toEqual(DEMO_GAMES);
    expect(s.demo).toBe(true);
    const r = await service.refresh();
    expect(r.games).toEqual(DEMO_GAMES);
    expect(deps.loadSteam).not.toHaveBeenCalled();
    expect(deps.loadEpic).not.toHaveBeenCalled();
    const d = await service.details('steam:1030300');
    expect(d.achievements!.filter((a) => a.unlocked)).toHaveLength(16);
  });
});

describe('LibraryService — details', () => {
  const achievements: Achievement[] = [
    { id: 'a', name: 'A', unlocked: true, unlockedAt: '2026-11-01T00:00:00.000Z' },
    { id: 'b', name: 'B', unlocked: true, unlockedAt: '2026-11-20T00:00:00.000Z' },
    { id: 'c', name: 'C', unlocked: false },
  ];
  const news: NewsItem[] = [{ id: 'n', title: 'Patch', url: 'https://x', date: NOW.toISOString(), excerpt: '', kind: 'patch' }];

  it('loads Steam achievements and news on demand and updates the game', async () => {
    const steamAchievements = vi.fn<NonNullable<LibraryDeps['steamAchievements']>>(async () => achievements);
    const steamNews = vi.fn<NonNullable<LibraryDeps['steamNews']>>(async () => news);
    const { storage, service } = setup({ steamAchievements, steamNews });
    await storage.writeSecrets({ steam: STEAM });
    await storage.writeCache({ games: [game('steam:1')], refreshedAt: null });
    const d = await service.details('steam:1');
    expect(steamAchievements).toHaveBeenCalledWith('KEY', STEAM.steamId, '1');
    expect(steamNews).toHaveBeenCalledWith('1');
    expect(d.achievements).toEqual(achievements);
    expect(d.news).toEqual(news);
    expect(d.game.achievements).toEqual({ unlocked: 2, total: 3, recent: [achievements[1], achievements[0]] });
    expect((await service.snapshot()).games[0].achievements).toMatchObject({ unlocked: 2, total: 3 });
    expect((await storage.readCache())!.games[0].achievements).toMatchObject({ unlocked: 2 });
  });

  it('returns the current game (not the one captured before loading) when the summary is unchanged', async () => {
    let release!: () => void;
    const steamAchievements = vi.fn<NonNullable<LibraryDeps['steamAchievements']>>(
      () => new Promise((r) => { release = () => r(achievements); }),
    );
    const { storage, service } = setup({ steamAchievements, steamNews: async () => [] });
    await storage.writeSecrets({ steam: STEAM });
    await storage.writeCache({ games: [game('steam:1', { achievements: { unlocked: 2, total: 3, recent: [achievements[1], achievements[0]] } })], refreshedAt: null });
    const pending = service.details('steam:1');
    await vi.waitFor(() => expect(steamAchievements).toHaveBeenCalled());
    await service.setFavorite('steam:1', true); // changes while the achievements load
    release();
    const d = await pending;
    expect(d.game).toMatchObject({ favorite: true, achievements: { unlocked: 2, total: 3 } });
  });

  it('emits changed only when the achievement summary changed', async () => {
    const steamAchievements = vi.fn<NonNullable<LibraryDeps['steamAchievements']>>(async () => achievements);
    const { storage, service } = setup({ steamAchievements, steamNews: async () => [] });
    await storage.writeSecrets({ steam: STEAM });
    await storage.writeCache({ games: [game('steam:1')], refreshedAt: null });
    let changes = 0;
    service.on('changed', () => changes++);
    await service.details('steam:1');
    await service.details('steam:1');
    expect(steamAchievements).toHaveBeenCalledTimes(2);
    expect(changes).toBe(1);
  });

  it('loads achievements in the background for all Steam games, most recently played first (n° 22)', async () => {
    const day = (d: number) => `2026-11-${String(d).padStart(2, '0')}T20:00:00.000Z`;
    const played = Array.from({ length: 12 }, (_, i) => game(`steam:${i + 1}`, { lastPlayed: day(i + 1) })); // steam:12 = most recent
    const library = [
      ...played,
      game('steam:50', { lastPlayed: day(27), achievements: { unlocked: 1, total: 2, recent: [] } }), // already known
      game('steam:60'), // never played: loaded after played games
      game('epic:A', { lastPlayed: day(28) }),
    ];
    const loadSteam = vi.fn<LibraryDeps['loadSteam']>(async () => ({ games: library.filter((g) => g.platform === 'steam'), errors: [] }));
    const loadEpic = vi.fn<LibraryDeps['loadEpic']>(async () => ({ games: library.filter((g) => g.platform === 'epic'), errors: [], session: null }));
    const steamAchievements = vi.fn<NonNullable<LibraryDeps['steamAchievements']>>(async (_k, _s, appId) => {
      if (appId === '11') throw new HttpError(0, 'x'); // ignored
      if (appId === '10') return null; // game without achievements
      return achievements;
    });
    const { storage, service } = setup({ loadSteam, loadEpic, steamAchievements });
    await storage.writeSecrets({ steam: STEAM });
    const seen: LibrarySnapshot[] = [];
    service.on('changed', (s: LibrarySnapshot) => seen.push(s));

    await service.refresh();
    await service.idle();

    const asked = steamAchievements.mock.calls.map((c) => c[2]);
    expect(asked).toEqual(['12', '11', '10', '9', '8', '7', '6', '5', '4', '3', '2', '1', '60']);
    expect(steamAchievements).toHaveBeenCalledWith('KEY', STEAM.steamId, '12');
    const byId = new Map(seen.at(-1)!.games.map((g) => [g.id, g]));
    expect(byId.get('steam:12')!.achievements).toMatchObject({ unlocked: 2, total: 3 });
    expect(byId.get('steam:3')!.achievements).toMatchObject({ unlocked: 2, total: 3 });
    expect(byId.get('steam:60')!.achievements).toMatchObject({ unlocked: 2, total: 3 });
    expect(byId.get('steam:11')!.achievements).toBeNull();
    expect(byId.get('steam:10')!.achievements).toBeNull();
    expect(byId.get('steam:50')!.achievements).toMatchObject({ unlocked: 1, total: 2 });
    expect((await storage.readCache())!.games.find((g) => g.id === 'steam:12')!.achievements).toMatchObject({ unlocked: 2 });

    // Tried once per session: the next refresh asks nothing.
    await service.refresh();
    await service.idle();
    expect(steamAchievements).toHaveBeenCalledTimes(13);
  });

  it('still stores the achievements loaded before demo mode is switched on mid-way', async () => {
    const loadSteam = vi.fn<LibraryDeps['loadSteam']>(async () => ({
      games: [game('steam:1', { lastPlayed: '2026-11-02T00:00:00.000Z' }), game('steam:2', { lastPlayed: '2026-11-01T00:00:00.000Z' })],
      errors: [],
    }));
    let service!: LibraryService;
    const steamAchievements = vi.fn<NonNullable<LibraryDeps['steamAchievements']>>(async () => {
      await service.setDemoMode(true); // user turns demo on while the first game loads
      return achievements;
    });
    const ctx = setup({ loadSteam, steamAchievements });
    service = ctx.service;
    await ctx.storage.writeSecrets({ steam: STEAM });
    await service.refresh();
    await service.idle();
    expect(steamAchievements).toHaveBeenCalledTimes(1);
    const cached = (await ctx.storage.readCache())!.games;
    expect(cached.find((g) => g.id === 'steam:1')!.achievements).toMatchObject({ unlocked: 2, total: 3 });
  });

  it('does not load background achievements without a Steam account', async () => {
    const loadSteam = vi.fn<LibraryDeps['loadSteam']>(async () => ({ games: [game('steam:1', { lastPlayed: NOW.toISOString() })], errors: [] }));
    const steamAchievements = vi.fn<NonNullable<LibraryDeps['steamAchievements']>>(async () => achievements);
    const { service } = setup({ loadSteam, steamAchievements });
    await service.refresh();
    await service.idle();
    expect(steamAchievements).not.toHaveBeenCalled();
  });

  it('tolerates failing Steam calls and returns nulls for Epic', async () => {
    const steamAchievements = vi.fn<NonNullable<LibraryDeps['steamAchievements']>>(async () => { throw new HttpError(0, 'x'); });
    const steamNews = vi.fn<NonNullable<LibraryDeps['steamNews']>>(async () => { throw new HttpError(0, 'x'); });
    const { storage, service } = setup({ steamAchievements, steamNews });
    await storage.writeSecrets({ steam: STEAM });
    await storage.writeCache({ games: [game('steam:1', { achievements: { unlocked: 1, total: 4, recent: [] } }), game('epic:A')], refreshedAt: null });
    const d = await service.details('steam:1');
    expect(d).toMatchObject({ achievements: null, news: null, game: { achievements: { unlocked: 1, total: 4 } } });
    expect(await service.details('epic:A')).toEqual({ game: game('epic:A'), achievements: null, news: null });
    await expect(service.details('steam:404')).rejects.toThrow();
  });
});

describe('LibraryService — update states and watching', () => {
  it('refreshUpdateStates re-reads only the local manifests', async () => {
    const readSteamApps = vi.fn<NonNullable<LibraryDeps['readSteamApps']>>(async () => [
      { appId: '1', name: 'Jeu 1', installPath: 'C:\\g\\1', sizeOnDisk: 10, update: { status: 'downloading', bytesDone: 4, bytesTotal: 10 } },
      { appId: '3', name: 'Nouveau', installPath: 'C:\\g\\3', sizeOnDisk: 5, update: { status: 'up-to-date' } },
    ]);
    const { storage, deps, service } = setup({ readSteamApps, steamPath: async () => '/steam' });
    await storage.writeCache({ games: [game('steam:1', { installed: true, update: { status: 'up-to-date' } }), game('steam:2', { installed: true, installPath: 'Y', update: { status: 'up-to-date' } }), game('epic:A', { installed: true })], refreshedAt: null });
    const seen: LibrarySnapshot[] = [];
    service.on('changed', (s: LibrarySnapshot) => seen.push(s));
    await service.refreshUpdateStates();
    expect(readSteamApps).toHaveBeenCalledWith('/steam');
    expect(deps.loadSteam).not.toHaveBeenCalled();
    const s = await service.snapshot();
    const byId = new Map(s.games.map((g) => [g.id, g]));
    expect(byId.get('steam:1')).toMatchObject({ installed: true, update: { status: 'downloading', bytesDone: 4, bytesTotal: 10 }, installPath: 'C:\\g\\1' });
    expect(byId.get('steam:2')).toMatchObject({ installed: false, update: null });
    expect(byId.get('steam:2')!.installPath).toBeUndefined();
    expect(byId.get('steam:3')).toMatchObject({ title: 'Nouveau', installed: true, playtimeMinutes: null });
    expect(byId.get('epic:A')).toMatchObject({ installed: true });
    expect(seen).toHaveLength(1);
  });

  it('re-subscribes the Steam watcher when the library folders change', async () => {
    const folders = [['/steam'], ['/steam'], ['/steam', '/d/SteamLibrary'], ['/steam', '/d/SteamLibrary']];
    const libraryFolders = vi.fn<NonNullable<LibraryDeps['libraryFolders']>>(async () => folders.shift() ?? []);
    const unsubscribes: ReturnType<typeof vi.fn>[] = [];
    const watch = vi.fn<NonNullable<LibraryDeps['watch']>>(() => { const u = vi.fn(); unsubscribes.push(u); return u; });
    const readSteamApps = vi.fn<NonNullable<LibraryDeps['readSteamApps']>>(async () => []);
    const { service } = setup({ libraryFolders, watch, readSteamApps, steamPath: async () => '/steam' });
    await service.startWatching();
    expect(watch).toHaveBeenCalledTimes(1);
    expect(watch.mock.calls[0][0]).toBe('/steam');
    await service.refresh(); // same folders
    expect(watch).toHaveBeenCalledTimes(1);
    await service.refresh(); // a library was added
    expect(unsubscribes[0]).toHaveBeenCalled();
    expect(watch).toHaveBeenCalledTimes(2);
    watch.mock.calls[1][1](); // the watcher fires
    await vi.waitFor(() => expect(readSteamApps).toHaveBeenCalled());
    service.stopWatching();
    expect(unsubscribes[1]).toHaveBeenCalled();
  });

  it('pollDownloads re-reads manifests only while a Steam download runs', async () => {
    const readSteamApps = vi.fn<NonNullable<LibraryDeps['readSteamApps']>>(async () => []);
    const { storage, service } = setup({ readSteamApps, steamPath: async () => '/steam' });
    await storage.writeCache({ games: [game('steam:1', { installed: true, update: { status: 'up-to-date' } })], refreshedAt: null });
    await service.pollDownloads();
    expect(readSteamApps).not.toHaveBeenCalled();
    await storage.writeCache({ games: [game('steam:1', { installed: true, update: { status: 'downloading' } })], refreshedAt: null });
    const other = setup({ readSteamApps, steamPath: async () => '/steam' });
    await other.service.pollDownloads();
    expect(readSteamApps).toHaveBeenCalledTimes(1);
  });

  it('pollSteamRunning emits only when the state changes', async () => {
    let running = false;
    const { service } = setup({ isSteamRunning: async () => running });
    const seen: boolean[] = [];
    service.on('changed', (s: LibrarySnapshot) => seen.push(s.steamRunning));
    await service.pollSteamRunning();
    running = true;
    await service.pollSteamRunning();
    await service.pollSteamRunning();
    expect(seen).toEqual([true]);
  });
});

describe('Storage', () => {
  it('encrypts secrets and survives corrupted files', async () => {
    const enc = { encrypt: (s: string) => Buffer.from(s, 'utf8').reverse(), decrypt: (b: Buffer) => Buffer.from(b).reverse().toString('utf8') };
    const storage = new Storage(dir, enc);
    await storage.writeSecrets({ steam: STEAM });
    const { readFile, writeFile, mkdir } = await import('node:fs/promises');
    expect((await readFile(path.join(dir, 'secrets.bin'))).toString('utf8')).not.toContain('KEY');
    expect(await storage.readSecrets()).toEqual({ steam: STEAM });
    await writeFile(path.join(dir, 'secrets.bin'), 'garbage');
    expect(await storage.readSecrets()).toEqual({});
    await mkdir(path.join(dir, 'cache'), { recursive: true });
    await writeFile(path.join(dir, 'cache', 'library.json'), '{oops');
    expect(await storage.readCache()).toBeNull();
    await writeFile(path.join(dir, 'user-data.json'), '{"favorites":"nope"}');
    expect(await storage.readUserData()).toEqual({ favorites: [], hidden: [], collections: {}, demo: false, collectionOrder: [], collectionStyles: {} });
  });

  it('backs up an undecryptable secrets file to secrets.bin.bak before overwriting it', async () => {
    const { readFile, writeFile, access } = await import('node:fs/promises');
    const storage = new Storage(dir, crypto);
    const file = path.join(dir, 'secrets.bin');
    const bak = path.join(dir, 'secrets.bin.bak');

    await storage.writeSecrets({ steam: STEAM });
    await storage.writeSecrets({ steam: STEAM, igdb: { clientId: 'a', clientSecret: 'b' } });
    await expect(access(bak)).rejects.toThrow(); // readable file: no backup

    const unreadable = new Storage(dir, { ...crypto, decrypt: () => { throw new Error('Error while decrypting the ciphertext'); } });
    expect(await unreadable.readSecrets()).toEqual({});
    const before = await readFile(file);
    await unreadable.writeSecrets({ igdb: { clientId: 'c', clientSecret: 'd' } });
    expect(await readFile(bak)).toEqual(before); // the other keys are not lost for good
    expect(await storage.readSecrets()).toEqual({ igdb: { clientId: 'c', clientSecret: 'd' } });

    await writeFile(file, 'garbage');
    await storage.writeSecrets({ epic: session(1) });
    expect((await readFile(bak)).toString('utf8')).toBe('garbage');
    expect(await storage.readSecrets()).toEqual({ epic: session(1) });
  });

  it('keeps an unreadable user-data.json aside (and history.json as .bak), so replacing it loses nothing for good', async () => {
    const { readFile, writeFile, readdir } = await import('node:fs/promises');
    const storage = new Storage(dir, crypto);
    const damaged = '{"friendLinks":[{"id":"ami:aaaaaaaaaaaa","name":"Zoé","accounts":[{"platform":"riot","id":"Zoe#FRA"}]}],"notes":{"steam:1":{"note":"très';
    await writeFile(path.join(dir, 'user-data.json'), damaged);
    await writeFile(path.join(dir, 'history.json'), '{"lastSeen":{"steam:1":');
    expect(await storage.readUserData()).toEqual({ favorites: [], hidden: [], collections: {}, demo: false, collectionOrder: [], collectionStyles: {} });
    expect(storage.userDataHealth).toBe('damaged');
    expect((await storage.readHistory()).lastSeen).toEqual({});
    await storage.writeUserData({ favorites: ['steam:2'], hidden: [], collections: {}, demo: false, collectionOrder: [], collectionStyles: {} });
    await storage.writeHistory(await storage.readHistory());
    const aside = (await readdir(dir)).filter((f) => f.startsWith('user-data.json.corrupt-'));
    expect(aside).toHaveLength(1);
    expect((await readFile(path.join(dir, aside[0]))).toString('utf8')).toBe(damaged);
    expect((await readFile(path.join(dir, 'history.json.bak'))).toString('utf8')).toBe('{"lastSeen":{"steam:1":');

    // Un fichier lisible (ou absent) n'est jamais mis de côté.
    const fresh = await mkdtemp(path.join(os.tmpdir(), 'arcadex-bak-'));
    const other = new Storage(fresh, crypto);
    await other.readUserData();
    await other.writeUserData({ favorites: ['steam:3'], hidden: [], collections: {}, demo: false, collectionOrder: [], collectionStyles: {} });
    await other.readUserData();
    expect(other.userDataHealth).toBe('ok');
    expect((await readdir(fresh)).filter((f) => f.includes('corrupt'))).toEqual([]);
    await rm(fresh, { recursive: true, force: true });
  });

  it('cleans personal data without ever changing an object prototype, and keeps the valid part of a list (n° 16)', () => {
    const u = cleanUserData(JSON.parse('{"favorites":["steam:1",5,"steam:2"],"collections":{"__proto__":["x"],"steam:1":["A",3]},"collectionStyles":{"__proto__":{"color":"red"},"A":{"color":"cyan"}},"notes":{"constructor":{"rating":4}},"customArt":{"steam:1":{"cover":12,"hero":"https://h"}}}'));
    expect(u.favorites).toEqual(['steam:1', 'steam:2']);
    expect(Object.getPrototypeOf(u.collections)).toBe(Object.prototype);
    expect(u.collections).toEqual({ 'steam:1': ['A'] });
    expect(u.collectionStyles).toEqual({ A: { color: 'cyan' } });
    expect(u.notes).toBeUndefined();
    expect(u.customArt).toEqual({ 'steam:1': { hero: 'https://h' } });
    const h = cleanHistory(JSON.parse('{"lastSeen":{"__proto__":1,"a":2},"epicLastPlayed":{"e":"pas une date"},"days":{"d":{"minutes":5,"games":["a",1]}}}'));
    expect(h).toEqual({ lastSeen: { a: 2 }, epicLastPlayed: {}, days: { d: { minutes: 5, games: ['a'] } } });
  });

  it('restores user-data.json from its last good copy when a write was cut (power loss), keeping the damaged file aside', async () => {
    const { readFile, writeFile, readdir } = await import('node:fs/promises');
    const storage = new Storage(dir, crypto);
    const data: UserData = { favorites: ['steam:1', 'steam:2'], hidden: [], collections: { 'steam:1': ['À finir'] }, demo: false, collectionOrder: ['À finir'], collectionStyles: {} };
    await storage.writeUserData(data);
    for (const cut of ['', '{"favorites":["steam:1"']) {
      await writeFile(path.join(dir, 'user-data.json'), cut);
      expect(await storage.readUserData()).toEqual(data);
      expect(storage.userDataHealth).toBe('restored');
      expect(JSON.parse((await readFile(path.join(dir, 'user-data.json'))).toString('utf8'))).toEqual(data);
      expect(await storage.readUserData()).toEqual(data);
      expect(storage.userDataHealth).toBe('ok');
    }
    expect((await readdir(dir)).filter((f) => f.startsWith('user-data.json.corrupt-')).length).toBeGreaterThanOrEqual(1);
  });

  it('never swallows a failed save of synced data: memory goes back to what is on disk and the sync is told (n° 3)', async () => {
    const { storage, service } = setup();
    await service.setFavorite('steam:1', true);
    const before = await service.syncData();
    const spy = vi.spyOn(storage, 'writeUserData').mockRejectedValueOnce(Object.assign(new Error('EPERM'), { code: 'EPERM' }));
    const merged = { ...before.userData, favorites: ['steam:1', 'steam:2'] };
    await expect(service.applySyncData(merged, before.history, before)).rejects.toThrow('EPERM');
    expect((await service.syncData()).userData.favorites).toEqual(['steam:1']);
    spy.mockRestore();
    expect((await storage.readUserData()).favorites).toEqual(['steam:1']);
  });

  it('reports unsaved personal data to the sync, retries the save, and clears it once the file is writable again (n° 3)', async () => {
    const { storage, service } = setup();
    const spy = vi.spyOn(storage, 'writeUserData').mockRejectedValue(Object.assign(new Error('EBUSY'), { code: 'EBUSY' }));
    await expect(service.setFavorite('steam:1', true)).rejects.toThrow('EBUSY');
    expect((await service.syncData()).unsaved).toBe(true);
    spy.mockRestore();
    const d = await service.syncData();
    expect(d.unsaved).toBeUndefined();
    expect((await storage.readUserData()).favorites).toEqual(['steam:1']);
  });

  it('tells the sync that personal data is not trustworthy when neither user-data.json nor its copy can be read', async () => {
    const { writeFile } = await import('node:fs/promises');
    await writeFile(path.join(dir, 'user-data.json'), '');
    const { service } = setup();
    const d = await service.syncData();
    expect(d.damaged).toBe(true);
    expect(d.userData.favorites).toEqual([]);
    const { service: healthy } = setup();
    await new Storage(dir, crypto).writeUserData({ favorites: ['steam:1'], hidden: [], collections: {}, demo: false, collectionOrder: [], collectionStyles: {} });
    expect((await healthy.syncData()).damaged).toBeUndefined();
  });

  it('persists personal game status, rating, and notes via setGameNote (n° 40)', async () => {
    const { storage, service } = setup();
    await storage.writeCache({ games: [game('steam:1')], refreshedAt: null });

    await service.setGameNote('steam:1', { status: 'playing', rating: 4, note: 'Super jeu' });
    expect((await service.snapshot()).games[0]).toMatchObject({ status: 'playing', userRating: 4, userNote: 'Super jeu' });
    expect((await storage.readUserData()).notes).toEqual({ 'steam:1': { status: 'playing', rating: 4, note: 'Super jeu' } });

    await service.setGameNote('steam:1', { status: null, rating: null, note: null });
    const cleared = (await service.snapshot()).games[0];
    expect(cleared.status).toBeUndefined();
    expect(cleared.userRating).toBeUndefined();
    expect(cleared.userNote).toBeUndefined();
    expect((await storage.readUserData()).notes).toBeUndefined();
  });

  it('records daily playtime deltas and infers lastPlayed for Epic games (n° 41)', async () => {
    let mins = 60;
    const loadEpic = vi.fn<LibraryDeps['loadEpic']>(async () => ({
      games: [game('epic:A', { playtimeMinutes: mins, lastPlayed: null })],
      errors: [],
      session: null,
    }));
    const { storage, service } = setup({ loadEpic });
    await storage.writeSecrets({ epic: session(1) });

    // Premier refresh : mémorise 60 min (pas encore de delta)
    await service.refresh();
    await service.idle();
    expect((await service.snapshot()).games[0].lastPlayed).toBeNull();

    // Deuxième refresh : +45 min -> activité du jour enregistrée + lastPlayed Epic déduit !
    mins = 105;
    await service.refresh();
    await service.idle();
    const snap = await service.snapshot();
    expect(snap.games[0].lastPlayed).toBe('2026-11-28T12:00:00.000Z');
    expect(snap.activity).toEqual([{ date: '2026-11-28', minutes: 45, games: ['epic:A'] }]);
  });

  it('tracks live running Steam game session and records elapsed minutes on stop (n° 42)', async () => {
    let running: string | null = '1';
    let clock = new Date('2026-11-28T14:00:00.000Z');
    const { storage, service } = setup({
      runningSteamAppId: async () => running,
      now: () => clock,
    });
    await storage.writeCache({ games: [game('steam:1')], refreshedAt: null });

    await service.pollRunningGame();
    expect((await service.snapshot()).activeSession).toEqual({
      gameId: 'steam:1',
      startedAt: '2026-11-28T14:00:00.000Z',
    });

    clock = new Date('2026-11-28T14:35:00.000Z');
    running = null;
    await service.pollRunningGame();
    const after = await service.snapshot();
    expect(after.activeSession).toBeUndefined();
    expect(after.activity).toEqual([{ date: '2026-11-28', minutes: 35, games: ['steam:1'] }]);
  });

  it('marks newly discovered games as isNew for 7 days after initial baseline (n° 47)', async () => {
    let list = [game('steam:1')];
    let clock = new Date('2026-11-28T12:00:00.000Z');
    const { service } = setup({
      loadSteam: async () => ({ games: list, errors: [] }),
      now: () => clock,
    });

    // Premier scan : baseline, aucun jeu marqué Nouveau
    await service.refresh();
    await service.idle();
    expect((await service.snapshot()).games[0].isNew).toBeUndefined();

    // Un nouveau jeu arrive : marqué Nouveau
    list = [game('steam:1'), game('steam:2')];
    await service.refresh();
    await service.idle();
    const s2 = await service.snapshot();
    expect(s2.games.find((g) => g.id === 'steam:1')?.isNew).toBeUndefined();
    expect(s2.games.find((g) => g.id === 'steam:2')?.isNew).toBe(true);

    // 8 jours plus tard : plus marqué Nouveau
    clock = new Date('2026-12-06T12:00:00.000Z');
    await service.refresh();
    await service.idle();
    expect((await service.snapshot()).games.find((g) => g.id === 'steam:2')?.isNew).toBeUndefined();
  });
});

describe('LibraryService — images personnalisées (n° 35)', () => {
  const GRID = 'https://cdn2.steamgriddb.com/grid/1.png';
  const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(8, 2)]);

  it('applies the custom cover on output only, keeps the original art in the cache and resets it', async () => {
    const { storage, service } = setup();
    await storage.writeCache({ games: [game('steam:1', { art: { cover: 'https://cdn.steamstatic.com/c.jpg', hero: 'https://cdn.steamstatic.com/h.jpg' } })], refreshedAt: null });
    await service.setCustomArt('steam:1', 'cover', GRID);
    let g = (await service.snapshot()).games[0];
    expect(g.art).toEqual({ cover: GRID, hero: 'https://cdn.steamstatic.com/h.jpg' });
    expect(g.customArt).toEqual(['cover']);
    expect((await service.game('steam:1')).art.cover).toBe(GRID);
    expect((await storage.readUserData()).customArt).toEqual({ 'steam:1': { cover: GRID } });
    await service.idle();
    expect((await storage.readCache())!.games[0].art.cover).toBe('https://cdn.steamstatic.com/c.jpg');
    await service.setCustomArt('steam:1', 'cover', null);
    g = (await service.snapshot()).games[0];
    expect(g.art.cover).toBe('https://cdn.steamstatic.com/c.jpg');
    expect(g.customArt).toBeUndefined();
    expect((await storage.readUserData()).customArt).toBeUndefined();
  });

  it('refuses addresses outside the allowed image hosts', async () => {
    const { service } = setup();
    await expect(service.setCustomArt('steam:1', 'cover', 'https://evil.example.com/x.png')).rejects.toThrow('bad-image');
    await expect(service.setCustomArt('steam:1', 'banner' as never, GRID)).rejects.toThrow('Argument invalide');
  });

  it('stores an uploaded file and deletes it once replaced', async () => {
    const { CustomArtFiles } = await import('../../src/main/custom-art');
    const files = new CustomArtFiles(path.join(dir, 'custom-art'));
    const { storage, service } = setup({ customArtFiles: files });
    await storage.writeCache({ games: [game('epic:A')], refreshedAt: null });
    await service.uploadCustomArt('epic:A', 'logo', `data:image/png;base64,${PNG.toString('base64')}`);
    const url = (await service.snapshot()).games[0].art.logo!;
    expect(url).toMatch(/^steammm-img:\/\/custom\/[a-f0-9]{16}\.png$/);
    const file = path.join(dir, 'custom-art', url.split('/').pop()!);
    await access(file);
    await service.setCustomArt('epic:A', 'logo', GRID);
    await expect(access(file)).rejects.toThrow();
  });

  it('searches SteamGridDB only with a key and maps errors', async () => {
    const searchArt = vi.fn(async () => [{ url: GRID, thumb: GRID }]);
    const { storage, service } = setup({ searchArt });
    await storage.writeCache({ games: [game('steam:1')], refreshedAt: null });
    expect(await service.searchCustomArt('steam:1', 'cover')).toEqual({ candidates: [], error: 'no-key' });
    await storage.writeSecrets({ steamgriddb: { apiKey: 'K' } });
    expect(await service.searchCustomArt('steam:1', 'cover')).toEqual({ candidates: [{ url: GRID, thumb: GRID }] });
    expect(searchArt).toHaveBeenCalledWith('K', expect.objectContaining({ id: 'steam:1' }), 'cover');
    searchArt.mockResolvedValueOnce([]);
    expect((await service.searchCustomArt('steam:1', 'cover')).error).toBe('not-found');
    searchArt.mockRejectedValueOnce(new HttpError(401, 'x'));
    expect((await service.searchCustomArt('steam:1', 'cover')).error).toBe('bad-key');
    searchArt.mockRejectedValueOnce(new HttpError(0, 'x'));
    expect((await service.searchCustomArt('steam:1', 'cover')).error).toBe('network');
  });
});

describe('LibraryService — images de remplacement', () => {
  it('finds a replacement on SteamGridDB once, remembers it and lets a custom image win', async () => {
    const GRID = 'https://cdn2.steamgriddb.com/grid/9.png';
    const searchArt = vi.fn(async () => [{ url: GRID, thumb: GRID }]);
    const { storage, service } = setup({ searchArt });
    await storage.writeCache({ games: [game('epic:A', { art: {} })], refreshedAt: null });
    await storage.writeSecrets({ steamgriddb: { apiKey: 'K' } });
    await service.reportMissingArt('epic:A', 'cover');
    await service.reportMissingArt('epic:A', 'cover');
    expect(searchArt).toHaveBeenCalledTimes(1);
    expect((await service.snapshot()).games[0].art.cover).toBe(GRID);
    expect((await service.snapshot()).games[0].customArt).toBeUndefined();
    expect((await storage.readUserData()).autoArt).toEqual({ 'epic:A': { cover: GRID } });
    await service.setCustomArt('epic:A', 'cover', 'https://cdn2.steamgriddb.com/grid/1.png');
    expect((await service.snapshot()).games[0].art.cover).toBe('https://cdn2.steamgriddb.com/grid/1.png');
  });

  it('falls back to IGDB without a SteamGridDB key, and does nothing without any source', async () => {
    const findGame = vi.fn(async () => ({ genres: [], tags: [], screenshots: [], art: { hero: 'https://images.igdb.com/igdb/image/upload/t_1080p/x.jpg' } }));
    const { storage, service } = setup({ igdbFactory: () => ({ findGame }) as unknown as IgdbClient });
    await storage.writeCache({ games: [game('steam:1'), game('steam:2')], refreshedAt: null });
    await service.reportMissingArt('steam:1', 'hero');
    expect((await service.snapshot()).games[0].art.hero).toBeUndefined();
    await storage.writeSecrets({ igdb: { clientId: 'a', clientSecret: 'b' } });
    await service.reportMissingArt('steam:2', 'hero');
    expect((await service.snapshot()).games.find((g) => g.id === 'steam:2')!.art.hero).toBe('https://images.igdb.com/igdb/image/upload/t_1080p/x.jpg');
  });
});

describe('LibraryService — historique par jeu (n° 54)', () => {
  it('ne recompte pas une session en direct quand le temps Steam remonte, et garde les sessions', async () => {
    let running: string | null = '1';
    let clock = new Date('2026-11-28T14:00:00.000Z');
    let playtime = 100;
    const { storage, service } = setup({
      runningSteamAppId: async () => running,
      now: () => clock,
      loadSteam: async () => ({ games: [game('steam:1', { playtimeMinutes: playtime })], errors: [] }),
    });
    await storage.writeSecrets({ steam: STEAM });
    await service.refresh(); // référence : 100 min
    await service.pollRunningGame();
    clock = new Date('2026-11-28T14:30:00.000Z');
    running = null;
    await service.pollRunningGame(); // 30 min chronométrées en direct
    playtime = 135; // Steam remonte 35 min (dont les 30 déjà comptées)
    clock = new Date('2026-11-28T15:00:00.000Z');
    await service.refresh();
    const s = await service.snapshot();
    expect(s.activity).toEqual([{ date: '2026-11-28', minutes: 35, games: ['steam:1'] }]);
    const d = await service.details('steam:1');
    expect(d.history?.days).toEqual([{ date: '2026-11-28', minutes: 35 }]);
    expect(d.history?.sessions).toEqual([
      { start: '2026-11-28T14:00:00.000Z', minutes: 30, live: true },
      { start: '2026-11-28T15:00:00.000Z', minutes: 5 },
    ]);
    const h = await storage.readHistory();
    expect(h.liveCounted).toBeUndefined();
  });

  it('termine la session précédente quand on passe directement à un autre jeu', async () => {
    let running: string | null = '1';
    let clock = new Date('2026-11-28T14:00:00.000Z');
    const { storage, service } = setup({ runningSteamAppId: async () => running, now: () => clock });
    await storage.writeCache({ games: [game('steam:1'), game('steam:2')], refreshedAt: null });
    await service.pollRunningGame();
    clock = new Date('2026-11-28T14:20:00.000Z');
    running = '2';
    await service.pollRunningGame();
    expect((await service.snapshot()).activeSession?.gameId).toBe('steam:2');
    expect((await storage.readHistory()).sessions?.['steam:1']).toEqual([{ start: '2026-11-28T14:00:00.000Z', minutes: 20, live: true }]);
  });
});

describe('LibraryService — journal et « À faire » (n° 55, 56)', () => {
  it('migre une fois les anciennes notes libres vers le journal en gardant statut et note', async () => {
    const { migrateNotesToJournal } = await import('../../src/main/library-service');
    const u: UserData = {
      favorites: [], hidden: [], collections: {}, demo: false, collectionOrder: [], collectionStyles: {},
      notes: { 'steam:1': { status: 'playing', rating: 4, note: 'Boss final' }, 'steam:2': { note: 'Juste une note' } },
    };
    const m = migrateNotesToJournal(u, NOW);
    expect(m.notes).toEqual({ 'steam:1': { status: 'playing', rating: 4 } });
    expect(m.journal?.['steam:1']).toEqual([{ id: 'note-migree', date: NOW.toISOString(), title: 'Notes', text: 'Boss final' }]);
    expect(m.journal?.['steam:2']?.[0].text).toBe('Juste une note');
    expect(migrateNotesToJournal(m, NOW)).toBe(m);
  });

  it('enregistre journal et objectifs nettoyés sur le jeu', async () => {
    const { storage, service } = setup();
    await storage.writeCache({ games: [game('steam:1')], refreshedAt: null });
    await service.setGameJournal('steam:1', [{ id: 'a', date: NOW.toISOString(), text: 'Salut' }, { id: 'bad id!', date: 'x', text: 'y' }]);
    await service.setGameTodos('steam:1', [{ id: 't1', text: ' Clé ', done: true }, { id: 't2', text: '   ', done: false }]);
    const g = (await service.snapshot()).games[0];
    expect(g.journal).toEqual([{ id: 'a', date: NOW.toISOString(), text: 'Salut' }]);
    expect(g.todos).toEqual([{ id: 't1', text: 'Clé', done: true }]);
    expect((await storage.readUserData()).todos).toEqual({ 'steam:1': [{ id: 't1', text: 'Clé', done: true }] });
    await service.setGameTodos('steam:1', []);
    expect((await service.snapshot()).games[0].todos).toBeUndefined();
    expect((await storage.readUserData()).todos).toBeUndefined();
  });
});

describe('LibraryService — durées pour finir (n° 64)', () => {
  it('charge les durées en arrière-plan avec IGDB, une fois, et les garde', async () => {
    const timeToBeat = vi.fn(async (title: string) => (title === 'Jeu 1' ? { source: 'igdb' as const, main: 600 } : null));
    const { storage, service } = setup({
      igdbFactory: () => ({ findGame: async () => null, timeToBeat }) as unknown as IgdbClient,
      enrich: async (g) => g,
    });
    await storage.writeCache({ games: [game('steam:1', { meta: meta() }), game('steam:2', { meta: meta() }), game('steam:3')], refreshedAt: null });
    await storage.writeSecrets({ igdb: { clientId: 'a', clientSecret: 'b' } });
    await service.snapshot(); // charge le cache
    service.retryEnrichment();
    await service.idle();
    const s = await service.snapshot();
    expect(s.games.find((g) => g.id === 'steam:1')!.meta!.timeToBeat).toEqual({ source: 'igdb', main: 600 });
    expect(s.games.find((g) => g.id === 'steam:2')!.meta!.timeToBeat).toBeNull();
    expect(timeToBeat).toHaveBeenCalledTimes(2); // steam:3 sans métadonnées : ignoré
    service.retryEnrichment();
    await service.idle();
    expect(timeToBeat).toHaveBeenCalledTimes(2);
  });
});

describe('LibraryService — vitesse de téléchargement (n° 68)', () => {
  it('calcule une vitesse lissée entre deux relevés des manifestes', async () => {
    let done = 100_000_000;
    let clock = new Date('2026-11-28T12:00:00.000Z');
    const { storage, service } = setup({
      now: () => clock,
      steamPath: async () => '/steam',
      readSteamApps: async () => [{ appId: '1', name: 'Jeu 1', installPath: '/g', sizeOnDisk: 1, update: { status: 'downloading', phase: 'downloading', bytesDone: done, bytesTotal: 500_000_000 } }],
      libraryFolders: async () => ['/steam'],
      watch: () => () => undefined,
    });
    await storage.writeCache({ games: [game('steam:1', { installed: true })], refreshedAt: null });
    await service.refreshUpdateStates();
    expect((await service.snapshot()).games[0].update?.bytesPerSecond).toBeUndefined();
    done = 200_000_000;
    clock = new Date('2026-11-28T12:00:10.000Z');
    await service.refreshUpdateStates();
    expect((await service.snapshot()).games[0].update).toMatchObject({ status: 'downloading', bytesDone: 200_000_000, bytesPerSecond: 10_000_000 });
  });
});

describe('LibraryService — « Jouer » discret', () => {
  it('lance Steam et Epic sans fenêtre au premier plan, et rend la main au lancement normal en démo', async () => {
    const steamQuiet = vi.fn(async () => undefined);
    const epicQuiet = vi.fn(async () => undefined);
    const { storage, service } = setup({ steamPath: async () => 'C:\\Steam', steamQuiet, epicQuiet, isEpicRunning: async () => false });
    await storage.writeCache({
      games: [game('steam:440', { installed: true }), game('epic:sol', { platform: 'epic', installed: true, epic: { namespace: 'ns', catalogItemId: 'cat', appName: 'Sol' } })],
      refreshedAt: null,
    });
    expect(await service.playQuietly('steam:440')).toBe(true);
    expect(steamQuiet).toHaveBeenCalledWith('steam://rungameid/440', 'C:\\Steam', expect.any(Boolean), undefined, { mainWindowOnly: true });
    expect(await service.playQuietly('epic:sol')).toBe(true);
    expect(epicQuiet).toHaveBeenCalledWith('com.epicgames.launcher://apps/ns%3Acat%3ASol?action=launch&silent=true', false);
    expect(await service.playQuietly('steam:inconnu')).toBe(false);
  });
});

describe('LibraryService — temps de jeu Epic chronométré (A2)', () => {
  it('reconnaît un jeu Epic lancé par son dossier et affiche le temps suivi', async () => {
    let paths = ['C:\\Windows\\explorer.exe', 'D:\\Epic Games\\SolCesto\\SolCesto.exe'];
    let clock = new Date('2026-11-28T14:00:00.000Z');
    const { storage, service } = setup({
      runningSteamAppId: async () => null,
      runningProcesses: async () => paths.map((p) => ({ name: path.win32.basename(p, '.exe'), path: p })),
      now: () => clock,
    });
    await storage.writeCache({
      games: [
        game('epic:sol', { platform: 'epic', installed: true, installPath: 'D:\\Epic Games\\SolCesto', playtimeMinutes: null }),
        game('epic:fort', { platform: 'epic', installed: true, installPath: 'D:\\Epic Games\\Fortnite', playtimeMinutes: 500 }),
      ],
      refreshedAt: null,
    });
    await service.pollRunningGame();
    expect((await service.snapshot()).activeSession?.gameId).toBe('epic:sol');
    clock = new Date('2026-11-28T14:45:00.000Z');
    paths = ['C:\\Windows\\explorer.exe'];
    await service.pollRunningGame();
    const s = await service.snapshot();
    expect(s.activeSession).toBeUndefined();
    const sol = s.games.find((g) => g.id === 'epic:sol')!;
    expect(sol.playtimeMinutes).toBe(45);
    expect(sol.lastPlayed).toBe('2026-11-28T14:45:00.000Z');
    // Un jeu dont Epic donne déjà le temps garde le chiffre d'Epic.
    expect(s.games.find((g) => g.id === 'epic:fort')!.playtimeMinutes).toBe(500);
  });
});

describe('LibraryService — mises à jour Steam en arrière-plan', () => {
  it("ne fait vérifier les fichiers par Steam que sur clic, un jeu à la fois, et suit la progression", async () => {
    const log: string[] = [];
    const quiet = vi.fn(async () => undefined);
    let acfStatus: 'available' | 'up-to-date' = 'available';
    let clock = Date.parse('2026-12-01T12:00:00Z');
    const { storage, service } = setup({
      now: () => new Date(clock),
      steamPath: async () => '/steam',
      readSteamApps: async () => [
        { appId: '1', name: 'Jeu 1', installPath: '/lib/steamapps/common/j1', sizeOnDisk: 1, update: { status: acfStatus } },
        { appId: '2', name: 'Jeu 2', installPath: '/lib/steamapps/common/j2', sizeOnDisk: 1, update: { status: 'available' } },
      ],
      libraryFolders: async () => ['/steam'],
      watch: () => () => undefined,
      steamQuiet: quiet,
      steamLog: async () => log.splice(0),
      steamIo: async () => null,
      steamAppProgress: async () => ({ bytesDownloaded: 400, bytesToDownload: 800, bytesStaged: 0, bytesToStage: 1000 }),
    });
    await storage.writeCache({
      games: [game('steam:1', { installed: true, installPath: '/lib/steamapps/common/j1' }), game('steam:2', { installed: true, installPath: '/lib/steamapps/common/j2' })],
      refreshedAt: null,
    });
    const res = await service.updateSteam(['steam:1', 'steam:2']);
    // « Mettre à jour » en mode standard : jamais de vérification des fichiers sans le clic dédié.
    expect(res.map((r) => r.status)).toEqual(['needs-verify', 'needs-verify']);
    expect(quiet).not.toHaveBeenCalled();
    let s = await service.snapshot();
    expect(s.games.find((g) => g.id === 'steam:2')!.update).toMatchObject({ status: 'available', verifyNeeded: true });
    // Clic « Vérifier les fichiers du jeu (long) ».
    expect(await service.verifySteamFiles('steam:1')).toMatchObject({ status: 'verify-sent' });
    expect(quiet).toHaveBeenCalledTimes(1);
    expect(quiet).toHaveBeenCalledWith('steam://validate/1', '/steam', expect.any(Boolean));

    log.push('[x] AppID 1 update started : download 0/800, store 0/0, reuse 0/0, delta 0/0, stage 0/1000');
    await service.tickSteamUpdates();
    s = await service.snapshot();
    expect(s.games.find((g) => g.id === 'steam:1')!.update).toMatchObject({ status: 'downloading', phase: 'downloading', bytesDone: 400, bytesTotal: 800 });

    acfStatus = 'up-to-date';
    log.push('[x] AppID 1 finished update, 1 mounted depots');
    await service.tickSteamUpdates();
    await service.idle();
    // Le jeu suivant n'est PAS lancé tout seul : une commande Steam ferait apparaître sa fenêtre sans clic.
    clock += 1_600;
    await service.tickSteamUpdates();
    await service.idle();
    expect(quiet).toHaveBeenCalledTimes(1);
    s = await service.snapshot();
    expect(s.games.find((g) => g.id === 'steam:2')!.update).toMatchObject({ status: 'available', verifyNeeded: true });
    // Terminée : reste visible un moment dans le panneau (« Terminée »).
    expect(s.games.find((g) => g.id === 'steam:1')!.update).toEqual({ status: 'up-to-date', finishedAt: expect.any(String) });
    // Effacer la liste des terminées nettoie finishedAt.
    await service.clearFinishedUpdates();
    s = await service.snapshot();
    expect(s.games.find((g) => g.id === 'steam:1')!.update).toEqual({ status: 'up-to-date' });
  });

  it('suit aussi une mise à jour que Steam fait de lui-même (vérification estimée, puis téléchargement)', async () => {
    const log: string[] = [];
    let acfStatus: 'available' | 'up-to-date' = 'available';
    let read = 1_000;
    let net = 5_000;
    let clock = Date.parse('2026-12-01T12:00:00Z');
    const { storage, service } = setup({
      now: () => new Date(clock),
      steamPath: async () => '/steam',
      readSteamApps: async () => [
        { appId: '730', name: 'CS2', installPath: '/lib/steamapps/common/cs2', sizeOnDisk: 10_000, update: { status: acfStatus } },
      ],
      libraryFolders: async () => ['/steam'],
      watch: () => () => undefined,
      steamQuiet: vi.fn(async () => undefined),
      steamLog: async () => log.splice(0),
      steamIo: async () => ({ read, write: 0, net }),
      steamAppProgress: async () => null,
    });
    await storage.writeCache({
      games: [game('steam:730', { installed: true, installPath: '/lib/steamapps/common/cs2', sizeOnDisk: 10_000 })],
      refreshedAt: null,
    });
    await service.tickSteamUpdates(); // lecture de l'historique
    log.push('[x] AppID 730 App update changed : Running Update,Validating,');
    await service.tickSteamUpdates();
    let s = await service.snapshot();
    expect(s.games[0].update).toMatchObject({ status: 'downloading', phase: 'verifying', bytesDone: 0, bytesTotal: 10_000 });

    read = 2_500; // Steam a relu 1 500 octets sur 10 000
    clock += 3_100;
    await service.tickSteamUpdates();
    s = await service.snapshot();
    expect(s.games[0].update).toMatchObject({ phase: 'verifying', bytesDone: 1_500, bytesTotal: 10_000 });

    log.push('[x] AppID 730 update started : download 0/40, store 0/0, reuse 0/0, delta 0/0, stage 0/0');
    log.push('[x] AppID 730 App update changed : Running Update,Downloading,');
    await service.tickSteamUpdates();
    net += 20; // 20 octets reçus
    clock += 3_100;
    await service.tickSteamUpdates();
    s = await service.snapshot();
    expect(s.games[0].update).toMatchObject({ status: 'downloading', phase: 'downloading', bytesDone: 20, bytesTotal: 40 });

    acfStatus = 'up-to-date';
    log.push('[x] AppID 730 finished update, 1 mounted depots');
    await service.tickSteamUpdates();
    await service.idle();
    s = await service.snapshot();
    expect(s.games[0].update).toEqual({ status: 'up-to-date', finishedAt: '2026-12-01T12:00:06.200Z' });
  });
});

describe('LibraryService — aucune fenêtre Steam sans clic', () => {
  it("les tâches périodiques (sondages, surnoms, fin de partie) n'envoient jamais de commande à Steam", async () => {
    let clock = Date.parse('2026-12-01T12:00:00Z');
    let running: string | null = null;
    let connected = true;
    const quiet = vi.fn(async () => undefined);
    const minimizeSteam = vi.fn(async () => undefined);
    const restartSteam = vi.fn(async () => undefined);
    const snap = {
      overview: { paused: false },
      items: [
        { appid: 1, active: false, deferred_time: 1_796_000_000, queue_index: -1 },
        { appid: 2, active: false, completed: true },
      ],
      methods: ['QueueAppUpdate'],
    };
    const cef = {
      get isConnected() { return connected; },
      poll: vi.fn(async () => (connected ? snap : null)),
      readNicknames: vi.fn(async () => new Map<string, string>()),
      dispatchStartUpdate: vi.fn(async () => true),
      dispatchQueueUpdate: vi.fn(async () => true),
      pauseApp: vi.fn(async () => true),
      resumeApp: vi.fn(async () => true),
      prioritizeApp: vi.fn(async () => true),
      moveUp: vi.fn(async () => true),
      moveDown: vi.fn(async () => true),
      removeFromQueue: vi.fn(async () => true),
      setAllPaused: vi.fn(async () => true),
      setThrottlingSuspended: vi.fn(async () => true),
      setLaunchOnComplete: vi.fn(async () => true),
      dispose: vi.fn(),
    };
    const { storage, service } = setup({
      now: () => new Date(clock),
      steamPath: async () => '/steam',
      isSteamRunning: async () => true,
      readSteamApps: async () => [
        { appId: '1', name: 'Jeu 1', installPath: '/lib/j1', sizeOnDisk: 1, update: { status: 'available' } },
        { appId: '2', name: 'Jeu 2', installPath: '/lib/j2', sizeOnDisk: 1, update: { status: 'downloading', phase: 'downloading' } },
      ],
      libraryFolders: async () => ['/steam'],
      watch: () => () => undefined,
      steamQuiet: quiet,
      minimizeSteam,
      restartSteam,
      steamCef: cef,
      hasCefMarker: async () => true,
      steamLog: async () => [],
      steamIo: async () => null,
      steamAppProgress: async () => null,
      runningSteamAppId: async () => running,
      autoPauseUpdates: () => true,
    });
    await storage.writeCache({
      games: [game('steam:1', { installed: true }), game('steam:2', { installed: true }), game('steam:3', { installed: true })],
      refreshedAt: null,
    });
    for (let i = 0; i < 400; i++) {
      clock += 1_500;
      if (i === 50) running = '3';
      if (i === 120) running = null;
      if (i === 200) connected = false;
      if (i === 260) connected = true;
      await service.tickSteamUpdates();
      if (i % 7 === 0) {
        await service.pollRunningGame();
        await service.pollSteamRunning();
        await service.pollDownloads();
      }
      if (i % 40 === 0) await service.readSteamNicknames();
    }
    await service.refreshUpdateStates();
    await service.idle();
    expect(quiet).not.toHaveBeenCalled();
    expect(minimizeSteam).not.toHaveBeenCalled();
    expect(restartSteam).not.toHaveBeenCalled();
    for (const fn of [cef.dispatchStartUpdate, cef.dispatchQueueUpdate, cef.pauseApp, cef.resumeApp, cef.prioritizeApp, cef.setAllPaused, cef.removeFromQueue]) {
      expect(fn).not.toHaveBeenCalled();
    }
  });

  it('ne lit les surnoms Steam que si le contrôle direct est déjà connecté', async () => {
    let connected = false;
    const readNicknames = vi.fn(async () => new Map([['76561198000000001', 'Kiki']]));
    const cef = {
      get isConnected() { return connected; },
      poll: vi.fn(async () => null),
      readNicknames,
      dispatchStartUpdate: vi.fn(async () => true), dispatchQueueUpdate: vi.fn(async () => true), pauseApp: vi.fn(async () => true),
      resumeApp: vi.fn(async () => true), prioritizeApp: vi.fn(async () => true), moveUp: vi.fn(async () => true), moveDown: vi.fn(async () => true),
      removeFromQueue: vi.fn(async () => true), setAllPaused: vi.fn(async () => true), setThrottlingSuspended: vi.fn(async () => true),
      setLaunchOnComplete: vi.fn(async () => true), dispose: vi.fn(),
    };
    const { service } = setup({ steamPath: async () => '/steam', steamCef: cef, steamLog: async () => [], hasCefMarker: async () => true });
    await service.tickSteamUpdates();
    expect(await service.readSteamNicknames()).toBeNull();
    expect(readNicknames).not.toHaveBeenCalled();
    connected = true;
    expect(await service.readSteamNicknames()).toEqual(new Map([['76561198000000001', 'Kiki']]));
  });
});

describe('LibraryService — installation Steam depuis ArcadeX', () => {
  it('donne l’espace demandé (cherché une fois dans la boutique) et les bibliothèques', async () => {
    const details = vi.fn(async () => ({ genres: [], tags: [], screenshots: [], fetchedAt: '2026-12-01T00:00:00Z', diskRequirement: { windows: 32e9, mac: 22e9 } }));
    const { storage, service } = setup({
      steamPath: async () => '/steam',
      steamDetails: details,
      libraryChoices: async () => [{ path: '/steam', freeBytes: 50e9, totalBytes: 500e9, isSteamFolder: true }],
      isSteamRunning: async () => true,
      runningSteamAppId: async () => null,
    });
    await storage.writeCache({ games: [game('steam:201270', { installed: false, meta: { genres: [], tags: [], screenshots: [], fetchedAt: '2026-12-01T00:00:00Z' } })], refreshedAt: null });
    const sys = process.platform === 'darwin' ? 22e9 : 32e9;
    const o = await service.installOptions('steam:201270');
    expect(o).toEqual({ requiredBytes: sys, libraries: [{ path: '/steam', freeBytes: 50e9, totalBytes: 500e9, isSteamFolder: true }], canInstallInApp: true, steamRunning: true, gameRunning: false });
    await service.installOptions('steam:201270');
    expect(details).toHaveBeenCalledTimes(1); // gardé dans la fiche du jeu
    expect((await service.snapshot()).games[0].meta?.diskRequirement).toEqual({ windows: 32e9, mac: 22e9 });
  });

  it('écrit le manifeste, suit le jeu sans commande Steam et redémarre Steam en arrière-plan', async () => {
    const write = vi.fn(async () => '/lib/steamapps/appmanifest_201270.acf');
    const restart = vi.fn(async () => undefined);
    const quiet = vi.fn(async () => undefined);
    let running: string | null = '730';
    const { storage, service } = setup({
      steamPath: async () => '/steam',
      libraryFolders: async () => ['/steam', '/lib'],
      writeInstallManifest: write,
      restartSteam: restart,
      steamQuiet: quiet,
      steamLog: async () => [],
      steamIo: async () => null,
      steamAppProgress: async () => null,
      runningSteamAppId: async () => running,
    });
    await storage.writeCache({ games: [game('steam:201270', { installed: false, title: 'Total War: SHOGUN 2' })], refreshedAt: null });
    await expect(service.installSteamInApp('steam:201270', '/lib')).rejects.toThrow('steam-game-running');
    running = null;
    await expect(service.installSteamInApp('steam:201270', '/ailleurs')).rejects.toThrow('Bibliothèque Steam inconnue');
    await service.installSteamInApp('steam:201270', '/lib');
    expect(write).toHaveBeenCalledWith(['/steam', '/lib'], '/lib', '201270', 'Total War: SHOGUN 2');
    expect(restart).toHaveBeenCalledWith('/steam');
    expect(quiet).not.toHaveBeenCalled(); // Steam lit le manifeste au redémarrage
    expect((await service.snapshot()).games[0].update).toMatchObject({ status: 'downloading', phase: 'preallocating' });
  });
});

describe('LibraryService — mises à jour Epic par Legendary (n° 69)', () => {
  const epicGame = () => game('epic:Fort', { installed: true, update: { status: 'available' }, epic: { namespace: 'ns', catalogItemId: 'c', appName: 'Fort' } });

  it('affiche la progression puis marque le jeu à jour', async () => {
    const seen: (string | undefined)[] = [];
    const epicUpdater = {
      available: true,
      cancel: vi.fn(),
      update: vi.fn(async (_app: string, onProgress: (p: { phase: 'downloading'; percent?: number; bytesDone?: number; bytesTotal?: number }) => void) => {
        onProgress({ phase: 'downloading', percent: 25, bytesDone: 250, bytesTotal: 1000 });
      }),
    };
    const { storage, service } = setup({ epicUpdater });
    service.on('changed', (s: LibrarySnapshot) => seen.push(s.games[0]?.update?.status));
    await storage.writeCache({ games: [epicGame()], refreshedAt: null });
    expect(service.canUpdateEpic).toBe(true);
    await service.updateEpic('epic:Fort');
    expect(epicUpdater.update).toHaveBeenCalledWith('Fort', expect.any(Function));
    expect(seen).toContain('downloading');
    expect((await service.snapshot()).games[0].update).toMatchObject({ status: 'up-to-date', finishedAt: expect.any(String), source: 'epic' });
  });

  it('remet l’état d’avant si la mise à jour échoue', async () => {
    const epicUpdater = { available: true, cancel: vi.fn(), update: vi.fn(async () => { throw new Error('legendary-update'); }) };
    const { storage, service } = setup({ epicUpdater });
    await storage.writeCache({ games: [epicGame()], refreshedAt: null });
    await expect(service.updateEpic('epic:Fort')).rejects.toThrow('legendary-update');
    expect((await service.snapshot()).games[0].update).toEqual({ status: 'available' });
    service.cancelEpicUpdate('epic:Fort');
    expect(epicUpdater.cancel).toHaveBeenCalledWith('Fort');
  });

  it('une pause manuelle survit à une session de jeu ; une pause automatique repart (n° 89, audit M2)', async () => {
    let rejectPending: ((e: Error) => void) | null = null;
    const epicUpdater = {
      available: true,
      cancel: vi.fn(() => rejectPending?.(new Error('cancelled'))),
      update: vi.fn(() => new Promise<void>((_resolve, reject) => { rejectPending = reject; })),
    };
    const { storage, service } = setup({ epicUpdater });
    await storage.writeCache({ games: [epicGame()], refreshedAt: null });

    // Pause manuelle pendant un téléchargement en cours.
    const first = service.updateEpic('epic:Fort');
    await vi.waitFor(() => expect(epicUpdater.update).toHaveBeenCalledTimes(1));
    await service.pauseUpdate('epic:Fort');
    await first;
    expect((await service.snapshot()).games[0].update?.status).toBe('paused');

    // Une session de jeu commence et se termine : la pause manuelle ne doit pas repartir.
    service.pauseUpdatesForGame();
    service.resumeUpdatesAfterGame();
    await new Promise((r) => setTimeout(r, 20));
    expect(epicUpdater.update).toHaveBeenCalledTimes(1);
    expect((await service.snapshot()).games[0].update?.status).toBe('paused');

    // Reprise explicite, puis pause automatique pendant le jeu : elle repart à la fin de la session.
    await service.resumeUpdate('epic:Fort');
    await vi.waitFor(() => expect(epicUpdater.update).toHaveBeenCalledTimes(2));
    service.pauseUpdatesForGame();
    await new Promise((r) => setTimeout(r, 20));
    service.resumeUpdatesAfterGame();
    await vi.waitFor(() => expect(epicUpdater.update).toHaveBeenCalledTimes(3));
    service.cancelEpicUpdate('epic:Fort');
    await new Promise((r) => setTimeout(r, 20));
  });
});

describe('LibraryService — contrôle direct Steam (CEF) et gestion de file', () => {
  it('active le marqueur CEF, redémarre Steam avec -cef-enable-debugging et refuse si un jeu Steam tourne', async () => {
    let runningApp: string | null = '960090';
    let marker = false;
    const restartSteam = vi.fn(async () => undefined);
    const { service } = setup({
      steamPath: async () => '/steam',
      runningSteamAppId: async () => runningApp,
      hasCefMarker: async () => marker,
      setCefMarker: async (_p, enabled) => {
        marker = enabled;
      },
      restartSteam,
      steamLog: async () => [],
      steamCef: {
        isConnected: false,
        poll: async () => (marker ? { overview: null, items: [], methods: [] } : null),
        dispatchStartUpdate: async () => true,
        dispatchQueueUpdate: async () => true,
        pauseApp: async () => true,
        resumeApp: async () => true,
        prioritizeApp: async () => true,
        moveUp: async () => true,
        moveDown: async () => true,
        removeFromQueue: async () => true,
        setAllPaused: async () => true,
        setThrottlingSuspended: async () => true,
        setLaunchOnComplete: async () => true,
        dispose: () => undefined,
      },
    });

    // Un jeu Steam tourne : impossible de redémarrer Steam.
    await expect(service.setSteamDirectControl(true, true)).rejects.toThrow('steam-game-running');
    expect(restartSteam).not.toHaveBeenCalled();

    // Jeu fermé : écrit le marqueur, redémarre avec -cef-enable-debugging et se connecte.
    runningApp = null;
    const res = await service.setSteamDirectControl(true, true);
    expect(marker).toBe(true);
    expect(restartSteam).toHaveBeenCalledWith('/steam', ['-cef-enable-debugging']);
    expect(res).toEqual({ cefMarkerPresent: true, connected: true });
    expect((await service.snapshot()).downloads).toMatchObject({ mode: 'cef', cefMarkerPresent: true });

    // Désactivation sans redémarrage : supprime le marqueur.
    await service.setSteamDirectControl(false, false);
    expect(marker).toBe(false);
  });

  it("n'envoie qu'une demande par jeu quand on clique deux fois (#8)", async () => {
    let snap: CefDownloadsSnapshot = {
      overview: { paused: false },
      items: [],
      methods: ['QueueAppUpdate'],
    };
    const cef = {
      isConnected: true,
      poll: vi.fn(async () => snap),
      dispatchStartUpdate: vi.fn(async (id: string) => {
        snap = {
          overview: { update_appid: Number(id), update_state: 'Downloading', update_network_bytes_per_second: 1_000 },
          items: [{ appid: Number(id), active: true, downloaded_bytes: 1, total_bytes: 1000, queue_index: 0 }],
          methods: ['QueueAppUpdate'],
        };
        return true;
      }),
      dispatchQueueUpdate: vi.fn(async () => true),
      pauseApp: vi.fn(async () => true),
      resumeApp: vi.fn(async () => true),
      prioritizeApp: vi.fn(async () => true),
      moveUp: vi.fn(async () => true),
      moveDown: vi.fn(async () => true),
      removeFromQueue: vi.fn(async () => true),
      setAllPaused: vi.fn(async () => true),
      setThrottlingSuspended: vi.fn(async () => true),
      setLaunchOnComplete: vi.fn(async () => true),
      dispose: vi.fn(),
    };
    const quiet = vi.fn(async () => undefined);
    const { storage, service } = setup({
      steamPath: async () => '/steam',
      steamLog: async () => [],
      steamCef: cef,
      steamQuiet: quiet,
      hasCefMarker: async () => true,
    });
    await storage.writeCache({
      games: [game('steam:5', { installed: true }), game('steam:6', { installed: true })],
      refreshedAt: null,
    });
    await service.tickSteamUpdates();
    const [a, b] = await Promise.all([service.updateSteam(['steam:5']), service.updateSteam(['steam:5'])]);
    expect(cef.dispatchStartUpdate).toHaveBeenCalledTimes(1);
    expect(cef.dispatchQueueUpdate).not.toHaveBeenCalled();
    expect(a).toEqual(b);
    expect(a[0]).toMatchObject({ gameId: 'steam:5', status: 'started' });

    // Vérification des fichiers : un double clic n'envoie qu'un seul ordre à Steam.
    const [v1, v2] = await Promise.all([service.verifySteamFiles('steam:6'), service.verifySteamFiles('steam:6')]);
    expect(quiet).toHaveBeenCalledTimes(1);
    expect(v1).toEqual(v2);
  });

  it('relaie pause/reprise/priorité/déplacement/débridage/lancement auto vers la file Steam', async () => {
    const cef = {
      isConnected: true,
      poll: vi.fn(async () => ({
        overview: { update_appid: 1, update_state: 'Downloading', update_network_bytes_per_second: 10_000_000 },
        items: [
          { appid: 1, active: true, downloaded_bytes: 100, total_bytes: 1000, queue_index: 0 },
          { appid: 2, active: false, downloaded_bytes: 0, total_bytes: 2000, queue_index: 1 },
        ],
        methods: ['QueueAppUpdate', 'SetQueueIndex'],
      })),
      dispatchStartUpdate: vi.fn(async () => true),
      dispatchQueueUpdate: vi.fn(async () => true),
      pauseApp: vi.fn(async () => true),
      resumeApp: vi.fn(async () => true),
      prioritizeApp: vi.fn(async () => true),
      moveUp: vi.fn(async () => true),
      moveDown: vi.fn(async () => true),
      removeFromQueue: vi.fn(async () => true),
      setAllPaused: vi.fn(async () => true),
      setThrottlingSuspended: vi.fn(async () => true),
      setLaunchOnComplete: vi.fn(async () => true),
      dispose: vi.fn(),
    };
    const { storage, service } = setup({
      steamPath: async () => '/steam',
      steamLog: async () => [],
      steamCef: cef,
      hasCefMarker: async () => true,
    });
    await storage.writeCache({
      games: [game('steam:1', { installed: true }), game('steam:2', { installed: true })],
      refreshedAt: null,
    });
    await service.tickSteamUpdates();

    await service.pauseUpdate('steam:1');
    expect(cef.pauseApp).toHaveBeenCalledWith('1', false);
    await service.resumeUpdate('steam:1');
    expect(cef.resumeApp).toHaveBeenCalledWith('1', false);
    await service.prioritizeUpdate('steam:2');
    expect(cef.prioritizeApp).toHaveBeenCalledWith('2');
    await service.moveUpdateInQueue('steam:2', 'up');
    expect(cef.moveUp).toHaveBeenCalledWith('2');
    await service.setDownloadThrottling(true);
    expect(cef.setThrottlingSuspended).toHaveBeenCalledWith(true);
    await service.setLaunchOnUpdateComplete('steam:1');
    expect(cef.setLaunchOnComplete).toHaveBeenCalledWith('1');
    await service.pauseAllUpdates();
    expect(cef.setAllPaused).toHaveBeenCalledWith(true);
    await service.resumeAllUpdates();
    expect(cef.setAllPaused).toHaveBeenCalledWith(false);
    await service.removeUpdateFromQueue('steam:2');
    expect(cef.removeFromQueue).toHaveBeenCalledWith('2');

    service.dispose();
    expect(cef.dispose).toHaveBeenCalled();
  });
});

describe('LibraryService — idle() attend aussi le travail lancé en arrière-plan', () => {
  // Sans cela, une écriture du cache arrive après coup : sur macOS, la CI a vu le dossier de test
  // supprimé pendant qu'elle écrivait (ENOTEMPTY), et rien ne garantissait que le cache était à jour.
  const gated = () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    return { gate, release };
  };
  const settledYet = (p: Promise<void>) => {
    let done = false;
    void p.then(() => { done = true; });
    return () => done;
  };

  it('waits for the manifest re-read started when Steam takes a game out of its queue', async () => {
    const { gate, release } = gated();
    let slow = false;
    const readSteamApps = vi.fn<NonNullable<LibraryDeps['readSteamApps']>>(async () => {
      if (slow) await gate;
      return [];
    });
    const ok = async () => true;
    const cef = {
      isConnected: true,
      poll: async () => ({
        overview: { update_appid: 1, update_state: 'Downloading', update_network_bytes_per_second: 1000 },
        items: [
          { appid: 1, active: true, downloaded_bytes: 100, total_bytes: 1000, queue_index: 0 },
          { appid: 2, active: false, downloaded_bytes: 0, total_bytes: 2000, queue_index: 1 },
        ],
        methods: [],
      }),
      dispatchStartUpdate: ok, dispatchQueueUpdate: ok, pauseApp: ok, resumeApp: ok, prioritizeApp: ok, moveUp: ok, moveDown: ok,
      removeFromQueue: ok, setAllPaused: ok, setThrottlingSuspended: ok, setLaunchOnComplete: ok, dispose: () => undefined,
    };
    const { storage, service } = setup({ steamPath: async () => '/steam', steamLog: async () => [], steamCef: cef, hasCefMarker: async () => true, readSteamApps });
    await storage.writeCache({ games: [game('steam:1', { installed: true }), game('steam:2', { installed: true })], refreshedAt: null });
    await service.tickSteamUpdates();

    slow = true;
    const calls = readSteamApps.mock.calls.length;
    await service.removeUpdateFromQueue('steam:2'); // Steam l'a retiré : les manifestes redeviennent la référence
    await vi.waitFor(() => expect(readSteamApps.mock.calls.length).toBeGreaterThan(calls));
    const idle = service.idle();
    const done = settledYet(idle);
    await new Promise((r) => setTimeout(r, 30));
    expect(done()).toBe(false);

    release();
    await idle;
    // Plus aucun manifeste : les deux jeux ne sont plus installés, et le cache le dit déjà.
    expect((await storage.readCache())!.games.map((g) => g.installed)).toEqual([false, false]);
  });

  it('waits for the cover search started after a refresh', async () => {
    const { gate, release } = gated();
    const steamStoreSearch = vi.fn<NonNullable<LibraryDeps['steamStoreSearch']>>(async (term) => {
      await gate;
      return [{ id: 1091500, name: term }];
    });
    const loadEpic = vi.fn<LibraryDeps['loadEpic']>(async () => ({ games: [game('epic:A', { title: 'Cyberpunk 2077' })], errors: [], session: null }));
    const { storage, service } = setup({ loadEpic, steamStoreSearch });
    await storage.writeSecrets({ epic: session(1) });

    await service.refresh();
    await vi.waitFor(() => expect(steamStoreSearch).toHaveBeenCalledWith('Cyberpunk 2077'));
    const idle = service.idle();
    const done = settledYet(idle);
    await new Promise((r) => setTimeout(r, 30));
    expect(done()).toBe(false);

    release();
    await idle;
    expect((await storage.readCache())!.games.find((g) => g.id === 'epic:A')!.art.cover).toContain('1091500');
  });
});

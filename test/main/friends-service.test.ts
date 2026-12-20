import { describe, expect, it, vi } from 'vitest';
import { FriendsService, type FriendsDeps } from '../../src/main/friends-service';
import type { RawSummary } from '../../src/shared/friends';
import type { Achievement } from '../../src/shared/types';

const MIN = 60_000;

function setup(over: Partial<FriendsDeps> = {}, opts: { friends?: string[]; listPrivate?: boolean } = {}) {
  let t = Date.parse('2026-11-29T12:00:00.000Z');
  const ids = opts.friends ?? ['a', 'b', 'c'];
  const summaries = new Map<string, RawSummary>(ids.map((id) => [id, { steamid: id, personaname: id.toUpperCase(), personastate: 1, communityvisibilitystate: 3 }]));
  let cache: unknown = null;
  const api = {
    getFriendList: vi.fn(async () => (opts.listPrivate ? ('private' as const) : ids.map((steamId) => ({ steamId, since: null })))),
    getPlayerSummaries: vi.fn(async (_k: string, list: readonly string[]) => list.map((id) => summaries.get(id)!)),
    getOwnedGames: vi.fn(async (_k: string, id: string) => {
      if (id === 'c') return 'private' as const;
      return [{ appId: '10', name: 'X', playtimeMinutes: id === 'a' ? 600 : 0, lastPlayed: id === 'a' ? '2026-11-20T10:00:00.000Z' : null }];
    }),
    getAchievements: vi.fn(async (): Promise<Achievement[] | null> => [
      { id: '1', name: 'A', unlocked: true },
      { id: '2', name: 'B', unlocked: false },
    ]),
  };
  const sleep = vi.fn(async () => undefined);
  const deps: FriendsDeps = {
    getSteam: async () => ({ apiKey: 'KEY', steamId: 'me' }),
    enabled: () => true,
    isDemo: async () => false,
    visible: () => true,
    api,
    readCache: async () => cache,
    writeCache: async (v) => {
      cache = JSON.parse(JSON.stringify(v));
    },
    now: () => t,
    sleep,
    ...over,
  };
  const service = new FriendsService(deps);
  return { service, api, sleep, summaries, advance: (ms: number) => (t += ms), getCache: () => cache, setCache: (v: unknown) => (cache = v) };
}

describe('FriendsService presence', () => {
  it('loads the list and statuses on the first tick', async () => {
    const { service, api } = setup();
    const changed = vi.fn();
    service.on('changed', changed);
    await service.tick();
    expect(service.snapshot().state).toBe('ok');
    expect(service.snapshot().friends.map((f) => f.name)).toEqual(['A', 'B', 'C']);
    expect(api.getFriendList).toHaveBeenCalledTimes(1);
    expect(changed).toHaveBeenCalled();
  });
  it('polls statuses every 2 minutes and the list every 30 minutes', async () => {
    const { service, api, advance } = setup();
    await service.tick();
    advance(1 * MIN);
    await service.tick();
    expect(api.getPlayerSummaries).toHaveBeenCalledTimes(1);
    advance(1 * MIN);
    await service.tick();
    expect(api.getPlayerSummaries).toHaveBeenCalledTimes(2);
    expect(api.getFriendList).toHaveBeenCalledTimes(1);
    advance(28 * MIN);
    await service.tick();
    expect(api.getFriendList).toHaveBeenCalledTimes(2);
  });
  it('makes no call while the window is hidden', async () => {
    const { service, api } = setup({ visible: () => false });
    await service.tick();
    expect(api.getFriendList).not.toHaveBeenCalled();
    expect(api.getPlayerSummaries).not.toHaveBeenCalled();
  });
  it('refresh() loads even when hidden, but only if older than 30 s unless forced', async () => {
    const { service, api, advance } = setup({ visible: () => false });
    await service.refresh();
    expect(api.getPlayerSummaries).toHaveBeenCalledTimes(1);
    advance(10_000);
    await service.refresh();
    expect(api.getPlayerSummaries).toHaveBeenCalledTimes(1);
    advance(25_000);
    await service.refresh();
    expect(api.getPlayerSummaries).toHaveBeenCalledTimes(2);
    await service.refresh(true);
    expect(api.getPlayerSummaries).toHaveBeenCalledTimes(3);
  });
  it('reports a private friend list', async () => {
    const { service, api } = setup({}, { listPrivate: true });
    await service.tick();
    expect(service.snapshot()).toMatchObject({ state: 'private-list', friends: [] });
    expect(api.getPlayerSummaries).not.toHaveBeenCalled();
  });
  it('keeps the last known friends when Steam fails later, errors on a first failure', async () => {
    const { service, api, advance } = setup();
    await service.tick();
    api.getPlayerSummaries.mockRejectedValueOnce(new Error('net'));
    advance(2 * MIN);
    await service.tick();
    expect(service.snapshot().state).toBe('ok');
    expect(service.snapshot().friends).toHaveLength(3);

    const other = setup();
    other.api.getFriendList.mockRejectedValueOnce(new Error('net'));
    await other.service.tick();
    expect(other.service.snapshot().state).toBe('error');
  });
  it('makes no call when disabled, unconfigured or in demo mode', async () => {
    const off = setup({ enabled: () => false });
    await off.service.tick();
    expect(off.service.snapshot().state).toBe('disabled');
    const none = setup({ getSteam: async () => null });
    await none.service.tick();
    expect(none.service.snapshot().state).toBe('unconfigured');
    const demo = setup({ isDemo: async () => true });
    await demo.service.tick();
    expect(demo.service.snapshot()).toMatchObject({ state: 'ok', demo: true });
    for (const s of [off, none, demo]) {
      expect(s.api.getFriendList).not.toHaveBeenCalled();
      expect(s.api.getOwnedGames).not.toHaveBeenCalled();
    }
  });
  it('dates a game session only when it saw it start', async () => {
    const { service, summaries, advance } = setup();
    await service.tick();
    summaries.set('a', { steamid: 'a', personaname: 'A', personastate: 1, gameid: '10', gameextrainfo: 'X', communityvisibilitystate: 3 });
    advance(2 * MIN);
    await service.tick();
    const a = service.snapshot().friends.find((f) => f.steamId === 'a')!;
    expect(a.status).toBe('ingame');
    expect(a.inGameSince).toBe('2026-11-29T12:02:00.000Z');
  });
});

describe('FriendsService games of friends', () => {
  it('loads owned games one friend at a time, caches them for 24 h', async () => {
    const { service, api, sleep, advance, getCache } = setup();
    await service.tick();
    await service.idle();
    expect(api.getOwnedGames).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenCalledWith(2000);
    expect(getCache()).toMatchObject({ v: 1, steamId: 'me' });
    advance(23 * 60 * MIN);
    await service.tick();
    await service.idle();
    expect(api.getOwnedGames).toHaveBeenCalledTimes(3);
    advance(2 * 60 * MIN);
    await service.tick();
    await service.idle();
    expect(api.getOwnedGames).toHaveBeenCalledTimes(6);
  });
  it('answers for a game: owners sorted, private profiles counted', async () => {
    const { service } = setup();
    await service.tick();
    await service.idle();
    const r = await service.forGame('10', false);
    expect(r.status).toBe('ok');
    expect(r.owners.map((o) => [o.name, o.playtimeMinutes])).toEqual([['A', 600], ['B', 0]]);
    expect(r.owners[0].achievements).toBeUndefined();
    expect(r.privateCount).toBe(1);
    expect((await service.forGame('99', false)).owners).toEqual([]);
  });
  it('loads achievements only for friends who played, cached 30 min', async () => {
    const { service, api, advance } = setup();
    await service.tick();
    await service.idle();
    const r = await service.forGame('10', true);
    expect(r.owners[0].achievements).toEqual({ unlocked: 1, total: 2 });
    expect(r.owners[1].achievements).toBeNull();
    expect(api.getAchievements).toHaveBeenCalledTimes(1);
    await service.forGame('10', true);
    expect(api.getAchievements).toHaveBeenCalledTimes(1);
    advance(31 * MIN);
    await service.forGame('10', true);
    expect(api.getAchievements).toHaveBeenCalledTimes(2);
  });
  it('says games are loading before the first friend is fetched', async () => {
    const { service, api } = setup();
    api.getOwnedGames.mockImplementation(async () => new Promise(() => undefined));
    await service.tick();
    expect((await service.forGame('10', false)).status).toBe('loading-games');
  });
  it('uses the disk cache at start-up, ignores a cache from another account', async () => {
    const at = Date.parse('2026-11-29T11:00:00.000Z');
    const owned = { a: { at, games: [{ appId: '10', playtimeMinutes: 5, lastPlayed: null }] }, b: { at, games: [] }, c: { at, games: 'private' } };
    const ok = setup();
    ok.setCache({ v: 1, steamId: 'me', owned });
    ok.api.getOwnedGames.mockImplementation(async () => new Promise(() => undefined));
    await ok.service.tick();
    expect((await ok.service.forGame('10', false)).owners.map((o) => o.steamId)).toEqual(['a']);
    const other = setup();
    other.setCache({ v: 1, steamId: 'someone-else', owned });
    other.api.getOwnedGames.mockImplementation(async () => new Promise(() => undefined));
    await other.service.tick();
    expect((await other.service.forGame('10', false)).status).toBe('loading-games');
  });
  it('forgets everything when the Steam account changes', async () => {
    let steamId = 'me';
    const { service, api, getCache } = setup({ getSteam: async () => ({ apiKey: 'KEY', steamId }) });
    await service.tick();
    await service.idle();
    steamId = 'other';
    api.getOwnedGames.mockImplementation(async () => new Promise(() => undefined));
    await service.refresh(true);
    expect(getCache()).toMatchObject({ steamId: 'other' });
    expect((getCache() as { owned: object }).owned).not.toHaveProperty('a');
  });
  it('is unavailable when the friend list is private', async () => {
    const { service } = setup({}, { listPrivate: true });
    await service.tick();
    expect((await service.forGame('10', true)).status).toBe('unavailable');
  });

  it('stops loading friends’ games as soon as friends are turned off', async () => {
    let on = true;
    let release: () => void = () => undefined;
    const { service, api } = setup({ enabled: () => on });
    api.getOwnedGames.mockImplementationOnce(async () => {
      await new Promise<void>((r) => (release = r));
      return [];
    });
    await service.tick();
    on = false;
    await service.refresh(true);
    release();
    await service.idle();
    expect(api.getOwnedGames).toHaveBeenCalledTimes(1);
    expect(service.snapshot().state).toBe('disabled');
  });

  it('waits for every friend before answering during the first load, then tells the renderer', async () => {
    let release: () => void = () => undefined;
    const { service, api } = setup();
    api.getOwnedGames.mockImplementation(async (_k: string, id: string) => {
      if (id === 'b') await new Promise<void>((r) => (release = r));
      return [{ appId: '10', name: 'X', playtimeMinutes: 5, lastPlayed: null }];
    });
    const changed = vi.fn();
    service.on('changed', changed);
    await service.tick();
    await new Promise((r) => setTimeout(r, 0));
    expect((await service.forGame('10', false)).status).toBe('loading-games');
    changed.mockClear();
    release();
    await service.idle();
    expect((await service.forGame('10', false)).owners).toHaveLength(3);
    expect(changed).toHaveBeenCalled();
    expect(service.snapshot().gamesAt).toBeDefined();
  });

  it('answers « loading » before the very first pass instead of hiding the section', async () => {
    const { service } = setup();
    expect((await service.forGame('10', false)).status).toBe('loading-games');
  });

  it('ignores friend games stored for an account that is no longer current', async () => {
    const { service, getCache } = setup();
    await service.tick();
    await service.idle();
    await service.storeOwned('a', [{ appId: '77', playtimeMinutes: 1, lastPlayed: null }], 'someone-else');
    expect(JSON.stringify(getCache())).not.toContain('"77"');
    await service.storeOwned('a', [{ appId: '77', playtimeMinutes: 1, lastPlayed: null }], 'me');
    expect(JSON.stringify(getCache())).toContain('"77"');
  });
});

describe('FriendsService activity history and overview', () => {
  it('records recent games and builds events between two daily readings', async () => {
    let history: unknown = null;
    let minutes = 600;
    const { service, api, advance } = setup({
      readHistory: async () => history,
      writeHistory: async (v) => {
        history = JSON.parse(JSON.stringify(v));
      },
    });
    api.getOwnedGames.mockImplementation(async (_k: string, id: string) => (id === 'c' ? 'private' : [{ appId: '10', name: 'X', playtimeMinutes: id === 'a' ? minutes : 0, lastPlayed: null }]));
    (service as unknown as { deps: { api: Record<string, unknown> } }).deps.api.getRecentlyPlayed = async () => [{ appId: '10', name: 'X', minutes2Weeks: 45, playtimeMinutes: minutes }];
    await service.tick();
    await service.idle();
    let ov = await service.overview();
    expect(ov.status).toBe('ok');
    expect(ov.events).toEqual([]);
    expect(ov.friends.find((f) => f.presence.steamId === 'a')).toMatchObject({ games: [['10', 600]], recent: [{ appId: '10', minutes2Weeks: 45 }] });
    // Nom du jeu le plus joué (titre « Le fidèle ») ; aucun pour un ami qui n'a rien lancé.
    expect(ov.friends.find((f) => f.presence.steamId === 'a')?.topGameName).toBe('X');
    expect(ov.friends.find((f) => f.presence.steamId === 'b')?.topGameName).toBeUndefined();
    expect(ov.friends.find((f) => f.presence.steamId === 'c')).toMatchObject({ games: 'private', recent: 'private' });

    minutes = 900;
    advance(25 * 60 * 60_000);
    await service.tick();
    await service.idle();
    ov = await service.overview();
    expect(ov.events).toEqual([expect.objectContaining({ friendId: 'a', kind: 'session', appId: '10', minutes: 300 })]);
    expect((history as { events: unknown[] }).events).toHaveLength(1);
  });

  it('passes the friendship date along for anniversaries', async () => {
    const { service, api } = setup();
    const list: { steamId: string; since: string | null }[] = [
      { steamId: 'a', since: '2021-12-20T20:00:00.000Z' },
      { steamId: 'b', since: null },
      { steamId: 'c', since: null },
    ];
    api.getFriendList.mockResolvedValue(list as never);
    await service.tick();
    await service.idle();
    const ov = await service.overview();
    expect(ov.friends.find((f) => f.presence.steamId === 'a')?.friendSince).toBe('2021-12-20T20:00:00.000Z');
    expect(ov.friends.find((f) => f.presence.steamId === 'b')).not.toHaveProperty('friendSince');
  });

  it('is unavailable when disabled, demo data in demo mode', async () => {
    expect((await setup({ enabled: () => false }).service.overview()).status).toBe('unavailable');
    const demo = await setup({ isDemo: async () => true }).service.overview();
    expect(demo.status).toBe('ok');
    expect(demo.events.length).toBeGreaterThan(5);
    expect(demo.friends.find((f) => f.presence.steamId === 'demo-karim')).toMatchObject({ friendSince: expect.any(String), topGameName: 'ELDEN RING' });
  });

  it('does not let a profile visit split a long session, and restarts from an old baseline without a burst', async () => {
    let history: unknown = null;
    let minutes = 600;
    const writes = vi.fn(async (v: unknown) => {
      history = JSON.parse(JSON.stringify(v));
    });
    const { service, api, advance } = setup({ readHistory: async () => history, writeHistory: writes });
    api.getOwnedGames.mockImplementation(async (_k: string, id: string) => [{ appId: '10', name: 'X', playtimeMinutes: id === 'a' ? minutes : 0, lastPlayed: null }]);
    await service.tick();
    await service.idle();
    await service.flushHistory();
    // Écritures regroupées : une seule pour les 3 amis du premier relevé.
    expect(writes).toHaveBeenCalledTimes(1);

    minutes = 690;
    await service.storeOwned('a', [{ appId: '10', name: 'X', playtimeMinutes: 690, lastPlayed: null }], 'me');
    minutes = 780;
    advance(25 * 60 * 60_000);
    await service.tick();
    await service.idle();
    let ov = await service.overview();
    expect(ov.events).toEqual([expect.objectContaining({ friendId: 'a', kind: 'session', minutes: 180 })]);

    // 8 jours sans relevé : nouveau point de départ, pas d'événement.
    minutes = 5000;
    advance(8 * 24 * 60 * 60_000);
    await service.tick();
    await service.idle();
    ov = await service.overview();
    expect(ov.events.filter((e) => e.minutes === 5000 - 780)).toEqual([]);
  });
});

describe('FriendsService — surnoms et noms donnés', () => {
  it('affiche le surnom Steam avec le pseudo à côté', async () => {
    const { service } = setup({ names: () => ({ nicknames: new Map([['a', 'Kiki']]), cards: new Map() }) });
    await service.tick();
    const a = service.snapshot().friends.find((f) => f.steamId === 'a')!;
    expect(a).toMatchObject({ name: 'Kiki', personaName: 'A' });
    expect(service.snapshot().friends.find((f) => f.steamId === 'b')).not.toHaveProperty('personaName');
  });

  it('préfère le nom donné dans ArcadeX, sauf s’il est le pseudo actuel', async () => {
    const cards = new Map([['a', 'Karim'], ['b', 'B']]);
    const { service } = setup({ names: () => ({ nicknames: new Map([['a', 'Kiki'], ['b', 'Bibi']]), cards }) });
    await service.tick();
    const byId = new Map(service.snapshot().friends.map((f) => [f.steamId, f]));
    expect(byId.get('a')!.name).toBe('Karim');
    expect(byId.get('b')!.name).toBe('Bibi');
  });

  it('refait les noms quand un surnom ou une fiche change, sans appel à Steam', async () => {
    let nick = new Map<string, string>();
    const { service, api } = setup({ names: () => ({ nicknames: nick, cards: new Map() }) });
    await service.tick();
    const changed = vi.fn();
    service.on('changed', changed);
    nick = new Map([['c', 'Cece']]);
    service.renamed();
    expect(service.snapshot().friends.find((f) => f.steamId === 'c')).toMatchObject({ name: 'Cece', personaName: 'C' });
    expect(changed).toHaveBeenCalledTimes(1);
    nick = new Map();
    service.renamed();
    expect(service.snapshot().friends.find((f) => f.steamId === 'c')).toMatchObject({ name: 'C' });
    expect(service.snapshot().friends.find((f) => f.steamId === 'c')).not.toHaveProperty('personaName');
    expect(api.getPlayerSummaries).toHaveBeenCalledTimes(1);
  });

  it('en démo aussi : le nom donné à une fiche remplace le pseudo, tout de suite', async () => {
    let cards = new Map<string, string>();
    const { service } = setup({ isDemo: async () => true, names: () => ({ nicknames: new Map(), cards }) });
    await service.tick();
    expect(service.snapshot().friends.find((f) => f.steamId === 'demo-lucas')).toMatchObject({ name: 'Lucas' });
    cards = new Map([['demo-lucas', 'Lulu']]);
    service.renamed();
    expect(service.snapshot().friends.find((f) => f.steamId === 'demo-lucas')).toMatchObject({ name: 'Lulu', personaName: 'Lucas' });
  });
});

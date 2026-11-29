import { describe, expect, it, vi } from 'vitest';
import { FriendProfileService, type FriendProfileDeps } from '../../src/main/friend-profile-service';
import type { OwnedEntry } from '../../src/main/friends-service';
import type { FriendPresence } from '../../src/shared/types';

const NOW = Date.parse('2026-11-29T12:00:00.000Z');

function setup(over: Partial<FriendProfileDeps> = {}, opts: { cached?: OwnedEntry } = {}) {
  const owned = new Map<string, OwnedEntry>();
  if (opts.cached) owned.set('k', opts.cached);
  const presences: Record<string, FriendPresence> = {
    k: { steamId: 'k', name: 'Karim', status: 'online', private: false },
    l: { steamId: 'l', name: 'Lucas', status: 'offline', private: false },
  };
  const friends = {
    currentAccount: () => 'me',
    isFriend: (id: string) => id === 'k' || id === 'l',
    friendIds: () => ['k', 'l'],
    presenceOf: (id: string) => presences[id],
    friendSinceOf: (id: string) => (id === 'k' ? '2017-09-02T20:00:00.000Z' : null),
    ownedEntry: (id: string) => owned.get(id),
    storeOwned: vi.fn(async (id: string, games: OwnedEntry['games'] | { appId: string; name?: string; playtimeMinutes: number; lastPlayed: string | null }[]) => {
      const e = { at: NOW, games: games as OwnedEntry['games'] };
      owned.set(id, e);
      return e;
    }),
    achievementsOf: vi.fn(async () => ({ unlocked: 3, total: 10 })),
    refresh: vi.fn(async () => ({ state: 'ok' as const, friends: [], updatedAt: null })),
  };
  const games = Array.from({ length: 20 }, (_, i) => ({ appId: String(100 + i), name: `G${i}`, playtimeMinutes: (20 - i) * 60, lastPlayed: null }));
  const api = {
    getPlayerSummaries: vi.fn(async () => [{ steamid: 'k', personaname: 'Karim', personastate: 1, communityvisibilitystate: 3, avatarfull: 'https://a/full.jpg', timecreated: 1368554400, loccountrycode: 'FR' }]),
    getSteamLevel: vi.fn(async () => 47),
    getBadges: vi.fn(async () => ({ count: 63, xp: 15870 })),
    getRecentlyPlayed: vi.fn(async () => [{ appId: '100', name: 'G0', minutes2Weeks: 30, playtimeMinutes: 1200 }]),
    getOwnedGames: vi.fn(async () => games),
    getFriendList: vi.fn(async () => [{ steamId: 'l', since: null }, { steamId: 'stranger', since: null }]),
    getStoreGenres: vi.fn(async (appId: string) => (appId === '101' ? null : ['Action'])),
  };
  let genres: unknown = null;
  const deps: FriendProfileDeps = {
    getSteam: async () => ({ apiKey: 'KEY', steamId: 'me' }),
    enabled: () => true,
    isDemo: async () => false,
    friends: friends as unknown as FriendProfileDeps['friends'],
    api,
    readGenres: async () => genres,
    writeGenres: vi.fn(async (v) => {
      genres = JSON.parse(JSON.stringify(v));
    }),
    now: () => NOW,
    ...over,
  };
  return { service: new FriendProfileService(deps), api, friends, deps };
}

describe('FriendProfileService.profile', () => {
  it('assembles identity, level, badges, recent games, games and common friends', async () => {
    const { service, friends } = setup();
    const p = (await service.profile('k'))!;
    expect(p.presence).toMatchObject({ name: 'Karim', status: 'online' });
    expect(p).toMatchObject({ avatarFull: 'https://a/full.jpg', country: 'FR', level: 47, badges: 63, xp: 15870, friendSince: '2017-09-02T20:00:00.000Z' });
    expect(p.createdAt).toBe(new Date(1368554400 * 1000).toISOString());
    expect(Array.isArray(p.games) && p.games[0]).toMatchObject({ appId: '100', name: 'G0' });
    expect(p.commonFriends).toEqual([expect.objectContaining({ steamId: 'l', name: 'Lucas' })]);
    expect(friends.storeOwned).toHaveBeenCalledTimes(1);
  });
  it('reuses fresh cached games that have names', async () => {
    const { service, api } = setup({}, { cached: { at: NOW - 10 * 60_000, games: [{ appId: '1', name: 'X', playtimeMinutes: 5, lastPlayed: null }] } });
    await service.profile('k');
    expect(api.getOwnedGames).not.toHaveBeenCalled();
  });
  it('reloads cached games without names or older than an hour', async () => {
    const noName = setup({}, { cached: { at: NOW - 60_000, games: [{ appId: '1', playtimeMinutes: 5, lastPlayed: null }] } });
    await noName.service.profile('k');
    expect(noName.api.getOwnedGames).toHaveBeenCalledTimes(1);
    const old = setup({}, { cached: { at: NOW - 2 * 60 * 60_000, games: [{ appId: '1', name: 'X', playtimeMinutes: 5, lastPlayed: null }] } });
    await old.service.profile('k');
    expect(old.api.getOwnedGames).toHaveBeenCalledTimes(1);
  });
  it('reports private parts and unknown parts separately', async () => {
    const { service, api } = setup();
    api.getOwnedGames.mockResolvedValueOnce('private' as never);
    api.getFriendList.mockResolvedValueOnce('private' as never);
    api.getSteamLevel.mockRejectedValueOnce(new Error('net'));
    api.getRecentlyPlayed.mockRejectedValueOnce(new Error('net'));
    const p = (await service.profile('k'))!;
    expect(p.games).toBe('private');
    expect(p.commonFriends).toBe('private');
    expect(p.level).toBeNull();
    expect(p.recent).toBeNull();
  });
  it('hides account age and country of a private profile', async () => {
    const { service, api } = setup();
    api.getPlayerSummaries.mockResolvedValueOnce([{ steamid: 'k', personaname: 'Karim', personastate: 0, communityvisibilitystate: 1, timecreated: 1, loccountrycode: 'FR' }] as never);
    const p = (await service.profile('k'))!;
    expect(p.createdAt).toBeUndefined();
    expect(p.country).toBeUndefined();
  });
  it('returns null for a non-friend, when disabled or unconfigured — without calling Steam', async () => {
    for (const [s, id] of [[setup(), 'stranger'], [setup({ enabled: () => false }), 'k'], [setup({ getSteam: async () => null }), 'k']] as const) {
      expect(await s.service.profile(id)).toBeNull();
      expect(s.api.getPlayerSummaries).not.toHaveBeenCalled();
    }
  });
  it('serves the demo profiles in demo mode', async () => {
    const { service, api } = setup({ isDemo: async () => true });
    const p = (await service.profile('demo-karim'))!;
    expect(p.presence.name).toBe('Karim');
    expect((await service.profile('demo-tom'))!.games).toBe('private');
    expect(api.getPlayerSummaries).not.toHaveBeenCalled();
  });
});

describe('FriendProfileService.profileExtras', () => {
  it('looks up genres for at most 15 games I do not own, achievements for the top 8', async () => {
    const { service, api, friends } = setup();
    await service.profile('k');
    const x = await service.profileExtras('k', ['100', '102'], 'genres');
    expect(friends.achievementsOf).not.toHaveBeenCalled();
    expect(api.getStoreGenres).toHaveBeenCalledTimes(15);
    expect(api.getStoreGenres.mock.calls.map((c) => c[0])).not.toContain('100');
    expect(x.genres['103']).toEqual(['Action']);
    expect(x.genres['101']).toBeUndefined();
    const a = await service.profileExtras('k', ['100', '102'], 'achievements');
    expect(api.getStoreGenres).toHaveBeenCalledTimes(15);
    expect(friends.achievementsOf).toHaveBeenCalledTimes(8);
    expect(Object.keys(a.achievements)).toHaveLength(8);
    expect(a.achievements['100']).toEqual({ unlocked: 3, total: 10 });
  });
  it('keeps genres on disk and does not ask the store again', async () => {
    const { service, api, deps } = setup();
    await service.profile('k');
    await service.profileExtras('k', [], 'genres');
    expect(deps.writeGenres).toHaveBeenCalled();
    const again = new FriendProfileService(deps);
    api.getStoreGenres.mockClear();
    await again.profileExtras('k', [], 'genres');
    expect(api.getStoreGenres).not.toHaveBeenCalled();
  });
  it('returns nothing for a private library', async () => {
    const { service, api } = setup();
    api.getOwnedGames.mockResolvedValueOnce('private' as never);
    await service.profile('k');
    expect(await service.profileExtras('k', [], 'genres')).toEqual({ genres: {}, achievements: {} });
    expect(await service.profileExtras('k', [], 'achievements')).toEqual({ genres: {}, achievements: {} });
    expect(api.getStoreGenres).not.toHaveBeenCalled();
  });

  it('stops asking the store after 25 s (busy store), keeping what it found', async () => {
    let t = NOW;
    const { service, api } = setup({ now: () => t });
    await service.profile('k');
    api.getStoreGenres.mockImplementation(async () => {
      t += 10_000;
      return ['Action'];
    });
    const x = await service.profileExtras('k', [], 'genres');
    expect(api.getStoreGenres).toHaveBeenCalledTimes(3);
    expect(Object.keys(x.genres)).toHaveLength(3);
  });
});

describe('account switch during a profile load', () => {
  it('passes the account the games were asked for', async () => {
    const { service, friends } = setup();
    await service.profile('k');
    expect(friends.storeOwned).toHaveBeenCalledWith('k', expect.any(Array), 'me');
  });
});

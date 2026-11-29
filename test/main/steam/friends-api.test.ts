import { afterEach, describe, expect, it, vi } from 'vitest';
import { getBadges, getFriendList, getPlayerSummaries, getRecentlyPlayed, getStoreGenres, getSteamLevel } from '../../../src/main/steam/friends-api';
import { RateLimiter } from '../../../src/main/http';

const KEY = '0123456789ABCDEF0123456789ABCDEF';
afterEach(() => vi.unstubAllGlobals());

describe('getFriendList', () => {
  it('returns friends with their friendship date', async () => {
    const fn = vi.fn(async () => new Response(JSON.stringify({ friendslist: { friends: [{ steamid: '1', relationship: 'friend', friend_since: 1700000000 }, { steamid: '2', relationship: 'friend', friend_since: 0 }] } })));
    vi.stubGlobal('fetch', fn);
    expect(await getFriendList(KEY, '9')).toEqual([
      { steamId: '1', since: new Date(1700000000 * 1000).toISOString() },
      { steamId: '2', since: null },
    ]);
    expect(String((fn.mock.calls[0] as unknown[])[0])).toContain('relationship=friend');
  });
  it('reports a private friend list on 401', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('x', { status: 401 })));
    expect(await getFriendList(KEY, '9')).toBe('private');
  });
  it('treats a refused key (403) as an error, not a private list', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('x', { status: 403 })));
    await expect(getFriendList(KEY, '9')).rejects.toThrow();
  });
  it('never leaks the key in errors', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('x', { status: 500 })));
    const err = await getFriendList(KEY, '9').catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).not.toContain(KEY);
  });
});

describe('getPlayerSummaries', () => {
  it('asks Steam by batches of 100', async () => {
    const fn = vi.fn(async (url: string) => {
      const ids = new URL(url).searchParams.get('steamids')!.split(',');
      return new Response(JSON.stringify({ response: { players: ids.map((steamid) => ({ steamid })) } }));
    });
    vi.stubGlobal('fetch', fn);
    const ids = Array.from({ length: 230 }, (_, i) => String(i));
    const out = await getPlayerSummaries(KEY, ids);
    expect(out).toHaveLength(230);
    expect(fn.mock.calls.map((c) => new URL(String(c[0])).searchParams.get('steamids')!.split(',').length)).toEqual([100, 100, 30]);
  });
  it('makes no call without ids', async () => {
    const fn = vi.fn();
    vi.stubGlobal('fetch', fn);
    expect(await getPlayerSummaries(KEY, [])).toEqual([]);
    expect(fn).not.toHaveBeenCalled();
  });
});

describe('profile calls', () => {
  const json = (v: unknown) => vi.fn(async () => new Response(JSON.stringify(v)));
  it('reads level and badges', async () => {
    vi.stubGlobal('fetch', json({ response: { player_level: 42 } }));
    expect(await getSteamLevel(KEY, '1')).toBe(42);
    vi.stubGlobal('fetch', json({ response: {} }));
    expect(await getSteamLevel(KEY, '1')).toBeNull();
    vi.stubGlobal('fetch', json({ response: { badges: [{}, {}, {}], player_xp: 1234 } }));
    expect(await getBadges(KEY, '1')).toEqual({ count: 3, xp: 1234 });
    vi.stubGlobal('fetch', json({ response: {} }));
    expect(await getBadges(KEY, '1')).toBeNull();
  });
  it('reads recent games, private or empty', async () => {
    vi.stubGlobal('fetch', json({ response: { total_count: 1, games: [{ appid: 10, name: 'X', playtime_2weeks: 30, playtime_forever: 600 }] } }));
    expect(await getRecentlyPlayed(KEY, '1')).toEqual([{ appId: '10', name: 'X', minutes2Weeks: 30, playtimeMinutes: 600 }]);
    vi.stubGlobal('fetch', json({ response: { total_count: 0 } }));
    expect(await getRecentlyPlayed(KEY, '1')).toEqual([]);
    vi.stubGlobal('fetch', json({ response: {} }));
    expect(await getRecentlyPlayed(KEY, '1')).toBe('private');
  });
  it('reads store genres through the limiter', async () => {
    const fn = json({ '10': { success: true, data: { genres: [{ description: 'Action' }, { description: 'Indépendant' }] } } });
    vi.stubGlobal('fetch', fn);
    expect(await getStoreGenres('10', new RateLimiter(0))).toEqual(['Action', 'Indépendant']);
    expect(String((fn.mock.calls[0] as unknown[])[0])).toContain('filters=genres');
    vi.stubGlobal('fetch', json({ '10': { success: false } }));
    expect(await getStoreGenres('10', new RateLimiter(0))).toBeNull();
    vi.stubGlobal('fetch', json({ '10': { success: true, data: [] } }));
    expect(await getStoreGenres('10', new RateLimiter(0))).toEqual([]);
  });
});

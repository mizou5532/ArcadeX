import { describe, expect, it } from 'vitest';
import { buildLeaderboards, diffFriendGames, friendsByApp, friendsScore, mergeEvents, recentSummary } from '../../src/shared/friends-hub';
import { demoFriendsOverview } from '../../src/shared/demo-friends';
import type { FriendEvent, FriendsOverview, Game } from '../../src/shared/types';

const AT = '2026-11-29T12:00:00.000Z';

describe('diffFriendGames', () => {
  it('uses the first reading as a baseline', () => {
    const r = diffFriendGames('k', undefined, [{ appId: '1', playtimeMinutes: 10 }], AT);
    expect(r.events).toEqual([]);
    expect(r.next).toEqual({ '1': 10 });
  });
  it('finds new games, first launches and long sessions', () => {
    const r = diffFriendGames(
      'k',
      { '1': 100, '2': 0, '3': 50 },
      [
        { appId: '1', name: 'A', playtimeMinutes: 230 },
        { appId: '2', name: 'B', playtimeMinutes: 15 },
        { appId: '3', name: 'C', playtimeMinutes: 100 },
        { appId: '4', name: 'D', playtimeMinutes: 0 },
        { appId: '5', name: 'E', playtimeMinutes: 60 },
      ],
      AT,
    );
    expect(r.events).toEqual([
      { friendId: 'k', kind: 'session', appId: '1', name: 'A', at: AT, minutes: 130 },
      { friendId: 'k', kind: 'first-play', appId: '2', name: 'B', at: AT, minutes: 15 },
      { friendId: 'k', kind: 'new-game', appId: '4', name: 'D', at: AT },
      { friendId: 'k', kind: 'new-game', appId: '5', name: 'E', at: AT },
      { friendId: 'k', kind: 'first-play', appId: '5', name: 'E', at: AT, minutes: 60 },
    ]);
  });
});

describe('mergeEvents', () => {
  it('keeps the newest first, at most 60 days and 300 events', () => {
    const now = Date.parse(AT);
    const e = (h: number): FriendEvent => ({ friendId: 'k', kind: 'new-game', appId: String(h), name: 'x', at: new Date(now - h * 3_600_000).toISOString() });
    const merged = mergeEvents([e(5), e(61 * 24)], [e(1)], now);
    expect(merged.map((x) => x.appId)).toEqual(['1', '5']);
    const many = Array.from({ length: 400 }, (_, i) => e(i));
    expect(mergeEvents(many, [], now)).toHaveLength(300);
  });
});

describe('friendsByApp and score', () => {
  const ov: FriendsOverview = {
    status: 'ok',
    events: [],
    friends: [
      { presence: { steamId: 'a', name: 'A', status: 'online', private: false }, games: [['1', 100], ['2', 0]], recent: null },
      { presence: { steamId: 'b', name: 'B', status: 'online', private: false, avatarUrl: 'https://x/b.jpg' }, games: [['1', 300]], recent: null },
      { presence: { steamId: 'c', name: 'C', status: 'offline', private: true }, games: 'private', recent: 'private' },
    ],
  };
  it('indexes friends who played each game, most hours first', () => {
    const m = friendsByApp(ov);
    expect(m.get('1')?.map((f) => f.steamId)).toEqual(['b', 'a']);
    expect(m.get('1')?.[0].avatarUrl).toBe('https://x/b.jpg');
    expect(m.has('2')).toBe(false);
    expect(friendsByApp({ ...ov, status: 'unavailable' }).size).toBe(0);
  });
  it('ranks by number of friends, then hours', () => {
    expect(friendsScore([{ steamId: 'a', name: 'A', minutes: 5 }, { steamId: 'b', name: 'B', minutes: 5 }])).toBeGreaterThan(friendsScore([{ steamId: 'a', name: 'A', minutes: 9000 }]));
    expect(friendsScore(undefined)).toBe(0);
  });
});

describe('buildLeaderboards', () => {
  const mine = (id: string, min: number, two = 0): Game =>
    ({ id: `steam:${id}`, platform: 'steam', platformId: id, title: id, installed: false, playtimeMinutes: min, playtime2Weeks: two, lastPlayed: null, achievements: null, art: {}, meta: null, collections: [], favorite: false }) as unknown as Game;
  it('ranks me with my friends, me excluded from affinity', () => {
    const boards = buildLeaderboards(demoFriendsOverview(new Date(AT)), [mine('1030300', 2406, 300), mine('367520', 100)], { name: 'Toi' });
    const total = boards.find((b) => b.id === 'total')!;
    expect(total.rows[0].name).toBe('Karim');
    expect(total.rows.some((r) => r.me && r.value === 2506)).toBe(true);
    expect(total.rows.some((r) => r.name === 'Tom')).toBe(false);
    const recent = boards.find((b) => b.id === 'recent')!;
    expect(recent.rows.find((r) => r.me)?.value).toBe(300);
    const aff = boards.find((b) => b.id === 'affinity')!;
    expect(aff.rows.some((r) => r.me)).toBe(false);
    expect(aff.rows.every((r) => r.value >= 0 && r.value <= 1)).toBe(true);
    for (const b of boards) expect([...b.rows].sort((x, y) => y.value - x.value).map((r) => r.value)).toEqual(b.rows.map((r) => r.value));
  });
});

describe('recentSummary', () => {
  it('sums the 2 weeks and names the main game', () => {
    expect(recentSummary([{ appId: '1', name: 'A', minutes2Weeks: 30, playtimeMinutes: 100 }, { appId: '2', name: 'B', minutes2Weeks: 90, playtimeMinutes: 100 }])).toEqual({ minutes: 120, topGame: 'B' });
    expect(recentSummary([])).toEqual({ minutes: 0, topGame: null });
    expect(recentSummary('private')).toBeNull();
  });
});

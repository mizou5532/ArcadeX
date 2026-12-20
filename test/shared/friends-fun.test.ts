import { describe, expect, it } from 'vitest';
import { anniversaries, daysAgo, defaultPicks, eventsByDay, funTitles, groupPicks, liveFriends, mySteamGame, pickableFriends, rivalries } from '../../src/shared/friends-fun';
import { demoFriendsOverview } from '../../src/shared/demo-friends';
import type { FriendEvent, FriendOverviewEntry, FriendPresence, FriendsOverview, Game } from '../../src/shared/types';

const NOW = new Date(2026, 11, 20, 15, 0, 0);

const game = (id: string, min: number, extra: Partial<Game> = {}): Game =>
  ({ id: `steam:${id}`, platform: 'steam', platformId: id, title: `Jeu ${id}`, installed: true, playtimeMinutes: min, lastPlayed: null, hidden: false, ...extra }) as unknown as Game;

const presence = (id: string, extra: Partial<FriendPresence> = {}): FriendPresence => ({ steamId: id, name: id.toUpperCase(), status: 'offline', private: false, ...extra });
const friend = (id: string, games: FriendOverviewEntry['games'], extra: Partial<FriendOverviewEntry> = {}, p: Partial<FriendPresence> = {}): FriendOverviewEntry => ({
  presence: presence(id, p),
  games,
  recent: null,
  ...extra,
});
const overview = (friends: FriendOverviewEntry[], events: FriendEvent[] = []): FriendsOverview => ({ status: 'ok', friends, events });

describe('liveFriends', () => {
  it('keeps friends in game, newest game first, unknown start last', () => {
    const o = overview([
      friend('a', null, {}, { status: 'ingame', inGameSince: '2026-12-20T10:00:00Z' }),
      friend('b', null, {}, { status: 'online' }),
      friend('c', null, {}, { status: 'ingame' }),
      friend('d', null, {}, { status: 'ingame', inGameSince: '2026-12-20T12:00:00Z' }),
    ]);
    expect(liveFriends(o).map((p) => p.steamId)).toEqual(['d', 'a', 'c']);
  });
});

describe('mySteamGame', () => {
  it('finds my visible Steam copy only', () => {
    const games = [game('1', 0, { hidden: true }), game('2', 0), { ...game('3', 0), platform: 'epic' } as Game];
    expect(mySteamGame(games, '1')).toBeUndefined();
    expect(mySteamGame(games, '2')?.id).toBe('steam:2');
    expect(mySteamGame(games, '3')).toBeUndefined();
    expect(mySteamGame(games, undefined)).toBeUndefined();
  });
});

describe('groupPicks', () => {
  const games = [game('1', 100), game('2', 50), game('3', 10), game('4', 0, { hidden: true }), game('5', 0)];
  const o = overview([
    friend('a', [['1', 60], ['2', 0], ['4', 10], ['5', 0]]),
    friend('b', [['1', 30], ['3', 600], ['4', 10]]),
    friend('p', 'private'),
  ]);

  it('lists games everyone owns, then games missing to one friend, by group hours', () => {
    const r = groupPicks(games, o, ['a', 'b']);
    expect(r.all.map((g) => [g.appId, g.minutes, g.missing])).toEqual([['1', 190, null]]);
    expect(r.missingOne.map((g) => [g.appId, g.missing])).toEqual([
      ['3', 'A'],
      ['2', 'B'],
      ['5', 'B'],
    ]);
  });
  it('ignores hidden games, private friends and an empty selection', () => {
    expect(groupPicks(games, o, []).all).toEqual([]);
    expect(groupPicks(games, o, ['p'])).toEqual({ all: [], missingOne: [] });
    expect(groupPicks(games, o, ['a', 'b']).all.some((g) => g.appId === '4')).toBe(false);
  });
  it('pre-ticks online friends first while the group still shares a game', () => {
    const o2 = overview([
      friend('off', [['1', 5]], {}, { status: 'offline' }),
      friend('on', [['2', 5]], {}, { status: 'online' }),
      friend('play', [['1', 5], ['2', 5]], {}, { status: 'ingame' }),
      friend('none', [['9', 5]], {}, { status: 'online' }),
    ]);
    expect(defaultPicks(games, o2)).toEqual(['play', 'on']);
    expect(defaultPicks([], o2)).toEqual([]);
  });
  it('only offers friends whose games are known', () => {
    expect(pickableFriends(o).map((f) => f.presence.steamId)).toEqual(['a', 'b']);
  });
});

describe('funTitles', () => {
  it('gives each title to one friend at most, above its threshold', () => {
    const many = Array.from({ length: 12 }, (_, i) => [String(100 + i), i < 9 ? 0 : 30] as [string, number]);
    const o = overview(
      [
        friend('nolife', [['1', 50_000]], { recent: [{ appId: '1', name: 'CS2', minutes2Weeks: 900, playtimeMinutes: 50_000 }] }),
        friend('loyal', [['1', 3000], ['2', 200]], { topGameName: 'Stardew', recent: [{ appId: '1', name: 'Stardew', minutes2Weeks: 30, playtimeMinutes: 3000 }] }),
        friend('collector', many),
        friend('explorer', [['9', 10]]),
      ],
      [
        { friendId: 'explorer', kind: 'new-game', appId: '7', name: 'X', at: '2026-12-15T10:00:00Z' },
        { friendId: 'explorer', kind: 'first-play', appId: '8', name: 'Y', at: '2026-12-18T10:00:00Z' },
        { friendId: 'explorer', kind: 'first-play', appId: '8', name: 'Y', at: '2026-12-19T10:00:00Z' },
        { friendId: 'collector', kind: 'new-game', appId: '6', name: 'Z', at: '2026-11-01T10:00:00Z' },
      ],
    );
    const t = funTitles(o, NOW);
    expect(t.map((x) => [x.id, x.friend.steamId])).toEqual([
      ['nolife', 'nolife'],
      ['explorer', 'explorer'],
      ['loyal', 'loyal'],
      ['collector', 'collector'],
    ]);
    expect(t[0]).toMatchObject({ value: 900, game: 'CS2' });
    expect(t[1]?.value).toBe(2);
    expect(t[2]).toMatchObject({ game: 'Stardew' });
    expect(t[3]).toMatchObject({ value: 0.75, count: 12 });
  });
  it('shows nothing when no one stands out', () => {
    expect(funTitles(overview([friend('a', [['1', 30]])]), NOW)).toEqual([]);
  });
});

describe('anniversaries', () => {
  it('finds friendships turning a year today and within 7 days, closest first', () => {
    const o = overview([
      friend('today', null, { friendSince: new Date(2021, 11, 20, 20).toISOString() }),
      friend('soon', null, { friendSince: new Date(2019, 11, 25).toISOString() }),
      friend('later', null, { friendSince: new Date(2019, 11, 30).toISOString() }),
      friend('new', null, { friendSince: new Date(2026, 11, 20).toISOString() }),
      friend('none', null),
    ]);
    expect(anniversaries(o, NOW).map((a) => [a.friend.steamId, a.years, a.inDays])).toEqual([
      ['today', 5, 0],
      ['soon', 7, 5],
    ]);
  });
  it('crosses the new year', () => {
    const o = overview([friend('jan', null, { friendSince: new Date(2020, 0, 2).toISOString() })]);
    expect(anniversaries(o, new Date(2026, 11, 30)).map((a) => [a.years, a.inDays])).toEqual([[7, 3]]);
  });
});

describe('rivalries', () => {
  it('finds close races of 5 h at most on common games', () => {
    const games = [game('1', 1000), game('2', 2000), game('3', 300), game('4', 5000)];
    const o = overview([friend('a', [['1', 1200], ['2', 1950], ['3', 400], ['4', 9000]]), friend('b', 'private')]);
    expect(rivalries(o, games).map((r) => [r.appId, r.kind, r.myMinutes, r.hisMinutes])).toEqual([
      ['2', 'threat', 2000, 1950],
      ['1', 'chase', 1000, 1200],
    ]);
  });
});

describe('eventsByDay', () => {
  it('groups events by local day and counts days ago', () => {
    const e = (at: Date): FriendEvent => ({ friendId: 'a', kind: 'new-game', appId: '1', name: 'x', at: at.toISOString() });
    const days = eventsByDay([e(new Date(2026, 11, 20, 10)), e(new Date(2026, 11, 20, 1)), e(new Date(2026, 11, 19, 23)), e(new Date(2026, 11, 16, 8))]);
    expect(days.map((d) => d.events.length)).toEqual([2, 1, 1]);
    expect(days.map((d) => daysAgo(d.date, NOW))).toEqual([0, 1, 4]);
  });
});

describe('demo overview', () => {
  it('fills every new card', () => {
    const o = demoFriendsOverview(NOW);
    expect(liveFriends(o).length).toBeGreaterThan(0);
    expect(funTitles(o, NOW).length).toBeGreaterThanOrEqual(3);
    expect(anniversaries(o, NOW).map((a) => [a.friend.name, a.years, a.inDays])[0]).toEqual(['Sarah', 5, 0]);
    expect(rivalries(o, []).length).toBe(0);
  });
});

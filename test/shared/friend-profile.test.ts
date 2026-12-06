import { describe, expect, it } from 'vitest';
import { affinityLabel, buildProfileStats, playerStyle } from '../../src/shared/friend-profile';
import type { FriendOwnedGame, FriendProfile, Game, Platform } from '../../src/shared/types';

const g = (appId: string, min: number, lastPlayed: string | null = null): FriendOwnedGame => ({ appId, name: `G${appId}`, playtimeMinutes: min, lastPlayed });
const mine = (appId: string, min: number, extra: Partial<Game> = {}): Game =>
  ({
    id: `steam:${appId}`, platform: 'steam', platformId: appId, title: `Mon ${appId}`, installed: false, playtimeMinutes: min, lastPlayed: null,
    achievements: null, art: {}, meta: null, collections: [], favorite: false, ...extra,
  }) as Game;
const profile = (games: FriendProfile['games'], over: Partial<FriendProfile> = {}): FriendProfile => ({
  presence: { steamId: 'k', name: 'Karim', status: 'online', private: false },
  level: 10, badges: 3, xp: 100, recent: [{ appId: '1', name: 'G1', minutes2Weeks: 90, playtimeMinutes: 600 }, { appId: '2', name: 'G2', minutes2Weeks: 30, playtimeMinutes: 60 }],
  games, commonFriends: [], ...over,
});

describe('buildProfileStats — lui seul', () => {
  const games = [g('1', 600, '2026-11-20T00:00:00Z'), g('2', 60, '2026-11-28T00:00:00Z'), g('3', 6000), g('4', 0), g('5', 30)];
  const s = buildProfileStats(profile(games), null, []);
  it('sums hours and counts games', () => {
    expect(s.totalMinutes).toBe(6690);
    expect(s.gameCount).toBe(5);
    expect(s.playedCount).toBe(4);
    expect(s.neverPlayedShare).toBeCloseTo(0.2);
    expect(s.avgMinutesPerPlayed).toBeCloseTo(6690 / 4);
    expect(s.topGame?.appId).toBe('3');
    expect(s.topGameShare).toBeCloseTo(6000 / 6690);
    expect(s.minutes2Weeks).toBe(120);
    expect(s.lastGame?.appId).toBe('2');
    expect(s.topGames.map((x) => x.appId)).toEqual(['3', '1', '2', '5']);
  });
  it('fills hour buckets', () => {
    expect(s.buckets).toEqual([
      { label: '< 1 h', count: 1 },
      { label: '1–10 h', count: 1 },
      { label: '10–50 h', count: 1 },
      { label: '50–100 h', count: 0 },
      { label: '100 h +', count: 1 },
    ]);
  });
  it('weights genres by hours, from my library or the store, ignoring technical categories', () => {
    const st = buildProfileStats(profile(games), { genres: { '3': ['RPG', 'Action'], '1': ['Steam Cloud'] }, achievements: {} }, [mine('2', 10, { meta: { genres: ['Action'], tags: [], screenshots: [], fetchedAt: '' } })]);
    expect(st.genres.map((x) => x.name)).toEqual(['Action', 'RPG']);
    expect(st.genres[0].minutes).toBe(6060);
    expect(st.genresCoverage).toBeCloseTo(6060 / 6690);
  });
  it('summarises achievements of his top games', () => {
    const st = buildProfileStats(profile(games), { genres: {}, achievements: { '3': { unlocked: 10, total: 10 }, '1': { unlocked: 5, total: 20 }, '2': null } }, []);
    expect(st.achievements).toEqual({ unlocked: 15, total: 30, avgRate: 0.625, perfect: 1, games: 2 });
  });
});

describe('buildProfileStats — par rapport à moi', () => {
  const his = [g('1', 600), g('2', 0), g('3', 300), g('9', 50)];
  const lib = [mine('1', 1200), mine('2', 0), mine('3', 0), mine('7', 400), mine('8', 0)];
  const s = buildProfileStats(profile(his), null, lib);
  it('finds common games, sorted by combined hours, and who leads', () => {
    expect(s.common.map((c) => c.appId)).toEqual(['1', '3', '2']);
    expect(s.common[0]).toMatchObject({ myMinutes: 1200, hisMinutes: 600, myGameId: 'steam:1', name: 'Mon 1' });
    expect(s.leads).toEqual({ his: 1, mine: 1 });
    expect(s.commonShareOfHis).toBeCloseTo(3 / 4);
    expect(s.commonShareOfMine).toBeCloseTo(3 / 5);
  });
  it('computes the Jaccard affinity and its label', () => {
    expect(s.affinity).toBeCloseTo(3 / 6);
    expect(s.affinityLabel).toBe('Goûts très proches');
    expect(affinityLabel(0.1)).toBe('Quelques points communs');
    expect(affinityLabel(0.09)).toBe('Goûts différents');
  });
  it('compares total hours by name', () => {
    expect(s.hoursComparison).toBe('Tu joues 1,7× plus que Karim');
    expect(buildProfileStats(profile([g('1', 4000)]), null, [mine('1', 1000)]).hoursComparison).toBe('Karim joue 4× plus que toi');
    expect(buildProfileStats(profile([g('1', 1000)]), null, [mine('1', 1050)]).hoursComparison).toBe('Vous jouez à peu près autant');
  });
  it('lists his tips, his games I lack and mine he lacks', () => {
    expect(s.tips.map((c) => c.appId)).toEqual(['3']);
    expect(s.hisNotMine.map((x) => x.appId)).toEqual(['9']);
    expect(s.mineNotHis.map((x) => x.platformId)).toEqual(['7']);
  });
  it('compares achievement rates on common games', () => {
    const st = buildProfileStats(profile(his), { genres: {}, achievements: { '1': { unlocked: 5, total: 10 } } }, [mine('1', 10, { achievements: { unlocked: 8, total: 10, recent: [] } })]);
    expect(st.achievementsCompared).toEqual([{ appId: '1', name: 'Mon 1', myGameId: 'steam:1', myRate: 0.8, hisRate: 0.5 }]);
  });
  it('ignores hidden games of mine, and an Epic id equal to his AppID (only Steam ids are AppIDs)', () => {
    const st = buildProfileStats(profile(his), null, [{ ...mine('1', 10), platform: 'epic' } as Game, mine('3', 10, { hidden: true })]);
    expect(st.common).toEqual([]);
  });
});

describe('private or unknown games', () => {
  it('reports unknown games without fake numbers', () => {
    const s = buildProfileStats(profile('private', { recent: 'private' }), null, [mine('1', 100)]);
    expect(s.gamesKnown).toBe(false);
    expect(s.minutes2Weeks).toBeNull();
    expect(s.affinity).toBe(0);
    expect(s.hoursComparison).toBeNull();
    expect(s.mineNotHis).toEqual([]);
  });
});

describe('playerStyle', () => {
  it('applies the first matching rule', () => {
    expect(playerStyle({ topGameShare: 0.5, neverPlayedShare: 0.9, playedCount: 40, avgAchievementRate: 0.9 }).label).toBe('Fidèle à un jeu');
    expect(playerStyle({ topGameShare: 0.2, neverPlayedShare: 0.9, playedCount: 40, avgAchievementRate: 0.6 }).label).toBe('Chasse aux succès');
    expect(playerStyle({ topGameShare: 0.2, neverPlayedShare: 0.5, playedCount: 40, avgAchievementRate: null }).label).toBe('Grande collection');
    expect(playerStyle({ topGameShare: 0.2, neverPlayedShare: 0.1, playedCount: 25, avgAchievementRate: 0.3 }).label).toBe('Touche-à-tout');
    expect(playerStyle({ topGameShare: 0.2, neverPlayedShare: 0.1, playedCount: 5, avgAchievementRate: null }).label).toBe('Profil équilibré');
  });
});

describe('buildProfileStats — mes copies des autres plateformes', () => {
  const named = (appId: string, name: string, min: number): FriendOwnedGame => ({ appId, name, playtimeMinutes: min, lastPlayed: null });
  const copy = (platform: Platform, title: string, min: number | null, extra: Partial<Game> = {}): Game =>
    ({ ...mine('x', 0), id: `${platform}:${title}`, platform, platformId: `${platform}-id`, title, playtimeMinutes: min, ...extra }) as Game;
  const W3 = 'The Witcher 3: Wild Hunt';
  const his = [named('292030', 'The Witcher® 3: Wild Hunt', 3000), named('10', 'Autre', 50)];

  it('matches my GOG copy to his Steam game by title', () => {
    const s = buildProfileStats(profile(his), null, [copy('gog', W3, 1200)]);
    expect(s.common).toEqual([{ appId: '292030', name: W3, myMinutes: 1200, hisMinutes: 3000, myGameId: `gog:${W3}`, myPlatform: 'gog' }]);
    expect(s.hisNotMine.map((x) => x.appId)).toEqual(['10']);
  });
  it('tags my Steam copies as Steam and prefers them to another copy', () => {
    const s = buildProfileStats(profile(his), null, [copy('gog', W3, 1200), mine('292030', 60)]);
    expect(s.common).toEqual([{ appId: '292030', name: 'Mon 292030', myMinutes: 60, hisMinutes: 3000, myGameId: 'steam:292030', myPlatform: 'steam' }]);
  });
  it('ignores a hidden copy and a different title', () => {
    expect(buildProfileStats(profile(his), null, [copy('gog', W3, 1200, { hidden: true }), copy('epic', 'The Witcher 2', 10)]).common).toEqual([]);
  });
  it('picks the installed copy, then the most played', () => {
    const lib = [copy('epic', W3, 50), copy('gog', W3, 10, { installed: true }), copy('xbox', W3, 900)];
    expect(buildProfileStats(profile(his), null, lib).common[0].myPlatform).toBe('gog');
    expect(buildProfileStats(profile(his), null, lib.slice(0, 1).concat(lib.slice(2))).common[0].myPlatform).toBe('xbox');
  });
  it('gives one copy of mine to one game of his: the one he plays most', () => {
    const skyrim = [named('72850', 'The Elder Scrolls V: Skyrim', 100), named('489830', 'The Elder Scrolls V: Skyrim Special Edition', 2000)];
    const s = buildProfileStats(profile(skyrim), null, [copy('gog', 'The Elder Scrolls V: Skyrim Special Edition', 300)]);
    expect(s.common.map((c) => c.appId)).toEqual(['489830']);
    expect(s.hisNotMine.map((x) => x.appId)).toEqual(['72850']);
  });
  it('compares achievements on Steam copies only', () => {
    const extras = { genres: {}, achievements: { '292030': { unlocked: 5, total: 10 } } };
    const s = buildProfileStats(profile(his), extras, [copy('gog', W3, 100, { achievements: { unlocked: 8, total: 10, recent: [] } })]);
    expect(s.common).toHaveLength(1);
    expect(s.achievementsCompared).toEqual([]);
  });
  it('raises the affinity and the shares with the match', () => {
    const s = buildProfileStats(profile(his), null, [copy('gog', W3, 1200), mine('20', 5)]);
    expect(s.affinity).toBeCloseTo(1 / 3);
    expect(s.commonShareOfHis).toBeCloseTo(1 / 2);
    expect(s.commonShareOfMine).toBeCloseTo(1 / 2);
  });
  it('keeps my unknown time on another platform unknown: no leader, no tip', () => {
    const s = buildProfileStats(profile(his), null, [copy('gog', W3, null), copy('epic', 'Autre', 0)]);
    expect(s.common.map((c) => [c.appId, c.myMinutes])).toEqual([['292030', null], ['10', 0]]);
    expect(s.leads).toEqual({ his: 1, mine: 0 });
    expect(s.tips.map((c) => c.appId)).toEqual(['10']);
  });
  it('sorts by our combined hours, my unknown time counting as none', () => {
    const s = buildProfileStats(profile([named('292030', W3, 100), named('20', 'Vingt', 50)]), null, [copy('gog', W3, null), mine('20', 1000)]);
    expect(s.common.map((c) => c.appId)).toEqual(['20', '292030']);
  });
  it('never matches my Steam copies by title: their AppID decides', () => {
    const skyrim = [named('72850', 'The Elder Scrolls V: Skyrim', 100), named('489830', 'The Elder Scrolls V: Skyrim Special Edition', 2000)];
    const s = buildProfileStats(profile(skyrim), null, [mine('489830', 300, { title: 'The Elder Scrolls V: Skyrim Special Edition' })]);
    expect(s.common.map((c) => c.appId)).toEqual(['489830']);
  });
  it('keeps the hours comparison and my totals on Steam', () => {
    const s = buildProfileStats(profile(his), null, [copy('gog', W3, 1200), mine('20', 5)]);
    expect(s.mine).toEqual({ totalMinutes: 5, gameCount: 1 });
    expect(s.mineNotHis.map((g) => g.id)).toEqual(['steam:20']);
  });
});

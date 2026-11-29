import { describe, expect, it } from 'vitest';
import type { Game } from '../../src/shared/types';
import {
  computeAchievementInsights, computeBadges, computeFunFacts, computeHabits, computeLibraryInsights, periodStats, presetPeriods,
} from '../../src/shared/insights';

const utcHour = (iso: string): [number, number] => { const d = new Date(iso); return [d.getUTCHours(), d.getUTCMinutes()]; };
function game(id: string, p: Partial<Game> = {}): Game {
  const [platform, platformId] = id.split(':') as [Game['platform'], string];
  return { id, platform, platformId, title: `Jeu ${platformId}`, installed: false, playtimeMinutes: 0, lastPlayed: null, achievements: null, art: {}, meta: null, collections: [], favorite: false, update: null, ...p };
}
const NOW = new Date('2026-11-28T12:00:00Z');
const activity = [
  { date: '2026-11-21', minutes: 60, games: ['steam:1'] }, // samedi
  { date: '2026-11-26', minutes: 30, games: ['steam:1'] },
  { date: '2026-11-27', minutes: 120, games: ['steam:1', 'steam:2'] },
  { date: '2026-11-28', minutes: 45, games: ['steam:2'] }, // samedi
  { date: '2026-10-03', minutes: 600, games: ['steam:2'] },
];
const sessions = [
  { gameId: 'steam:1', start: '2026-11-26T20:00:00Z', minutes: 30 },
  { gameId: 'steam:2', start: '2026-11-27T23:30:00Z', minutes: 120 }, // finit à 1 h 30
  { gameId: 'steam:2', start: '2026-11-28T20:15:00Z', minutes: 45 },
];

describe('stats avancées (n° 58 à 63)', () => {
  it('habitudes : jour préféré, séries, moyenne, mois record, heure habituelle, plus tardive', () => {
    const h = computeHabits(activity, sessions, NOW, utcHour);
    expect(h.favoriteWeekday?.day).toBe('samedi');
    expect(h.longestStreak).toEqual({ days: 3, from: '2026-11-26', to: '2026-11-28' });
    expect(h.currentStreak).toBe(3);
    expect(h.averageSession).toBe(65);
    expect(h.recordMonth).toEqual({ month: '2026-10', minutes: 600 });
    expect(h.usualHour).toBe(23);
    expect(h.latestSession?.start).toBe('2026-11-27T23:30:00Z');
  });

  it('bibliothèque : années, studios, jamais lancés, taux de finition', () => {
    const games = [
      game('steam:1', { playtimeMinutes: 600, status: 'completed', meta: { genres: [], tags: [], screenshots: [], fetchedAt: '', releaseYear: 2017, developer: 'Team Cherry' } }),
      game('steam:2', { playtimeMinutes: 0, meta: { genres: [], tags: [], screenshots: [], fetchedAt: '', releaseYear: 2025, developer: 'Team Cherry' } }),
      game('epic:A', { playtimeMinutes: 30, status: 'abandoned' }),
    ];
    const l = computeLibraryInsights(games);
    expect(l.byReleaseYear).toEqual([{ year: 2017, games: 1 }, { year: 2025, games: 1 }]);
    expect(l.topDevelopers[0]).toEqual({ name: 'Team Cherry', games: 2, minutes: 600 });
    expect(l).toMatchObject({ neverPlayed: 1, finished: 1, abandoned: 1, completionRate: 50, steam: 2, epic: 1 });
  });

  it('succès : moyenne, 100 %, presque finis, le plus rare', () => {
    const a = computeAchievementInsights([
      game('steam:1', { achievements: { unlocked: 10, total: 10, recent: [{ id: 'a', name: 'Rare', unlocked: true, globalPercent: 1.2, unlockedAt: '2026-11-20T10:00:00Z' }] } }),
      game('steam:2', { achievements: { unlocked: 9, total: 10, recent: [] } }),
      game('steam:3', { achievements: { unlocked: 0, total: 5, recent: [] } }),
    ]);
    expect(a).toMatchObject({ unlocked: 19, total: 25, averagePct: 95 });
    expect(a.perfect.map((g) => g.id)).toEqual(['steam:1']);
    expect(a.nearlyDone).toEqual([expect.objectContaining({ pct: 90, left: 1 })]);
    expect(a.rarest).toMatchObject({ name: 'Rare', percent: 1.2 });
  });

  it('stats loufoques et badges', () => {
    const games = [game('steam:1', { title: 'Hollow Knight', playtimeMinutes: 6000, installed: true, sizeOnDisk: 9e9 }), game('steam:2', { title: 'Hades', playtimeMinutes: 900 })];
    const facts = computeFunFacts(games, activity, sessions, utcHour);
    expect(facts.find((f) => f.id === 'world')!.text).toContain('115 h');
    expect(facts.find((f) => f.id === 'doudou')!.text).toContain('Hollow Knight');
    expect(facts.find((f) => f.id === 'night')!.text).toContain('1 h 30');
    expect(facts.find((f) => f.id === 'floppy')).toBeDefined();
    const badges = computeBadges(games, activity, sessions, utcHour);
    expect(badges.find((b) => b.id === 'centurion')).toMatchObject({ unlocked: true });
    expect(badges.find((b) => b.id === 'night')).toMatchObject({ unlocked: true });
    expect(badges.find((b) => b.id === 'streak')).toMatchObject({ unlocked: false, progress: { value: 3, goal: 7 } });
  });

  it('compare deux périodes', () => {
    const [cur, prev] = presetPeriods('month', NOW);
    expect(cur).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(prev).toEqual({ from: '2026-10-01', to: '2026-10-31' });
    const games = [game('steam:1', { addedAt: '2026-11-05T10:00:00Z' })];
    expect(periodStats(cur, games, activity, sessions)).toEqual({ minutes: 255, games: 2, sessions: 3, newGames: 1, achievements: 0, activeDays: 4 });
    expect(periodStats(prev, games, activity, sessions).minutes).toBe(600);
    expect(presetPeriods('week', NOW)[0]).toEqual({ from: '2026-11-23', to: '2026-11-29' });
  });
});

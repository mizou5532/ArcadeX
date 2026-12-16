import { describe, expect, it } from 'vitest';
import type { Game } from '../../src/shared/types';
import { setLanguage } from '../../src/shared/i18n';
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
    // N° 20 : le jour préféré suit la langue de l'interface.
    setLanguage('en');
    try {
      expect(computeHabits(activity, sessions, NOW, utcHour).favoriteWeekday?.day).toBe('Saturday');
    } finally {
      setLanguage('fr');
    }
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

  it('bibliothèque : compte les jeux de chaque plateforme présente, dans l’ordre du registre', () => {
    const l = computeLibraryInsights([game('riot:valorant'), game('steam:1'), game('xbox:Forza'), game('riot:lol')]);
    expect(l.byPlatform).toEqual([
      { platform: 'steam', games: 1 },
      { platform: 'xbox', games: 1 },
      { platform: 'riot', games: 2 },
    ]);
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

describe('durées et backlog (n° 64, 65)', () => {
  it('calcule la progression et le temps restant pour tout finir', async () => {
    const { beatProgress, computeBacklog } = await import('../../src/shared/insights');
    const m = (main: number) => ({ genres: [], tags: [], screenshots: [], fetchedAt: '', timeToBeat: { source: 'igdb' as const, main } });
    const games = [
      game('steam:1', { playtimeMinutes: 300, meta: m(600) }),
      game('steam:2', { playtimeMinutes: 0, meta: m(120) }),
      game('steam:3', { playtimeMinutes: 900, meta: m(600), status: 'completed' }),
      game('steam:4', { playtimeMinutes: 10 }),
    ];
    expect(beatProgress(games[0])).toBe(50);
    expect(beatProgress(games[3])).toBeNull();
    // Temps de jeu inconnu (null) : progression inconnue, jamais 0 % (audit m9).
    expect(beatProgress(game('steam:9', { playtimeMinutes: null, meta: m(600) }))).toBeNull();
    const b = computeBacklog(games, [{ date: '2026-11-20', minutes: 900, games: [] }], NOW);
    expect(b).toMatchObject({ games: 3, withDuration: 2, remainingMinutes: 420, dailyPace: 10 });
    expect(b.finishDate).toBe('2027-01-09'); // 420 min à 10 min par jour = 42 jours
    expect(b.shortest.map((x) => x.game.id)).toEqual(['steam:2', 'steam:1']);
  });
});

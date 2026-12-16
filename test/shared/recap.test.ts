import { describe, expect, it } from 'vitest';
import type { ActivityDay, Game } from '@shared/types';
import { buildYearRecap } from '@shared/recap';

function g(p: Partial<Game> & { id: string; title: string }): Game {
  return {
    platform: 'steam',
    platformId: p.id,
    installed: true,
    playtimeMinutes: 0,
    lastPlayed: null,
    achievements: null,
    art: {},
    meta: { genres: [], tags: [], screenshots: [], fetchedAt: '2026-01-01' },
    collections: [],
    favorite: false,
    update: null,
    ...p,
  };
}

describe('buildYearRecap (n° 44)', () => {
  it('agrège les jeux joués, le genre favori, les succès et le mois le plus actif pour une année', () => {
    const games: Game[] = [
      g({
        id: 'steam:1',
        title: 'Hades',
        playtimeMinutes: 600,
        lastPlayed: '2026-11-10T18:00:00Z',
        meta: { genres: ['Roguelite', 'Action'], tags: [], screenshots: [], fetchedAt: '2026-01-01' },
        achievements: {
          unlocked: 2,
          total: 10,
          recent: [
            { id: 'a1', name: 'Évasion', unlocked: true, unlockedAt: '2026-11-10T19:00:00Z', globalPercent: 4.2 },
            { id: 'a2', name: 'Ancien', unlocked: true, unlockedAt: '2025-03-01T10:00:00Z', globalPercent: 1.0 },
          ],
        },
      }),
      g({
        id: 'steam:2',
        title: 'Dead Cells',
        playtimeMinutes: 300,
        lastPlayed: '2026-11-12T18:00:00Z',
        meta: { genres: ['Roguelite'], tags: [], screenshots: [], fetchedAt: '2026-01-01' },
      }),
      g({
        id: 'steam:3',
        title: 'Ancien jeu',
        playtimeMinutes: 900,
        lastPlayed: '2024-05-01T12:00:00Z',
        meta: { genres: ['RPG'], tags: [], screenshots: [], fetchedAt: '2024-01-01' },
      }),
    ];
    const activity: ActivityDay[] = [
      { date: '2026-11-10', minutes: 90, games: ['steam:1'] },
      { date: '2026-11-12', minutes: 60, games: ['steam:2'] },
      { date: '2026-08-03', minutes: 30, games: ['steam:1'] },
    ];

    const recap = buildYearRecap(games, activity, 2026);
    expect(recap.year).toBe(2026);
    expect(recap.gamesPlayedCount).toBe(2);
    expect(recap.totalMinutes).toBe(180);
    expect(recap.estimatedFromTotal).toBe(false);
    expect(recap.activeDays).toBe(3);
    expect(recap.mostActiveMonth?.month).toBe(11);
    expect(recap.mostActiveMonth?.days).toBe(2);
    expect(recap.achievementsUnlocked).toBe(1);
    expect(recap.favoriteGenre).toEqual({ genre: 'Roguelite', count: 2 });
    expect(recap.topGames.map((t) => t.game.id)).toEqual(['steam:1', 'steam:2']);
    expect(recap.availableYears).toEqual([2026, 2024]);
  });

  it('un jour à 0 minute et sans jeu ne compte pas comme jour actif (audit m7)', () => {
    const recap = buildYearRecap([], [{ date: '2026-01-05', minutes: 0, games: [] }], 2026);
    expect(recap.activeDays).toBe(0);
    expect(recap.mostActiveMonth).toBeNull();
  });

  it('se replie sur playtimeMinutes si aucun historique quotidien n’est enregistré', () => {
    const games = [g({ id: 'steam:1', title: 'Celeste', playtimeMinutes: 240, lastPlayed: '2026-06-05T10:00:00Z' })];
    const recap = buildYearRecap(games, [], 2026);
    expect(recap.totalMinutes).toBe(240);
    expect(recap.estimatedFromTotal).toBe(true);
    expect(recap.gamesPlayedCount).toBe(1);
  });
});

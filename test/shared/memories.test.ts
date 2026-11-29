import { describe, expect, it } from 'vitest';
import { buildMemories } from '@shared/memories';
import type { ActivityDay, Game, PlaySession } from '@shared/types';

function makeGame(id: string, title: string, extra: Partial<Game> = {}): Game {
  return {
    id,
    platform: 'steam',
    platformId: id.split(':')[1] ?? id,
    title,
    installed: true,
    playtimeMinutes: 600,
    lastPlayed: null,
    achievements: null,
    art: {},
    meta: null,
    collections: [],
    favorite: false,
    update: null,
    ...extra,
  };
}

describe('buildMemories (n° 90)', () => {
  const now = new Date('2026-11-29T12:00:00Z');

  it('génère anniversaire, nostalgie, plus gros mois et plus longue session', () => {
    const games: Game[] = [
      makeGame('steam:1', 'Hollow Knight', {
        status: 'completed',
        lastPlayed: '2025-11-25T18:00:00Z',
        playtimeMinutes: 2400,
      }),
      makeGame('steam:2', 'Balatro', {
        lastPlayed: '2026-08-21T10:00:00Z', // 100 jours avant le 29 nov 12:00
        playtimeMinutes: 1800,
      }),
      makeGame('steam:3', 'Elden Ring', {
        lastPlayed: '2026-11-28T20:00:00Z',
        playtimeMinutes: 6000,
      }),
    ];
    const activity: ActivityDay[] = [
      { date: '2026-10-10', minutes: 180, games: ['steam:3'] },
      { date: '2026-10-12', minutes: 240, games: ['steam:3'] },
      { date: '2026-11-05', minutes: 90, games: ['steam:3'] },
    ];
    const sessions: (PlaySession & { gameId: string })[] = [
      { gameId: 'steam:3', start: '2026-10-12T19:00:00Z', minutes: 240 },
      { gameId: 'steam:2', start: '2026-08-21T18:00:00Z', minutes: 95 },
    ];

    const cards = buildMemories(games, activity, sessions, now);
    expect(cards.map((c) => c.kind)).toEqual(['anniversary', 'dormant', 'biggest-month', 'longest-session']);
    expect(cards[0].title).toBe('Il y a un an, tu finissais Hollow Knight');
    expect(cards[1].title).toBe('Ça fait 100 jours sans Balatro');
    expect(cards[2].title).toBe('Ton plus gros mois : octobre 2026');
    expect(cards[3].title).toMatch(/4.*h sur Elden Ring/);
  });

  it('renvoie une liste vide sans historique ni jeux dormants', () => {
    const games = [makeGame('steam:1', 'Récent', { lastPlayed: '2026-11-28T12:00:00Z', playtimeMinutes: 30 })];
    expect(buildMemories(games, [], [], now)).toEqual([]);
  });
});

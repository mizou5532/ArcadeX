import { describe, expect, it } from 'vitest';
import { buildRecommendations } from '../../src/shared/recommendations';
import type { FriendsOverview, Game } from '../../src/shared/types';

function makeGame(id: string, overrides: Partial<Game> = {}): Game {
  const [platform, platformId] = id.split(':') as ['steam' | 'epic', string];
  return {
    id,
    platform,
    platformId,
    title: id,
    installed: false,
    playtimeMinutes: 0,
    lastPlayed: null,
    art: {},
    update: null,
    achievements: null,
    meta: null,
    favorite: false,
    collections: [],
    ...overrides,
  };
}

describe('buildRecommendations (n° 78)', () => {
  it('propose des jeux de la bibliothèque proches des jeux notés 4-5★ et des genres favoris', () => {
    const games = [
      makeGame('steam:1145360', {
        title: 'Hades',
        playtimeMinutes: 1200,
        userRating: 5,
        meta: { genres: ['Action', 'Roguelike'], tags: [], screenshots: [], criticScore: 93, fetchedAt: '2026-01-01' },
      }),
      makeGame('steam:588650', {
        title: 'Dead Cells',
        playtimeMinutes: 0,
        meta: { genres: ['Action', 'Roguelike'], tags: [], screenshots: [], criticScore: 89, fetchedAt: '2026-01-01' },
      }),
      makeGame('steam:999', {
        title: 'Jeu de course',
        playtimeMinutes: 0,
        meta: { genres: ['Course'], tags: [], screenshots: [], criticScore: 80, fetchedAt: '2026-01-01' },
      }),
    ];

    const res = buildRecommendations(games);
    expect(res.headline).toBe('Parce que tu as aimé Hades');
    expect(res.items.map((x) => x.title)).toEqual(['Dead Cells']);
    expect(res.items[0].reason).toContain('Proche de Hades');
  });

  it('ajoute les jeux possédés/joués par les amis absents de la bibliothèque', () => {
    const games = [
      makeGame('steam:1145360', {
        title: 'Hades',
        playtimeMinutes: 600,
        meta: { genres: ['Action'], tags: [], screenshots: [], fetchedAt: '2026-01-01' },
      }),
    ];
    const overview: FriendsOverview = {
      status: 'ok',
      events: [],
      friends: [
        {
          presence: { steamId: 'f1', name: 'Léa', status: 'online', private: false },
          games: [['2379780', 420]],
          recent: [{ appId: '2379780', name: 'Balatro', minutes2Weeks: 180, playtimeMinutes: 420 }],
        },
        {
          presence: { steamId: 'f2', name: 'Tom', status: 'online', private: false },
          games: [['2379780', 300]],
          recent: [{ appId: '2379780', name: 'Balatro', minutes2Weeks: 90, playtimeMinutes: 300 }],
        },
      ],
    };

    const res = buildRecommendations(games, overview);
    expect(res.items.some((x) => x.kind === 'store' && x.title === 'Balatro')).toBe(true);
    const balatro = res.items.find((x) => x.title === 'Balatro')!;
    expect(balatro.reason).toBe('Joué par 2 amis (Léa, Tom)');
    expect(balatro.url).toBe('https://store.steampowered.com/app/2379780/');
  });
});

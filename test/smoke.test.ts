import { describe, it, expect } from 'vitest';
import type { Game } from '@shared/types';

describe('smoke', () => {
  it('construit un Game littéral', () => {
    const game: Game = {
      id: 'steam:1', platform: 'steam', platformId: '1', title: 'Test',
      installed: false, playtimeMinutes: null, lastPlayed: null,
      achievements: null, art: {}, meta: null, collections: [], favorite: false, update: null,
    };
    expect(game.id).toBe('steam:1');
  });
});

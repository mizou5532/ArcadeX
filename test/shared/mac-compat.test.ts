import { describe, expect, it } from 'vitest';
import { EMPTY_QUERY, isMacCompatible, queryGames } from '../../src/shared/library';
import type { Game } from '../../src/shared/types';

const g = (over: Partial<Game>): Game =>
  ({ id: 'steam:1', platform: 'steam', platformId: '1', title: 'X', installed: false, playtimeMinutes: 0, lastPlayed: null, achievements: null, art: {}, meta: null, collections: [], favorite: false, update: null, ...over }) as unknown as Game;
const meta = (mac: boolean) => ({ genres: [], tags: [], screenshots: [], fetchedAt: '', platforms: { windows: true, mac, linux: false } });

describe('compatibilité Mac', () => {
  it('prefers what the platform itself says, then the Steam store', () => {
    expect(isMacCompatible(g({ macSupport: false, meta: meta(true) }))).toBe(false);
    expect(isMacCompatible(g({ meta: meta(true) }))).toBe(true);
    expect(isMacCompatible(g({ meta: meta(false) }))).toBe(false);
    expect(isMacCompatible(g({}))).toBeNull();
  });
  it('treats a Steam game installed on this Mac as compatible', () => {
    expect(isMacCompatible(g({ installed: true, installPath: '/Users/h/Library/Application Support/Steam/steamapps/common/Hades', meta: meta(false) }))).toBe(true);
    expect(isMacCompatible(g({ installed: true, installPath: 'D:\SteamLibrary\steamapps\common\Hades', meta: meta(false) }))).toBe(false);
  });
  it('filters « Jouable sur ce Mac »', () => {
    const games = [g({ id: 'a', meta: meta(true) }), g({ id: 'b', meta: meta(false) }), g({ id: 'c' })];
    expect(queryGames(games, { ...EMPTY_QUERY, states: ['macCompatible'] }).map((x) => x.id)).toEqual(['a']);
  });
});

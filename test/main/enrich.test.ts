import { describe, expect, it, vi } from 'vitest';
import type { Game, GameMeta } from '../../src/shared/types';
import { enrichGame, needsEnrichment } from '../../src/main/enrich';
import { HttpError } from '../../src/main/http';
import type { IgdbClient } from '../../src/main/igdb/client';

const now = new Date('2026-11-28T00:00:00Z');
const game = (o: Partial<Game> = {}): Game => ({
  id: 'steam:1', platform: 'steam', platformId: '1', title: 'T', installed: false, playtimeMinutes: 0, lastPlayed: null,
  achievements: null, art: {}, meta: null, collections: [], favorite: false, update: null, ...o,
});
const meta = (o: Partial<GameMeta> = {}): GameMeta => ({ genres: [], tags: [], screenshots: [], fetchedAt: now.toISOString(), ...o });
const igdbWith = (r: unknown) => ({ findGame: vi.fn(async () => r) }) as unknown as IgdbClient;
const igdbMeta = { ...meta({ criticScore: 75, criticSource: 'igdb', genres: ['rpg', 'Indie'], tags: ['Co-op'], description: 'D', developer: 'Dev', releaseYear: 2020, screenshots: ['s'] }), art: { cover: 'c', hero: 'h' } };

describe('needsEnrichment', () => {
  it('true when meta null or older than 7 days', () => {
    expect(needsEnrichment(game(), now)).toBe(true);
    expect(needsEnrichment(game({ meta: meta({ fetchedAt: new Date(+now - 3 * 864e5).toISOString() }) }), now)).toBe(false);
    expect(needsEnrichment(game({ meta: meta({ fetchedAt: new Date(+now - 8 * 864e5).toISOString() }) }), now)).toBe(true);
  });
});

describe('enrichGame', () => {
  it('keeps the Metacritic score and skips IGDB when Steam already has one', async () => {
    const igdb = igdbWith(igdbMeta);
    const g = await enrichGame(game(), { steamDetails: async () => meta({ criticScore: 89, criticSource: 'metacritic' }), igdb }, now);
    expect(g.meta!.criticScore).toBe(89);
    expect(g.meta!.criticSource).toBe('metacritic');
    expect(igdb.findGame).not.toHaveBeenCalled();
  });

  it('fills from IGDB, unions genres, only fills empty art', async () => {
    const g = await enrichGame(
      game({ art: { cover: 'mine' } }),
      { steamDetails: async () => meta({ genres: ['RPG'], description: 'steam' }), igdb: igdbWith(igdbMeta) }, now,
    );
    expect(g.meta).toMatchObject({ criticScore: 75, criticSource: 'igdb', genres: ['RPG', 'Indie'], tags: ['Co-op'], description: 'steam', developer: 'Dev', releaseYear: 2020, screenshots: ['s'] });
    expect(g.art).toEqual({ cover: 'mine', hero: 'h' });
  });

  it('Epic without IGDB has no criticScore', async () => {
    const g = await enrichGame(game({ platform: 'epic', id: 'epic:x' }), { steamDetails: vi.fn(), igdb: null }, now);
    expect(g.meta?.criticScore).toBeUndefined();
    expect(g.meta).toBeNull();
  });

  it("Epic : reprend la fiche Steam du même jeu, sans le prix Steam (A1)", async () => {
    const steamDetails = vi.fn(async () => meta({ description: 'desc steam', releaseYear: 2015, genres: ['Aventure'], price: { final: 999, currency: 'EUR' } as never }));
    const g = await enrichGame(game({ platform: 'epic', id: 'epic:x', title: 'Tales' }), { steamDetails, igdb: null, steamSearch: async (t) => (t === 'Tales' ? '330830' : null) }, now);
    expect(steamDetails).toHaveBeenCalledWith('330830');
    expect(g.meta).toMatchObject({ description: 'desc steam', releaseYear: 2015, genres: ['Aventure'] });
    expect(g.meta).not.toHaveProperty('price');
    const none = game({ platform: 'epic', id: 'epic:y' });
    expect(await enrichGame(none, { steamDetails, igdb: null, steamSearch: async () => null }, now)).toBe(none);
  });

  it("Epic : ne reprend pas l'année d'une autre édition au titre plus long (GTA V → Enhanced)", async () => {
    const steamDetails = vi.fn(async () => meta({ description: 'desc', releaseYear: 2025, genres: ['Action'] }));
    const g = await enrichGame(game({ platform: 'epic', id: 'epic:gta', title: 'Grand Theft Auto V' }), { steamDetails, igdb: null, steamSearch: async () => ({ appId: '3240220', exact: false }) }, now);
    expect(g.meta).toMatchObject({ description: 'desc', genres: ['Action'] });
    expect(g.meta?.releaseYear).toBeUndefined();
    const exact = await enrichGame(game({ platform: 'epic', id: 'epic:t', title: 'Tales' }), { steamDetails, igdb: null, steamSearch: async () => ({ appId: '1', exact: true }) }, now);
    expect(exact.meta?.releaseYear).toBe(2025);
  });

  it('IGDB HttpError returns the game unchanged', async () => {
    const orig = game();
    const igdb = { findGame: vi.fn(async () => { throw new HttpError(0, 'net'); }) } as unknown as IgdbClient;
    expect(await enrichGame(orig, { steamDetails: async () => meta(), igdb }, now)).toBe(orig);
  });

  it('Steam HttpError returns the game unchanged', async () => {
    const orig = game();
    const r = await enrichGame(orig, { steamDetails: async () => { throw new HttpError(429, 'x'); }, igdb: igdbWith(igdbMeta) }, now);
    expect(r).toBe(orig);
  });

  it('both sources empty keeps meta null', async () => {
    const orig = game();
    const r = await enrichGame(orig, { steamDetails: async () => null, igdb: igdbWith(null) }, now);
    expect(r.meta).toBeNull();
  });

  it('non-Http errors propagate', async () => {
    await expect(enrichGame(game(), { steamDetails: async () => { throw new Error('boom'); }, igdb: null }, now)).rejects.toThrow('boom');
  });
});

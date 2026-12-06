import { describe, expect, it } from 'vitest';
import {
  applySmartCollections,
  describeSmartRules,
  matchesSmartCollection,
  mergeSmartCollectionInfos,
  sanitizeSmartRules,
} from '../../src/shared/smart-collections';
import type { Game, SmartCollection } from '../../src/shared/types';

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

describe('smart-collections (n° 88)', () => {
  it('évalue les règles combinées (genre + jamais lancé + durée max)', () => {
    const shortUnplayed = makeGame('steam:1', {
      meta: { genres: ['Indé', 'Aventure'], tags: [], screenshots: [], timeToBeat: { main: 6, source: 'igdb' }, fetchedAt: '2026-01-01' },
    });
    const longUnplayed = makeGame('steam:2', {
      meta: { genres: ['Indé', 'RPG'], tags: [], screenshots: [], timeToBeat: { main: 45, source: 'igdb' }, fetchedAt: '2026-01-01' },
    });
    const played = makeGame('steam:3', {
      playtimeMinutes: 120,
      lastPlayed: '2026-01-10T00:00:00Z',
      meta: { genres: ['Indé'], tags: [], screenshots: [], timeToBeat: { main: 5, source: 'igdb' }, fetchedAt: '2026-01-01' },
    });

    const rules = { genre: 'Indé', neverPlayed: true, maxHoursToBeat: 10 };
    expect(matchesSmartCollection(shortUnplayed, rules)).toBe(true);
    expect(matchesSmartCollection(longUnplayed, rules)).toBe(false);
    expect(matchesSmartCollection(played, rules)).toBe(false);
    expect(describeSmartRules(rules)).toBe('Indé · Jamais lancé · ≤ 10 h');
  });

  it('évalue succès 100 %, note minimale, soirée entre amis et applique sans doublon', () => {
    const perfect = makeGame('steam:10', {
      userRating: 5,
      achievements: { unlocked: 30, total: 30, recent: [] },
      collections: ['Favoris'],
    });
    const party = makeGame('steam:11', {
      installed: true,
      meta: { genres: ['Action'], tags: ['Écran partagé'], screenshots: [], fetchedAt: '2026-01-01' },
    });
    const smart: SmartCollection[] = [
      { id: 's1', name: '100 %', rules: { completedAchievements: true, minRating: 4 } },
      { id: 's2', name: 'Soirée', rules: { localCoop: true, installed: true } },
      { id: 's3', name: 'Vide', rules: { platform: 'epic', status: 'abandoned' } },
    ];

    const enriched = applySmartCollections([perfect, party], smart);
    expect(enriched[0].collections).toEqual(['Favoris', '100 %']);
    expect(enriched[1].collections).toEqual(['Soirée']);

    const infos = mergeSmartCollectionInfos(
      [
        { name: 'Favoris', count: 1 },
        { name: '100 %', count: 1 },
        { name: 'Soirée', count: 1 },
      ],
      smart,
      { Vide: { color: 'cyan' } },
    );
    expect(infos.find((c) => c.name === '100 %')).toMatchObject({ smart: true, smartId: 's1' });
    expect(infos.find((c) => c.name === 'Vide')).toEqual({ name: 'Vide', count: 0, color: 'cyan', smart: true, smartId: 's3' });
  });

  it('accepte une règle de plateforme pour toutes les plateformes connues', () => {
    expect(sanitizeSmartRules({ platform: 'riot' })).toEqual({ platform: 'riot' });
    expect(sanitizeSmartRules({ platform: 'manual' })).toEqual({ platform: 'manual' });
    expect(sanitizeSmartRules({ platform: 'toString' })).toEqual({});
    expect(describeSmartRules({ platform: 'riot', installed: true })).toBe('Riot Games · Installé');
    expect(matchesSmartCollection(makeGame('riot:valorant'), { platform: 'riot' })).toBe(true);
    expect(matchesSmartCollection(makeGame('xbox:Forza'), { platform: 'riot' })).toBe(false);
  });

  it('nettoie les règles invalides', () => {
    expect(sanitizeSmartRules({ platform: 'bogus', minRating: 9, maxHoursToBeat: -5, installed: true, genre: '  RPG ' })).toEqual({
      installed: true,
      genre: 'RPG',
    });
  });
});

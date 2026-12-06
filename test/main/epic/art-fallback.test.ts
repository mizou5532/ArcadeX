import { describe, expect, it } from 'vitest';
import type { Game } from '@shared/types';
import { borrowTwinArt, gamesNeedingArt, matchTitle, normalizeTitle, searchSteamArt } from '../../../src/main/epic/art-fallback';

const g = (id: string, title: string, art: Game['art'] = {}): Game =>
  ({ id, platform: id.split(':')[0], platformId: id.split(':')[1], title, art, installed: false, playtimeMinutes: null, lastPlayed: null, achievements: null, meta: null, collections: [], favorite: false, update: null }) as Game;

describe('jaquettes Epic de secours', () => {
  it('normalise les titres', () => {
    expect(normalizeTitle('Call of Duty®: Modern Warfare®')).toBe('call of duty modern warfare');
    expect(normalizeTitle('Pokémon™ Édition')).toBe('pokemon edition');
  });

  it('préfère le titre exact, sinon le plus court qui commence par le titre', () => {
    const c = [{ name: 'Grand Theft Auto V Enhanced' }, { name: 'Grand Theft Auto V Legacy' }];
    expect(matchTitle('Grand Theft Auto V Enhanced', c)).toBe(c[0]);
    expect(matchTitle('Grand Theft Auto V', c)).toBe(c[1]);
    expect(matchTitle('Grand Theft Auto', [{ name: 'Grand Theft Auto: Vice City' }])?.name).toBe('Grand Theft Auto: Vice City');
    expect(matchTitle('Tales', [{ name: 'New Tales' }])).toBeNull();
  });

  it('reprend les images du jumeau Steam pour un jeu Epic sans jaquette', () => {
    const steam = g('steam:3240220', 'Grand Theft Auto V Enhanced', { cover: 'c.jpg', hero: 'h.jpg' });
    const epic = g('epic:x', 'Grand Theft Auto V Enhanced');
    const withCover = g('epic:y', 'Grand Theft Auto V Enhanced', { cover: 'epic.jpg' });
    const out = borrowTwinArt([steam, epic, withCover]);
    expect(out[1].art).toEqual({ cover: 'c.jpg', hero: 'h.jpg' });
    expect(out[2].art).toEqual({ cover: 'epic.jpg' });
  });

  it('vaut pour toutes les plateformes hors Steam : Forza Horizon 5 (Xbox) reprend la jaquette Steam', () => {
    const steam = g('steam:1551360', 'Forza Horizon 5', { cover: 'fh5.jpg' });
    const xbox = g('xbox:Microsoft.624F8B84B80', 'Forza Horizon 5');
    const manual = g('manual:0123456789ab', 'Forza Horizon 5');
    const out = borrowTwinArt([steam, xbox, manual]);
    expect(out[1].art).toEqual({ cover: 'fh5.jpg' });
    expect(out[2].art).toEqual({ cover: 'fh5.jpg' });
    const valorant = g('riot:valorant', 'VALORANT');
    expect(gamesNeedingArt([steam, g('steam:2', 'Sans image'), xbox, valorant, g('epic:z', 'Avec', { cover: 'z.jpg' })])).toEqual([xbox, valorant]);
  });

  it('cherche dans la boutique Steam en dernier recours', async () => {
    const art = await searchSteamArt('Tales from the Borderlands', async () => [{ id: 1454970, name: 'New Tales from the Borderlands' }, { id: 330830, name: 'Tales from the Borderlands' }]);
    expect(art?.cover).toContain('/330830/');
    expect(await searchSteamArt('Inconnu', async () => [{ id: 1, name: 'Autre jeu' }])).toBeNull();
    expect(await searchSteamArt('X', async () => Promise.reject(new Error('réseau')))).toBeNull();
  });
});

describe('findSteamMatch', () => {
  it('says whether the Steam title is exactly the Epic one', async () => {
    const { findSteamMatch } = await import('../../../src/main/epic/art-fallback');
    const search = async () => [{ id: 3240220, name: 'Grand Theft Auto V Enhanced' }];
    expect(await findSteamMatch('Grand Theft Auto V', search)).toEqual({ appId: '3240220', exact: false });
    expect(await findSteamMatch('Grand Theft Auto V Enhanced', search)).toEqual({ appId: '3240220', exact: true });
    expect(await findSteamMatch('Nope', search)).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import type { Game } from '@shared/types';
import {
  canonicalGameKey,
  combinedPlaytime,
  editionLabel,
  findGameGroup,
  groupDuplicateGames,
} from '@shared/game-groups';

function g(partial: Partial<Game> & { id: string; title: string }): Game {
  return {
    platform: 'steam',
    platformId: partial.id.split(':')[1] ?? partial.id,
    installed: false,
    playtimeMinutes: 0,
    lastPlayed: null,
    art: {},
    meta: null,
    achievements: null,
    update: { status: 'up-to-date' },
    collections: [],
    favorite: false,
    ...partial,
  };
}

describe('canonicalGameKey', () => {
  it('regroupe les différentes éditions et remasters sur la même clé', () => {
    expect(canonicalGameKey('Grand Theft Auto V')).toBe('grand theft auto v');
    expect(canonicalGameKey('Grand Theft Auto V Enhanced')).toBe('grand theft auto v');
    expect(canonicalGameKey('Grand Theft Auto V Legacy')).toBe('grand theft auto v');
    expect(canonicalGameKey('Grand Theft Auto V: Premium Edition')).toBe('grand theft auto v');

    expect(canonicalGameKey('The Elder Scrolls V: Skyrim')).toBe('the elder scrolls v skyrim');
    expect(canonicalGameKey('The Elder Scrolls V: Skyrim Special Edition')).toBe('the elder scrolls v skyrim');
    expect(canonicalGameKey('The Elder Scrolls V: Skyrim Anniversary Edition')).toBe('the elder scrolls v skyrim');

    expect(canonicalGameKey('BioShock')).toBe('bioshock');
    expect(canonicalGameKey('BioShock™ Remastered')).toBe('bioshock');
    expect(canonicalGameKey('Control')).toBe('control');
    expect(canonicalGameKey('Control Ultimate Edition')).toBe('control');
    expect(canonicalGameKey('Death Stranding')).toBe('death stranding');
    expect(canonicalGameKey("Death Stranding Director's Cut")).toBe('death stranding');
    expect(canonicalGameKey('Resident Evil 4')).toBe('resident evil 4');
    expect(canonicalGameKey('Resident Evil 4 (2005)')).toBe('resident evil 4');
  });

  it('ne fusionne jamais des suites ou des jeux distincts', () => {
    expect(canonicalGameKey('Hollow Knight')).not.toBe(canonicalGameKey('Hollow Knight: Silksong'));
    expect(canonicalGameKey('Portal')).not.toBe(canonicalGameKey('Portal 2'));
    expect(canonicalGameKey('BioShock')).not.toBe(canonicalGameKey('BioShock 2 Remastered'));
    expect(canonicalGameKey('Red Dead Redemption')).not.toBe(canonicalGameKey('Red Dead Redemption 2'));
    expect(canonicalGameKey('Cyberpunk 2077')).toBe('cyberpunk 2077');
  });
});

describe('groupDuplicateGames', () => {
  it('met en avant par défaut la version la plus jouée, même multi-plateforme et multi-édition', () => {
    const gtaSteam = g({ id: 'steam:271590', title: 'Grand Theft Auto V Legacy', platform: 'steam', playtimeMinutes: 600, installed: false });
    const gtaEpic = g({ id: 'epic:gta', title: 'Grand Theft Auto V', platform: 'epic', playtimeMinutes: 1800, installed: true });
    const gtaEpicEnh = g({ id: 'epic:gta-enh', title: 'Grand Theft Auto V Enhanced', platform: 'epic', playtimeMinutes: 120, installed: true });
    const celeste = g({ id: 'steam:504230', title: 'Celeste', platform: 'steam', playtimeMinutes: 400 });

    const res = groupDuplicateGames([gtaSteam, gtaEpic, gtaEpicEnh, celeste]);
    expect(res.games.map((x) => x.id)).toEqual(['epic:gta', 'steam:504230']);
    const group = res.byPrimaryId.get('epic:gta')!;
    expect(group.versions.map((x) => x.id)).toEqual(['epic:gta', 'steam:271590', 'epic:gta-enh']);
    expect(combinedPlaytime(group.versions)).toBe(2520);
  });

  it('respecte la priorité configurée (steam, epic, installed) et le choix manuel par jeu', () => {
    const steam = g({ id: 'steam:1', title: 'Control', platform: 'steam', playtimeMinutes: 300, installed: false });
    const epic = g({ id: 'epic:1', title: 'Control Ultimate Edition', platform: 'epic', playtimeMinutes: 30, installed: true });

    expect(groupDuplicateGames([steam, epic], { priority: 'mostPlayed' }).games[0].id).toBe('steam:1');
    expect(groupDuplicateGames([steam, epic], { priority: 'installed' }).games[0].id).toBe('epic:1');
    expect(groupDuplicateGames([steam, epic], { priority: 'epic' }).games[0].id).toBe('epic:1');
    expect(groupDuplicateGames([steam, epic], { priority: 'steam' }).games[0].id).toBe('steam:1');
    expect(
      groupDuplicateGames([steam, epic], {
        priority: 'mostPlayed',
        primaryOverrides: { control: 'epic:1' },
      }).games[0].id,
    ).toBe('epic:1');
  });

  it('reste cohérent entre deux plateformes autres que Steam et Epic, quel que soit l’ordre', () => {
    const riot = g({ id: 'riot:1', title: 'Même Jeu', platform: 'riot', playtimeMinutes: 30 });
    const xbox = g({ id: 'xbox:1', title: 'Même Jeu', platform: 'xbox', playtimeMinutes: 30 });
    for (const priority of ['mostPlayed', 'installed', 'steam', 'epic'] as const) {
      expect(groupDuplicateGames([riot, xbox], { priority }).games[0].id).toBe('xbox:1');
      expect(groupDuplicateGames([xbox, riot], { priority }).games[0].id).toBe('xbox:1');
    }
  });

  it('ne regroupe rien quand enabled est faux', () => {
    const a = g({ id: 'steam:1', title: 'Control', platform: 'steam' });
    const b = g({ id: 'epic:1', title: 'Control', platform: 'epic' });
    const res = groupDuplicateGames([a, b], { enabled: false });
    expect(res.games.map((x) => x.id)).toEqual(['steam:1', 'epic:1']);
  });

  it('génère des libellés d’édition lisibles et retrouve le groupe depuis n’importe quelle version', () => {
    const base = g({ id: 'epic:1', title: 'Grand Theft Auto V', platform: 'epic', playtimeMinutes: 500 });
    const enh = g({ id: 'epic:2', title: 'Grand Theft Auto V Enhanced', platform: 'epic', playtimeMinutes: 50 });
    const group = findGameGroup([base, enh], 'epic:2')!;
    expect(group.primary.id).toBe('epic:1');
    expect(editionLabel(base, group.versions)).toBe('Originale');
    expect(editionLabel(enh, group.versions)).toBe('Enhanced');

    const s = g({ id: 'steam:2', title: 'Hades', platform: 'steam' });
    const e = g({ id: 'epic:3', title: 'Hades', platform: 'epic' });
    expect(editionLabel(s, [s, e])).toBe('');
  });

  it('libellé d’édition quand la base contient une apostrophe (audit m8)', () => {
    const base = g({ id: 'steam:10', title: "Assassin's Creed Valhalla", platform: 'steam', playtimeMinutes: 500 });
    const enh = g({ id: 'steam:11', title: "Assassin's Creed Valhalla Enhanced", platform: 'steam', playtimeMinutes: 50 });
    expect(editionLabel(enh, [base, enh])).toBe('Enhanced');
  });
});

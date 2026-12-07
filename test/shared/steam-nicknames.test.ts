import { describe, expect, it } from 'vitest';
import { MAX_NICKNAME, friendName, parseNicknames } from '../../src/shared/steam-nicknames';
import { renamePerson, sameNameSuggestions } from '../../src/shared/friend-links';
import type { LinkedFriend } from '../../src/shared/types';

const ID = '76561198000000001';
const ID2 = '76561198000000002';

describe('parseNicknames — lecture prudente', () => {
  it('lit des paires [SteamID64, surnom]', () => {
    expect(parseNicknames([[ID, 'Kiki'], [ID2, 'Momo']])).toEqual(new Map([[ID, 'Kiki'], [ID2, 'Momo']]));
  });

  it('rend null pour une forme inconnue', () => {
    expect(parseNicknames(null)).toBeNull();
    expect(parseNicknames({ [ID]: 'Kiki' })).toBeNull();
    expect(parseNicknames('Kiki')).toBeNull();
  });

  it('ignore les identifiants invalides et les surnoms vides', () => {
    expect(parseNicknames([['123', 'X'], [ID, '   '], [ID2, 42], 'oops', [ID2, 'Momo']])).toEqual(new Map([[ID2, 'Momo']]));
  });

  it('nettoie et tronque les surnoms', () => {
    const long = 'a'.repeat(50);
    const m = parseNicknames([[ID, '  Ki\u0007ki \n  le\tboss '], [ID2, long]])!;
    expect(m.get(ID)).toBe('Kiki le boss');
    expect([...m.get(ID2)!].length).toBe(MAX_NICKNAME);
  });
});

describe('friendName — priorité des noms', () => {
  it('nom donné dans ArcadeX > surnom Steam > pseudo', () => {
    expect(friendName({ persona: 'Karim_FR' })).toBe('Karim_FR');
    expect(friendName({ persona: 'Karim_FR', nickname: 'Kiki' })).toBe('Kiki');
    expect(friendName({ persona: 'Karim_FR', nickname: 'Kiki', card: 'Karim (boulot)' })).toBe('Karim (boulot)');
  });

  it("un nom de fiche identique au pseudo actuel n'est pas un nom donné", () => {
    expect(friendName({ persona: 'Karim_FR', nickname: 'Kiki', card: 'Karim_FR' })).toBe('Kiki');
  });
});

const person = (o: Partial<LinkedFriend> = {}): LinkedFriend => ({ id: 'ami:000000000001', name: 'Nora', accounts: [{ platform: 'riot', id: 'Nora#EUW' }], createdAt: '2026-12-01T00:00:00.000Z', ...o });

describe('renamePerson', () => {
  it('renomme la fiche, nettoyée et limitée à 40 caractères', () => {
    const out = renamePerson([person()], 'ami:000000000001', '  Nono\u0007 la reine  ');
    expect(out[0].name).toBe('Nono la reine');
    expect(renamePerson([person()], 'ami:000000000001', 'x'.repeat(60))[0].name).toHaveLength(40);
  });

  it('refuse un nom vide et ignore une fiche inconnue', () => {
    const links = [person()];
    expect(renamePerson(links, 'ami:000000000001', '   ')).toEqual(links);
    expect(renamePerson(links, 'ami:00000000000f', 'Autre')).toEqual(links);
  });
});

describe('« Même personne ? » avec les surnoms', () => {
  it('compare aussi le pseudo Steam quand un surnom est affiché', () => {
    const links = [person({ name: 'Karim_FR' })];
    expect(sameNameSuggestions(links, [{ steamId: ID, name: 'Kiki', personaName: 'Karim_FR' }])).toEqual([{ personId: 'ami:000000000001', steamId: ID }]);
  });

  it('compare le surnom Steam au nom de la fiche', () => {
    const links = [person({ name: 'Kiki' })];
    expect(sameNameSuggestions(links, [{ steamId: ID, name: 'Kiki', personaName: 'Karim_FR' }])).toEqual([{ personId: 'ami:000000000001', steamId: ID }]);
  });
});

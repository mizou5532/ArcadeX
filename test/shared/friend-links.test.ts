import { describe, expect, it } from 'vitest';
import type { FriendAccount, Game, LinkedFriend } from '@shared/types';
import {
  FRIEND_PLATFORMS,
  accountOwner,
  accountRule,
  accountUrl,
  addAccount,
  addPerson,
  checkAccount,
  cleanFriendLinks,
  friendsOnPlatform,
  isFriendPlatform,
  linkToSteam,
  newFriendId,
  personOfSteam,
  platformCounts,
  platformsInCommon,
  playTogether,
  removeAccount,
  removePerson,
  sameAccount,
  sameNameSuggestions,
} from '@shared/friend-links';

const NOW = new Date('2026-12-06T12:00:00.000Z');
const STEAM_A = '76561198000000001';
const STEAM_B = '76561198000000002';

/** Générateur déterministe pour les identifiants de fiche. */
function seq(...values: number[]): () => number {
  let i = 0;
  return () => values[i++ % values.length];
}

const person = (id: string, name: string, accounts: FriendAccount[]): LinkedFriend => ({ id, name, accounts, createdAt: '2026-12-01T10:00:00.000Z' });
const riot = (id: string): FriendAccount => ({ platform: 'riot', id });
const bnet = (id: string): FriendAccount => ({ platform: 'battlenet', id });
const steam = (id: string): FriendAccount => ({ platform: 'steam', id });

function game(p: Partial<Game> & Pick<Game, 'id' | 'platform' | 'title'>): Game {
  return { platformId: p.id.split(':')[1] ?? p.id, installed: false, playtimeMinutes: 0, lastPlayed: null, art: {}, ...p } as Game;
}

describe('plateformes des comptes d’amis', () => {
  it('liste les lanceurs du PC, sans Amazon ni l’ajout manuel', () => {
    expect(FRIEND_PLATFORMS).toEqual(['steam', 'epic', 'xbox', 'riot', 'battlenet', 'ubisoft', 'ea', 'gog', 'rockstar']);
    expect(isFriendPlatform('riot')).toBe(true);
    expect(isFriendPlatform('amazon')).toBe(false);
    expect(isFriendPlatform('manual')).toBe(false);
    expect(isFriendPlatform(42)).toBe(false);
  });

  it('donne un nom, un exemple et une aide pour chaque identifiant', () => {
    expect(accountRule('riot')).toEqual({ label: 'Riot ID', placeholder: 'Pseudo#TAG', hint: expect.stringContaining('#') });
    expect(accountRule('battlenet').label).toBe('BattleTag');
    expect(accountRule('xbox').label).toBe('Gamertag');
    for (const p of FRIEND_PLATFORMS) expect(accountRule(p).label.length).toBeGreaterThan(0);
  });
});

describe('vérification d’un identifiant', () => {
  it('nettoie un Riot ID (espaces, accents, espaces autour du #)', () => {
    expect(checkAccount('riot', '  Élodie#EUW ')).toEqual({ id: 'Élodie#EUW' });
    expect(checkAccount('riot', 'C9 leaf#XITER')).toEqual({ id: 'C9 leaf#XITER' });
    expect(checkAccount('riot', 'Karim # EUW')).toEqual({ id: 'Karim#EUW' });
    expect(checkAccount('riot', 'Karim   B#EUW')).toEqual({ id: 'Karim B#EUW' });
  });

  it('refuse un Riot ID mal formé en disant ce qui ne va pas', () => {
    const err = (s: string) => (checkAccount('riot', s) as { error: string }).error;
    for (const bad of ['Karim', '', 'Kar#im#EUW', 'Karim#EUW#1']) expect(err(bad), bad).toBe('Un Riot ID s’écrit Pseudo#TAG (ex. Karim#EUW).');
    for (const bad of ['Ka#EUW', '#EUW', 'Ceci est un pseudo trop long#EUW']) {
      expect(err(bad), bad).toBe('Le pseudo d’un Riot ID (avant le #) fait 3 à 16 caractères (ex. Karim#EUW).');
    }
    for (const bad of ['Karim#EU', 'Nina#FR', 'Karim#EUWEST', 'Karim#E-W', 'Karim#']) {
      expect(err(bad), bad).toBe('Le tag d’un Riot ID (après le #) fait 3 à 5 lettres ou chiffres (ex. Karim#EUW).');
    }
  });

  it('accepte un BattleTag et refuse les espaces ou un numéro trop court', () => {
    expect(checkAccount('battlenet', 'Karim#2194')).toEqual({ id: 'Karim#2194' });
    expect(checkAccount('battlenet', 'Zoé#11873')).toEqual({ id: 'Zoé#11873' });
    expect(checkAccount('battlenet', 'Ka rim#2194')).toHaveProperty('error');
    expect(checkAccount('battlenet', 'Karim#12')).toHaveProperty('error');
    expect(checkAccount('battlenet', 'Karim#ABCD')).toHaveProperty('error');
    expect((checkAccount('battlenet', 'Karim') as { error: string }).error).toContain('Pseudo#1234');
  });

  it('accepte des espaces autour du # d’un BattleTag et dit ce qui ne va pas', () => {
    expect(checkAccount('battlenet', 'Karim # 2194')).toEqual({ id: 'Karim#2194' });
    const err = (s: string) => (checkAccount('battlenet', s) as { error: string }).error;
    for (const bad of ['Karim', '', 'Karim#12#34']) expect(err(bad), bad).toBe('Un BattleTag s’écrit Pseudo#1234 (ex. Karim#2194).');
    for (const bad of ['Ka rim#2194', 'K#2194', 'Karim_Pro#2194', 'UnPseudoTropLong#2194']) {
      expect(err(bad), bad).toBe('Le pseudo d’un BattleTag (avant le #) fait 2 à 12 lettres ou chiffres, sans espace (ex. Karim#2194).');
    }
    for (const bad of ['Karim#12', 'Karim#ABCD', 'Karim#1234567', 'Karim#']) {
      expect(err(bad), bad).toBe('Le numéro d’un BattleTag (après le #) fait 4 à 6 chiffres (ex. Karim#2194).');
    }
  });

  it('accepte un SteamID ou un ami de démonstration, rien d’autre', () => {
    expect(checkAccount('steam', STEAM_A)).toEqual({ id: STEAM_A });
    expect(checkAccount('steam', 'demo-karim')).toEqual({ id: 'demo-karim' });
    expect(checkAccount('steam', '123')).toHaveProperty('error');
    expect(checkAccount('steam', 'https://steamcommunity.com/id/karim')).toHaveProperty('error');
  });

  it('borne les autres pseudos à 2–32 caractères sans caractère de contrôle', () => {
    expect(checkAccount('epic', ' Karim_FR ')).toEqual({ id: 'Karim_FR' });
    expect(checkAccount('xbox', 'Karim Plays#123')).toEqual({ id: 'Karim Plays#123' });
    expect(checkAccount('epic', 'a')).toHaveProperty('error');
    expect(checkAccount('epic', `x${'\u0007'}y`)).toHaveProperty('error');
    expect(checkAccount('gog', 'x'.repeat(33))).toHaveProperty('error');
    expect(checkAccount('gog', 'x'.repeat(32))).toEqual({ id: 'x'.repeat(32) });
    expect((checkAccount('ea', '') as { error: string }).error).toContain('EA ID');
  });

  it('refuse ce qui n’est pas du texte', () => {
    expect(checkAccount('epic', 42)).toHaveProperty('error');
    expect(checkAccount('riot', null)).toHaveProperty('error');
  });

  it('compare deux comptes sans tenir compte des majuscules', () => {
    expect(sameAccount(riot('Karim#EUW'), riot('karim#euw'))).toBe(true);
    expect(sameAccount(riot('Élodie#EUW'), riot('élodie#euw'))).toBe(true);
    expect(sameAccount(riot('Karim#EUW'), bnet('Karim#EUW'))).toBe(false);
  });
});

describe('nettoyage de la liste des fiches', () => {
  const ok = person('ami:0123456789ab', 'Karim', [riot('Karim#EUW'), bnet('Karim#2194')]);

  it('garde une fiche valide telle quelle', () => {
    expect(cleanFriendLinks([ok])).toEqual([ok]);
  });

  it('rend une liste vide pour ce qui n’est pas une liste', () => {
    expect(cleanFriendLinks(undefined)).toEqual([]);
    expect(cleanFriendLinks({ a: ok })).toEqual([]);
    expect(cleanFriendLinks('[]')).toEqual([]);
  });

  it('écarte les fiches abîmées', () => {
    const list = [
      { ...ok, id: 'ami:zz' },
      { ...ok, id: 'ami:111111111111', name: '   ' },
      { ...ok, id: 'ami:222222222222', accounts: [{ platform: 'riot', id: 'Karim' }] },
      { ...ok, id: 'ami:333333333333', accounts: 'riot' },
      null,
      'Karim',
    ];
    expect(cleanFriendLinks(list)).toEqual([]);
  });

  it('nettoie le nom et les identifiants, et date une fiche sans date', () => {
    const [p] = cleanFriendLinks([{ id: 'ami:0123456789ab', name: '  Karim   le  Grand ', accounts: [{ platform: 'riot', id: ' Karim#EUW ' }] }]);
    expect(p).toEqual({ id: 'ami:0123456789ab', name: 'Karim le Grand', accounts: [riot('Karim#EUW')], createdAt: '1970-01-01T00:00:00.000Z' });
    expect(cleanFriendLinks([{ ...ok, name: 'K'.repeat(60) }])[0].name).toHaveLength(40);
  });

  it('retire un caractère de contrôle sans laisser de double espace (un second nettoyage ne change rien)', () => {
    const [p] = cleanFriendLinks([{ ...ok, name: 'Karim \u0007 le\u0000 Grand' }]);
    expect(p.name).toBe('Karim le Grand');
    expect(cleanFriendLinks([p])).toEqual([p]);
  });

  it('ne garde qu’un compte Steam par fiche', () => {
    const [p] = cleanFriendLinks([person('ami:0123456789ab', 'Karim', [steam(STEAM_A), steam(STEAM_B), riot('Karim#EUW')])]);
    expect(p.accounts).toEqual([steam(STEAM_A), riot('Karim#EUW')]);
  });

  it('donne un compte à une seule fiche, sans tenir compte des majuscules', () => {
    const list = cleanFriendLinks([
      person('ami:0123456789ab', 'Karim', [riot('Karim#EUW')]),
      person('ami:ba9876543210', 'Karim bis', [riot('KARIM#euw'), bnet('Karim#2194')]),
      person('ami:cccccccccccc', 'Doublon', [riot('karim#EUW')]),
    ]);
    expect(list.map((p) => [p.id, p.accounts.length])).toEqual([
      ['ami:0123456789ab', 1],
      ['ami:ba9876543210', 1],
    ]);
  });

  it('écarte les doublons d’identifiant de fiche et les plateformes inconnues', () => {
    const list = cleanFriendLinks([ok, { ...ok, accounts: [riot('Other#EUW')] }, person('ami:aaaaaaaaaaaa', 'X', [{ platform: 'amazon', id: 'xx' } as unknown as FriendAccount])]);
    expect(list).toEqual([ok]);
  });

  it('borne à 12 comptes par fiche et 300 fiches', () => {
    const many = Array.from({ length: 15 }, (_, i) => ({ platform: 'epic' as const, id: `Karim${i}` }));
    expect(cleanFriendLinks([person('ami:0123456789ab', 'Karim', many)])[0].accounts).toHaveLength(12);
    const people = Array.from({ length: 305 }, (_, i) => person(`ami:${i.toString(16).padStart(12, '0')}`, `Ami ${i}`, [{ platform: 'epic', id: `Ami${i}` }]));
    expect(cleanFriendLinks(people)).toHaveLength(300);
  });
});

describe('identifiants de fiche et pages publiques', () => {
  it('fabrique un identifiant ami:<12 hex>', () => {
    expect(newFriendId(seq(0, 0.5, 0.99))).toBe('ami:08f08f08f08f');
    expect(newFriendId()).toMatch(/^ami:[0-9a-f]{12}$/);
  });

  it('relie un compte Steam, un Riot ID et un BattleTag à leur page publique', () => {
    expect(accountUrl(steam(STEAM_A))).toBe(`https://steamcommunity.com/profiles/${STEAM_A}/`);
    expect(accountUrl(steam('demo-karim'))).toBeNull();
    expect(accountUrl(riot('C9 leaf#XITER'))).toBe('https://tracker.gg/valorant/profile/riot/C9%20leaf%23XITER/overview');
    expect(accountUrl(riot('Élodie#EUW'))).toBe('https://tracker.gg/valorant/profile/riot/%C3%89lodie%23EUW/overview');
    expect(accountUrl(bnet('ZeeDoes#1992'))).toBe('https://overwatch.blizzard.com/fr-fr/career/ZeeDoes-1992/');
  });

  it('ne donne aucune page pour les autres plateformes ni pour un identifiant douteux', () => {
    for (const platform of ['epic', 'xbox', 'ubisoft', 'ea', 'gog', 'rockstar'] as const) expect(accountUrl({ platform, id: 'Karim' })).toBeNull();
    expect(accountUrl(riot('Karim'))).toBeNull();
    expect(accountUrl(bnet('../../x#1234'))).toBeNull();
  });
});

describe('associer et retirer des comptes', () => {
  it('crée la fiche d’un ami Steam au premier compte associé', () => {
    const next = addAccount([], { steamId: STEAM_A, name: 'Karim' }, riot('Karim#EUW'), NOW, seq(0.1));
    expect(next).toEqual([{ id: 'ami:111111111111', name: 'Karim', accounts: [steam(STEAM_A), riot('Karim#EUW')], createdAt: NOW.toISOString() }]);
    expect(personOfSteam(next, STEAM_A)?.id).toBe('ami:111111111111');
    expect(personOfSteam(next, STEAM_B)).toBeUndefined();
  });

  it('crée la fiche quand le compte associé est le compte Steam même de l’ami (audit M8)', () => {
    const next = addAccount([], { steamId: STEAM_A, name: 'Karim' }, steam(STEAM_A), NOW, seq(0.1));
    expect(next).toHaveLength(1);
    expect(next[0].name).toBe('Karim');
    expect(next[0].accounts).toEqual([steam(STEAM_A)]);
  });

  it('ajoute à la fiche existante sans doublon', () => {
    const start = [person('ami:0123456789ab', 'Karim', [steam(STEAM_A), riot('Karim#EUW')])];
    const next = addAccount(start, { steamId: STEAM_A, name: 'Karim' }, bnet('Karim#2194'), NOW);
    expect(next[0].accounts).toEqual([steam(STEAM_A), riot('Karim#EUW'), bnet('Karim#2194')]);
    expect(addAccount(next, { personId: 'ami:0123456789ab' }, riot('karim#euw'), NOW)).toEqual(next);
  });

  it('déplace un compte déjà associé à quelqu’un d’autre, et efface la fiche vidée', () => {
    const start = [person('ami:aaaaaaaaaaaa', 'Max', [riot('Karim#EUW')]), person('ami:bbbbbbbbbbbb', 'Karim', [bnet('Karim#2194')])];
    expect(accountOwner(start, riot('KARIM#EUW'))?.id).toBe('ami:aaaaaaaaaaaa');
    const next = addAccount(start, { personId: 'ami:bbbbbbbbbbbb' }, riot('Karim#EUW'), NOW);
    expect(next).toEqual([person('ami:bbbbbbbbbbbb', 'Karim', [bnet('Karim#2194'), riot('Karim#EUW')])]);
  });

  it('remplace le compte Steam d’une fiche par le nouveau', () => {
    const start = [person('ami:aaaaaaaaaaaa', 'Karim', [steam(STEAM_A), riot('Karim#EUW')])];
    const next = addAccount(start, { personId: 'ami:aaaaaaaaaaaa' }, steam(STEAM_B), NOW);
    expect(next[0].accounts).toEqual([riot('Karim#EUW'), steam(STEAM_B)]);
  });

  it('ignore une fiche inconnue ou pleine', () => {
    const full = [person('ami:aaaaaaaaaaaa', 'Karim', Array.from({ length: 12 }, (_, i) => ({ platform: 'epic' as const, id: `Karim${i}` })))];
    expect(addAccount(full, { personId: 'ami:aaaaaaaaaaaa' }, riot('Karim#EUW'), NOW)).toEqual(full);
    expect(addAccount(full, { personId: 'ami:ffffffffffff' }, riot('Karim#EUW'), NOW)).toEqual(full);
  });

  it('retire un compte, puis la fiche avec son dernier compte', () => {
    const start = [person('ami:aaaaaaaaaaaa', 'Karim', [riot('Karim#EUW'), bnet('Karim#2194')])];
    const one = removeAccount(start, 'ami:aaaaaaaaaaaa', riot('karim#euw'));
    expect(one[0].accounts).toEqual([bnet('Karim#2194')]);
    expect(removeAccount(one, 'ami:aaaaaaaaaaaa', bnet('Karim#2194'))).toEqual([]);
    expect(removePerson(start, 'ami:aaaaaaaaaaaa')).toEqual([]);
    expect(removePerson(start, 'ami:ffffffffffff')).toEqual(start);
  });

  it('ajoute une fiche hors Steam (le compte quitte son ancienne fiche)', () => {
    const start = [person('ami:aaaaaaaaaaaa', 'Max', [riot('Mehdi#7777'), bnet('Max#4321')])];
    const { links, id } = addPerson(start, '  Mehdi ', riot('Mehdi#7777'), NOW, seq(0.75));
    expect(id).toBe('ami:cccccccccccc');
    expect(links).toEqual([
      person('ami:aaaaaaaaaaaa', 'Max', [bnet('Max#4321')]),
      { id: 'ami:cccccccccccc', name: 'Mehdi', accounts: [riot('Mehdi#7777')], createdAt: NOW.toISOString() },
    ]);
  });

  it('ne réutilise jamais l’identifiant d’une fiche existante', () => {
    const start = [person('ami:cccccccccccc', 'Max', [riot('Max#EUW')])];
    expect(addPerson(start, 'Mehdi', riot('Mehdi#7777'), NOW, seq(0.75, 0.75, 0.75, 0.75, 0.75, 0.75, 0.75, 0.75, 0.75, 0.75, 0.75, 0.75, 0.1)).id).not.toBe('ami:cccccccccccc');
  });

  it('relie une fiche hors Steam à un ami Steam', () => {
    const start = [person('ami:aaaaaaaaaaaa', 'Mehdi', [riot('Mehdi#7777')])];
    expect(linkToSteam(start, 'ami:aaaaaaaaaaaa', STEAM_A, 'Mehdi', NOW)).toEqual([person('ami:aaaaaaaaaaaa', 'Mehdi', [riot('Mehdi#7777'), steam(STEAM_A)])]);
  });

  it('fusionne une fiche hors Steam dans la fiche existante de l’ami Steam', () => {
    const start = [
      person('ami:aaaaaaaaaaaa', 'Karim', [steam(STEAM_A), riot('Karim#EUW')]),
      person('ami:bbbbbbbbbbbb', 'K.', [riot('karim#euw'), bnet('Karim#2194')]),
    ];
    expect(linkToSteam(start, 'ami:bbbbbbbbbbbb', STEAM_A, 'Karim', NOW)).toEqual([person('ami:aaaaaaaaaaaa', 'Karim', [steam(STEAM_A), riot('Karim#EUW'), bnet('Karim#2194')])]);
    expect(linkToSteam(start, 'ami:ffffffffffff', STEAM_A, 'Karim', NOW)).toEqual(start);
  });

  it('ne change rien quand la fiche est déjà celle de cet ami Steam', () => {
    const start = [person('ami:aaaaaaaaaaaa', 'Karim', [steam(STEAM_A), riot('Karim#EUW')])];
    expect(linkToSteam(start, 'ami:aaaaaaaaaaaa', STEAM_A, 'Karim', NOW)).toEqual(start);
  });

  it('en fusionnant, ne reprend pas un autre compte Steam et s’arrête à 12 comptes', () => {
    const eleven = Array.from({ length: 10 }, (_, i) => ({ platform: 'epic' as const, id: `Karim${i}` }));
    const start = [
      person('ami:aaaaaaaaaaaa', 'Karim', [steam(STEAM_A), ...eleven]),
      person('ami:bbbbbbbbbbbb', 'K.', [steam(STEAM_B), bnet('Karim#2194'), riot('Karim#EUW'), riot('Karim2#EUW')]),
    ];
    const [merged, ...rest] = linkToSteam(start, 'ami:bbbbbbbbbbbb', STEAM_A, 'Karim', NOW);
    expect(rest).toEqual([]);
    expect(merged.accounts).toHaveLength(12);
    expect(merged.accounts.filter((a) => a.platform === 'steam')).toEqual([steam(STEAM_A)]);
    expect(merged.accounts.slice(-1)).toEqual([bnet('Karim#2194')]);
  });
});

describe('suggestions « même personne ? »', () => {
  const friends = [
    { steamId: 'demo-nora', name: 'Nora' },
    { steamId: 'demo-karim', name: 'Karim' },
    { steamId: 'demo-al', name: 'Al' },
  ];

  it('propose un ami Steam au même nom, sans accents ni majuscules', () => {
    expect(sameNameSuggestions([person('ami:aaaaaaaaaaaa', 'NÖRA ', [{ platform: 'ea', id: 'NoraEA' }])], friends)).toEqual([{ personId: 'ami:aaaaaaaaaaaa', steamId: 'demo-nora' }]);
  });

  it('propose aussi quand le pseudo avant le # est le même', () => {
    expect(sameNameSuggestions([person('ami:aaaaaaaaaaaa', 'Mon pote', [riot('Karim#EUW')])], friends)).toEqual([{ personId: 'ami:aaaaaaaaaaaa', steamId: 'demo-karim' }]);
  });

  it('ne propose rien pour une fiche déjà reliée à Steam ni pour un nom trop court', () => {
    expect(sameNameSuggestions([person('ami:aaaaaaaaaaaa', 'Nora', [steam('demo-x'), { platform: 'ea', id: 'NoraEA' }])], friends)).toEqual([]);
    expect(sameNameSuggestions([person('ami:aaaaaaaaaaaa', 'Al', [{ platform: 'ea', id: 'Al' }])], friends)).toEqual([]);
  });
});

describe('statistiques « ensemble »', () => {
  const mine: Game[] = [
    game({ id: 'steam:1', platform: 'steam', title: 'Hades', playtimeMinutes: 600 }),
    game({ id: 'riot:valorant', platform: 'riot', title: 'VALORANT', playtimeMinutes: 4380, installed: true }),
    game({ id: 'riot:league_of_legends', platform: 'riot', title: 'League of Legends', playtimeMinutes: 12600 }),
    game({ id: 'riot:bacon', platform: 'riot', title: 'Legends of Runeterra', playtimeMinutes: 10, installed: true }),
    game({ id: 'battlenet:prometheus', platform: 'battlenet', title: 'Overwatch 2', playtimeMinutes: 3000, hidden: true }),
    game({ id: 'gog:1', platform: 'gog', title: 'The Witcher 3', playtimeMinutes: 9000 }),
  ];

  it('trouve les plateformes en commun, sans les jeux masqués', () => {
    const accounts = [riot('Karim#EUW'), bnet('Karim#2194'), { platform: 'xbox' as const, id: 'KarimPlays' }];
    expect(platformsInCommon(mine, accounts, true)).toEqual(['steam', 'riot']);
    expect(platformsInCommon(mine, accounts, false)).toEqual(['riot']);
    expect(platformsInCommon(mine, [], false)).toEqual([]);
  });

  it('propose mes jeux des plateformes en commun : installés d’abord, puis les plus joués', () => {
    expect(playTogether(mine, ['steam', 'riot']).map((g) => g.id)).toEqual(['riot:valorant', 'riot:bacon', 'riot:league_of_legends']);
    expect(playTogether(mine, ['riot'], 2).map((g) => g.id)).toEqual(['riot:valorant', 'riot:bacon']);
    expect(playTogether(mine, ['battlenet'])).toEqual([]);
    expect(playTogether(mine, ['steam'])).toEqual([]);
  });

  it('liste les amis d’une plateforme par nom', () => {
    const links = [
      person('ami:aaaaaaaaaaaa', 'Mehdi', [riot('Mehdi#7777'), riot('MehdiSmurf#EUW')]),
      person('ami:bbbbbbbbbbbb', 'Karim', [steam(STEAM_A), riot('Karim#EUW')]),
      person('ami:cccccccccccc', 'Jade', [bnet('Jade#11873')]),
    ];
    expect(friendsOnPlatform(links, 'riot').map((f) => [f.person.name, f.ids])).toEqual([
      ['Karim', ['Karim#EUW']],
      ['Mehdi', ['Mehdi#7777', 'MehdiSmurf#EUW']],
    ]);
    expect(friendsOnPlatform(links, 'ea')).toEqual([]);
  });

  it('compte les amis par plateforme (Steam : amis Steam + anciens amis reliés)', () => {
    const links = [person('ami:aaaaaaaaaaaa', 'Karim', [steam(STEAM_A), riot('Karim#EUW')]), person('ami:bbbbbbbbbbbb', 'Ex', [steam(STEAM_B)]), person('ami:cccccccccccc', 'Mehdi', [riot('Mehdi#7777')])];
    expect(platformCounts(links, [STEAM_A, 'demo-nora'])).toEqual([
      { platform: 'steam', count: 3 },
      { platform: 'riot', count: 2 },
    ]);
    expect(platformCounts([], [])).toEqual([]);
  });
});

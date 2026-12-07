import { describe, expect, it } from 'vitest';
import type { LinkedFriend } from '@shared/types';
import { personOfRiot, personOfXbox, sameGamertag, unlistedPeople } from '@shared/friend-links';

const links = [
  { id: 'ami:1', name: 'Sarah', accounts: [{ platform: 'steam', id: '76561190000000001' }, { platform: 'xbox', id: 'Sarah Plays' }], createdAt: '' },
  { id: 'ami:2', name: 'Karim', accounts: [{ platform: 'riot', id: 'Karim#EUW' }], createdAt: '' },
  { id: 'ami:3', name: 'Noa', accounts: [{ platform: 'xbox', id: 'Noa#123' }], createdAt: '' },
  { id: 'ami:4', name: 'Lou', accounts: [{ platform: 'epic', id: 'lou' }], createdAt: '' },
] as LinkedFriend[];

describe('fiches et amis Xbox / Riot', () => {
  it('gamertag : sans casse ni espaces, suffixe compris', () => {
    expect(sameGamertag('Sarah Plays', 'sarahplays')).toBe(true);
    expect(sameGamertag('Noa#123', 'noa#124')).toBe(false);
    expect(personOfXbox(links, { gamertag: 'SARAHPLAYS' })?.id).toBe('ami:1');
    expect(personOfXbox(links, { gamertag: 'Noa', uniqueGamertag: 'Noa#123' })?.id).toBe('ami:3');
    expect(personOfXbox(links, { gamertag: 'Noa' })).toBeUndefined();
  });
  it('Riot ID sans casse', () => {
    expect(personOfRiot(links, 'karim#euw')?.id).toBe('ami:2');
    expect(personOfRiot(links, 'karim#eu')).toBeUndefined();
  });
  it('fiches non listées : aucun de leurs comptes n’est un ami affiché', () => {
    const left = unlistedPeople(links, { steamIds: ['76561190000000001'], xbox: [{ xuid: '1', gamertag: 'Noa', uniqueGamertag: 'Noa#123', status: 'online', totals: null }], riot: [] });
    expect(left.map((p) => p.id)).toEqual(['ami:2', 'ami:4']);
    const none = unlistedPeople(links, { steamIds: [], xbox: [], riot: [{ puuid: 'p', riotId: 'KARIM#EUW', status: 'offline' }] });
    expect(none.map((p) => p.id)).toEqual(['ami:4', 'ami:3', 'ami:1']);
  });
});

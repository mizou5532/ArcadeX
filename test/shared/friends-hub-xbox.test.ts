import { describe, expect, it } from 'vitest';
import { buildLeaderboards } from '../../src/shared/friends-hub';
import { platformCounts } from '../../src/shared/friend-links';
import type { FriendsOverview, Game, LinkedFriend, XboxFriend } from '../../src/shared/types';

// Classements par personne : amis Steam et amis Xbox réunis par fiche (spec 2026-12-07-connexion-xbox-riot, tâche 11).

const game = (platform: 'steam' | 'xbox', id: string, minutes: number, extra: Partial<Game> = {}): Game =>
  ({
    id: `${platform}:${id}`, platform, platformId: id, title: id, installed: false, playtimeMinutes: minutes, playtime2Weeks: 0,
    lastPlayed: null, achievements: null, art: {}, meta: null, collections: [], favorite: false, ...extra,
  }) as unknown as Game;

const OVERVIEW: FriendsOverview = {
  status: 'ok',
  events: [],
  friends: [
    { presence: { steamId: 'S', name: 'Sarah', status: 'online', private: false }, games: [['1', 300], ['2', 200], ['3', 100]], recent: [{ appId: '1', name: '1', minutes2Weeks: 60 }] },
    { presence: { steamId: 'K', name: 'Karim', status: 'offline', private: false }, games: [['1', 50]], recent: null },
  ],
} as FriendsOverview;

const LINKS: LinkedFriend[] = [
  { id: 'ami:s', name: 'Sarah', accounts: [{ platform: 'steam', id: 'S' }, { platform: 'xbox', id: 'Sarah Plays' }], createdAt: '2026-12-01T00:00:00Z' },
  { id: 'ami:n', name: 'Noa', accounts: [{ platform: 'xbox', id: 'Noa#123' }], createdAt: '2026-12-02T00:00:00Z' },
];

const XBOX: XboxFriend[] = [
  { xuid: 'X1', gamertag: 'SarahPlays', status: 'online', totals: { minutes: 400, owned: 2 } },
  { xuid: 'N1', gamertag: 'Noa', uniqueGamertag: 'Noa#123', status: 'offline', totals: { minutes: 900, owned: 7 } },
  { xuid: 'T1', gamertag: 'Theo', status: 'online', totals: 'private' },
  { xuid: 'U1', gamertag: 'Ulysse', status: 'online', totals: null },
  { xuid: 'Z1', gamertag: 'Zoe', status: 'online', totals: { minutes: 30, owned: 1 } },
];

const MINE = [game('steam', '1', 120), game('xbox', 'fh5', 600, { xbox: { titleId: '123' } }), game('xbox', 'local', 500), game('xbox', 'hid', 999, { xbox: { titleId: '9' }, hidden: true })];

const board = (boards: ReturnType<typeof buildLeaderboards>, id: string) => boards.find((b) => b.id === id)!;
const value = (boards: ReturnType<typeof buildLeaderboards>, id: string, rowId: string) => board(boards, id).rows.find((r) => r.id === rowId)?.value;

describe('classements avec les amis Xbox', () => {
  const boards = buildLeaderboards(OVERVIEW, MINE, { name: 'Toi' }, { friends: XBOX, links: LINKS });

  it('adds the Xbox hours and games of a friend to the row of their Steam friend on the same card', () => {
    expect(value(boards, 'total', 'S')).toBe(1000);
    expect(value(boards, 'owned', 'S')).toBe(5);
    expect(board(boards, 'total').rows.filter((r) => r.name === 'Sarah')).toHaveLength(1);
    expect(board(boards, 'total').rows.some((r) => r.id === 'xbox:X1')).toBe(false);
  });

  it('gives an Xbox-only friend their own row, named after their card or gamertag', () => {
    const noa = board(boards, 'total').rows.find((r) => r.id === 'xbox:N1')!;
    expect(noa).toMatchObject({ name: 'Noa', value: 900, personId: 'ami:n' });
    expect(value(boards, 'owned', 'xbox:N1')).toBe(7);
    const zoe = board(boards, 'total').rows.find((r) => r.id === 'xbox:Z1')!;
    expect(zoe).toMatchObject({ name: 'Zoe', value: 30 });
    expect(zoe.personId).toBeUndefined();
    expect(board(boards, 'total').rows[0].id).toBe('S');
  });

  it('skips private or unread Xbox games', () => {
    const ids = board(boards, 'total').rows.map((r) => r.id);
    expect(ids).not.toContain('xbox:T1');
    expect(ids).not.toContain('xbox:U1');
  });

  it('counts my own Xbox account games (not hidden, not other Xbox games) in total and owned', () => {
    expect(value(boards, 'total', 'me')).toBe(720);
    expect(value(boards, 'owned', 'me')).toBe(2);
  });

  it('leaves the 2-week, played and affinity boards on Steam only', () => {
    const plain = buildLeaderboards(OVERVIEW, MINE, { name: 'Toi' });
    for (const id of ['recent', 'played', 'affinity']) expect(board(boards, id).rows).toEqual(board(plain, id).rows);
    expect(value(plain, 'total', 'S')).toBe(600);
    expect(value(plain, 'total', 'me')).toBe(120);
  });

  it('merges two Xbox accounts of the same card into one row', () => {
    const links: LinkedFriend[] = [{ id: 'ami:n', name: 'Noa', accounts: [{ platform: 'xbox', id: 'Noa#123' }, { platform: 'xbox', id: 'NoaAlt' }], createdAt: '2026-12-02T00:00:00Z' }];
    const friends: XboxFriend[] = [XBOX[1], { xuid: 'N2', gamertag: 'NoaAlt', status: 'offline', totals: { minutes: 100, owned: 1 } }];
    const b = buildLeaderboards(OVERVIEW, [], { name: 'Toi' }, { friends, links });
    expect(board(b, 'total').rows.filter((r) => r.name === 'Noa').map((r) => r.value)).toEqual([1000]);
    expect(value(b, 'owned', 'xbox:N1')).toBe(8);
  });

  it('works with no Steam friends at all', () => {
    const empty: FriendsOverview = { status: 'ok', friends: [], events: [] };
    const only = buildLeaderboards(empty, MINE, { name: 'Toi' }, { friends: XBOX, links: LINKS });
    // Sans ami Steam listé, Sarah a sa propre ligne Xbox, au nom de sa fiche.
    expect(board(only, 'total').rows.map((r) => [r.id, r.value])).toEqual([
      ['xbox:N1', 900],
      ['me', 720],
      ['xbox:X1', 400],
      ['xbox:Z1', 30],
    ]);
    expect(board(only, 'total').rows.find((r) => r.id === 'xbox:X1')!.name).toBe('Sarah');
  });
});

describe('nombre d’amis par plateforme avec les amis Xbox', () => {
  it('counts Xbox friends without a card once, and cards with their gamertag once', () => {
    const counts = platformCounts(LINKS, ['S', 'K'], { xbox: XBOX });
    // Fiches Sarah et Noa (déjà amies Xbox) + Theo, Ulysse et Zoe sans fiche.
    expect(counts.find((c) => c.platform === 'xbox')!.count).toBe(5);
    expect(counts.find((c) => c.platform === 'steam')!.count).toBe(2);
  });

  it('stays as before without Xbox friends', () => {
    expect(platformCounts(LINKS, ['S'])).toEqual(platformCounts(LINKS, ['S'], { xbox: [] }));
    expect(platformCounts(LINKS, ['S']).find((c) => c.platform === 'xbox')!.count).toBe(2);
  });
});

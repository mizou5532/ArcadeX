import { describe, expect, it } from 'vitest';
import type { FriendGameEntry, FriendPresence } from '../../src/shared/types';
import { formatInGameFor, formatSeenAgo, friendsPillLabel, groupFriends, presenceGroup, sortOwners, toPresence } from '../../src/shared/friends';

const NOW = '2026-11-29T12:00:00.000Z';
const f = (o: Partial<FriendPresence> & { name: string }): FriendPresence => ({ steamId: o.name, status: 'online', private: false, ...o });

describe('toPresence', () => {
  it('maps a friend in game', () => {
    const p = toPresence({ steamid: '1', personaname: 'Karim', avatarmedium: 'https://a/k.jpg', personastate: 1, gameid: '1245620', gameextrainfo: 'Elden Ring', communityvisibilitystate: 3 }, undefined, NOW);
    expect(p).toEqual({ steamId: '1', name: 'Karim', avatarUrl: 'https://a/k.jpg', status: 'ingame', gameName: 'Elden Ring', gameAppId: '1245620', private: false });
  });
  it('maps persona states', () => {
    expect(toPresence({ steamid: '1', personastate: 2 }, undefined, NOW).status).toBe('busy');
    expect(toPresence({ steamid: '1', personastate: 3 }, undefined, NOW).status).toBe('away');
    expect(toPresence({ steamid: '1', personastate: 4 }, undefined, NOW).status).toBe('away');
    expect(toPresence({ steamid: '1', personastate: 5 }, undefined, NOW).status).toBe('online');
    expect(toPresence({ steamid: '1', personastate: 6 }, undefined, NOW).status).toBe('online');
    expect(toPresence({ steamid: '1', personastate: 0 }, undefined, NOW).status).toBe('offline');
  });
  it('keeps lastSeen and privacy, names an unnamed friend by id', () => {
    const p = toPresence({ steamid: '42', personastate: 0, lastlogoff: 1764406800, communityvisibilitystate: 1 }, undefined, NOW);
    expect(p.lastSeen).toBe(new Date(1764406800 * 1000).toISOString());
    expect(p.private).toBe(true);
    expect(p.name).toBe('42');
  });
  it('only dates a game session it saw start', () => {
    const raw = { steamid: '1', personastate: 1, gameid: '10', gameextrainfo: 'X' };
    expect(toPresence(raw, undefined, NOW).inGameSince).toBeUndefined();
    const prevOnline = f({ steamId: '1', name: 'K' });
    expect(toPresence(raw, prevOnline, NOW).inGameSince).toBe(NOW);
    const prevSame = f({ steamId: '1', name: 'K', status: 'ingame', gameAppId: '10', gameName: 'X', inGameSince: '2026-11-29T11:00:00.000Z' });
    expect(toPresence(raw, prevSame, NOW).inGameSince).toBe('2026-11-29T11:00:00.000Z');
    const prevOther = f({ steamId: '1', name: 'K', status: 'ingame', gameAppId: '11', gameName: 'Y', inGameSince: '2026-11-29T11:00:00.000Z' });
    expect(toPresence(raw, prevOther, NOW).inGameSince).toBe(NOW);
  });
  it('treats a non-Steam game (no gameid) as in game', () => {
    const p = toPresence({ steamid: '1', personastate: 1, gameextrainfo: 'Minecraft' }, undefined, NOW);
    expect(p.status).toBe('ingame');
    expect(p.gameAppId).toBeUndefined();
  });
});

describe('groups and labels', () => {
  const list = [
    f({ name: 'zoé', status: 'ingame', gameName: 'B' }),
    f({ name: 'Ali', status: 'ingame', gameName: 'A' }),
    f({ name: 'Bob', status: 'online' }),
    f({ name: 'Cyd', status: 'busy' }),
    f({ name: 'Dan', status: 'away' }),
    f({ name: 'Eve', status: 'offline' }),
  ];
  it('groups and sorts', () => {
    const g = groupFriends(list);
    expect(g.ingame.map((x) => x.name)).toEqual(['Ali', 'zoé']);
    expect(g.online.map((x) => x.name)).toEqual(['Bob']);
    expect(g.away.map((x) => x.name)).toEqual(['Cyd', 'Dan']);
    expect(g.offline.map((x) => x.name)).toEqual(['Eve']);
    expect(presenceGroup('busy')).toBe('away');
  });
  it('builds the pill label', () => {
    expect(friendsPillLabel(list)).toBe('2 en jeu');
    expect(friendsPillLabel(list.slice(2))).toBe('3 en ligne');
    expect(friendsPillLabel([f({ name: 'x', status: 'offline' })])).toBeNull();
    expect(friendsPillLabel([])).toBeNull();
  });
});

describe('time labels', () => {
  const now = new Date(NOW);
  it('formats last seen', () => {
    expect(formatSeenAgo('2026-11-29T09:00:00.000Z', now)).toBe('Vu il y a 3 h');
    expect(formatSeenAgo('2026-11-29T11:55:00.000Z', now)).toBe('Vu il y a 5 min');
    expect(formatSeenAgo('2026-11-27T12:00:00.000Z', now)).toBe('Vu il y a 2 j');
    expect(formatSeenAgo('2026-11-29T11:59:40.000Z', now)).toBe("Vu à l'instant");
    expect(formatSeenAgo(undefined, now)).toBe('');
    expect(formatSeenAgo('nope', now)).toBe('');
  });
  it('formats in-game duration', () => {
    expect(formatInGameFor('2026-11-29T11:35:00.000Z', now)).toBe('depuis 25 min');
    expect(formatInGameFor('2026-11-29T10:55:00.000Z', now)).toBe('depuis 1 h 05');
    expect(formatInGameFor(undefined, now)).toBe('');
  });
});

describe('sortOwners', () => {
  it('sorts by playtime, never-launched last', () => {
    const e = (name: string, playtimeMinutes: number): FriendGameEntry => ({ steamId: name, name, playtimeMinutes, lastPlayed: null, inGame: false });
    expect(sortOwners([e('a', 0), e('b', 10), e('c', 300), e('d', 0)]).map((x) => x.name)).toEqual(['c', 'b', 'a', 'd']);
  });
});

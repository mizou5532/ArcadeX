import { DEMO_EN } from './demo-en';
import { getLanguage } from './i18n';
import type { FriendEvent, FriendGameEntry, FriendOwnedGame, FriendPresence, FriendProfile, FriendProfileExtras, FriendsOverview, GameFriends, LinkedFriend } from './types';

/** Amis factices du mode démo : tous les cas d'affichage (en jeu, en ligne, occupé, hors ligne, privé). */
export function demoFriends(now: Date = new Date()): FriendPresence[] {
  const ago = (min: number) => new Date(now.getTime() - min * 60_000).toISOString();
  return [
    { steamId: 'demo-karim', name: 'Karim', status: 'ingame', gameName: 'Hollow Knight: Silksong', gameAppId: '1030300', inGameSince: ago(25), private: false },
    { steamId: 'demo-sarah', name: 'Sarah', status: 'ingame', gameName: 'Hades II', gameAppId: '1145350', private: false },
    { steamId: 'demo-lucas', name: 'Lucas', status: 'online', private: false },
    { steamId: 'demo-ines', name: 'Inès', status: 'busy', private: false },
    { steamId: 'demo-yanis', name: 'Yanis', status: 'offline', lastSeen: ago(180), private: false },
    { steamId: 'demo-nora', name: 'Nora', status: 'offline', private: false },
    { steamId: 'demo-tom', name: 'Tom', status: 'offline', lastSeen: ago(3 * 24 * 60), private: true },
  ];
}

const OWNERS: Record<string, (Omit<FriendGameEntry, 'inGame' | 'achievements'> & { ach: [number, number] | null })[]> = {
  '1030300': [
    { steamId: 'demo-karim', name: 'Karim', playtimeMinutes: 2590, lastPlayed: '2026-11-29T10:00:00.000Z', ach: [41, 52] },
    { steamId: 'demo-lucas', name: 'Lucas', playtimeMinutes: 610, lastPlayed: '2026-11-20T18:00:00.000Z', ach: [12, 52] },
    { steamId: 'demo-nora', name: 'Nora', playtimeMinutes: 0, lastPlayed: null, ach: null },
  ],
  '1145350': [
    { steamId: 'demo-sarah', name: 'Sarah', playtimeMinutes: 1500, lastPlayed: '2026-11-29T11:00:00.000Z', ach: [30, 49] },
  ],
  '367520': [
    { steamId: 'demo-karim', name: 'Karim', playtimeMinutes: 5400, lastPlayed: '2025-08-02T20:00:00.000Z', ach: [63, 63] },
    { steamId: 'demo-yanis', name: 'Yanis', playtimeMinutes: 2950, lastPlayed: '2024-03-10T20:00:00.000Z', ach: null },
  ],
  '1174180': [
    { steamId: 'demo-karim', name: 'Karim', playtimeMinutes: 6420, lastPlayed: '2026-11-10T22:00:00.000Z', ach: [32, 51] },
    { steamId: 'demo-sarah', name: 'Sarah', playtimeMinutes: 2880, lastPlayed: '2026-10-18T19:00:00.000Z', ach: [18, 51] },
    { steamId: 'demo-lucas', name: 'Lucas', playtimeMinutes: 540, lastPlayed: '2026-09-05T15:00:00.000Z', ach: [6, 51] },
  ],
  '1091500': [
    { steamId: 'demo-karim', name: 'Karim', playtimeMinutes: 5100, lastPlayed: '2026-11-18T21:00:00.000Z', ach: [40, 57] },
    { steamId: 'demo-sarah', name: 'Sarah', playtimeMinutes: 3720, lastPlayed: '2026-11-02T20:00:00.000Z', ach: [31, 57] },
    { steamId: 'demo-lucas', name: 'Lucas', playtimeMinutes: 1920, lastPlayed: '2026-08-11T17:00:00.000Z', ach: [15, 57] },
    { steamId: 'demo-yanis', name: 'Yanis', playtimeMinutes: 840, lastPlayed: '2026-06-22T22:00:00.000Z', ach: null },
  ],
  '1426210': [
    { steamId: 'demo-sarah', name: 'Sarah', playtimeMinutes: 900, lastPlayed: '2026-11-14T20:00:00.000Z', ach: [19, 20] },
    { steamId: 'demo-lucas', name: 'Lucas', playtimeMinutes: 840, lastPlayed: '2026-11-14T20:00:00.000Z', ach: [19, 20] },
    { steamId: 'demo-nora', name: 'Nora', playtimeMinutes: 420, lastPlayed: '2026-10-01T18:00:00.000Z', ach: [9, 20] },
  ],
  '1086940': [
    { steamId: 'demo-sarah', name: 'Sarah', playtimeMinutes: 7320, lastPlayed: '2026-11-26T22:30:00.000Z', ach: [39, 54] },
    { steamId: 'demo-lucas', name: 'Lucas', playtimeMinutes: 4080, lastPlayed: '2026-11-20T21:00:00.000Z', ach: [24, 54] },
    { steamId: 'demo-ines', name: 'Inès', playtimeMinutes: 1620, lastPlayed: '2026-11-05T19:00:00.000Z', ach: [11, 54] },
  ],
  '1245620': [
    { steamId: 'demo-karim', name: 'Karim', playtimeMinutes: 8820, lastPlayed: '2026-11-21T23:00:00.000Z', ach: [42, 42] },
    { steamId: 'demo-yanis', name: 'Yanis', playtimeMinutes: 4920, lastPlayed: '2026-10-12T20:00:00.000Z', ach: [29, 42] },
  ],
  '2215430': [
    { steamId: 'demo-lucas', name: 'Lucas', playtimeMinutes: 2580, lastPlayed: '2026-11-19T21:00:00.000Z', ach: [34, 77] },
  ],
  '2246340': [
    { steamId: 'demo-karim', name: 'Karim', playtimeMinutes: 3120, lastPlayed: '2026-11-28T19:00:00.000Z', ach: [26, 50] },
    { steamId: 'demo-sarah', name: 'Sarah', playtimeMinutes: 1440, lastPlayed: '2026-11-24T20:00:00.000Z', ach: [14, 50] },
  ],
  '1903340': [
    { steamId: 'demo-karim', name: 'Karim', playtimeMinutes: 2460, lastPlayed: '2026-11-27T21:00:00.000Z', ach: [28, 55] },
    { steamId: 'demo-sarah', name: 'Sarah', playtimeMinutes: 720, lastPlayed: '2026-11-25T19:30:00.000Z', ach: [10, 55] },
  ],
  '2001120': [
    { steamId: 'demo-sarah', name: 'Sarah', playtimeMinutes: 960, lastPlayed: '2026-11-22T20:00:00.000Z', ach: [18, 20] },
    { steamId: 'demo-lucas', name: 'Lucas', playtimeMinutes: 960, lastPlayed: '2026-11-22T20:00:00.000Z', ach: [18, 20] },
  ],
  '1244090': [
    { steamId: 'demo-nora', name: 'Nora', playtimeMinutes: 1860, lastPlayed: '2026-10-15T18:00:00.000Z', ach: [24, 42] },
  ],
};

export function demoFriendsForGame(appId: string, withAchievements: boolean, now: Date = new Date()): GameFriends {
  const presence = new Map(demoFriends(now).map((f) => [f.steamId, f]));
  const owners = (OWNERS[appId] ?? []).map(({ ach, ...o }) => {
    const p = presence.get(o.steamId);
    const out: FriendGameEntry = { ...o, inGame: p?.status === 'ingame' && p.gameAppId === appId };
    if (withAchievements) out.achievements = ach && o.playtimeMinutes > 0 ? { unlocked: ach[0], total: ach[1] } : null;
    return out;
  });
  return { status: 'ok', owners, privateCount: 1 };
}

// ---- Profils démo (spec 2026-11-29-friend-profile-design) --------------------------------------

const NAMES: Record<string, string> = {
  '367520': 'Hollow Knight', '1030300': 'Hollow Knight: Silksong', '1145360': 'Hades', '1145350': 'Hades II',
  '262060': 'Darkest Dungeon', '1562430': 'DREDGE', '632470': 'Disco Elysium - The Final Cut', '1794680': 'Vampire Survivors',
  '413150': 'Stardew Valley', '504230': 'Celeste', '646570': 'Slay the Spire', '588650': 'Dead Cells', '2379780': 'Balatro',
  '1245620': 'ELDEN RING', '1091500': 'Cyberpunk 2077', '1086940': "Baldur's Gate 3", '730': 'Counter-Strike 2',
  '105600': 'Terraria', '892970': 'Valheim', '1174180': 'Red Dead Redemption 2', '2358720': 'Black Myth: Wukong',
};
const GENRES: Record<string, string[]> = {
  '1245620': ['Action', 'RPG'], '1091500': ['RPG', 'Action'], '1086940': ['RPG', 'Aventure', 'Stratégie'], '730': ['Action', 'Free-to-play'],
  '105600': ['Action', 'Aventure', 'Indépendant', 'RPG'], '892970': ['Action', 'Aventure', 'Indépendant', 'RPG'],
  '1174180': ['Action', 'Aventure'], '2358720': ['Action', 'Aventure', 'RPG'],
};
/** [appId, minutes, jours depuis la dernière session (null = jamais), succès [débloqués, total] | null] */
type Row = [string, number, number | null, [number, number] | null];
const LIBRARIES: Record<string, { rows: Row[]; level: number; badges: number; xp: number; created: string; country?: string; since: string; recent: [string, number][]; common: string[] | 'private' }> = {
  'demo-karim': {
    rows: [
      ['367520', 5400, 480, [63, 63]], ['1030300', 2590, 0, [41, 52]], ['1245620', 8650, 12, [38, 42]], ['1086940', 6120, 40, [44, 54]],
      ['646570', 2310, 90, [30, 46]], ['1145360', 1880, 200, [35, 49]], ['730', 4100, 3, null], ['588650', 960, 300, [22, 50]],
      ['2358720', 2050, 25, [61, 81]], ['2379780', 740, 6, [10, 34]], ['105600', 0, null, null], ['1174180', 30, 700, [1, 51]],
    ],
    level: 47, badges: 63, xp: 15870, created: '2013-05-14T18:00:00.000Z', country: 'FR', since: '2017-09-02T20:00:00.000Z',
    recent: [['1030300', 410], ['730', 230], ['1245620', 95]], common: ['demo-lucas', 'demo-ines', 'demo-tom'],
  },
  'demo-sarah': {
    rows: [
      ['1145350', 1500, 0, [30, 49]], ['1145360', 3300, 60, [49, 49]], ['413150', 7200, 15, [33, 40]], ['504230', 900, 400, [20, 32]],
      ['1086940', 4300, 30, [31, 54]], ['892970', 1250, 150, [5, 11]], ['1562430', 0, null, null],
    ],
    level: 22, badges: 18, xp: 3420, created: '2018-01-20T18:00:00.000Z', country: 'BE', since: '2020-04-11T20:00:00.000Z',
    recent: [['1145350', 640], ['413150', 120]], common: ['demo-karim'],
  },
  'demo-lucas': {
    rows: [['1030300', 610, 9, [12, 52]], ['730', 12600, 0, null], ['1091500', 3100, 70, [28, 57]], ['105600', 2400, 200, [40, 88]], ['1794680', 300, 20, [80, 237]]],
    level: 12, badges: 9, xp: 1620, created: '2016-07-03T18:00:00.000Z', since: '2021-12-24T20:00:00.000Z',
    recent: [['730', 900], ['1794680', 120]], common: 'private',
  },
  'demo-ines': {
    rows: [['2379780', 2600, 1, [28, 34]], ['646570', 1700, 30, [35, 46]], ['632470', 2200, 120, [30, 45]], ['1562430', 820, 60, [12, 25]]],
    level: 31, badges: 40, xp: 7900, created: '2015-03-09T18:00:00.000Z', country: 'CA', since: '2019-06-30T20:00:00.000Z',
    recent: [['2379780', 300]], common: ['demo-karim'],
  },
  'demo-yanis': {
    rows: [['367520', 2950, 600, null], ['1174180', 5300, 100, [30, 51]], ['1245620', 400, 300, [8, 42]]],
    level: 8, badges: 5, xp: 900, created: '2019-11-11T18:00:00.000Z', since: '2022-03-15T20:00:00.000Z',
    recent: [], common: [],
  },
  'demo-nora': {
    rows: [['1030300', 0, null, null], ['413150', 1900, 50, [20, 40]], ['504230', 650, 80, [15, 32]]],
    level: 5, badges: 3, xp: 400, created: '2021-02-01T18:00:00.000Z', since: '2023-08-08T20:00:00.000Z',
    recent: [], common: ['demo-sarah'],
  },
};

/** Date d'amitié de la démo : Sarah fête toujours ses 5 ans d'amitié aujourd'hui (carte « À ne pas manquer »). */
function demoSince(id: string, now: Date): string | undefined {
  if (id === 'demo-sarah') return new Date(now.getFullYear() - 5, now.getMonth(), now.getDate(), 20).toISOString();
  return LIBRARIES[id]?.since;
}

export function demoFriendProfile(id: string, now: Date = new Date()): FriendProfile | null {
  const presences = demoFriends(now);
  const presence = presences.find((f) => f.steamId === id);
  if (!presence) return null;
  const lib = LIBRARIES[id];
  if (!lib) {
    // Tom : profil privé.
    return { presence, friendSince: '2016-01-05T20:00:00.000Z', level: null, badges: null, xp: null, recent: 'private', games: 'private', commonFriends: 'private' };
  }
  const day = 86_400_000;
  const games: FriendOwnedGame[] = lib.rows.map(([appId, min, days]) => ({
    appId, name: NAMES[appId] ?? appId, playtimeMinutes: min, lastPlayed: days === null ? null : new Date(now.getTime() - days * day).toISOString(),
  }));
  const out: FriendProfile = {
    presence, createdAt: lib.created, friendSince: demoSince(id, now) ?? lib.since, level: lib.level, badges: lib.badges, xp: lib.xp,
    recent: lib.recent.map(([appId, m]) => ({ appId, name: NAMES[appId] ?? appId, minutes2Weeks: m, playtimeMinutes: games.find((g) => g.appId === appId)?.playtimeMinutes ?? m })),
    games,
    commonFriends: lib.common === 'private' ? 'private' : presences.filter((p) => (lib.common as string[]).includes(p.steamId)),
  };
  if (lib.country) out.country = lib.country;
  return out;
}

export function demoFriendProfileExtras(id: string, myAppIds: readonly string[]): FriendProfileExtras {
  const lib = LIBRARIES[id];
  const out: FriendProfileExtras = { genres: {}, achievements: {} };
  if (!lib) return out;
  const mine = new Set(myAppIds);
  const played = [...lib.rows].filter((r) => r[1] > 0).sort((a, b) => b[1] - a[1]);
  for (const [appId] of played.filter((r) => !mine.has(r[0])).slice(0, 15)) if (GENRES[appId]) out.genres[appId] = getLanguage() === 'en' ? GENRES[appId].map((g) => DEMO_EN[g] ?? g) : GENRES[appId];
  for (const [appId, , , ach] of played.slice(0, 8)) out.achievements[appId] = ach ? { unlocked: ach[0], total: ach[1] } : null;
  return out;
}

/** Aperçu démo de la page « Tes amis » : jeux, 2 dernières semaines et une dizaine d'événements. */
export function demoFriendsOverview(now: Date = new Date()): FriendsOverview {
  const friends = demoFriends(now).map((presence) => {
    const p = demoFriendProfile(presence.steamId, now);
    const entry: FriendsOverview['friends'][number] = {
      presence,
      games: !p || !Array.isArray(p.games) ? ('private' as const) : p.games.map((g) => [g.appId, g.playtimeMinutes] as [string, number]),
      recent: p ? p.recent : ('private' as const),
    };
    const since = p?.friendSince;
    if (since) entry.friendSince = since;
    if (p && Array.isArray(p.games)) {
      const top = [...p.games].sort((a, b) => b.playtimeMinutes - a.playtimeMinutes)[0];
      if (top && top.playtimeMinutes > 0) entry.topGameName = top.name;
    }
    return entry;
  });
  const ago = (hours: number) => new Date(now.getTime() - hours * 3_600_000).toISOString();
  const ev = (friendId: string, kind: FriendEvent['kind'], appId: string, hours: number, minutes?: number): FriendEvent => ({
    friendId, kind, appId, name: NAMES[appId] ?? appId, at: ago(hours), ...(minutes ? { minutes } : {}),
  });
  const events: FriendEvent[] = [
    ev('demo-karim', 'session', '1030300', 3, 410),
    ev('demo-sarah', 'first-play', '1145350', 9, 240),
    ev('demo-lucas', 'session', '730', 20, 300),
    ev('demo-ines', 'new-game', '2379780', 30),
    ev('demo-karim', 'session', '730', 50, 150),
    ev('demo-sarah', 'session', '413150', 70, 120),
    ev('demo-karim', 'new-game', '2358720', 100),
    ev('demo-nora', 'new-game', '1030300', 140),
    ev('demo-yanis', 'session', '1174180', 200, 180),
    ev('demo-lucas', 'first-play', '1794680', 260, 300),
  ];
  return { status: 'ok', friends, events, demo: true };
}

/**
 * Fiches d'amis multi-plateformes de la démo (spec 2026-12-06-amis-multiplateformes) : trois amis Steam avec
 * d'autres comptes, deux personnes hors Steam, et une Nora hors Steam au même nom que l'amie Steam (suggestion).
 */
export function demoFriendLinks(): LinkedFriend[] {
  const at = (day: number) => `2026-11-${String(day).padStart(2, '0')}T20:00:00.000Z`;
  return [
    { id: 'ami:de0000000001', name: 'Karim', accounts: [{ platform: 'steam', id: 'demo-karim' }, { platform: 'riot', id: 'Karim#EUW' }, { platform: 'battlenet', id: 'Karim#2194' }], createdAt: at(2) },
    { id: 'ami:de0000000002', name: 'Sarah', accounts: [{ platform: 'steam', id: 'demo-sarah' }, { platform: 'xbox', id: 'SarahPlays' }, { platform: 'epic', id: 'sarah_epic' }], createdAt: at(4) },
    { id: 'ami:de0000000003', name: 'Lucas', accounts: [{ platform: 'steam', id: 'demo-lucas' }, { platform: 'epic', id: 'LucasLuc' }], createdAt: at(6) },
    { id: 'ami:de0000000004', name: 'Mehdi', accounts: [{ platform: 'riot', id: 'Mehdi#7777' }, { platform: 'ubisoft', id: 'Mehdi.Ubi' }], createdAt: at(8) },
    { id: 'ami:de0000000005', name: 'Jade', accounts: [{ platform: 'battlenet', id: 'Jade#1188' }, { platform: 'gog', id: 'jade_gog' }], createdAt: at(10) },
    { id: 'ami:de0000000006', name: 'Nora', accounts: [{ platform: 'ea', id: 'NoraEA' }], createdAt: at(12) },
  ];
}

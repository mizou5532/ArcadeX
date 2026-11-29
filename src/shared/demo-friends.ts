import type { FriendGameEntry, FriendPresence, GameFriends } from './types';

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
    { steamId: 'demo-karim', name: 'Karim', playtimeMinutes: 3920, lastPlayed: '2026-11-29T10:00:00.000Z', ach: [41, 52] },
    { steamId: 'demo-lucas', name: 'Lucas', playtimeMinutes: 610, lastPlayed: '2026-11-20T18:00:00.000Z', ach: [12, 52] },
    { steamId: 'demo-nora', name: 'Nora', playtimeMinutes: 0, lastPlayed: null, ach: null },
  ],
  '1145350': [
    { steamId: 'demo-sarah', name: 'Sarah', playtimeMinutes: 1500, lastPlayed: '2026-11-29T11:00:00.000Z', ach: [30, 49] },
  ],
  '367520': [
    { steamId: 'demo-karim', name: 'Karim', playtimeMinutes: 5400, lastPlayed: '2025-08-02T20:00:00.000Z', ach: [63, 63] },
    { steamId: 'demo-yanis', name: 'Yanis', playtimeMinutes: 1260, lastPlayed: '2024-03-10T20:00:00.000Z', ach: null },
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

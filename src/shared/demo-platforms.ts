/**
 * Données d'exemple du compte Xbox (spec 2026-12-07-connexion-xbox-riot) : mode démo de l'appli et
 * aperçu web. Tout est fixe (pas de hasard) ; Sarah (Xbox) a déjà une fiche d'ami.
 */
import { DEMO_GAMES } from './demo';
import type { Game, XboxFriend, XboxFriendGame, XboxFriendProfile, XboxStatus } from './types';

const DAY_MS = 86_400_000;
const UPDATED = '2026-11-28T08:00:00.000Z';

export const DEMO_XBOX_STATUS: XboxStatus = { state: 'ok', gamertag: 'NovaArcade', updatedAt: UPDATED, demo: true };

/** Jeux du compte Xbox de la démo (Forza installé sur le PC, les autres liés au compte, deux joués sur console). */
export function demoXboxGames(): Game[] {
  return DEMO_GAMES.filter((g) => g.platform === 'xbox' && g.xbox);
}

/** Titres que les amis Xbox de la démo possèdent : [titleId, nom, image, succès au total, Gamerscore au total]. */
const TITLES: [string, string, string | null, number, number][] = [
  ['2030093255', 'Forza Horizon 5', '1551360', 60, 5000],
  ['2043073184', 'Halo Infinite', '1240440', 119, 1600],
  ['1717113201', 'Sea of Thieves', '1172620', 250, 5000],
  ['1958430201', 'Starfield', '1716740', 50, 1000],
  ['1144039928', 'Halo: The Master Chief Collection', '976730', 700, 7000],
  ['2030121134', 'Gears 5', '1097840', 84, 1250],
  ['1828326430', 'Minecraft', null, 118, 1000],
  ['1890613342', 'Hi-Fi Rush', '1817230', 54, 1000],
];

const cover = (appId: string) => `https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/library_600x900_2x.jpg`;

/** Jeux d'un ami : [indice dans TITLES, minutes, jours depuis la dernière partie, part des succès (0 à 1)]. */
function friendGames(rows: [number, number, number, number][]): XboxFriendGame[] {
  return rows.map(([i, minutes, days, part]) => {
    const [titleId, name, art, achTotal, gsTotal] = TITLES[i];
    const unlocked = Math.round(achTotal * part);
    return {
      titleId, name, minutes,
      lastPlayed: new Date(Date.parse(UPDATED) - days * DAY_MS).toISOString(),
      achievements: { unlocked, total: achTotal },
      gamerscore: { current: Math.round((gsTotal * unlocked) / achTotal / 5) * 5, total: gsTotal },
      ...(art ? { image: cover(art) } : {}),
    };
  });
}

type DemoXbox = Omit<XboxFriend, 'totals'> & { games: XboxFriendGame[] | 'private' };

const XBOX: DemoXbox[] = [
  {
    xuid: 'demo-x-sarah', gamertag: 'SarahPlays', status: 'ingame', gameName: 'Forza Horizon 5', presenceText: 'Horizon Festival',
    games: friendGames([[0, 3120, 0, 0.62], [2, 1480, 3, 0.31], [5, 640, 40, 0.48], [7, 160, 90, 0.2]]),
  },
  {
    xuid: 'demo-x-noa', gamertag: 'Noa', uniqueGamertag: 'Noa#4821', status: 'online',
    games: friendGames([[4, 6210, 1, 0.55], [1, 3890, 2, 0.47], [6, 2460, 12, 0.73], [5, 1170, 30, 0.81], [3, 540, 65, 0.2]]),
  },
  { xuid: 'demo-x-theo', gamertag: 'TheoRush', status: 'offline', games: 'private' },
  {
    xuid: 'demo-x-ines', gamertag: 'InesK', status: 'away',
    games: friendGames([[6, 1890, 2, 0.4], [2, 960, 9, 0.12], [7, 420, 21, 0.9]]),
  },
];

function withTotals({ games, ...f }: DemoXbox): XboxFriend {
  const totals = games === 'private' ? ('private' as const) : { minutes: games.reduce((s, g) => s + (g.minutes ?? 0), 0), owned: games.length };
  return { ...f, totals };
}

export const DEMO_XBOX_FRIENDS: XboxFriend[] = XBOX.map(withTotals);

export function demoXboxProfile(xuid: string): XboxFriendProfile | null {
  const f = XBOX.find((x) => x.xuid === xuid);
  if (!f) return null;
  const games = f.games === 'private' ? 'private' : [...f.games].sort((a, b) => (b.minutes ?? -1) - (a.minutes ?? -1));
  const gamerscore = games === 'private' ? null : games.reduce((s, g) => s + (g.gamerscore?.current ?? 0), 0);
  return { friend: withTotals(f), games, gamerscore };
}

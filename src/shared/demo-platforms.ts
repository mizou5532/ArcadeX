/**
 * Données d'exemple des comptes Xbox et Riot (spec 2026-12-07-connexion-xbox-riot) : mode démo de l'appli et
 * aperçu web. Tout est fixe (pas de hasard) ; Sarah (Xbox), Karim et Mehdi (Riot) ont déjà une fiche d'ami.
 */
import { DEMO_GAMES } from './demo';
import type {
  Game, RiotFriend, RiotStatus, ValorantMatch, ValorantSummary, XboxFriend, XboxFriendGame, XboxFriendProfile, XboxStatus,
} from './types';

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

export const DEMO_RIOT_STATUS: RiotStatus = { state: 'ok', riotId: 'Nova#ARC', updatedAt: UPDATED, demo: true };

export const DEMO_RIOT_FRIENDS: RiotFriend[] = [
  { puuid: 'demo-r-karim', riotId: 'Karim#EUW', status: 'ingame', product: 'valorant', valorant: { state: 'ingame', queue: 'competitive', map: 'Ascent', score: [9, 7], tier: 18 } },
  { puuid: 'demo-r-mehdi', riotId: 'Mehdi#7777', status: 'online', product: 'valorant', valorant: { state: 'menus', tier: 13 } },
  { puuid: 'demo-r-lina', riotId: 'Lina#0420', status: 'away', product: 'valorant', valorant: { state: 'pregame', queue: 'unrated', tier: 22 } },
  { puuid: 'demo-r-yanis', riotId: 'Yanis#FR1', status: 'offline' },
];

const MAPS = ['Ascent', 'Bind', 'Haven', 'Split', 'Lotus', 'Sunset', 'Icebox', 'Breeze', 'Pearl', 'Abyss'];
const AGENTS = ['Jett', 'Omen', 'Jett', 'Sova', 'Killjoy', 'Omen', 'Jett', 'Reyna'];
const QUEUES = ['competitive', 'competitive', 'unrated', 'competitive', 'swiftplay', 'competitive', 'deathmatch', 'competitive'];

/** 30 parties sur les 45 derniers jours, la plus récente en premier ; mêmes parties pour un même `now`. */
export function demoValorant(now: Date): ValorantSummary {
  const matches: ValorantMatch[] = Array.from({ length: 30 }, (_, i) => {
    const queue = QUEUES[(i * 3) % QUEUES.length];
    const startedAt = new Date(now.getTime() - (i * 1.45 * DAY_MS + (2 + ((i * 7) % 9)) * 3_600_000)).toISOString();
    const won = (i * 5 + 1) % 7 < 4;
    const draw = queue === 'competitive' && i % 13 === 7;
    const kills = 8 + ((i * 11) % 17) + (queue === 'deathmatch' ? 14 : 0);
    const deaths = 9 + ((i * 7) % 11);
    const assists = 2 + ((i * 5) % 9);
    let score: [number, number];
    let minutes: number;
    if (queue === 'deathmatch') {
      // Combat à mort : mes éliminations contre le meilleur des autres joueurs.
      score = [kills, won ? kills - 3 : kills + 6];
      minutes = 9;
    } else if (queue === 'swiftplay') {
      score = won ? [5, 1 + (i % 4)] : [1 + (i % 4), 5];
      minutes = 15 + (i % 4);
    } else {
      const other = 3 + ((i * 3) % 9);
      score = draw ? [12, 12] : won ? [13, other] : [other, 13];
      minutes = draw ? 52 : 28 + ((i * 7) % 15);
    }
    return {
      id: `demo-v-${String(30 - i).padStart(2, '0')}`, startedAt, minutes, queue,
      map: MAPS[(i * 7) % MAPS.length], agent: AGENTS[(i * 5) % AGENTS.length],
      result: draw ? 'draw' : won ? 'win' : 'loss', score, kills, deaths, assists,
    };
  });
  return { riotId: 'Nova#ARC', tier: 17, rr: 64, bestTier: 19, matches, updatedAt: now.toISOString(), demo: true };
}

import { canonicalGameKey } from './game-groups';
import { isTechnicalCategory } from './library';
import type { FriendOwnedGame, FriendProfile, FriendProfileExtras, Game, Platform } from './types';
import { numberFormat, t } from './i18n';

/**
 * Statistiques du profil d'un ami (spec 2026-11-29-friend-profile-design §5.2) : sur lui seul et
 * comparées à l'utilisateur (`myGames` = bibliothèque). Ses jeux (Steam) sont rapprochés de mes copies Steam par l'AppID,
 * sinon de mes copies des autres plateformes par le titre (spec 2026-12-06-amis-multiplateformes §5.3) ; les totaux
 * d'heures, les genres et « tes jeux qu'il n'a pas » restent sur Steam (ses heures ailleurs sont inconnues).
 */

export interface GenreShare { name: string; minutes: number; share: number }
/** Un jeu à nous deux : `myMinutes` est null quand mon temps sur l'autre plateforme est inconnu. */
export interface CommonGame { appId: string; name: string; myMinutes: number | null; hisMinutes: number; myGameId: string; myPlatform: Platform }
export interface ProfileStats {
  /** Jeux privés ou inconnus : seules l'identité et les amis en commun sont affichés. */
  gamesKnown: boolean;
  totalMinutes: number;
  gameCount: number;
  playedCount: number;
  /** Part de jeux jamais lancés (0..1). */
  neverPlayedShare: number;
  avgMinutesPerPlayed: number | null;
  topGame: FriendOwnedGame | null;
  /** Part de ses heures sur son jeu n° 1 (0..1). */
  topGameShare: number;
  minutes2Weeks: number | null;
  lastGame: FriendOwnedGame | null;
  topGames: FriendOwnedGame[];
  genres: GenreShare[];
  /** Part de ses heures dont le genre est connu (0..1). */
  genresCoverage: number;
  buckets: { label: string; count: number }[];
  achievements: { unlocked: number; total: number; avgRate: number; perfect: number; games: number } | null;
  style: { label: string; reason: string };
  mine: { totalMinutes: number; gameCount: number };
  common: CommonGame[];
  commonShareOfHis: number;
  commonShareOfMine: number;
  affinity: number;
  affinityLabel: string;
  /** « Karim joue 2,3× plus que toi » ; null si l'un des deux n'a pas d'heures. */
  hoursComparison: string | null;
  leads: { his: number; mine: number };
  /** Jeux en commun où il a joué et pas l'utilisateur. */
  tips: CommonGame[];
  hisNotMine: FriendOwnedGame[];
  mineNotHis: Game[];
  commonGenres: string[];
  achievementsCompared: { appId: string; name: string; myGameId: string; myRate: number; hisRate: number }[];
}

export const BUCKETS: { label: string; max: number }[] = [
  { label: '< 1 h', max: 60 },
  { label: '1–10 h', max: 600 },
  { label: '10–50 h', max: 3000 },
  { label: '50–100 h', max: 6000 },
  { label: '100 h +', max: Infinity },
];

const ratio = () => numberFormat({ maximumFractionDigits: 1 });

function topGenres(minutesByGenre: Map<string, number>, total: number, n: number): GenreShare[] {
  return [...minutesByGenre.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([name, minutes]) => ({ name, minutes, share: total > 0 ? minutes / total : 0 }));
}

function addGenres(acc: Map<string, number>, genres: readonly string[] | undefined, minutes: number): boolean {
  const clean = (genres ?? []).filter((g) => !isTechnicalCategory(g));
  for (const g of clean) acc.set(g, (acc.get(g) ?? 0) + minutes);
  return clean.length > 0;
}

export function affinityLabel(a: number): string {
  if (a >= 0.3) return t('Goûts très proches');
  if (a >= 0.1) return t('Quelques points communs');
  return t('Goûts différents');
}

/** Style de joueur, première règle vérifiée (seuils de la spec). */
export function playerStyle(s: { topGameShare: number; neverPlayedShare: number; playedCount: number; avgAchievementRate: number | null }): { label: string; reason: string } {
  if (s.playedCount > 0 && s.topGameShare > 0.4) return { label: t('Fidèle à un jeu'), reason: t('{pct} % de ses heures sur un seul jeu', { pct: Math.round(s.topGameShare * 100) }) };
  if (s.avgAchievementRate !== null && s.avgAchievementRate >= 0.6) return { label: t('Chasse aux succès'), reason: t('{pct} % des succès en moyenne sur ses jeux phares', { pct: Math.round(s.avgAchievementRate * 100) }) };
  if (s.neverPlayedShare > 0.4) return { label: t('Grande collection'), reason: t('{pct} % de jeux jamais lancés', { pct: Math.round(s.neverPlayedShare * 100) }) };
  if (s.playedCount >= 25) return { label: t('Touche-à-tout'), reason: t('{playedCount} jeux lancés', { playedCount: s.playedCount }) };
  return { label: t('Profil équilibré'), reason: t('Ni un seul jeu, ni une collection qui dort') };
}

export function buildProfileStats(profile: FriendProfile, extras: FriendProfileExtras | null, myGames: readonly Game[]): ProfileStats {
  const name = profile.presence.name;
  const games = Array.isArray(profile.games) ? profile.games : [];
  const gamesKnown = Array.isArray(profile.games);
  const played = games.filter((g) => g.playtimeMinutes > 0).sort((a, b) => b.playtimeMinutes - a.playtimeMinutes);
  const totalMinutes = played.reduce((s, g) => s + g.playtimeMinutes, 0);

  const mySteam = myGames.filter((g) => g.platform === 'steam' && !g.hidden);
  const myById = new Map(mySteam.map((g) => [g.platformId, g]));
  const myTotal = mySteam.reduce((s, g) => s + (g.playtimeMinutes ?? 0), 0);

  // Genres de ses jeux, pondérés par ses heures : bibliothèque de l'utilisateur, sinon boutique (extras).
  const hisGenres = new Map<string, number>();
  let covered = 0;
  for (const g of played) {
    const known = myById.get(g.appId)?.meta?.genres ?? extras?.genres[g.appId];
    if (addGenres(hisGenres, known, g.playtimeMinutes)) covered += g.playtimeMinutes;
  }
  const myGenres = new Map<string, number>();
  for (const g of mySteam) addGenres(myGenres, g.meta?.genres, g.playtimeMinutes ?? 0);

  // Succès de ses jeux les plus joués (extras).
  const achList = Object.entries(extras?.achievements ?? {}).filter((e): e is [string, { unlocked: number; total: number }] => !!e[1] && e[1].total > 0);
  const achievements = achList.length
    ? {
        unlocked: achList.reduce((s, [, a]) => s + a.unlocked, 0),
        total: achList.reduce((s, [, a]) => s + a.total, 0),
        avgRate: achList.reduce((s, [, a]) => s + a.unlocked / a.total, 0) / achList.length,
        perfect: achList.filter(([, a]) => a.unlocked === a.total).length,
        games: achList.length,
      }
    : null;

  const neverPlayedShare = games.length ? (games.length - played.length) / games.length : 0;
  const topGame = played[0] ?? null;
  const topGameShare = topGame && totalMinutes > 0 ? topGame.playtimeMinutes / totalMinutes : 0;
  const lastGame = [...games].filter((g) => g.lastPlayed).sort((a, b) => Date.parse(b.lastPlayed!) - Date.parse(a.lastPlayed!))[0] ?? null;
  const minutes2Weeks = Array.isArray(profile.recent) ? profile.recent.reduce((s, r) => s + r.minutes2Weeks, 0) : null;

  // Comparaison : ma copie Steam (même AppID), sinon une copie d'une autre plateforme au même titre, qui ne sert qu'une
  // fois (au jeu qu'il a le plus joué : « Skyrim » et « Skyrim Special Edition » n'en prennent pas deux fois une seule).
  const hisIds = new Set(games.map((g) => g.appId));
  const myOthers = new Map<string, Game[]>();
  for (const g of myGames) {
    if (g.platform === 'steam' || g.hidden) continue;
    const key = canonicalGameKey(g.title);
    if (key) myOthers.set(key, [...(myOthers.get(key) ?? []), g]);
  }
  for (const list of myOthers.values()) list.sort((a, b) => Number(b.installed) - Number(a.installed) || (b.playtimeMinutes ?? -1) - (a.playtimeMinutes ?? -1));
  const matched = new Map<string, Game>();
  for (const g of [...games].sort((a, b) => b.playtimeMinutes - a.playtimeMinutes)) {
    const steam = myById.get(g.appId);
    if (steam) {
      matched.set(g.appId, steam);
      continue;
    }
    const other = myOthers.get(canonicalGameKey(g.name))?.shift();
    if (other) matched.set(g.appId, other);
  }
  const common: CommonGame[] = games
    .filter((g) => matched.has(g.appId))
    .map((g) => {
      const mine = matched.get(g.appId)!;
      const myMinutes = mine.platform === 'steam' ? (mine.playtimeMinutes ?? 0) : mine.playtimeMinutes;
      return { appId: g.appId, name: mine.title || g.name, myMinutes, hisMinutes: g.playtimeMinutes, myGameId: mine.id, myPlatform: mine.platform };
    })
    .sort((a, b) => (b.myMinutes ?? 0) + b.hisMinutes - ((a.myMinutes ?? 0) + a.hisMinutes) || a.name.localeCompare(b.name, 'fr'));
  const crossCount = common.filter((c) => c.myPlatform !== 'steam').length;
  const union = new Set([...hisIds, ...myById.keys()]).size;
  const affinity = gamesKnown && union > 0 ? common.length / union : 0;
  let hoursComparison: string | null = null;
  if (gamesKnown && totalMinutes > 0 && myTotal > 0) {
    const r = totalMinutes / myTotal;
    if (r >= 1.1) hoursComparison = t('{name} joue {r}× plus que toi', { name, r: ratio().format(r) });
    else if (r <= 1 / 1.1) hoursComparison = t('Tu joues {r}× plus que {name}', { r: ratio().format(1 / r), name });
    else hoursComparison = t('Vous jouez à peu près autant');
  }
  const topHis = topGenres(hisGenres, covered, 5).map((g) => g.name);
  const topMine = topGenres(myGenres, myTotal, 5).map((g) => g.name);

  const achievementsCompared = common
    .map((c) => {
      const his = extras?.achievements[c.appId];
      // Ses succès sont ceux de la version Steam : seule ma copie Steam se compare.
      const mine = c.myPlatform === 'steam' ? myById.get(c.appId)?.achievements : null;
      if (!his || his.total === 0 || !mine || mine.total === 0) return null;
      return { appId: c.appId, name: c.name, myGameId: c.myGameId, myRate: mine.unlocked / mine.total, hisRate: his.unlocked / his.total };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  return {
    gamesKnown,
    totalMinutes,
    gameCount: games.length,
    playedCount: played.length,
    neverPlayedShare,
    avgMinutesPerPlayed: played.length ? totalMinutes / played.length : null,
    topGame,
    topGameShare,
    minutes2Weeks,
    lastGame,
    topGames: played.slice(0, 10),
    genres: topGenres(hisGenres, covered, 8),
    genresCoverage: totalMinutes > 0 ? covered / totalMinutes : 0,
    buckets: BUCKETS.map((b, i) => ({
      label: b.label,
      count: played.filter((g) => g.playtimeMinutes < b.max && g.playtimeMinutes >= (i ? BUCKETS[i - 1].max : 0)).length,
    })),
    achievements,
    style: playerStyle({ topGameShare, neverPlayedShare, playedCount: played.length, avgAchievementRate: achievements?.avgRate ?? null }),
    mine: { totalMinutes: myTotal, gameCount: mySteam.length },
    common,
    commonShareOfHis: games.length ? common.length / games.length : 0,
    commonShareOfMine: mySteam.length + crossCount ? common.length / (mySteam.length + crossCount) : 0,
    affinity,
    affinityLabel: affinityLabel(affinity),
    hoursComparison,
    leads: {
      his: common.filter((c) => c.myMinutes !== null && c.hisMinutes > c.myMinutes).length,
      mine: common.filter((c) => c.myMinutes !== null && c.myMinutes > c.hisMinutes).length,
    },
    tips: common.filter((c) => c.hisMinutes > 0 && c.myMinutes === 0).sort((a, b) => b.hisMinutes - a.hisMinutes),
    hisNotMine: played.filter((g) => !matched.has(g.appId)).slice(0, 12),
    mineNotHis: gamesKnown
      ? mySteam.filter((g) => (g.playtimeMinutes ?? 0) > 0 && !hisIds.has(g.platformId)).sort((a, b) => (b.playtimeMinutes ?? 0) - (a.playtimeMinutes ?? 0)).slice(0, 12)
      : [],
    commonGenres: topHis.filter((g) => topMine.includes(g)),
    achievementsCompared,
  };
}

import type { ActivityDay, Game } from './types';
import { isTechnicalCategory } from './library';
import { dateFormat } from './i18n';

export interface YearRecap {
  year: number;
  availableYears: number[];
  gamesPlayedCount: number;
  totalMinutes: number;
  estimatedFromTotal: boolean;
  activeDays: number;
  mostActiveMonth: { month: number; label: string; days: number } | null;
  achievementsUnlocked: number;
  favoriteGenre: { genre: string; count: number } | null;
  topGames: { game: Game; minutes: number }[];
}

/** Nom du mois (0 = janvier) dans la langue de l'interface, en minuscules comme en français. */
const monthLabel = (m: number) => dateFormat({ month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2000, m, 15)));

function yearOf(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  return new Date(t).getUTCFullYear();
}

function dateKeyOf(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  return new Date(t).toISOString().slice(0, 10);
}

/**
 * N° 44 : construit le récapitulatif annuel (« Ton année YYYY ») à partir des jeux
 * et de l'historique quotidien.
 */
export function buildYearRecap(games: Game[], activity: ActivityDay[], year: number): YearRecap {
  const visible = games.filter((g) => !g.hidden);
  const byId = new Map(visible.map((g) => [g.id, g]));

  const yearSet = new Set<number>();
  for (const d of activity) {
    const y = Number(d.date.slice(0, 4));
    if (Number.isFinite(y) && y > 2000) yearSet.add(y);
  }
  for (const g of visible) {
    const y = yearOf(g.lastPlayed);
    if (y !== null) yearSet.add(y);
  }
  const availableYears = [...yearSet].sort((a, b) => b - a);

  const activeDaySet = new Set<string>();
  const playedIds = new Set<string>();
  const minutesByGame = new Map<string, number>();
  let recordedMinutes = 0;

  for (const d of activity) {
    if (!d.date.startsWith(`${year}-`)) continue;
    // Un jour sans minute ni jeu n'est pas un jour actif (même règle que activity.ts et insights.ts).
    if (d.minutes > 0 || d.games.length > 0) activeDaySet.add(d.date);
    recordedMinutes += Math.max(0, d.minutes);
    const share = d.games.length > 0 ? d.minutes / d.games.length : 0;
    for (const id of d.games) {
      if (!byId.has(id)) continue;
      playedIds.add(id);
      minutesByGame.set(id, (minutesByGame.get(id) ?? 0) + share);
    }
  }

  let achievementsUnlocked = 0;
  for (const g of visible) {
    if (yearOf(g.lastPlayed) === year) {
      playedIds.add(g.id);
      const dk = dateKeyOf(g.lastPlayed);
      if (dk) activeDaySet.add(dk);
    }
    for (const a of g.achievements?.recent ?? []) {
      if (a.unlocked && yearOf(a.unlockedAt) === year) {
        achievementsUnlocked++;
        const dk = dateKeyOf(a.unlockedAt);
        if (dk) activeDaySet.add(dk);
      }
    }
  }

  const playedGames = [...playedIds].map((id) => byId.get(id)!).filter(Boolean);
  const estimatedFromTotal = recordedMinutes === 0 && playedGames.length > 0;
  const totalMinutes = estimatedFromTotal
    ? playedGames.reduce((sum, g) => sum + (g.playtimeMinutes ?? 0), 0)
    : Math.round(recordedMinutes);

  const monthCounts = new Map<number, number>();
  for (const dk of activeDaySet) {
    const m = Number(dk.slice(5, 7));
    if (m >= 1 && m <= 12) monthCounts.set(m, (monthCounts.get(m) ?? 0) + 1);
  }
  let mostActiveMonth: YearRecap['mostActiveMonth'] = null;
  for (const [month, days] of monthCounts.entries()) {
    if (!mostActiveMonth || days > mostActiveMonth.days) {
      mostActiveMonth = { month, label: monthLabel(month - 1), days };
    }
  }

  const genreCounts = new Map<string, number>();
  for (const g of playedGames) {
    for (const genre of g.meta?.genres ?? []) {
      if (!isTechnicalCategory(genre)) {
        genreCounts.set(genre, (genreCounts.get(genre) ?? 0) + 1);
      }
    }
  }
  let favoriteGenre: YearRecap['favoriteGenre'] = null;
  for (const [genre, count] of genreCounts.entries()) {
    if (!favoriteGenre || count > favoriteGenre.count) {
      favoriteGenre = { genre, count };
    }
  }

  const topGames = playedGames
    .map((game) => ({
      game,
      minutes: Math.round(
        !estimatedFromTotal && minutesByGame.has(game.id)
          ? minutesByGame.get(game.id)!
          : (game.playtimeMinutes ?? 0),
      ),
    }))
    .sort((a, b) => b.minutes - a.minutes || a.game.title.localeCompare(b.game.title, 'fr'))
    .slice(0, 5);

  return {
    year,
    availableYears,
    gamesPlayedCount: playedGames.length,
    totalMinutes,
    estimatedFromTotal,
    activeDays: activeDaySet.size,
    mostActiveMonth,
    achievementsUnlocked,
    favoriteGenre,
    topGames,
  };
}

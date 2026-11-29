import { dayKey } from './activity';
import type { GameHistory, PlaySession } from './types';

/** N° 54 : résumé de l'historique d'un jeu pour sa fiche. */
export interface GameHistorySummary {
  firstPlayed: string | null;
  lastPlayed: string | null;
  sessions: number;
  longest: PlaySession | null;
  averageMinutes: number | null;
  totalRecorded: number;
  weekMinutes: number;
  monthMinutes: number;
  /** 26 dernières semaines (lundi UTC, YYYY-MM-DD), de la plus ancienne à la plus récente. */
  weeks: { week: string; minutes: number }[];
  recent: PlaySession[];
}

const DAY = 86_400_000;

/** Lundi (UTC) de la semaine d'une date. */
export function weekStart(d: Date): Date {
  const t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const dow = (new Date(t).getUTCDay() + 6) % 7; // lundi = 0
  return new Date(t - dow * DAY);
}

export function summarizeGameHistory(h: GameHistory | undefined, now: Date, weeksCount = 26): GameHistorySummary {
  const days = h?.days ?? [];
  const sessions = [...(h?.sessions ?? [])].sort((a, b) => a.start.localeCompare(b.start));
  const dates = [...days.map((d) => d.date), ...sessions.map((s) => dayKey(s.start)).filter((x): x is string => !!x)].sort();
  const totalRecorded = days.reduce((s, d) => s + d.minutes, 0);
  const longest = sessions.reduce<PlaySession | null>((best, s) => (!best || s.minutes > best.minutes ? s : best), null);
  const today = dayKey(now)!;
  const thisWeek = dayKey(weekStart(now))!;
  const monthPrefix = today.slice(0, 7);
  const firstWeek = weekStart(new Date(weekStart(now).getTime() - (weeksCount - 1) * 7 * DAY));
  const weeks = Array.from({ length: weeksCount }, (_, i) => ({ week: dayKey(new Date(firstWeek.getTime() + i * 7 * DAY))!, minutes: 0 }));
  const byWeek = new Map(weeks.map((w) => [w.week, w]));
  for (const d of days) {
    const w = byWeek.get(dayKey(weekStart(new Date(`${d.date}T00:00:00Z`)))!);
    if (w) w.minutes += d.minutes;
  }
  return {
    firstPlayed: dates[0] ?? null,
    lastPlayed: dates[dates.length - 1] ?? null,
    sessions: sessions.length,
    longest,
    averageMinutes: sessions.length ? Math.round(sessions.reduce((s, x) => s + x.minutes, 0) / sessions.length) : null,
    totalRecorded,
    weekMinutes: days.filter((d) => d.date >= thisWeek && d.date <= today).reduce((s, d) => s + d.minutes, 0),
    monthMinutes: days.filter((d) => d.date.startsWith(monthPrefix)).reduce((s, d) => s + d.minutes, 0),
    weeks,
    recent: sessions.slice(-5).reverse(),
  };
}

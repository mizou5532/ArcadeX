import type { ActivityDay, Game } from './types';

export interface CalendarCell {
  date: string;
  minutes: number;
  gameCount: number;
  level: 0 | 1 | 2 | 3 | 4;
}

export interface ActivityCalendarData {
  days: CalendarCell[];
  activeDays: number;
  currentStreak: number;
  bestStreak: number;
  totalMinutes: number;
}

const DAY_MS = 86_400_000;

export function dayKey(input: Date | string): string | null {
  const d = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(d.getTime())) return null;
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function levelOf(minutes: number, gameCount: number): 0 | 1 | 2 | 3 | 4 {
  if (minutes <= 0 && gameCount <= 0) return 0;
  if (minutes >= 180 || gameCount >= 3) return 4;
  if (minutes >= 90 || gameCount >= 2) return 3;
  if (minutes >= 30) return 2;
  return 1;
}

/**
 * N° 41 : construit un calendrier d'activité façon « contributions » sur les `weeks` dernières
 * semaines en combinant les relevés quotidiens enregistrés et les dates passées déduites de
 * `lastPlayed` et des succès récents.
 */
export function buildActivityCalendar(
  games: Game[],
  recorded: ActivityDay[],
  now: Date = new Date(),
  weeks = 26,
): ActivityCalendarData {
  const map = new Map<string, { minutes: number; games: Set<string> }>();
  const ensure = (k: string) => {
    let e = map.get(k);
    if (!e) {
      e = { minutes: 0, games: new Set() };
      map.set(k, e);
    }
    return e;
  };

  for (const r of recorded) {
    const e = ensure(r.date);
    e.minutes += Math.max(0, r.minutes);
    for (const id of r.games) e.games.add(id);
  }

  for (const g of games) {
    if (g.hidden) continue;
    if (g.lastPlayed) {
      const k = dayKey(g.lastPlayed);
      if (k) ensure(k).games.add(g.id);
    }
    for (const a of g.achievements?.recent ?? []) {
      if (a.unlockedAt) {
        const k = dayKey(a.unlockedAt);
        if (k) ensure(k).games.add(g.id);
      }
    }
  }

  const endUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const totalDays = weeks * 7;
  // Aligne le début sur un lundi pour que chaque colonne soit une semaine complète (lun → dim).
  const rawStart = new Date(endUtc - (totalDays - 1) * DAY_MS);
  const dow = (rawStart.getUTCDay() + 6) % 7; // 0 = lundi, 6 = dimanche
  const startUtc = rawStart.getTime() - dow * DAY_MS;

  const days: CalendarCell[] = [];
  let activeDays = 0;
  let bestStreak = 0;
  let running = 0;
  let totalMinutes = 0;

  for (let ts = startUtc; ts <= endUtc; ts += DAY_MS) {
    const k = dayKey(new Date(ts))!;
    const entry = map.get(k);
    const minutes = entry?.minutes ?? 0;
    const gameCount = entry?.games.size ?? 0;
    const level = levelOf(minutes, gameCount);
    days.push({ date: k, minutes, gameCount, level });
    totalMinutes += minutes;
    if (level > 0) {
      activeDays++;
      running++;
      if (running > bestStreak) bestStreak = running;
    } else {
      running = 0;
    }
  }

  // Série en cours : compte à rebours depuis aujourd'hui (ou hier si pas encore joué aujourd'hui).
  let currentStreak = 0;
  let i = days.length - 1;
  if (i >= 0 && days[i].level === 0) i--;
  while (i >= 0 && days[i].level > 0) {
    currentStreak++;
    i--;
  }

  return { days, activeDays, currentStreak, bestStreak, totalMinutes };
}

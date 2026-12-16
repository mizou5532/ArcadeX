import { dayKey } from './activity';
import { PLATFORMS } from './platforms';
import type { ActivityDay, Game, Platform, PlaySession } from './types';
import { dateFormat, getLanguage, numberFormat, t } from './i18n';

/**
 * N° 58 à 63 : statistiques avancées de la page Stats, calculées à partir de la bibliothèque,
 * de l'activité quotidienne et des sessions. Fonctions pures (heures locales passées en option).
 */

export type Session = PlaySession & { gameId: string };
const DAY = 86_400_000;
/** Nom du jour (0 = lundi) dans la langue de l'interface (« samedi », « Saturday ») ; le 1er janv. 2024 est un lundi. */
const weekdayLabel = (dow: number) => dateFormat({ weekday: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, 1 + dow)));

const playtime = (g: Game) => g.playtimeMinutes ?? 0;
const isFinished = (g: Game) => g.status === 'completed' || g.status === '100%';

// ---- n° 58 : habitudes ------------------------------------------------------------------------

export interface Habits {
  favoriteWeekday: { day: string; minutes: number } | null;
  longestStreak: { days: number; from: string; to: string } | null;
  currentStreak: number;
  averageSession: number | null;
  recordMonth: { month: string; minutes: number } | null;
  usualHour: number | null;
  latestSession: Session | null;
  activeDays: number;
}

/** Heure locale « de nuit » : 0 h à 5 h comptent après 23 h (pour trouver la plus tardive). */
const lateKey = (h: number, m: number) => (h < 5 ? h + 24 : h) * 60 + m;

export function computeHabits(activity: ActivityDay[], sessions: Session[], now: Date, hourOf: (iso: string) => [number, number] = localHour): Habits {
  const days = activity.filter((d) => d.minutes > 0).sort((a, b) => a.date.localeCompare(b.date));
  const byWeekday = new Array(7).fill(0) as number[];
  const byMonth = new Map<string, number>();
  for (const d of days) {
    const dow = (new Date(`${d.date}T12:00:00Z`).getUTCDay() + 6) % 7;
    byWeekday[dow] += d.minutes;
    byMonth.set(d.date.slice(0, 7), (byMonth.get(d.date.slice(0, 7)) ?? 0) + d.minutes);
  }
  const bestDow = byWeekday.reduce((best, m, i) => (m > byWeekday[best] ? i : best), 0);
  let longest: Habits['longestStreak'] = null;
  let from = '';
  let to = '';
  let count = 0;
  for (const d of days) {
    const contiguous = count > 0 && Date.parse(`${d.date}T00:00:00Z`) - Date.parse(`${to}T00:00:00Z`) === DAY;
    if (contiguous) {
      to = d.date;
      count++;
    } else {
      from = d.date;
      to = d.date;
      count = 1;
    }
    if (!longest || count > longest.days) longest = { days: count, from, to };
  }
  // Série en cours : jusqu'à aujourd'hui ou hier.
  const set = new Set(days.map((d) => d.date));
  let current = 0;
  let cursor = Date.parse(`${dayKey(now)}T00:00:00Z`);
  if (!set.has(dayKey(new Date(cursor))!)) cursor -= DAY;
  while (set.has(dayKey(new Date(cursor))!)) {
    current++;
    cursor -= DAY;
  }
  const hours = new Array(24).fill(0) as number[];
  let latest: Session | null = null;
  let latestKey = -1;
  for (const s of sessions) {
    const [h, m] = hourOf(s.start);
    hours[h] += s.minutes;
    // Fin de session = début + durée.
    const end = new Date(Date.parse(s.start) + s.minutes * 60_000).toISOString();
    const [eh, em] = hourOf(end);
    const k = lateKey(eh, em);
    if (k > latestKey) {
      latestKey = k;
      latest = s;
    }
  }
  const record = [...byMonth].sort((a, b) => b[1] - a[1])[0];
  return {
    favoriteWeekday: byWeekday[bestDow] > 0 ? { day: weekdayLabel(bestDow), minutes: byWeekday[bestDow] } : null,
    longestStreak: longest,
    currentStreak: current,
    averageSession: sessions.length ? Math.round(sessions.reduce((s, x) => s + x.minutes, 0) / sessions.length) : null,
    recordMonth: record ? { month: record[0], minutes: record[1] } : null,
    usualHour: sessions.length ? hours.reduce((best, m, i) => (m > hours[best] ? i : best), 0) : null,
    latestSession: latest,
    activeDays: days.length,
  };
}

export function localHour(iso: string): [number, number] {
  const d = new Date(iso);
  return [d.getHours(), d.getMinutes()];
}

// ---- n° 59 : bibliothèque ---------------------------------------------------------------------

export interface LibraryInsights {
  byReleaseYear: { year: number; games: number }[];
  topDevelopers: { name: string; games: number; minutes: number }[];
  topPublishers: { name: string; games: number; minutes: number }[];
  neverPlayed: number;
  played: number;
  finished: number;
  abandoned: number;
  completionRate: number | null;
  steam: number;
  epic: number;
  /** Connecteurs : nombre de jeux par plateforme présente, dans l'ordre du registre. */
  byPlatform: { platform: Platform; games: number }[];
  installed: number;
}

function topBy(games: Game[], key: (g: Game) => string | undefined, n = 8) {
  const map = new Map<string, { name: string; games: number; minutes: number }>();
  for (const g of games) {
    const name = key(g)?.trim();
    if (!name) continue;
    const e = map.get(name) ?? { name, games: 0, minutes: 0 };
    e.games++;
    e.minutes += playtime(g);
    map.set(name, e);
  }
  return [...map.values()].sort((a, b) => b.games - a.games || b.minutes - a.minutes).slice(0, n);
}

export function computeLibraryInsights(games: Game[]): LibraryInsights {
  const years = new Map<number, number>();
  for (const g of games) {
    const y = g.meta?.releaseYear;
    if (y) years.set(y, (years.get(y) ?? 0) + 1);
  }
  const played = games.filter((g) => playtime(g) > 0).length;
  const finished = games.filter(isFinished).length;
  const withStatus = games.filter((g) => g.status && g.status !== 'backlog').length;
  return {
    byReleaseYear: [...years].map(([year, n]) => ({ year, games: n })).sort((a, b) => a.year - b.year),
    topDevelopers: topBy(games, (g) => g.meta?.developer),
    topPublishers: topBy(games, (g) => g.meta?.publisher),
    neverPlayed: games.filter((g) => g.playtimeMinutes === 0).length,
    played,
    finished,
    abandoned: games.filter((g) => g.status === 'abandoned').length,
    completionRate: withStatus > 0 ? Math.round((finished / withStatus) * 100) : null,
    steam: games.filter((g) => g.platform === 'steam').length,
    epic: games.filter((g) => g.platform === 'epic').length,
    byPlatform: PLATFORMS.map((platform) => ({ platform, games: games.filter((g) => g.platform === platform).length })).filter((p) => p.games > 0),
    installed: games.filter((g) => g.installed).length,
  };
}

// ---- n° 60 : succès ---------------------------------------------------------------------------

export interface AchievementInsights {
  unlocked: number;
  total: number;
  averagePct: number | null;
  perfect: Game[];
  nearlyDone: { game: Game; pct: number; left: number }[];
  rarest: { game: Game; name: string; percent: number } | null;
  recent: { game: Game; name: string; at: string }[];
}

export function computeAchievementInsights(games: Game[]): AchievementInsights {
  const withAch = games.filter((g) => g.achievements && g.achievements.total > 0);
  let unlocked = 0;
  let total = 0;
  const pcts: number[] = [];
  const perfect: Game[] = [];
  const nearly: AchievementInsights['nearlyDone'] = [];
  let rarest: AchievementInsights['rarest'] = null;
  const recent: AchievementInsights['recent'] = [];
  for (const g of withAch) {
    const a = g.achievements!;
    unlocked += a.unlocked;
    total += a.total;
    const pct = (a.unlocked / a.total) * 100;
    if (a.unlocked > 0) pcts.push(pct);
    if (a.unlocked === a.total) perfect.push(g);
    else if (pct >= 80) nearly.push({ game: g, pct: Math.floor(pct), left: a.total - a.unlocked });
    for (const r of a.recent) {
      if (r.unlocked && typeof r.globalPercent === 'number' && (!rarest || r.globalPercent < rarest.percent)) {
        rarest = { game: g, name: r.name, percent: r.globalPercent };
      }
      if (r.unlocked && r.unlockedAt) recent.push({ game: g, name: r.name, at: r.unlockedAt });
    }
  }
  return {
    unlocked,
    total,
    averagePct: pcts.length ? Math.round(pcts.reduce((s, x) => s + x, 0) / pcts.length) : null,
    perfect: perfect.sort((a, b) => playtime(b) - playtime(a)),
    nearlyDone: nearly.sort((a, b) => b.pct - a.pct).slice(0, 6),
    rarest,
    recent: recent.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8),
  };
}

// ---- n° 61 : stats loufoques ------------------------------------------------------------------

export interface FunFact { id: string; emoji: string; title: string; text: string }

const nf = () => numberFormat({ maximumFractionDigits: 1 });
const ni = () => numberFormat({ maximumFractionDigits: 0 });

export function computeFunFacts(games: Game[], activity: ActivityDay[], sessions: Session[], hourOf: (iso: string) => [number, number] = localHour): FunFact[] {
  const minutes = games.reduce((s, g) => s + playtime(g), 0);
  const hours = minutes / 60;
  const facts: FunFact[] = [];
  if (hours > 0) {
    facts.push({ id: 'world', emoji: '✈️', title: t('Tours du monde en avion'), text: t('Avec {hours} h de jeu, tu aurais pu faire {laps} fois le tour de la Terre en avion de ligne.', { hours: ni().format(hours), laps: nf().format(hours / 45) }) });
    facts.push({ id: 'movies', emoji: '🎬', title: t('Soirées cinéma'), text: t('C’est l’équivalent de {movies} films de 2 h, popcorn compris.', { movies: ni().format(hours / 2) }) });
    facts.push({ id: 'marathon', emoji: '🏃', title: t('Marathons'), text: t('Ou {marathons} marathons courus à un rythme tranquille.', { marathons: ni().format(hours / 4.5) }) });
    facts.push({ id: 'vacation', emoji: '🏖️', title: t('Jours de vacances'), text: t('Soit {days} jours complets sans dormir, ou {workdays} journées de travail.', { days: nf().format(hours / 24), workdays: ni().format(hours / 8) }) });
  }
  // Jeu doudou : celui joué le plus de jours différents (sinon le plus joué).
  const daysPerGame = new Map<string, number>();
  for (const d of activity) for (const id of d.games) daysPerGame.set(id, (daysPerGame.get(id) ?? 0) + 1);
  const byId = new Map(games.map((g) => [g.id, g]));
  const doudou = [...daysPerGame].filter(([id]) => byId.has(id)).sort((a, b) => b[1] - a[1])[0];
  const mostPlayed = [...games].sort((a, b) => playtime(b) - playtime(a))[0];
  if (doudou && doudou[1] > 1) {
    facts.push({ id: 'doudou', emoji: '🧸', title: t('Ton jeu doudou'), text: t('{title} : tu y es revenu {days} jours différents.', { title: byId.get(doudou[0])!.title, days: doudou[1] }) });
  } else if (mostPlayed && playtime(mostPlayed) > 0) {
    facts.push({ id: 'doudou', emoji: '🧸', title: t('Ton jeu doudou'), text: t('{title}, avec {hours} h au compteur.', { title: mostPlayed.title, hours: ni().format(playtime(mostPlayed) / 60) }) });
  }
  // Lettre préférée (titres des jeux lancés).
  const letters = new Map<string, number>();
  for (const g of games) {
    if (playtime(g) <= 0) continue;
    const l = g.title.normalize('NFD').replace(/[^A-Za-z0-9]/g, '').charAt(0).toUpperCase();
    if (l) letters.set(l, (letters.get(l) ?? 0) + 1);
  }
  const letter = [...letters].sort((a, b) => b[1] - a[1])[0];
  if (letter) facts.push({ id: 'letter', emoji: '🔤', title: t('Ta lettre préférée'), text: t('« {letter} » : {count} des jeux auxquels tu as joué commencent par elle.', { letter: letter[0], count: letter[1] }) });
  // Jeu le plus abandonné : statut Abandonné le plus joué, sinon le plus joué jamais relancé depuis 1 an.
  const abandoned = games.filter((g) => g.status === 'abandoned').sort((a, b) => playtime(b) - playtime(a))[0];
  const yearAgo = Date.now() - 365 * DAY;
  const forgotten = games
    .filter((g) => playtime(g) >= 120 && !isFinished(g) && g.lastPlayed && Date.parse(g.lastPlayed) < yearAgo)
    .sort((a, b) => playtime(b) - playtime(a))[0];
  const ghost = abandoned ?? forgotten;
  if (ghost) facts.push({ id: 'ghost', emoji: '👻', title: t('Le grand oublié'), text: t('{title} : {hours} h investies… puis plus rien.', { title: ghost.title, hours: ni().format(playtime(ghost) / 60) }) });
  // Stockage installé en disquettes et en DVD.
  const bytes = games.reduce((s, g) => s + (g.installed ? g.sizeOnDisk ?? 0 : 0), 0);
  if (bytes > 0) facts.push({ id: 'floppy', emoji: '💾', title: t('En disquettes'), text: t('Tes jeux installés tiendraient sur {floppies} disquettes (ou {dvds} DVD).', { floppies: ni().format(bytes / 1_474_560), dvds: ni().format(Math.ceil(bytes / 4.7e9)) }) });
  // Titre le plus long.
  const longest = [...games].sort((a, b) => b.title.length - a.title.length)[0];
  if (longest) facts.push({ id: 'longname', emoji: '📜', title: t('Le titre à rallonge'), text: t('{title} ({length} caractères).', { title: longest.title, length: longest.title.length }) });
  // Plus vieux jeu joué.
  const oldest = games.filter((g) => playtime(g) > 0 && g.meta?.releaseYear).sort((a, b) => a.meta!.releaseYear! - b.meta!.releaseYear!)[0];
  if (oldest) facts.push({ id: 'oldest', emoji: '🦕', title: t('Ton plus vieux jeu joué'), text: t('{title}, sorti en {year} : {age} ans et toujours là.', { title: oldest.title, year: oldest.meta!.releaseYear!, age: new Date().getFullYear() - oldest.meta!.releaseYear! }) });
  // Heure la plus tardive.
  const late = computeHabits(activity, sessions, new Date(), hourOf).latestSession;
  if (late) {
    const end = new Date(Date.parse(late.start) + late.minutes * 60_000).toISOString();
    const [h, m] = hourOf(end);
    if (h < 5 || h >= 23) {
      facts.push({ id: 'night', emoji: '🦉', title: t('Oiseau de nuit'), text: t('Ta session la plus tardive s’est finie à {time} sur {game}.', { time: getLanguage() === 'fr' ? `${h} h ${String(m).padStart(2, '0')}` : dateFormat({ hour: 'numeric', minute: '2-digit' }).format(new Date(2000, 0, 1, h, m)), game: byId.get(late.gameId)?.title ?? t('un jeu') }) });
    }
  }
  return facts;
}

// ---- n° 62 : badges ---------------------------------------------------------------------------

export interface Badge { id: string; emoji: string; label: string; description: string; unlocked: boolean; progress: { value: number; goal: number } }

export function computeBadges(games: Game[], activity: ActivityDay[], sessions: Session[], hourOf: (iso: string) => [number, number] = localHour): Badge[] {
  const total = games.reduce((s, g) => s + playtime(g), 0) / 60;
  const maxGame = Math.max(0, ...games.map((g) => playtime(g) / 60));
  const finished = games.filter(isFinished).length;
  const perfect = games.filter((g) => g.achievements && g.achievements.total > 0 && g.achievements.unlocked === g.achievements.total).length;
  const genres = new Set(games.filter((g) => playtime(g) > 0).flatMap((g) => g.meta?.genres ?? [])).size;
  const streak = computeHabits(activity, [], new Date()).longestStreak?.days ?? 0;
  const bestDay = Math.max(0, ...activity.map((d) => d.minutes / 60));
  const daysPerGame = new Map<string, number>();
  for (const d of activity) for (const id of d.games) daysPerGame.set(id, (daysPerGame.get(id) ?? 0) + 1);
  const loyal = Math.max(0, ...daysPerGame.values());
  // Une partie en cours entre minuit et 5 h (commencée ou terminée dans ce créneau).
  const night = sessions.some((s) => {
    const [h] = hourOf(s.start);
    const [eh] = hourOf(new Date(Date.parse(s.start) + s.minutes * 60_000).toISOString());
    return h < 5 || eh < 5;
  });
  const journal = games.reduce((s, g) => s + (g.journal?.length ?? 0), 0);
  const collections = new Set(games.flatMap((g) => g.collections)).size;
  const achievements = games.reduce((s, g) => s + (g.achievements?.unlocked ?? 0), 0);
  const epic = games.filter((g) => g.platform === 'epic').length;
  const b = (id: string, emoji: string, label: string, description: string, value: number, goal: number): Badge => ({
    id, emoji, label, description, unlocked: value >= goal, progress: { value: Math.min(value, goal), goal },
  });
  return [
    b('centurion', '💯', t('Centurion'), t('100 heures sur un seul jeu'), Math.floor(maxGame), 100),
    b('marathon', '⏳', t('Marathonien'), t('1 000 heures de jeu au total'), Math.floor(total), 1000),
    b('collector', '📚', t('Collectionneur'), t('500 jeux dans ta bibliothèque'), games.length, 500),
    b('finisher', '🏁', t('Finisseur'), t('10 jeux marqués Terminé ou 100 %'), finished, 10),
    b('perfectionist', '🏆', t('Perfectionniste'), t('Tous les succès d’un jeu'), perfect, 1),
    b('hunter', '🎯', t('Chasseur de succès'), t('1 000 succès débloqués'), achievements, 1000),
    b('streak', '🔥', t('En feu'), t('7 jours de jeu d’affilée'), streak, 7),
    b('binge', '🍿', t('Journée marathon'), t('8 heures de jeu le même jour'), Math.floor(bestDay), 8),
    b('loyal', '💞', t('Fidèle'), t('Jouer au même jeu 30 jours différents'), loyal, 30),
    b('night', '🌙', t('Insomniaque'), t('Jouer entre minuit et 5 h du matin'), night ? 1 : 0, 1),
    b('explorer', '🧭', t('Explorateur'), t('Jouer à 10 genres différents'), genres, 10),
    b('writer', '✍️', t('Chroniqueur'), t('10 entrées dans tes journaux de partie'), journal, 10),
    b('curator', '🗂️', t('Conservateur'), t('Créer 5 collections'), collections, 5),
    b('epic', '🎁', t('Chasseur de cadeaux'), t('50 jeux Epic dans ta bibliothèque'), epic, 50),
  ];
}

// ---- n° 63 : comparer deux périodes -----------------------------------------------------------

export interface PeriodStats { minutes: number; games: number; sessions: number; newGames: number; achievements: number; activeDays: number }
export interface Period { from: string; to: string } // YYYY-MM-DD inclus

export function periodStats(p: Period, games: Game[], activity: ActivityDay[], sessions: Session[]): PeriodStats {
  const inside = (d: string | null | undefined) => !!d && d >= p.from && d <= p.to;
  const days = activity.filter((d) => inside(d.date));
  return {
    minutes: days.reduce((s, d) => s + d.minutes, 0),
    games: new Set(days.flatMap((d) => d.games)).size,
    sessions: sessions.filter((s) => inside(dayKey(s.start))).length,
    newGames: games.filter((g) => inside(g.addedAt ? dayKey(g.addedAt) : null)).length,
    achievements: games.reduce((s, g) => s + (g.achievements?.recent ?? []).filter((a) => a.unlocked && inside(a.unlockedAt ? dayKey(a.unlockedAt) : null)).length, 0),
    activeDays: days.filter((d) => d.minutes > 0).length,
  };
}

export type PeriodPreset = 'month' | 'year' | 'week';

/** Période actuelle et précédente (ce mois / le mois dernier…). */
export function presetPeriods(preset: PeriodPreset, now: Date): [Period, Period] {
  const ymd = (d: Date) => dayKey(d)!;
  if (preset === 'week') {
    const t = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const monday = t - ((new Date(t).getUTCDay() + 6) % 7) * DAY;
    return [
      { from: ymd(new Date(monday)), to: ymd(new Date(monday + 6 * DAY)) },
      { from: ymd(new Date(monday - 7 * DAY)), to: ymd(new Date(monday - DAY)) },
    ];
  }
  if (preset === 'year') {
    const y = now.getUTCFullYear();
    return [{ from: `${y}-01-01`, to: `${y}-12-31` }, { from: `${y - 1}-01-01`, to: `${y - 1}-12-31` }];
  }
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  const first = new Date(Date.UTC(y, m, 1));
  const last = new Date(Date.UTC(y, m + 1, 0));
  const pFirst = new Date(Date.UTC(y, m - 1, 1));
  const pLast = new Date(Date.UTC(y, m, 0));
  return [{ from: ymd(first), to: ymd(last) }, { from: ymd(pFirst), to: ymd(pLast) }];
}

// ---- n° 64 et 65 : durées pour finir et backlog ------------------------------------------------

/** Progression vers la fin de l'histoire (0–100) d'après le temps joué ; null sans durée connue. */
export function beatProgress(g: Game): number | null {
  const main = g.meta?.timeToBeat?.main ?? g.meta?.timeToBeat?.extra;
  if (!main) return null;
  // Temps de jeu inconnu : progression inconnue (« — »), jamais 0 %.
  if (g.playtimeMinutes === null) return null;
  return Math.min(100, Math.round((playtime(g) / main) * 100));
}

export interface Backlog {
  games: number;
  withDuration: number;
  remainingMinutes: number;
  /** Minutes jouées par jour en moyenne sur les 90 derniers jours. */
  dailyPace: number | null;
  finishDate: string | null;
  shortest: { game: Game; remaining: number }[];
}

/** Jeux à finir (ni terminés ni abandonnés, et lancés ou marqués « À jouer ») et temps restant. */
export function computeBacklog(games: Game[], activity: ActivityDay[], now: Date): Backlog {
  const todo = games.filter((g) => !isFinished(g) && g.status !== 'abandoned' && !g.hidden);
  const rows = todo
    .map((g) => {
      const main = g.meta?.timeToBeat?.main ?? g.meta?.timeToBeat?.extra;
      return main ? { game: g, remaining: Math.max(0, main - playtime(g)) } : null;
    })
    .filter((x): x is { game: Game; remaining: number } => x !== null && x.remaining > 0);
  const remaining = rows.reduce((s, r) => s + r.remaining, 0);
  const since = dayKey(new Date(now.getTime() - 90 * DAY))!;
  const recent = activity.filter((d) => d.date > since).reduce((s, d) => s + d.minutes, 0);
  const pace = recent > 0 ? recent / 90 : null;
  return {
    games: todo.length,
    withDuration: rows.length,
    remainingMinutes: remaining,
    dailyPace: pace,
    finishDate: pace && remaining > 0 ? dayKey(new Date(now.getTime() + (remaining / pace) * DAY)) : null,
    shortest: rows.sort((a, b) => a.remaining - b.remaining).slice(0, 5),
  };
}

import { dateFormat, getLanguage, numberFormat, plural, t } from './i18n';
const NBSP = ' ';
const oneDecimal = () => numberFormat({ maximumFractionDigits: 1 });
const monthName = () => dateFormat({ month: 'long' });
const DAY_MS = 86_400_000;

export function formatPlaytime(min: number | null): string {
  if (min === null) return '—';
  if (min > 0 && min < 60) return `${Math.round(min)} min`;
  return `${oneDecimal().format(min / 60)}${NBSP}h`;
}

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** Whole calendar days between `d` and `now`, in local time (negative if `d` is in the future). */
function daysAgo(d: Date, now: Date): number {
  return Math.round((startOfDay(now) - startOfDay(d)) / DAY_MS);
}

export function formatLastPlayed(iso: string | null, playtimeMin: number | null, now: Date = new Date()): string {
  if (!iso) return playtimeMin === 0 ? t('Jamais joué') : '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const days = daysAgo(d, now);
  if (days <= 0) return t("Joué aujourd'hui");
  if (days === 1) return t('Joué hier');
  if (days <= 6) return plural(days, 'Joué il y a {n} jour', 'Joué il y a {n} jours');
  const month = monthName().format(d);
  return d.getFullYear() === now.getFullYear() ? t('Joué en {month}', { month }) : t('Joué en {month} {year}', { month, year: d.getFullYear() });
}

export function formatBytes(n: number): string {
  const units = getLanguage() === 'fr' ? ['o', 'Ko', 'Mo', 'Go', 'To'] : ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = n;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${i === 0 ? Math.round(v) : oneDecimal().format(v)}${NBSP}${units[i]}`;
}

export function isRecentlyPlayed(iso: string | null, now: Date = new Date()): boolean {
  if (!iso) return false;
  const elapsed = now.getTime() - new Date(iso).getTime();
  return elapsed >= 0 && elapsed <= 14 * DAY_MS;
}

const dayMonth = () => dateFormat({ day: 'numeric', month: 'long' });
const weekdayName = () => dateFormat({ weekday: 'long' });

/** N° 10 : « Actualisée il y a 3 min » (bouton Actualiser). */
export function formatRefreshedAt(iso: string | null, now: Date = new Date()): string {
  const at = iso ? Date.parse(iso) : NaN;
  if (Number.isNaN(at)) return t('Jamais actualisée');
  const min = Math.floor((now.getTime() - at) / 60_000);
  if (min < 1) return t("Actualisée à l'instant");
  if (min < 60) return t('Actualisée il y a {min} min', { min });
  const h = Math.floor(min / 60);
  if (h < 24) return t('Actualisée il y a {h} h', { h });
  return t('Actualisée le {date}', { date: dayMonth().format(new Date(at)) });
}

/** N° 84 : libellé de date pour un prochain jeu gratuit Epic (« Gratuit dès jeudi », « Gratuit dès le 10 décembre »). */
export function formatUpcomingFreeDate(iso?: string, now: Date = new Date()): string {
  if (!iso) return t('Bientôt gratuit');
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return t('Bientôt gratuit');
  const diffDays = Math.round((startOfDay(d) - startOfDay(now)) / DAY_MS);
  if (diffDays <= 0) return t("Gratuit dès aujourd'hui");
  if (diffDays === 1) return t('Gratuit dès demain');
  if (diffDays <= 6) return t('Gratuit dès {day}', { day: weekdayName().format(d) });
  return t('Gratuit dès le {date}', { date: dayMonth().format(d) });
}

const NBSP = ' ';
const oneDecimal = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });
const monthName = new Intl.DateTimeFormat('fr-FR', { month: 'long' });
const DAY_MS = 86_400_000;

export function formatPlaytime(min: number | null): string {
  if (min === null) return '—';
  if (min > 0 && min < 60) return `${Math.round(min)} min`;
  return `${oneDecimal.format(min / 60)}${NBSP}h`;
}

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** Whole calendar days between `d` and `now`, in local time (negative if `d` is in the future). */
function daysAgo(d: Date, now: Date): number {
  return Math.round((startOfDay(now) - startOfDay(d)) / DAY_MS);
}

export function formatLastPlayed(iso: string | null, playtimeMin: number | null, now: Date = new Date()): string {
  if (!iso) return playtimeMin === 0 ? 'Jamais joué' : '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const days = daysAgo(d, now);
  if (days <= 0) return "Joué aujourd'hui";
  if (days === 1) return 'Joué hier';
  if (days <= 6) return `Joué il y a ${days} jours`;
  const month = monthName.format(d);
  return d.getFullYear() === now.getFullYear() ? `Joué en ${month}` : `Joué en ${month} ${d.getFullYear()}`;
}

export function formatBytes(n: number): string {
  const units = ['o', 'Ko', 'Mo', 'Go', 'To'];
  let v = n;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${i === 0 ? Math.round(v) : oneDecimal.format(v)}${NBSP}${units[i]}`;
}

export function isRecentlyPlayed(iso: string | null, now: Date = new Date()): boolean {
  if (!iso) return false;
  const elapsed = now.getTime() - new Date(iso).getTime();
  return elapsed <= 14 * DAY_MS;
}

const dayMonth = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long' });

/** N° 10 : « Actualisée il y a 3 min » (bouton Actualiser). */
export function formatRefreshedAt(iso: string | null, now: Date = new Date()): string {
  const t = iso ? Date.parse(iso) : NaN;
  if (Number.isNaN(t)) return 'Jamais actualisée';
  const min = Math.floor((now.getTime() - t) / 60_000);
  if (min < 1) return "Actualisée à l'instant";
  if (min < 60) return `Actualisée il y a ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `Actualisée il y a ${h} h`;
  return `Actualisée le ${dayMonth.format(new Date(t))}`;
}

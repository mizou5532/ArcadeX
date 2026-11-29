import { formatPlaytime } from './format';
import type { ActivityDay, Game, PlaySession } from './types';

export interface MemoryCard {
  id: string;
  kind: 'anniversary' | 'dormant' | 'biggest-month' | 'longest-session';
  eyebrow: string;
  title: string;
  detail: string;
  game?: Game;
}

const DAY_MS = 86_400_000;
const MONTH_LABELS = [
  'janvier', 'février', 'mars', 'avril', 'mai', 'juin',
  'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre',
];
const dayMonthYear = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });

function daysBetween(iso: string, nowMs: number): number | null {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  return Math.floor((nowMs - t) / DAY_MS);
}

/**
 * N° 90 : construit jusqu'à 4 cartes « Souvenirs » pour l'Accueil à partir de l'historique
 * quotidien (n° 41) et des sessions (n° 54) déjà conservés. Aucune nouvelle donnée requise.
 */
export function buildMemories(
  games: Game[],
  activity: ActivityDay[] = [],
  sessions: (PlaySession & { gameId: string })[] = [],
  now: Date = new Date(),
): MemoryCard[] {
  const visible = games.filter((g) => !g.hidden);
  const byId = new Map(visible.map((g) => [g.id, g]));
  const nowMs = now.getTime();
  const out: MemoryCard[] = [];
  const usedGames = new Set<string>();

  // 1. Anniversaire : jeu joué autour d'il y a un an (±25 jours).
  const anniversaryCandidates = new Set<string>();
  for (const d of activity) {
    const diff = daysBetween(`${d.date}T12:00:00Z`, nowMs);
    if (diff !== null && diff >= 340 && diff <= 390) {
      for (const id of d.games) if (byId.has(id)) anniversaryCandidates.add(id);
    }
  }
  for (const g of visible) {
    if (!g.lastPlayed) continue;
    const diff = daysBetween(g.lastPlayed, nowMs);
    if (diff !== null && diff >= 340 && diff <= 390) anniversaryCandidates.add(g.id);
  }
  if (anniversaryCandidates.size > 0) {
    const best = [...anniversaryCandidates]
      .map((id) => byId.get(id)!)
      .sort((a, b) => (b.playtimeMinutes ?? 0) - (a.playtimeMinutes ?? 0))[0];
    if (best) {
      usedGames.add(best.id);
      const finished = best.status === 'completed' || best.status === '100%';
      out.push({
        id: `anniversary:${best.id}`,
        kind: 'anniversary',
        eyebrow: 'Il y a un an',
        title: finished ? `Il y a un an, tu finissais ${best.title}` : `Il y a un an, tu jouais à ${best.title}`,
        detail: best.playtimeMinutes != null ? `${formatPlaytime(best.playtimeMinutes)} au total` : 'Un bon souvenir',
        game: best,
      });
    }
  }

  // 2. Nostalgie : jeu aimé (≥ 2 h) non lancé depuis ≥ 60 jours.
  let dormant: { game: Game; days: number } | null = null;
  for (const g of visible) {
    if (usedGames.has(g.id) || !g.lastPlayed || (g.playtimeMinutes ?? 0) < 120) continue;
    const days = daysBetween(g.lastPlayed, nowMs);
    if (days === null || days < 60) continue;
    if (!dormant || (g.playtimeMinutes ?? 0) > (dormant.game.playtimeMinutes ?? 0)) {
      dormant = { game: g, days };
    }
  }
  if (dormant) {
    usedGames.add(dormant.game.id);
    out.push({
      id: `dormant:${dormant.game.id}`,
      kind: 'dormant',
      eyebrow: 'Nostalgie',
      title: `Ça fait ${dormant.days} jours sans ${dormant.game.title}`,
      detail: `${formatPlaytime(dormant.game.playtimeMinutes)} au total · Envie d’y retourner ?`,
      game: dormant.game,
    });
  }

  // 3. Ton plus gros mois (d'après l'historique quotidien).
  const byMonth = new Map<string, { minutes: number; days: number }>();
  for (const d of activity) {
    if (d.minutes <= 0 || d.date.length < 7) continue;
    const ym = d.date.slice(0, 7);
    const cur = byMonth.get(ym) ?? { minutes: 0, days: 0 };
    cur.minutes += d.minutes;
    cur.days += 1;
    byMonth.set(ym, cur);
  }
  let bestMonth: { ym: string; minutes: number; days: number } | null = null;
  for (const [ym, v] of byMonth) {
    if (v.minutes < 60) continue;
    if (!bestMonth || v.minutes > bestMonth.minutes) bestMonth = { ym, ...v };
  }
  if (bestMonth) {
    const [yStr, mStr] = bestMonth.ym.split('-');
    const mIdx = Number(mStr) - 1;
    const label = MONTH_LABELS[mIdx] ? `${MONTH_LABELS[mIdx]} ${yStr}` : bestMonth.ym;
    out.push({
      id: `biggest-month:${bestMonth.ym}`,
      kind: 'biggest-month',
      eyebrow: 'Record mensuel',
      title: `Ton plus gros mois : ${label}`,
      detail: `${formatPlaytime(bestMonth.minutes)} sur ${bestMonth.days} jour${bestMonth.days > 1 ? 's' : ''}`,
    });
  }

  // 4. Ta plus longue session (≥ 60 min).
  let bestSession: { game: Game; minutes: number; start: string } | null = null;
  for (const s of sessions) {
    if (s.minutes < 60) continue;
    const g = byId.get(s.gameId);
    if (!g) continue;
    if (!bestSession || s.minutes > bestSession.minutes) {
      bestSession = { game: g, minutes: s.minutes, start: s.start };
    }
  }
  if (bestSession) {
    const parsed = Date.parse(bestSession.start);
    const dateLabel = Number.isNaN(parsed) ? '' : ` · ${dayMonthYear.format(new Date(parsed))}`;
    out.push({
      id: `longest-session:${bestSession.game.id}:${bestSession.start}`,
      kind: 'longest-session',
      eyebrow: 'Grosse session',
      title: `${formatPlaytime(bestSession.minutes)} sur ${bestSession.game.title}`,
      detail: `Ta plus longue session${dateLabel}`,
      game: bestSession.game,
    });
  }

  return out;
}

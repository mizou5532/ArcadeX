import { useSyncExternalStore } from 'react';

/**
 * N° 57 : blocs de la page Stats : affichés ou masqués, dans l'ordre choisi. `wide` = toute la
 * largeur ; sinon deux blocs côte à côte sur un grand écran. Gardé sur ce PC.
 */
export type StatsBlockId =
  | 'kpis' | 'calendar' | 'habits' | 'compare' | 'platforms' | 'genres' | 'top' | 'years' | 'library'
  | 'achievements' | 'backlog' | 'money' | 'fun' | 'badges' | 'scatter' | 'storage';

export interface StatsBlockInfo { id: StatsBlockId; label: string; wide: boolean }

/** Ordre par défaut. Les blocs des n° 58 à 66 s'ajoutent ici au fur et à mesure. */
export const STATS_BLOCKS: StatsBlockInfo[] = [
  { id: 'kpis', label: 'Chiffres clés', wide: true },
  { id: 'calendar', label: 'Calendrier d’activité', wide: true },
  { id: 'habits', label: 'Tes habitudes', wide: true },
  { id: 'compare', label: 'Comparer deux périodes', wide: true },
  { id: 'platforms', label: 'Heures par plateforme', wide: false },
  { id: 'genres', label: 'Heures par genre', wide: false },
  { id: 'top', label: 'Tes 10 jeux les plus joués', wide: false },
  { id: 'years', label: 'Jeux par année de dernière session', wide: false },
  { id: 'library', label: 'Ta bibliothèque en chiffres', wide: true },
  { id: 'achievements', label: 'Succès', wide: true },
  { id: 'backlog', label: 'Backlog', wide: false },
  { id: 'money', label: 'Argent', wide: false },
  { id: 'fun', label: 'Stats loufoques', wide: true },
  { id: 'badges', label: 'Badges ArcadeX', wide: true },
  { id: 'scatter', label: 'Note critique vs temps de jeu', wide: true },
  { id: 'storage', label: 'Stockage', wide: true },
];

export interface StatsBlockPref { id: StatsBlockId; visible: boolean }
export type StatsLayout = StatsBlockPref[];
export const STATS_LAYOUT_KEY = 'steammm.stats.layout';
export const DEFAULT_STATS_LAYOUT: StatsLayout = STATS_BLOCKS.map((b) => ({ id: b.id, visible: true }));
const KNOWN = new Set<string>(STATS_BLOCKS.map((b) => b.id));

/** Blocs inconnus ignorés ; un bloc ajouté dans une nouvelle version s'insère à sa place par défaut. */
export function normalizeStatsLayout(raw: unknown): StatsLayout {
  const out: StatsLayout = [];
  const seen = new Set<string>();
  if (Array.isArray(raw)) {
    for (const r of raw) {
      if (typeof r !== 'object' || r === null) continue;
      const o = r as Record<string, unknown>;
      if (typeof o.id !== 'string' || !KNOWN.has(o.id) || seen.has(o.id)) continue;
      seen.add(o.id);
      out.push({ id: o.id as StatsBlockId, visible: o.visible !== false });
    }
  }
  STATS_BLOCKS.forEach((b, i) => {
    if (seen.has(b.id)) return;
    // Insérer après le bloc qui le précède par défaut (s'il est présent), sinon à la fin.
    const prev = STATS_BLOCKS.slice(0, i).reverse().find((p) => out.some((x) => x.id === p.id));
    const at = prev ? out.findIndex((x) => x.id === prev.id) + 1 : out.length;
    out.splice(at, 0, { id: b.id, visible: true });
  });
  return out;
}

export function moveStatsBlock(layout: StatsLayout, id: StatsBlockId, dir: -1 | 1): StatsLayout {
  const i = layout.findIndex((p) => p.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= layout.length) return layout;
  const next = layout.slice();
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

let current: StatsLayout | null = null;
const listeners = new Set<() => void>();

export function getStatsLayout(): StatsLayout {
  if (current) return current;
  try {
    const raw = localStorage.getItem(STATS_LAYOUT_KEY);
    current = normalizeStatsLayout(raw ? JSON.parse(raw) : null);
  } catch {
    current = normalizeStatsLayout(null);
  }
  return current;
}

export function setStatsLayout(next: StatsLayout): void {
  current = normalizeStatsLayout(next);
  try {
    localStorage.setItem(STATS_LAYOUT_KEY, JSON.stringify(current));
  } catch {
    // stockage indisponible
  }
  listeners.forEach((l) => l());
}

export function resetStatsLayoutStore(): void {
  current = null;
}

export function useStatsLayout(): StatsLayout {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    getStatsLayout,
    getStatsLayout,
  );
}

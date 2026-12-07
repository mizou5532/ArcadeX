import { useSyncExternalStore } from 'react';
import { t } from '@shared/i18n';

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
  { id: 'kpis', get label() { return t('Chiffres clés'); }, wide: true },
  { id: 'calendar', get label() { return t('Calendrier d’activité'); }, wide: true },
  { id: 'habits', get label() { return t('Tes habitudes'); }, wide: true },
  { id: 'compare', get label() { return t('Comparer deux périodes'); }, wide: true },
  { id: 'platforms', get label() { return t('Heures par plateforme'); }, wide: false },
  { id: 'genres', get label() { return t('Heures par genre'); }, wide: false },
  { id: 'top', get label() { return t('Tes 10 jeux les plus joués'); }, wide: false },
  { id: 'years', get label() { return t('Jeux par année de dernière session'); }, wide: false },
  { id: 'library', get label() { return t('Ta bibliothèque en chiffres'); }, wide: true },
  { id: 'achievements', get label() { return t('Succès'); }, wide: true },
  { id: 'backlog', get label() { return t('Backlog'); }, wide: false },
  { id: 'money', get label() { return t('Argent'); }, wide: false },
  { id: 'fun', get label() { return t('Stats loufoques'); }, wide: true },
  { id: 'badges', get label() { return t('Badges ArcadeX'); }, wide: true },
  { id: 'scatter', get label() { return t('Note critique vs temps de jeu'); }, wide: true },
  { id: 'storage', get label() { return t('Stockage'); }, wide: true },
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

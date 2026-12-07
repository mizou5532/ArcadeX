import { useSyncExternalStore } from 'react';
import { t } from '@shared/i18n';

/**
 * N° 50 : disposition de la fiche de jeu. Chaque section peut être affichée ou masquée, déplacée
 * (ordre dans sa colonne) et « repliée par défaut » (titre seul, un clic l'ouvre). Gardée sur ce PC.
 */

export type DetailSectionId = 'about' | 'history' | 'journal' | 'todos' | 'duration' | 'dlc' | 'workshop' | 'saves' | 'my-screenshots' | 'screenshots' | 'news' | 'achievements' | 'friends' | 'tracker' | 'info' | 'links' | 'similar';

export interface DetailSectionInfo {
  id: DetailSectionId;
  label: string;
  /** Colonne de la fiche : principale (large) ou latérale. « Dans ta bibliothèque aussi » est en bas. */
  column: 'main' | 'side' | 'bottom';
}

export const DETAIL_SECTIONS: DetailSectionInfo[] = [
  { id: 'about', get label() { return t('À propos'); }, column: 'main' },
  { id: 'history', get label() { return t('Ton historique'); }, column: 'main' },
  { id: 'journal', get label() { return t('Journal de partie'); }, column: 'main' },
  { id: 'my-screenshots', get label() { return t('Tes captures'); }, column: 'main' },
  { id: 'screenshots', get label() { return t('Médias (captures, bande-annonce)'); }, column: 'main' },
  { id: 'news', get label() { return t('Actus'); }, column: 'main' },
  { id: 'achievements', get label() { return t('Succès'); }, column: 'side' },
  { id: 'friends', get label() { return t('Tes amis'); }, column: 'side' },
  { id: 'tracker', get label() { return t('Mon suivi'); }, column: 'side' },
  { id: 'todos', get label() { return t('À faire'); }, column: 'side' },
  { id: 'duration', get label() { return t('Durée pour finir'); }, column: 'side' },
  { id: 'dlc', get label() { return t('Prix et DLC'); }, column: 'side' },
  { id: 'workshop', get label() { return t('Mods Workshop'); }, column: 'side' },
  { id: 'saves', get label() { return t('Sauvegardes'); }, column: 'side' },
  { id: 'info', get label() { return t('Infos'); }, column: 'side' },
  { id: 'links', get label() { return t('Liens'); }, column: 'side' },
  { id: 'similar', get label() { return t('Dans ta bibliothèque aussi'); }, column: 'bottom' },
];

export interface DetailSectionPref { id: DetailSectionId; visible: boolean; collapsed: boolean }
export type DetailLayout = DetailSectionPref[];

export const DETAIL_LAYOUT_KEY = 'steammm.detail.layout';

/** Par défaut : tout est visible ; captures et actus sont repliées (demande de l'utilisateur). */
export const DEFAULT_DETAIL_LAYOUT: DetailLayout = DETAIL_SECTIONS.map((s) => ({
  id: s.id,
  visible: true,
  collapsed: s.id === 'screenshots' || s.id === 'news',
}));

const KNOWN = new Set<string>(DETAIL_SECTIONS.map((s) => s.id));

/**
 * Relit une disposition enregistrée : sections inconnues ignorées ; une nouvelle section est insérée
 * juste après celle qui la précède dans l'ordre par défaut (ex. « Tes amis » après « Succès »).
 */
export function normalizeDetailLayout(raw: unknown): DetailLayout {
  const out: DetailLayout = [];
  const seen = new Set<string>();
  if (Array.isArray(raw)) {
    for (const r of raw) {
      if (typeof r !== 'object' || r === null) continue;
      const o = r as Record<string, unknown>;
      if (typeof o.id !== 'string' || !KNOWN.has(o.id) || seen.has(o.id)) continue;
      seen.add(o.id);
      const def = DEFAULT_DETAIL_LAYOUT.find((d) => d.id === o.id)!;
      out.push({
        id: o.id as DetailSectionId,
        visible: typeof o.visible === 'boolean' ? o.visible : def.visible,
        collapsed: typeof o.collapsed === 'boolean' ? o.collapsed : def.collapsed,
      });
    }
  }
  DEFAULT_DETAIL_LAYOUT.forEach((d, i) => {
    if (seen.has(d.id)) return;
    let at = out.length;
    for (let j = i - 1; j >= 0; j--) {
      const k = out.findIndex((p) => p.id === DEFAULT_DETAIL_LAYOUT[j].id);
      if (k >= 0) {
        at = k + 1;
        break;
      }
    }
    out.splice(at, 0, { ...d });
    seen.add(d.id);
  });
  return out;
}

export function loadDetailLayout(): DetailLayout {
  try {
    const raw = localStorage.getItem(DETAIL_LAYOUT_KEY);
    return normalizeDetailLayout(raw ? JSON.parse(raw) : null);
  } catch {
    return normalizeDetailLayout(null);
  }
}

/** Sections visibles d'une colonne, dans l'ordre choisi. */
export function sectionsOf(layout: DetailLayout, column: DetailSectionInfo['column']): DetailSectionPref[] {
  return layout.filter((p) => p.visible && DETAIL_SECTIONS.find((s) => s.id === p.id)?.column === column);
}

/** Monte (-1) ou descend (+1) une section parmi celles de sa colonne. */
export function moveSection(layout: DetailLayout, id: DetailSectionId, dir: -1 | 1): DetailLayout {
  const column = DETAIL_SECTIONS.find((s) => s.id === id)?.column;
  const sameColumn = layout.map((p, i) => ({ p, i })).filter(({ p }) => DETAIL_SECTIONS.find((s) => s.id === p.id)?.column === column);
  const pos = sameColumn.findIndex(({ p }) => p.id === id);
  const target = sameColumn[pos + dir];
  if (pos < 0 || !target) return layout;
  const next = layout.slice();
  const a = sameColumn[pos].i;
  [next[a], next[target.i]] = [next[target.i], next[a]];
  return next;
}

// ---- Magasin réactif (comme appearance.ts) ----------------------------------------------------

let current: DetailLayout | null = null;
const listeners = new Set<() => void>();

export function getDetailLayout(): DetailLayout {
  return (current ??= loadDetailLayout());
}

export function setDetailLayout(next: DetailLayout): void {
  current = normalizeDetailLayout(next);
  try {
    localStorage.setItem(DETAIL_LAYOUT_KEY, JSON.stringify(current));
  } catch {
    // stockage indisponible : vaut pour la session
  }
  listeners.forEach((l) => l());
}

/** Tests seulement. */
export function resetDetailLayoutStore(): void {
  current = null;
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function useDetailLayout(): DetailLayout {
  return useSyncExternalStore(subscribe, getDetailLayout, getDetailLayout);
}

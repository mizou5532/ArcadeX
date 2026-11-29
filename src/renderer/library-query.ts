import { EMPTY_QUERY, GAME_STATUSES, type GameState, type GroupBy, type LibraryQuery, type SortKey } from '@shared/library';
import type { Platform } from '@shared/types';

// N° 13 : filtres de la bibliothèque gardés sur ce PC, et vues enregistrées.

const QUERY_KEY = 'steammm.library.query';
/** Ancien format (un seul filtre) : relu une fois pour ne pas perdre le choix de l'utilisateur. */
const LEGACY_FILTER_KEY = 'steammm.library.filter';
const VIEWS_KEY = 'steammm.library.views';

const PLATFORMS: Platform[] = ['steam', 'epic'];
const STATES: GameState[] = ['installed', 'notInstalled', 'favorites', 'updates', 'neverPlayed', 'friendsPlayed', 'macCompatible', 'localCoop', ...GAME_STATUSES];
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

function sanitize(v: unknown): LibraryQuery {
  const o = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>;
  return {
    text: typeof o.text === 'string' ? o.text : '',
    platforms: strings(o.platforms).filter((p): p is Platform => PLATFORMS.includes(p as Platform)),
    states: strings(o.states).filter((s): s is GameState => STATES.includes(s as GameState)),
    categories: strings(o.categories),
    collections: strings(o.collections),
  };
}

function fromLegacy(raw: string): LibraryQuery {
  const f = JSON.parse(raw) as { kind?: string; value?: string };
  const q = { ...EMPTY_QUERY };
  if (f.kind === 'installed' || f.kind === 'favorites' || f.kind === 'updates') return { ...q, states: [f.kind] };
  if (f.kind === 'steam' || f.kind === 'epic') return { ...q, platforms: [f.kind] };
  if (f.kind === 'category' && f.value) return { ...q, categories: [f.value] };
  if (f.kind === 'collection' && f.value) return { ...q, collections: [f.value] };
  return q;
}

export function loadQuery(): LibraryQuery {
  try {
    const raw = localStorage.getItem(QUERY_KEY);
    if (raw) return sanitize(JSON.parse(raw));
    const legacy = localStorage.getItem(LEGACY_FILTER_KEY);
    if (legacy) return fromLegacy(legacy);
  } catch {
    // stockage illisible : bibliothèque complète
  }
  return { ...EMPTY_QUERY };
}

export function saveQuery(q: LibraryQuery): void {
  try {
    localStorage.setItem(QUERY_KEY, JSON.stringify(q));
  } catch {
    // ignoré
  }
}

export interface SavedView {
  name: string;
  query: LibraryQuery;
  sort: SortKey;
}

export function loadViews(): SavedView[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(VIEWS_KEY) ?? '[]');
    if (!Array.isArray(list)) return [];
    return list
      .filter((v): v is Record<string, unknown> => typeof v === 'object' && v !== null && typeof (v as { name?: unknown }).name === 'string')
      .map((v) => ({ name: v.name as string, query: sanitize(v.query), sort: (typeof v.sort === 'string' ? v.sort : 'recent') as SortKey }));
  } catch {
    return [];
  }
}

export function saveViews(views: SavedView[]): void {
  try {
    localStorage.setItem(VIEWS_KEY, JSON.stringify(views));
  } catch {
    // ignoré
  }
}

const SORT_KEY = 'steammm.library.sort';
const SORT_KEYS: SortKey[] = ['recent', 'playtime', 'name', 'critic', 'reviews', 'release', 'achievements', 'size', 'friends'];

export function loadSort(): SortKey {
  try {
    const raw = localStorage.getItem(SORT_KEY) as SortKey | null;
    if (raw && SORT_KEYS.includes(raw)) return raw;
  } catch {
    // ignoré
  }
  return 'recent';
}

export function saveSort(sort: SortKey): void {
  try {
    localStorage.setItem(SORT_KEY, sort);
  } catch {
    // ignoré
  }
}

export type LibraryViewMode = 'grid' | 'list';
export interface LibraryDisplay {
  mode: LibraryViewMode;
  groupBy: GroupBy;
  /** Largeur cible d'une jaquette en px (130–260), ou null pour suivre la densité d'Apparence. */
  cardSize: number | null;
  /** N° 46 : regrouper les doublons Steam / Epic en une carte. */
  dedupe: boolean;
}

const DISPLAY_KEY = 'steammm.library.display';
const GROUP_KEYS: GroupBy[] = ['none', 'platform', 'genre', 'status', 'year', 'alpha'];

export function loadDisplay(): LibraryDisplay {
  try {
    const raw = JSON.parse(localStorage.getItem(DISPLAY_KEY) ?? 'null') as Record<string, unknown> | null;
    if (raw && typeof raw === 'object') {
      const mode: LibraryViewMode = raw.mode === 'list' ? 'list' : 'grid';
      const groupBy: GroupBy = GROUP_KEYS.includes(raw.groupBy as GroupBy) ? (raw.groupBy as GroupBy) : 'none';
      const cardSize =
        typeof raw.cardSize === 'number' && raw.cardSize >= 130 && raw.cardSize <= 260
          ? Math.round(raw.cardSize)
          : null;
      return { mode, groupBy, cardSize, dedupe: raw.dedupe === true };
    }
  } catch {
    // ignoré
  }
  return { mode: 'grid', groupBy: 'none', cardSize: null, dedupe: false };
}

export function saveDisplay(d: LibraryDisplay): void {
  try {
    localStorage.setItem(DISPLAY_KEY, JSON.stringify(d));
  } catch {
    // ignoré
  }
}

const PINNED_CATEGORIES_KEY = 'steammm.library.pinnedCategories';

export function loadPinnedCategories(): string[] {
  try {
    return strings(JSON.parse(localStorage.getItem(PINNED_CATEGORIES_KEY) ?? '[]'));
  } catch {
    return [];
  }
}

export function savePinnedCategories(list: string[]): void {
  try {
    localStorage.setItem(PINNED_CATEGORIES_KEY, JSON.stringify(list));
  } catch {
    // ignoré
  }
}

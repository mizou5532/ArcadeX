import { useSyncExternalStore } from 'react';
import {
  DEFAULT_GROUP_PREFERENCES,
  type GroupPreferences,
  type GroupPriority,
} from '@shared/game-groups';
import { t } from '@shared/i18n';

/**
 * Préférences réactives du regroupement des doublons et éditions (localStorage).
 */

export const GAME_GROUPING_KEY = 'steammm.gameGrouping';

export const GROUP_PRIORITIES: { id: GroupPriority; label: string; hint: string }[] = [
  { id: 'mostPlayed', get label() { return t('La plus jouée'); }, get hint() { return t('Met en avant la plateforme / version où tu as le plus d’heures'); } },
  { id: 'installed', get label() { return t('Installée'); }, get hint() { return t('Privilégie la version déjà installée sur ce PC'); } },
  { id: 'steam', label: 'Steam', get hint() { return t('Privilégie Steam quand le jeu est sur plusieurs plateformes'); } },
  { id: 'epic', label: 'Epic Games', get hint() { return t('Privilégie Epic Games quand le jeu est sur plusieurs plateformes'); } },
];

const PRIORITIES: readonly GroupPriority[] = ['mostPlayed', 'installed', 'steam', 'epic'];
const listeners = new Set<() => void>();
let cachedRaw: string | null | undefined;
let cached: GroupPreferences = DEFAULT_GROUP_PREFERENCES;

function sanitize(raw: unknown): GroupPreferences {
  if (!raw || typeof raw !== 'object') return DEFAULT_GROUP_PREFERENCES;
  const o = raw as Record<string, unknown>;
  const enabled = typeof o.enabled === 'boolean' ? o.enabled : DEFAULT_GROUP_PREFERENCES.enabled;
  const priority: GroupPriority = PRIORITIES.includes(o.priority as GroupPriority)
    ? (o.priority as GroupPriority)
    : DEFAULT_GROUP_PREFERENCES.priority;
  const primaryOverrides: Record<string, string> = {};
  if (o.primaryOverrides && typeof o.primaryOverrides === 'object' && !Array.isArray(o.primaryOverrides)) {
    for (const [k, v] of Object.entries(o.primaryOverrides as Record<string, unknown>)) {
      if (typeof k === 'string' && typeof v === 'string' && k && v) primaryOverrides[k] = v;
    }
  }
  return { enabled, priority, primaryOverrides };
}

export function loadGameGrouping(): GroupPreferences {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(GAME_GROUPING_KEY);
  } catch {
    return cached;
  }
  if (raw === cachedRaw) return cached;
  cachedRaw = raw;
  try {
    cached = raw ? sanitize(JSON.parse(raw)) : DEFAULT_GROUP_PREFERENCES;
  } catch {
    cached = DEFAULT_GROUP_PREFERENCES;
  }
  return cached;
}

export function setGameGrouping(next: GroupPreferences): void {
  const clean = sanitize(next);
  const raw = JSON.stringify(clean);
  cachedRaw = raw;
  cached = clean;
  try {
    localStorage.setItem(GAME_GROUPING_KEY, raw);
  } catch {
    // ignoré
  }
  for (const fn of listeners) fn();
}

export function setGroupPrimaryOverride(groupKey: string, gameId: string | null): void {
  const cur = loadGameGrouping();
  const nextOverrides = { ...cur.primaryOverrides };
  if (gameId) nextOverrides[groupKey] = gameId;
  else delete nextOverrides[groupKey];
  setGameGrouping({ ...cur, primaryOverrides: nextOverrides });
}

export function clearAllGroupOverrides(): void {
  const cur = loadGameGrouping();
  setGameGrouping({ ...cur, primaryOverrides: {} });
}

export function resetGameGroupingCache(): void {
  cachedRaw = undefined;
  cached = DEFAULT_GROUP_PREFERENCES;
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function useGameGrouping(): GroupPreferences {
  return useSyncExternalStore(subscribe, loadGameGrouping, loadGameGrouping);
}

import { isLocalMultiplayer } from './library';
import { isPlatform, platformName } from './platforms';
import type { CollectionInfo, CollectionStyles, Game, GameStatus, SmartCollection, SmartCollectionRules } from './types';
import { t } from './i18n';

/**
 * N° 88 : moteur pur des collections intelligentes.
 * Évalue un ensemble de règles ET sur chaque jeu visible pour peupler automatiquement
 * `game.collections` sans toucher aux collections manuelles.
 */

const STATUS_LABELS: Record<GameStatus, string> = {
  get backlog() { return t('À jouer'); },
  get playing() { return t('En cours'); },
  get completed() { return t('Terminé'); },
  '100%': '100 %',
  get abandoned() { return t('Abandonné'); },
};

export interface SmartCollectionPreset {
  label: string;
  name: string;
  rules: SmartCollectionRules;
}

export const SMART_COLLECTION_PRESETS: SmartCollectionPreset[] = [
  {
    get label() { return t('Courts jamais lancés (≤ 10 h)'); },
    get name() { return t('Courts à découvrir'); },
    rules: { neverPlayed: true, maxHoursToBeat: 10 },
  },
  {
    get label() { return t('Coups de cœur (4–5★)'); },
    get name() { return t('Coups de cœur'); },
    rules: { minRating: 4 },
  },
  {
    get label() { return t('Terminés à 100 %'); },
    get name() { return t('Succès 100 %'); },
    rules: { completedAchievements: true },
  },
  {
    get label() { return t('Soirée entre amis installés'); },
    get name() { return t('Soirée installés'); },
    rules: { localCoop: true, installed: true },
  },
];

export function hasAnySmartRule(rules: SmartCollectionRules): boolean {
  return Boolean(
    rules.platform ||
      rules.genre?.trim() ||
      rules.installed ||
      rules.neverPlayed ||
      (typeof rules.maxHoursToBeat === 'number' && rules.maxHoursToBeat > 0) ||
      rules.status ||
      (typeof rules.minRating === 'number' && rules.minRating >= 1) ||
      rules.localCoop ||
      rules.completedAchievements,
  );
}

/** Retourne vrai si le jeu satisfait toutes les règles définies. */
export function matchesSmartCollection(g: Game, rules: SmartCollectionRules): boolean {
  if (g.hidden || !hasAnySmartRule(rules)) return false;
  if (rules.platform && g.platform !== rules.platform) return false;
  if (rules.installed && !g.installed) return false;
  if (rules.neverPlayed && ((g.playtimeMinutes ?? 0) > 0 || g.lastPlayed !== null)) return false;
  if (rules.genre?.trim()) {
    const target = rules.genre.trim().toLowerCase();
    const genres = g.meta?.genres ?? [];
    if (!genres.some((x) => x.toLowerCase() === target)) return false;
  }
  if (typeof rules.maxHoursToBeat === 'number' && rules.maxHoursToBeat > 0) {
    const h = g.meta?.timeToBeat?.main;
    if (typeof h !== 'number' || h <= 0 || h > rules.maxHoursToBeat) return false;
  }
  if (rules.status && g.status !== rules.status) return false;
  if (typeof rules.minRating === 'number' && rules.minRating >= 1) {
    if ((g.userRating ?? 0) < rules.minRating) return false;
  }
  if (rules.localCoop && !isLocalMultiplayer(g)) return false;
  if (rules.completedAchievements) {
    const a = g.achievements;
    if (!a || a.total <= 0 || a.unlocked < a.total) return false;
  }
  return true;
}

/** Résumé lisible en français des règles d'une collection intelligente. */
export function describeSmartRules(rules: SmartCollectionRules): string {
  const parts: string[] = [];
  if (rules.platform) parts.push(platformName(rules.platform));
  if (rules.genre?.trim()) parts.push(rules.genre.trim());
  if (rules.installed) parts.push(t('Installé'));
  if (rules.neverPlayed) parts.push(t('Jamais lancé'));
  if (typeof rules.maxHoursToBeat === 'number' && rules.maxHoursToBeat > 0) {
    parts.push(`≤ ${rules.maxHoursToBeat} h`);
  }
  if (rules.status) parts.push(STATUS_LABELS[rules.status]);
  if (typeof rules.minRating === 'number' && rules.minRating >= 1) {
    parts.push(`Note ≥ ${rules.minRating}★`);
  }
  if (rules.localCoop) parts.push(t('Soirée entre amis'));
  if (rules.completedAchievements) parts.push(t('Succès 100 %'));
  return parts.join(' · ') || t('Aucune règle');
}

/** Ajoute les noms des collections intelligentes correspondantes à chaque jeu (sans doublon). */
export function applySmartCollections(
  games: readonly Game[],
  smartCollections: readonly SmartCollection[],
): Game[] {
  if (smartCollections.length === 0) return [...games];
  return games.map((g) => {
    const extra: string[] = [];
    for (const sc of smartCollections) {
      if (sc.name && matchesSmartCollection(g, sc.rules) && !g.collections.includes(sc.name)) {
        extra.push(sc.name);
      }
    }
    return extra.length > 0 ? { ...g, collections: [...g.collections, ...extra] } : g;
  });
}

export function sanitizeSmartRules(raw: unknown): SmartCollectionRules {
  if (typeof raw !== 'object' || raw === null) return {};
  const r = raw as Record<string, unknown>;
  const out: SmartCollectionRules = {};
  if (isPlatform(r.platform)) out.platform = r.platform;
  if (typeof r.genre === 'string' && r.genre.trim()) out.genre = r.genre.trim().slice(0, 60);
  if (r.installed === true) out.installed = true;
  if (r.neverPlayed === true) out.neverPlayed = true;
  if (typeof r.maxHoursToBeat === 'number' && Number.isFinite(r.maxHoursToBeat) && r.maxHoursToBeat > 0) {
    out.maxHoursToBeat = Math.min(500, Math.round(r.maxHoursToBeat));
  }
  if (r.status === 'backlog' || r.status === 'playing' || r.status === 'completed' || r.status === '100%' || r.status === 'abandoned') {
    out.status = r.status;
  }
  if (typeof r.minRating === 'number' && Number.isInteger(r.minRating) && r.minRating >= 1 && r.minRating <= 5) {
    out.minRating = r.minRating;
  }
  if (r.localCoop === true) out.localCoop = true;
  if (r.completedAchievements === true) out.completedAchievements = true;
  return out;
}

/** Annote les CollectionInfo intelligentes (smart: true, smartId) et conserve celles à 0 jeu. */
export function mergeSmartCollectionInfos(
  infos: CollectionInfo[],
  smartCollections: readonly SmartCollection[],
  styles: CollectionStyles = {},
): CollectionInfo[] {
  if (smartCollections.length === 0) return infos;
  const byName = new Map(smartCollections.map((sc) => [sc.name, sc]));
  const seen = new Set<string>();
  const out = infos.map((c) => {
    const sc = byName.get(c.name);
    if (!sc) return c;
    seen.add(sc.name);
    return { ...c, smart: true, smartId: sc.id };
  });
  for (const sc of smartCollections) {
    if (seen.has(sc.name)) continue;
    const color = styles[sc.name]?.color;
    out.push({ name: sc.name, count: 0, ...(color ? { color } : {}), smart: true, smartId: sc.id });
  }
  return out;
}

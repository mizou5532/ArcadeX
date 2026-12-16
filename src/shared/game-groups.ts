import { comparePlatforms } from './platforms';
import type { Game, Platform } from './types';
import { normalize } from './library';
import { t } from './i18n';

/**
 * Regroupement intelligent des jeux possédés sur plusieurs plateformes (Steam / Epic)
 * ou en plusieurs versions / éditions (Enhanced, Remastered, Legacy, GOTY, Director's Cut…).
 */

export type GroupPriority = 'mostPlayed' | 'installed' | 'steam' | 'epic';

export interface GroupPreferences {
  /** Regrouper automatiquement les doublons et différentes versions d'un même jeu. */
  enabled: boolean;
  /** Critère par défaut pour choisir la version mise en avant. */
  priority: GroupPriority;
  /** Choix manuel par jeu (clé canonique → id de la version à mettre en avant). */
  primaryOverrides: Record<string, string>;
}

export const DEFAULT_GROUP_PREFERENCES: GroupPreferences = {
  enabled: true,
  priority: 'mostPlayed',
  primaryOverrides: {},
};

export interface GameGroup {
  key: string;
  primary: Game;
  /** Toutes les versions du groupe, la version principale en premier. */
  versions: Game[];
}

export interface GroupedGames {
  games: Game[];
  /** Permet de retrouver le groupe à partir de n'importe quel id du groupe. */
  byGameId: Map<string, GameGroup>;
  /** Permet de retrouver le groupe à partir de l'id de la version principale. */
  byPrimaryId: Map<string, GameGroup>;
}

/** Suffixes d'éditions / remasters connus, du plus long au plus court (formes normalisées). */
const EDITION_SUFFIXES: readonly string[] = [
  'game of the year edition',
  'edition jeu de l annee',
  'digital deluxe edition',
  'game of the year',
  'jeu de l annee',
  'collectors edition',
  'collector s edition',
  'anniversary edition',
  'definitive edition',
  'remastered edition',
  'legendary edition',
  'enhanced edition',
  'complete edition',
  'ultimate edition',
  'standard edition',
  'extended edition',
  'expanded edition',
  'directors cut',
  'director s cut',
  'special edition',
  'platinum edition',
  'imperial edition',
  'next gen edition',
  'year one edition',
  'classic edition',
  'digital deluxe',
  'deluxe edition',
  'legacy edition',
  'premium edition',
  'windows edition',
  'edition definitive',
  'edition anniversaire',
  'edition legendaire',
  'edition collector',
  'edition classique',
  'edition speciale',
  'edition complete',
  'edition standard',
  'edition ultime',
  'edition deluxe',
  'edition or',
  'gold edition',
  'royal edition',
  'steam edition',
  'epic edition',
  'goty edition',
  'hd remastered',
  'hd remaster',
  'hd edition',
  'vr edition',
  'pc edition',
  'remastered',
  'definitive',
  'remaster',
  'enhanced',
  'next gen',
  'classics',
  'original',
  'classic',
  'remake',
  'legacy',
  'deluxe',
  'redux',
  'goty',
  'hd',
  'vr',
];

/** Normalise un titre en ne gardant que les lettres et chiffres (sans accents ni ponctuation). */
function cleanCanonical(title: string): string {
  return normalize(title)
    .replace(/[™®©]/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Calcule une clé canonique de titre en retirant les mentions d'édition/remaster/année entre parenthèses
 * (ex. « Grand Theft Auto V Enhanced » et « Grand Theft Auto V Legacy » → « grand theft auto v »),
 * sans jamais fusionner des suites distinctes (« Portal » ≠ « Portal 2 », « Hollow Knight » ≠ « Silksong »).
 */
export function canonicalGameKey(title: string): string {
  // Retire une année entre parenthèses en fin de titre (ex. « Resident Evil 4 (2005) »)
  // sans toucher aux titres dont l'année fait partie intégrante (« Cyberpunk 2077 »).
  const withoutYearParen = title.replace(/\s*\((?:19|20)\d{2}\)\s*$/g, ' ');
  let key = cleanCanonical(withoutYearParen);
  if (!key) return cleanCanonical(title);

  let changed = true;
  while (changed) {
    changed = false;
    for (const suffix of EDITION_SUFFIXES) {
      if (key.endsWith(` ${suffix}`)) {
        const candidate = key.slice(0, key.length - suffix.length - 1).trim();
        if (candidate.length >= 2) {
          key = candidate;
          changed = true;
          break;
        }
      }
    }
  }
  return key || cleanCanonical(title);
}

function dateMs(iso: string | null): number {
  if (!iso) return 0;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : 0;
}

/** Met `first` en tête, puis suit l'ordre du registre (symétrique, quelles que soient les plateformes). */
function preferPlatform(a: Platform, b: Platform, first: Platform): number {
  if (a === b) return 0;
  if (a === first) return -1;
  if (b === first) return 1;
  return comparePlatforms(a, b);
}

function compareVersions(a: Game, b: Game, priority: GroupPriority, overrideId?: string): number {
  if (overrideId) {
    if (a.id === overrideId && b.id !== overrideId) return -1;
    if (b.id === overrideId && a.id !== overrideId) return 1;
  }

  const pa = a.playtimeMinutes ?? -1;
  const pb = b.playtimeMinutes ?? -1;
  const playDiff = pb - pa;
  const instDiff = Number(b.installed) - Number(a.installed);
  const recentDiff = dateMs(b.lastPlayed) - dateMs(a.lastPlayed);
  const steamFirst = preferPlatform(a.platform, b.platform, 'steam');
  const epicFirst = preferPlatform(a.platform, b.platform, 'epic');
  const titleLenDiff = a.title.length - b.title.length;

  switch (priority) {
    case 'installed':
      return instDiff || playDiff || recentDiff || steamFirst || titleLenDiff;
    case 'steam':
      return steamFirst || playDiff || instDiff || recentDiff || titleLenDiff;
    case 'epic':
      return epicFirst || playDiff || instDiff || recentDiff || titleLenDiff;
    case 'mostPlayed':
    default:
      return playDiff || instDiff || recentDiff || steamFirst || titleLenDiff;
  }
}

/**
 * Regroupe les jeux partageant la même clé canonique (multi-plateformes et différentes versions/éditions).
 * Conserve l'ordre d'apparition du premier représentant rencontré pour préserver le tri existant.
 */
export function groupDuplicateGames(games: Game[], prefs: Partial<GroupPreferences> = {}): GroupedGames {
  const enabled = prefs.enabled ?? DEFAULT_GROUP_PREFERENCES.enabled;
  const priority = prefs.priority ?? DEFAULT_GROUP_PREFERENCES.priority;
  const overrides = prefs.primaryOverrides ?? DEFAULT_GROUP_PREFERENCES.primaryOverrides;

  const byGameId = new Map<string, GameGroup>();
  const byPrimaryId = new Map<string, GameGroup>();

  if (!enabled) {
    for (const g of games) {
      const group: GameGroup = { key: canonicalGameKey(g.title), primary: g, versions: [g] };
      byGameId.set(g.id, group);
      byPrimaryId.set(g.id, group);
    }
    return { games, byGameId, byPrimaryId };
  }

  const buckets = new Map<string, Game[]>();
  const order: string[] = [];

  for (const g of games) {
    const key = canonicalGameKey(g.title) || g.id;
    const list = buckets.get(key);
    if (list) list.push(g);
    else {
      buckets.set(key, [g]);
      order.push(key);
    }
  }

  const out: Game[] = [];
  for (const key of order) {
    const list = buckets.get(key)!;
    const sorted = list.length > 1 ? [...list].sort((a, b) => compareVersions(a, b, priority, overrides[key])) : list;
    const primary = sorted[0];
    const group: GameGroup = { key, primary, versions: sorted };
    out.push(primary);
    byPrimaryId.set(primary.id, group);
    for (const v of sorted) byGameId.set(v.id, group);
  }

  return { games: out, byGameId, byPrimaryId };
}

/** Retrouve toutes les versions regroupées autour d'un jeu donné (pour la fiche de jeu). */
export function findGameGroup(allGames: Game[], gameId: string, prefs: Partial<GroupPreferences> = {}): GameGroup | null {
  const target = allGames.find((g) => g.id === gameId);
  if (!target) return null;
  const key = canonicalGameKey(target.title);
  if (!key) return { key: target.id, primary: target, versions: [target] };
  const siblings = allGames.filter((g) => !g.hidden && canonicalGameKey(g.title) === key);
  const pool = siblings.some((g) => g.id === target.id) ? siblings : [target, ...siblings];
  const priority = prefs.priority ?? DEFAULT_GROUP_PREFERENCES.priority;
  const overrideId = prefs.primaryOverrides?.[key];
  const sorted = [...pool].sort((a, b) => compareVersions(a, b, priority, overrideId));
  return { key, primary: sorted[0], versions: sorted };
}

/**
 * Libellé court de la version/édition d'un jeu au sein d'un groupe (ex. « Enhanced », « Remastered », « Originale »).
 * Retourne une chaîne vide si toutes les versions du groupe ont exactement le même titre (cas multi-plateforme pur).
 */
export function editionLabel(game: Game, versions: readonly Game[]): string {
  const normalizedTitles = new Set(versions.map((v) => cleanCanonical(v.title)));
  if (normalizedTitles.size <= 1) return '';

  const baseKey = canonicalGameKey(game.title);
  const normTitle = cleanCanonical(game.title);

  // Extrait le suffixe d'édition en préservant la casse d'origine quand c'est possible.
  const yearParen = /\(((?:19|20)\d{2})\)\s*$/.exec(game.title);
  if (yearParen && normTitle === `${baseKey} ${yearParen[1]}`) return yearParen[1];

  if (normTitle === baseKey) return t('Originale');

  if (normTitle.startsWith(`${baseKey} `)) {
    const baseWordCount = baseKey.split(' ').length;
    // Même tokenisation que cleanCanonical (l'apostrophe sépare : « Assassin's » = 2 mots des deux côtés).
    const rawTokens = game.title.replace(/[™®©]/g, ' ').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    const suffix = rawTokens.slice(baseWordCount).join(' ').trim();
    if (suffix) return suffix;
  }

  return game.title;
}

/** Temps de jeu total cumulé sur toutes les versions d'un groupe (en minutes, ou null si aucun temps connu). */
export function combinedPlaytime(versions: readonly Game[]): number | null {
  let total = 0;
  let known = 0;
  for (const v of versions) {
    if (v.playtimeMinutes !== null) {
      total += v.playtimeMinutes;
      known++;
    }
  }
  return known > 0 ? total : null;
}

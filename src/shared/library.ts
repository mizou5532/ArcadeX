import { comparePlatforms, PLATFORMS, platformName } from './platforms';
import type { CollectionInfo, CollectionStyles, Game, Platform } from './types';
import { t } from './i18n';

export type SortKey = 'recent' | 'playtime' | 'name' | 'critic' | 'reviews' | 'release' | 'achievements' | 'size' | 'friends';
/** Amis Steam (spec friends-hub §1.3) : popularité de chaque jeu chez les amis (id du jeu → score, > 0). */
export interface FriendsContext { scores: ReadonlyMap<string, number> }
export type SortDir = 'asc' | 'desc';
export type Filter =
  | { kind: 'all' | 'installed' | 'steam' | 'epic' | 'favorites' | 'updates' }
  | { kind: 'category' | 'collection'; value: string };

export interface LibraryStats {
  totalGames: number;
  totalMinutes: number;
  installedCount: number;
  neverPlayedCount: number;
  unknownPlaytimeCount: number;
  twoWeeksMinutes: number;
  achievements: { unlocked: number; total: number };
  byPlatform: { platform: Platform; minutes: number; games: number }[];
  byGenre: { genre: string; minutes: number }[];
  topGames: { id: string; title: string; minutes: number }[];
  byLastPlayedYear: { year: number; games: number }[];
  criticVsPlaytime: { id: string; title: string; critic: number; hours: number }[];
}

const collator = new Intl.Collator('fr', { sensitivity: 'base', numeric: true });

/** Epoch ms of an ISO date, or null when missing or unparsable (e.g. corrupted cache). */
function dateMs(iso: string | null): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? null : t;
}

export function hasUpdate(g: Game): boolean {
  const s = g.update?.status;
  return s === 'available' || s === 'queued' || s === 'downloading' || s === 'paused';
}

export function normalize(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[™®©]/g, '')
    .toLowerCase()
    .trim();
}

function achievementRatio(g: Game): number | null {
  const a = g.achievements;
  return a && a.total > 0 ? a.unlocked / a.total : null;
}

/** Numeric value to sort on; null always sorts last. */
function sortValue(g: Game, key: Exclude<SortKey, 'name'>, ctx?: FriendsContext): number | null {
  switch (key) {
    case 'recent':
      return dateMs(g.lastPlayed);
    case 'playtime':
      return g.playtimeMinutes;
    case 'critic':
      return g.meta?.criticScore ?? null;
    case 'reviews':
      return g.meta?.steamReviews?.score ?? null;
    case 'release':
      return g.meta?.releaseYear ?? null;
    case 'achievements':
      return achievementRatio(g);
    case 'size':
      return g.sizeOnDisk ?? null;
    case 'friends':
      return ctx?.scores.get(g.id) || null;
  }
}

export function defaultSortDir(key: SortKey): SortDir {
  return key === 'name' ? 'asc' : 'desc';
}

export function sortGames(games: Game[], key: SortKey, dir: SortDir = defaultSortDir(key), ctx?: FriendsContext): Game[] {
  const byName = (a: Game, b: Game) => collator.compare(a.title, b.title);
  if (key === 'name') return [...games].sort((a, b) => (dir === 'asc' ? byName(a, b) : byName(b, a)));
  const mult = dir === 'desc' ? -1 : 1;
  return [...games].sort((a, b) => {
    const va = sortValue(a, key, ctx);
    const vb = sortValue(b, key, ctx);
    if (va === null && vb === null) return byName(a, b);
    if (va === null) return 1;
    if (vb === null) return -1;
    return (va - vb) * mult || byName(a, b);
  });
}

export function filterGames(games: Game[], f: Filter): Game[] {
  switch (f.kind) {
    case 'all':
      return games;
    case 'installed':
      return games.filter((g) => g.installed);
    case 'steam':
    case 'epic':
      return games.filter((g) => g.platform === f.kind);
    case 'favorites':
      return games.filter((g) => g.favorite);
    case 'updates':
      return games.filter(hasUpdate);
    case 'collection':
      return games.filter((g) => g.collections.includes(f.value));
    case 'category':
      return games.filter((g) => g.meta?.genres.includes(f.value) || g.meta?.tags.includes(f.value));
  }
}

export function searchGames(games: Game[], q: string): Game[] {
  const query = normalize(q);
  if (!query) return games;
  const ranked: { g: Game; rank: number }[] = [];
  for (const g of games) {
    const title = normalize(g.title);
    let rank: number;
    if (title.startsWith(query)) rank = 0;
    else if (title.split(/[^\p{L}\p{N}]+/u).some((w) => w.startsWith(query))) rank = 1;
    else if (title.includes(query)) rank = 2;
    else continue;
    ranked.push({ g, rank });
  }
  // Array.prototype.sort is stable: ties keep input order.
  return ranked.sort((a, b) => a.rank - b.rank).map((r) => r.g);
}

/**
 * N° 18 : catégories techniques renvoyées par Steam dans `categories` (fonctionnalités du client,
 * pas des genres de jeu). Exclues des filtres et des puces.
 */
const TECHNICAL_PATTERNS = [
  /^steam\b/,
  /\bsteam\b/,
  /cartes a echanger/,
  /trading cards/,
  /partage familial/,
  /family sharing/,
  /remote play/,
  /manette/,
  /controller support/,
  /workshop/,
  /classements/,
  /leaderboards/,
  /achats integres/,
  /in-app purchases/,
  /sous-titres/,
  /captions/,
  /commentaires/,
  /commentary/,
  /anti-cheat/,
  /^stats$/,
  /chronologie/,
  /timeline/,
  /\bhdr\b/,
  /profil limite/,
  /profile features/,
  /fonctionnalites du profil/,
  /editeur de niveaux/,
  /level editor/,
  /source sdk/,
  /vr uniquement/,
  /vr prise en charge/,
  /vr only/,
  /vr supported/,
  /sauvegarde/,
  /\bcloud\b/,
];

export function isTechnicalCategory(label: string): boolean {
  const n = normalize(label);
  return TECHNICAL_PATTERNS.some((re) => re.test(n));
}

export function autoCategories(games: Game[], max = 8): string[] {
  const counts = new Map<string, number>();
  const genreSet = new Set<string>();
  for (const g of games) {
    if (!g.meta) continue;
    for (const genre of g.meta.genres) {
      if (!isTechnicalCategory(genre)) genreSet.add(genre);
    }
    for (const c of new Set([...g.meta.genres, ...g.meta.tags])) {
      if (!isTechnicalCategory(c)) counts.set(c, (counts.get(c) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .filter(([, n]) => n >= 2)
    .sort((a, b) => b[1] - a[1] || Number(genreSet.has(b[0])) - Number(genreSet.has(a[0])) || collator.compare(a[0], b[0]))
    .slice(0, max)
    .map(([c]) => c);
}

export function libraryStats(games: Game[]): LibraryStats {
  const minutesOf = (g: Game) => g.playtimeMinutes ?? 0;
  const platforms = new Map<Platform, { minutes: number; games: number }>();
  const genres = new Map<string, number>();
  const years = new Map<number, number>();
  const achievements = { unlocked: 0, total: 0 };
  let totalMinutes = 0;
  let installedCount = 0;
  let neverPlayedCount = 0;
  let unknownPlaytimeCount = 0;
  let twoWeeksMinutes = 0;
  const criticVsPlaytime: LibraryStats['criticVsPlaytime'] = [];

  for (const g of games) {
    const m = minutesOf(g);
    totalMinutes += m;
    if (g.playtimeMinutes === null) unknownPlaytimeCount++;
    else if (g.playtimeMinutes === 0) neverPlayedCount++;
    if (g.playtime2Weeks && g.playtime2Weeks > 0) twoWeeksMinutes += g.playtime2Weeks;
    if (g.installed) installedCount++;
    const p = platforms.get(g.platform) ?? { minutes: 0, games: 0 };
    p.minutes += m;
    p.games++;
    platforms.set(g.platform, p);
    if (g.achievements) {
      achievements.unlocked += g.achievements.unlocked;
      achievements.total += g.achievements.total;
    }
    const validGenres = (g.meta?.genres ?? []).filter((x) => !isTechnicalCategory(x));
    if (validGenres.length > 0 && m > 0) {
      const share = m / validGenres.length;
      for (const genre of validGenres) {
        genres.set(genre, (genres.get(genre) ?? 0) + share);
      }
    }
    const lastPlayed = dateMs(g.lastPlayed);
    if (lastPlayed !== null) {
      const y = new Date(lastPlayed).getFullYear();
      years.set(y, (years.get(y) ?? 0) + 1);
    }
    const critic = g.meta?.criticScore;
    if (critic != null && g.playtimeMinutes != null) {
      criticVsPlaytime.push({ id: g.id, title: g.title, critic, hours: g.playtimeMinutes / 60 });
    }
  }

  const sortedGenres = [...genres.entries()]
    .map(([genre, minutes]) => [genre, Math.round(minutes)] as const)
    .sort((a, b) => b[1] - a[1]);
  const byGenre = sortedGenres.slice(0, 8).map(([genre, minutes]) => ({ genre, minutes }));
  const rest = sortedGenres.slice(8);
  if (rest.length > 0) byGenre.push({ genre: t('Autres'), minutes: rest.reduce((s, [, m]) => s + m, 0) });

  return {
    totalGames: games.length,
    totalMinutes,
    installedCount,
    neverPlayedCount,
    unknownPlaytimeCount,
    twoWeeksMinutes,
    achievements,
    byPlatform: [...platforms.entries()].map(([platform, v]) => ({ platform, ...v })),
    byGenre,
    topGames: games
      .filter((g) => minutesOf(g) > 0)
      .sort((a, b) => minutesOf(b) - minutesOf(a))
      .slice(0, 10)
      .map((g) => ({ id: g.id, title: g.title, minutes: minutesOf(g) })),
    byLastPlayedYear: [...years.entries()].sort((a, b) => a[0] - b[0]).map(([year, n]) => ({ year, games: n })),
    criticVsPlaytime,
  };
}

/**
 * « Mieux notés, jamais lancés » : jeux jamais lancés (temps connu et nul) notés au moins `minScore`,
 * du mieux noté au moins bien noté, limités à `limit` ; `total` compte tous les jeux concernés.
 */
export function bestUnplayed(games: Game[], limit: number, minScore = 80): { list: Game[]; total: number } {
  const all = games
    .filter((g) => (g.meta?.criticScore ?? 0) >= minScore && g.playtimeMinutes === 0)
    .sort((a, b) => (b.meta?.criticScore ?? 0) - (a.meta?.criticScore ?? 0) || collator.compare(a.title, b.title));
  return { list: all.slice(0, limit), total: all.length };
}

export interface PaletteMatch {
  game: Game;
  /** Pourquoi le jeu sort quand le titre ne correspond pas (« Studio : Team Cherry »). */
  reason?: string;
}

/**
 * N° 12 : recherche de la palette Ctrl+K : d'abord les titres (même classement que searchGames),
 * puis les jeux dont le studio, l'éditeur, un genre, une catégorie ou une collection correspond.
 */
export function paletteSearch(games: Game[], q: string, max = 12): PaletteMatch[] {
  const query = normalize(q);
  if (!query) return [];
  const out: PaletteMatch[] = searchGames(games, q).map((game) => ({ game }));
  const seen = new Set(out.map((m) => m.game.id));
  const hit = (v: string | undefined) => !!v && normalize(v).includes(query);
  for (const game of games) {
    if (out.length >= max * 2) break;
    if (seen.has(game.id)) continue;
    const m = game.meta;
    let reason: string | undefined;
    if (hit(m?.developer)) reason = t('Studio : {developer}', { developer: m!.developer ?? '' });
    else if (hit(m?.publisher)) reason = t('Éditeur : {publisher}', { publisher: m!.publisher ?? '' });
    else {
      const genre = m?.genres.find(hit);
      const tag = genre ? undefined : m?.tags.find(hit);
      const col = genre || tag ? undefined : game.collections.find(hit);
      if (genre) reason = t('Genre : {genre}', { genre });
      else if (tag) reason = t('Catégorie : {tag}', { tag });
      else if (col) reason = t('Collection : {col}', { col });
    }
    if (reason) {
      out.push({ game, reason });
      seen.add(game.id);
    }
  }
  return out.slice(0, max);
}

/**
 * N° 13 : filtres combinables de la bibliothèque. Les plateformes cochées s'additionnent (Steam OU
 * Epic) ; tout le reste se cumule (Installés ET Roguelite ET collection « À finir »…).
 */
export const GAME_STATUSES = ['backlog', 'playing', 'completed', '100%', 'abandoned'] as const;
export const GAME_STATUS_LABELS: Record<(typeof GAME_STATUSES)[number], string> = {
  get backlog() { return t('À jouer'); },
  get playing() { return t('En cours'); },
  get completed() { return t('Terminé'); },
  '100%': '100 %',
  get abandoned() { return t('Abandonné'); },
};

export type GameState = 'installed' | 'notInstalled' | 'favorites' | 'updates' | 'neverPlayed' | 'friendsPlayed' | 'macCompatible' | 'localCoop' | (typeof GAME_STATUSES)[number];

/** N° 79 : motifs des catégories Steam de jeu à plusieurs sur le même écran (normalisés sans accents). */
const LOCAL_MULTIPLAYER_PATTERNS = [
  /ecran partage/,
  /ecran scinde/,
  /meme ecran/,
  /split[\s/-]?screen/,
  /shared[\s/-]?screen/,
  /coop(?:eratif)?\s+local/,
  /co-?op\s+local/,
  /local\s+co-?op/,
  /multijoueur\s+local/,
  /local\s+multi-?player/,
  /couch\s+co-?op/,
];

/** N° 79 : vrai si le jeu propose coop locale, écran partagé ou multijoueur sur le même écran. */
export function isLocalMultiplayer(g: Game): boolean {
  const tags = [...(g.meta?.tags ?? []), ...(g.meta?.genres ?? [])];
  return tags.some((t) => {
    const n = normalize(t);
    return LOCAL_MULTIPLAYER_PATTERNS.some((re) => re.test(n));
  });
}

/**
 * Jeu jouable sur Mac : true / false, ou null si on ne sait pas (fiche pas encore chargée).
 * Ordre : la plateforme elle-même (catalogue Epic, installation sur ce Mac), puis la boutique Steam.
 */
export function isMacCompatible(g: Game): boolean | null {
  if (g.macSupport !== undefined) return g.macSupport;
  if (g.installed && g.platform === 'steam' && g.installPath?.includes('/')) return true;
  return g.meta?.platforms ? g.meta.platforms.mac : null;
}
export interface LibraryQuery {
  text: string;
  platforms: Platform[];
  states: GameState[];
  categories: string[];
  collections: string[];
}
export const EMPTY_QUERY: LibraryQuery = { text: '', platforms: [], states: [], categories: [], collections: [] };

export function isEmptyQuery(q: LibraryQuery): boolean {
  return !q.text.trim() && !q.platforms.length && !q.states.length && !q.categories.length && !q.collections.length;
}

const STATE_TEST: Record<GameState, (g: Game, ctx?: FriendsContext) => boolean> = {
  // Sans données d'amis (désactivés, en chargement) : filtre sans effet (spec friends-hub §4).
  friendsPlayed: (g, ctx) => !ctx || (ctx.scores.get(g.id) ?? 0) > 0,
  macCompatible: (g) => isMacCompatible(g) === true,
  localCoop: isLocalMultiplayer,
  installed: (g) => g.installed,
  notInstalled: (g) => !g.installed,
  favorites: (g) => g.favorite,
  updates: hasUpdate,
  neverPlayed: (g) => g.playtimeMinutes === 0,
  backlog: (g) => g.status === 'backlog',
  playing: (g) => g.status === 'playing',
  completed: (g) => g.status === 'completed',
  '100%': (g) => g.status === '100%',
  abandoned: (g) => g.status === 'abandoned',
};

export function queryGames(games: Game[], q: LibraryQuery, ctx?: FriendsContext): Game[] {
  const text = normalize(q.text);
  return games.filter((g) => {
    if (q.platforms.length && !q.platforms.includes(g.platform)) return false;
    if (!q.states.every((s) => STATE_TEST[s](g, ctx))) return false;
    const cats = [...(g.meta?.genres ?? []), ...(g.meta?.tags ?? [])];
    if (!q.categories.every((c) => cats.includes(c))) return false;
    if (!q.collections.every((c) => g.collections.includes(c))) return false;
    if (text) {
      const hay = [g.title, g.meta?.developer, g.meta?.publisher, ...cats, ...g.collections].filter(Boolean).map((s) => normalize(s!));
      if (!hay.some((h) => h.includes(text))) return false;
    }
    return true;
  });
}

/** Toutes les catégories pertinentes (genres et tags, hors catégories techniques Steam). */
export function allCategories(games: Game[]): string[] {
  const counts = new Map<string, number>();
  const genreSet = new Set<string>();
  for (const g of games) {
    if (!g.meta) continue;
    for (const genre of g.meta.genres) {
      if (!isTechnicalCategory(genre)) genreSet.add(genre);
    }
    for (const c of new Set([...g.meta.genres, ...g.meta.tags])) {
      if (!isTechnicalCategory(c)) counts.set(c, (counts.get(c) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || Number(genreSet.has(b[0])) - Number(genreSet.has(a[0])) || collator.compare(a[0], b[0]))
    .map(([c]) => c);
}

/** N° 14 : collections dans l'ordre choisi (puis par nom), avec nombre de jeux et couleur. */
export function collectionInfos(games: Game[], order: string[], styles: CollectionStyles): CollectionInfo[] {
  const counts = new Map<string, number>();
  for (const g of games) for (const c of g.collections) counts.set(c, (counts.get(c) ?? 0) + 1);
  const rank = (c: string) => {
    const i = order.indexOf(c);
    return i < 0 ? Number.MAX_SAFE_INTEGER : i;
  };
  return [...counts.keys()]
    .sort((a, b) => rank(a) - rank(b) || collator.compare(a, b))
    .map((name) => {
      const info: CollectionInfo = { name, count: counts.get(name)! };
      if (styles[name]?.color) info.color = styles[name].color;
      return info;
    });
}

/** N° 14 : renomme `from` en `to` dans une liste (sans doublon, ordre gardé). */
export function renameInList(list: string[], from: string, to: string): string[] {
  return [...new Set(list.map((c) => (c === from ? to : c)))];
}

/** N° 17 : regroupements de la bibliothèque. */
export type GroupBy = 'none' | 'platform' | 'genre' | 'status' | 'year' | 'alpha';

export interface GameGroup {
  key: string;
  label: string;
  games: Game[];
}

function alphaBucket(title: string): string {
  const first = normalize(title).charAt(0).toUpperCase();
  return first >= 'A' && first <= 'Z' ? first : '#';
}

export function groupGames(games: Game[], by: GroupBy): GameGroup[] {
  if (games.length === 0) return [];
  if (by === 'none') return [{ key: 'all', label: '', games }];

  const map = new Map<string, { label: string; games: Game[] }>();
  const push = (key: string, label: string, game: Game) => {
    let bucket = map.get(key);
    if (!bucket) {
      bucket = { label, games: [] };
      map.set(key, bucket);
    }
    bucket.games.push(game);
  };

  if (by === 'platform') {
    for (const g of games) push(g.platform, platformName(g.platform), g);
    return PLATFORMS.filter((k) => map.has(k))
      .map((k) => ({ key: k, ...map.get(k)! }));
  }

  if (by === 'status') {
    for (const g of games) {
      if (hasUpdate(g)) push('updates', t('Mises à jour disponibles'), g);
      else if (g.installed) push('installed', t('Installés'), g);
      else push('notInstalled', t('Non installés'), g);
    }
    return ['updates', 'installed', 'notInstalled']
      .filter((k) => map.has(k))
      .map((k) => ({ key: k, ...map.get(k)! }));
  }

  if (by === 'genre') {
    for (const g of games) {
      const genre = g.meta?.genres[0];
      push(genre ?? '__none__', genre ?? t('Sans genre'), g);
    }
    return [...map.entries()]
      .sort(([ka, a], [kb, b]) => {
        if (ka === '__none__') return 1;
        if (kb === '__none__') return -1;
        return b.games.length - a.games.length || collator.compare(a.label, b.label);
      })
      .map(([key, v]) => ({ key, ...v }));
  }

  if (by === 'year') {
    for (const g of games) {
      const y = g.meta?.releaseYear;
      push(y ? String(y) : '__none__', y ? String(y) : t('Année inconnue'), g);
    }
    return [...map.entries()]
      .sort(([ka], [kb]) => {
        if (ka === '__none__') return 1;
        if (kb === '__none__') return -1;
        return Number(kb) - Number(ka);
      })
      .map(([key, v]) => ({ key, ...v }));
  }

  // alpha (A–Z puis #)
  for (const g of games) {
    const letter = alphaBucket(g.title);
    push(letter, letter, g);
  }
  return [...map.entries()]
    .sort(([ka], [kb]) => {
      if (ka === '#') return 1;
      if (kb === '#') return -1;
      return ka.localeCompare(kb);
    })
    .map(([key, v]) => ({ key, ...v }));
}

/**
 * N° 46 : regroupe les doublons (Steam, Epic, Xbox…) portant le même titre normalisé.
 * Priorité pour la copie principale : installé > plus de temps de jeu > ordre des plateformes.
 */
function dedupeRank(a: Game, b: Game): number {
  if (a.installed !== b.installed) return a.installed ? -1 : 1;
  const pa = a.playtimeMinutes ?? -1;
  const pb = b.playtimeMinutes ?? -1;
  if (pa !== pb) return pb - pa;
  return comparePlatforms(a.platform, b.platform);
}

export function dedupeGames(games: Game[]): { games: Game[]; alternates: Map<string, Game[]> } {
  const byTitle = new Map<string, Game[]>();
  for (const g of games) {
    const key = normalize(g.title);
    if (!key) continue;
    const list = byTitle.get(key);
    if (list) list.push(g);
    else byTitle.set(key, [g]);
  }
  const drop = new Set<string>();
  const alternates = new Map<string, Game[]>();
  for (const group of byTitle.values()) {
    const platforms = new Set(group.map((g) => g.platform));
    if (platforms.size < 2) continue;
    const sorted = [...group].sort(dedupeRank);
    const primary = sorted[0];
    const rest = sorted.slice(1);
    alternates.set(primary.id, rest);
    for (const r of rest) drop.add(r.id);
  }
  return { games: games.filter((g) => !drop.has(g.id)), alternates };
}

/** N° 20 : jusqu'à `max` jeux proches par genres, tags (non techniques) et studio. */
export function similarGames(game: Game, all: Game[], max = 6): Game[] {
  const genres = new Set((game.meta?.genres ?? []).filter((g) => !isTechnicalCategory(g)));
  const tags = new Set((game.meta?.tags ?? []).filter((t) => !isTechnicalCategory(t)));
  const dev = game.meta?.developer ? normalize(game.meta.developer) : '';
  if (genres.size === 0 && tags.size === 0 && !dev) return [];

  const scored: { game: Game; score: number }[] = [];
  for (const cand of all) {
    if (cand.id === game.id || cand.hidden) continue;
    let score = 0;
    for (const g of cand.meta?.genres ?? []) if (genres.has(g)) score += 2;
    for (const t of cand.meta?.tags ?? []) if (tags.has(t)) score += 1;
    if (dev && cand.meta?.developer && normalize(cand.meta.developer) === dev) score += 2;
    if (score > 0) scored.push({ game: cand, score });
  }
  return scored
    .sort(
      (a, b) =>
        b.score - a.score ||
        (b.game.meta?.criticScore ?? 0) - (a.game.meta?.criticScore ?? 0) ||
        (b.game.playtimeMinutes ?? 0) - (a.game.playtimeMinutes ?? 0) ||
        collator.compare(a.game.title, b.game.title),
    )
    .slice(0, max)
    .map((s) => s.game);
}

/** N° 25 : jeux dont la progression des succès est comprise entre 70 % et 99 %. */
export function almostFinished(games: Game[], limit = 10): Game[] {
  return games
    .filter((g) => {
      if (g.hidden || !g.achievements || g.achievements.total <= 0) return false;
      const ratio = g.achievements.unlocked / g.achievements.total;
      return ratio >= 0.7 && ratio < 1;
    })
    .sort((a, b) => {
      const ra = a.achievements!.unlocked / a.achievements!.total;
      const rb = b.achievements!.unlocked / b.achievements!.total;
      return rb - ra || collator.compare(a.title, b.title);
    })
    .slice(0, limit);
}

/** N° 25 : jeux déjà joués (≥ 1 h) mais pas relancés depuis `days` jours. */
export function longTimeNoPlay(games: Game[], now: Date = new Date(), days = 60, limit = 10): Game[] {
  const cutoff = now.getTime() - days * 86_400_000;
  return games
    .filter((g) => {
      if (g.hidden || (g.playtimeMinutes ?? 0) < 60 || !g.lastPlayed) return false;
      const t = Date.parse(g.lastPlayed);
      return Number.isFinite(t) && t < cutoff;
    })
    .sort((a, b) => (b.playtimeMinutes ?? 0) - (a.playtimeMinutes ?? 0) || collator.compare(a.title, b.title))
    .slice(0, limit);
}

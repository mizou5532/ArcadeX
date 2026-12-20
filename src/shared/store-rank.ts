/**
 * Tri et nettoyage des Soldes (0.3.80, choix du 20 déc. 2026) :
 * - les jeux connus et bien notés d'abord (nombre d'avis Steam × note) ;
 * - cachés : moins de 500 avis Steam, extensions / packs / bandes-son / cosmétiques, jeux pour adultes ;
 * - rangées « Pour toi » (genres de ta bibliothèque) et « Gros titres en solde ».
 * Une donnée inconnue ne cache jamais un jeu : sans avis connus, il reste, avec une note moyenne.
 */
import { editionKey, type StoreGameSummary } from './store';

/** Moins de 500 avis Steam : caché des Soldes (jeu trop peu connu pour juger). */
export const MIN_STEAM_REVIEWS = 500;
/** Un « gros titre » : au moins 20 000 avis Steam, ou une note de la presse de 80 et plus. */
export const BIG_TITLE_REVIEWS = 20_000;

/** Étiquettes Steam des genres, avec leurs noms anglais et français (genres de la bibliothèque). */
export const STEAM_GENRE_TAGS: Readonly<Record<string, { ids: readonly number[]; names: readonly string[]; generic?: boolean }>> = {
  action: { ids: [19], names: ['action'], generic: true },
  adventure: { ids: [21], names: ['adventure', 'aventure'], generic: true },
  indie: { ids: [492], names: ['indie', 'independant', 'indépendant'], generic: true },
  casual: { ids: [597], names: ['casual', 'occasionnel'], generic: true },
  rpg: { ids: [122, 4231, 4434, 10695], names: ['rpg', 'role-playing', 'jeu de role', 'jeu de rôle', 'action rpg', 'jrpg'] },
  strategy: { ids: [9, 1741], names: ['strategy', 'strategie', 'stratégie'] },
  simulation: { ids: [599, 87918, 12472], names: ['simulation', 'gestion', 'management'] },
  racing: { ids: [699], names: ['racing', 'course'] },
  sports: { ids: [701], names: ['sports', 'sport'] },
  puzzle: { ids: [1664], names: ['puzzle', 'casse-tete', 'casse-tête', 'reflexion', 'réflexion'] },
  platformer: { ids: [1625], names: ['platformer', 'plateforme', 'plateformes'] },
  shooter: { ids: [1774, 1663], names: ['shooter', 'fps', 'tir'] },
  roguelike: { ids: [1716, 3959], names: ['roguelike', 'roguelite', 'rogue-like', 'rogue-lite'] },
  metroidvania: { ids: [1628], names: ['metroidvania'] },
  horror: { ids: [1667], names: ['horror', 'horreur'] },
  survival: { ids: [1662], names: ['survival', 'survie'] },
  openworld: { ids: [1695], names: ['open world', 'monde ouvert'] },
  soulslike: { ids: [29482], names: ['souls-like', 'soulslike', 'de type souls'] },
  fighting: { ids: [1743], names: ['fighting', 'combat'] },
  cards: { ids: [1666, 32322], names: ['card game', 'jeu de cartes', 'deckbuilding', 'construction de decks'] },
  builder: { ids: [4328, 1643, 3810], names: ['city builder', 'construction de villes', 'building', 'construction', 'sandbox', 'bac a sable', 'bac à sable'] },
  stealth: { ids: [1687], names: ['stealth', 'infiltration'] },
  hackslash: { ids: [1646], names: ["hack and slash", "hack 'n' slash"] },
  mmo: { ids: [128], names: ['massively multiplayer', 'massivement multijoueur', 'mmo'] },
};

/** Étiquettes Steam « contenu sexuel », « nudité », « hentai ». */
const ADULT_TAG_IDS = new Set([12095, 6650, 9130]);

/**
 * Jeu pour adultes : Steam le classe « contenu sexuel réservé aux adultes » (3) ou « nudité ou contenu sexuel
 * fréquent » (4), ou son étiquette principale est le contenu sexuel. The Witcher 3, Cyberpunk 2077 et
 * Baldur's Gate 3 ont ces étiquettes plus loin dans la liste : ils restent.
 */
export function isAdultGame(descriptorIds: readonly number[] | undefined, tagIds: readonly number[] | undefined): boolean {
  if (descriptorIds?.some((d) => d === 3 || d === 4)) return true;
  return (tagIds ?? []).slice(0, 2).some((t) => ADULT_TAG_IDS.has(t));
}

/** Extensions, packs de pièces, bandes-son, cosmétiques et autres ajouts (pas un jeu complet). */
const EXTRA_CONTENT =
  /\b(soundtracks?|ost|artbook|art book|season pass|expansion pass|year \d+ pass|dlc|upgrade|digital extras|bonus content|cosmetics?|skin pack|outfit pack|costume pack|starter pack|booster pack|supporter pack|character pass|battle pass|virtual currency|v-?bucks)\b|\b\d[\d,. ]*\s*(?:[a-z]+\s+)?(coins?|points|credits|gems|crystals|platinum|gold bars)\b|\b(coin|point|credit|gem) (pack|bundle)\b/i;

export function isExtraContent(title: string, steamType?: number): boolean {
  // Types Steam : 0 = jeu, 1 = démo, 4 = contenu téléchargeable, 6 = musique…
  if (steamType != null && steamType !== 0) return true;
  return EXTRA_CONTENT.test(title);
}

/** Pourquoi un jeu est caché des Soldes (null = il reste). */
export function hiddenReason(g: StoreGameSummary): 'few-reviews' | 'extra' | 'adult' | null {
  if (g.adult) return 'adult';
  if (isExtraContent(g.title, g.steamType)) return 'extra';
  if (g.reviews && g.reviews.count < MIN_STEAM_REVIEWS) return 'few-reviews';
  return null;
}

/**
 * Note de tri « connus et bien notés d'abord » : la note (avis Steam, sinon presse) compte le plus,
 * le nombre d'avis ensuite, le rabais un peu. Inconnu : valeur moyenne, jamais 0.
 */
export function dealScore(g: StoreGameSummary): number {
  const pct = g.reviews ? g.reviews.percent : g.metacritic ? g.metacritic : 75;
  const count = g.reviews ? g.reviews.count : g.metacritic ? 10_000 : 3_000;
  const quality = Math.max(0, Math.min(100, pct)) / 100;
  const fame = Math.log10(Math.max(1, count) + 10);
  const cut = (g.best?.cut ?? 0) / 100;
  return Math.round((quality * quality * fame + cut * 0.6) * 1000) / 1000;
}

export function isBigTitle(g: StoreGameSummary): boolean {
  if (g.reviews) return g.reviews.count >= BIG_TITLE_REVIEWS && g.reviews.percent >= 70;
  return (g.metacritic ?? 0) >= 80;
}

const normGenre = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

/**
 * Genres préférés à partir de la bibliothèque (temps de jeu en minutes) : les 3 genres les plus joués,
 * les genres trop larges (Action, Indépendant…) seulement s'il n'y a rien d'autre.
 */
export function favoriteGenres(games: readonly { genres?: readonly string[]; playtime?: number }[]): string[] {
  const byName = new Map<string, string>();
  for (const [key, g] of Object.entries(STEAM_GENRE_TAGS)) for (const n of g.names) byName.set(normGenre(n), key);
  const weight = new Map<string, number>();
  for (const game of games) {
    const w = 1 + Math.log10(1 + Math.max(0, game.playtime ?? 0));
    for (const raw of game.genres ?? []) {
      const key = byName.get(normGenre(raw));
      if (key) weight.set(key, (weight.get(key) ?? 0) + w);
    }
  }
  const ranked = [...weight.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  const specific = ranked.filter((k) => !STEAM_GENRE_TAGS[k].generic);
  return (specific.length > 0 ? specific : ranked).slice(0, 3);
}

/** Vrai si une solde touche un de ces genres (étiquettes Steam). */
export function matchesGenres(g: StoreGameSummary, genres: readonly string[]): boolean {
  if (!g.tagIds?.length || genres.length === 0) return false;
  const ids = new Set(genres.flatMap((k) => STEAM_GENRE_TAGS[k]?.ids ?? []));
  return g.tagIds.some((t) => ids.has(t));
}

/** Clé d'un jeu masqué par « Ne plus me montrer » (même jeu, toutes éditions et boutiques). */
export function hiddenGameKey(title: string): string {
  return editionKey(title);
}

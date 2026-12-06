import type { Game } from '@shared/types';
import { fetchJson } from '../http';
import { steamArt } from '../steam/api';

/**
 * Jaquettes de secours pour les jeux hors Steam sans image : jeux Epic dont le catalogue Epic n'en donne
 * aucune (constaté sur le PC de l'utilisateur : GTA V, GTA V Enhanced, Tales from the Borderlands), et
 * tous les jeux des connecteurs (Xbox, Riot…, ajout manuel), que leur lanceur ne décrit pas.
 * On reprend les images Steam du même jeu : d'abord un jeu Steam de la bibliothèque au même titre,
 * sinon le premier résultat correspondant de la recherche de la boutique Steam.
 */

export function normalizeTitle(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[®™©]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Candidat au même titre ; sinon le plus court qui commence par ce titre (« GTA V » → « GTA V Legacy »). */
export function matchTitle<T extends { name: string }>(title: string, candidates: T[]): T | null {
  const t = normalizeTitle(title);
  if (!t) return null;
  const exact = candidates.find((c) => normalizeTitle(c.name) === t);
  if (exact) return exact;
  const prefixed = candidates
    .filter((c) => normalizeTitle(c.name).startsWith(`${t} `))
    .sort((a, b) => a.name.length - b.name.length);
  return prefixed[0] ?? null;
}

const needsArt = (g: Game) => g.platform !== 'steam' && !g.art.cover && !g.customArt?.includes('cover');

/** Complète les images manquantes avec celles d'un jeu Steam de la bibliothèque (sans réseau). */
export function borrowTwinArt(games: Game[]): Game[] {
  const steam = games.filter((g) => g.platform === 'steam' && g.art.cover).map((g) => ({ name: g.title, game: g }));
  if (steam.length === 0) return games;
  return games.map((g) => {
    if (!needsArt(g)) return g;
    const twin = matchTitle(g.title, steam);
    return twin ? { ...g, art: { ...twin.game.art, ...g.art } } : g;
  });
}

export type StoreSearch = (term: string) => Promise<{ id: number | string; name: string }[]>;

export const steamStoreSearch: StoreSearch = async (term) => {
  const r = await fetchJson<{ items?: { id: number; name: string }[] }>(
    `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(term)}&l=english&cc=US`,
  );
  return r.items ?? [];
};

/** AppID Steam du même jeu d'après la boutique Steam (null : rien de fiable). */
export async function findSteamAppId(title: string, search: StoreSearch = steamStoreSearch): Promise<string | null> {
  return (await findSteamMatch(title, search))?.appId ?? null;
}

/**
 * Jeu Steam correspondant, avec `exact` : faux quand seul un titre plus long correspond
 * (« GTA V » → « GTA V Enhanced ») ; l'année de cette autre édition ne vaut alors pas pour le jeu Epic.
 */
export async function findSteamMatch(title: string, search: StoreSearch = steamStoreSearch): Promise<{ appId: string; exact: boolean } | null> {
  const items = await search(title).catch(() => []);
  const hit = matchTitle(title, items);
  if (!hit || !/^\d+$/.test(String(hit.id))) return null;
  return { appId: String(hit.id), exact: normalizeTitle(hit.name) === normalizeTitle(title) };
}

/** Images Steam d'un jeu hors Steam d'après la boutique Steam (null : rien de fiable). */
export async function searchSteamArt(title: string, search: StoreSearch = steamStoreSearch): Promise<Game['art'] | null> {
  const items = await search(title).catch(() => []);
  const hit = matchTitle(title, items);
  return hit && /^\d+$/.test(String(hit.id)) ? steamArt(String(hit.id)) : null;
}

/** Jeux hors Steam encore sans jaquette (ni image choisie par l'utilisateur). */
export const gamesNeedingArt = (games: Game[]): Game[] => games.filter(needsArt);

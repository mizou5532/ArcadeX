import { getLanguage } from '@shared/i18n';
import type { Game, GameMeta } from '@shared/types';
import { HttpError } from './http';
import type { IgdbClient } from './igdb/client';

const WEEK = 7 * 24 * 3600 * 1000;

export function needsEnrichment(g: Game, now: Date = new Date()): boolean {
  if (!g.meta) return true;
  // Données récupérées dans une autre langue (un cache sans langue est en français) : à refaire.
  if ((g.meta.lang ?? 'fr') !== getLanguage()) return true;
  const t = Date.parse(g.meta.fetchedAt);
  return !Number.isFinite(t) || now.getTime() - t > WEEK;
}

function union(a: string[], b: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const s of [...a, ...b]) {
    const k = s.toLowerCase();
    if (!seen.has(k)) { seen.add(k); out.push(s); }
  }
  return out;
}

export async function enrichGame(
  g: Game,
  deps: {
    steamDetails: (appId: string) => Promise<GameMeta | null>;
    igdb: IgdbClient | null;
    /**
     * A1 : AppID Steam du même jeu (recherche boutique par titre), pour les fiches Epic.
     * `exact: false` : autre édition au titre plus long ; son année n'est pas reprise.
     */
    steamSearch?: (title: string) => Promise<string | { appId: string; exact: boolean } | null>;
  },
  now: Date = new Date(),
): Promise<Game> {
  try {
    let meta: GameMeta | null = null;
    if (g.platform === 'steam') meta = await deps.steamDetails(g.platformId);
    else if (deps.steamSearch) {
      // A1 : Epic ne donne ni description, ni année, ni genres : on reprend la fiche Steam du même jeu.
      const found = await deps.steamSearch(g.title).catch(() => null);
      const match = typeof found === 'string' ? { appId: found, exact: true } : found;
      const sm = match ? await deps.steamDetails(match.appId) : null;
      if (sm) {
        // Le prix Steam ne vaut pas pour un jeu Epic (il fausserait la valeur de la bibliothèque).
        const { price: _price, ...rest } = sm;
        meta = rest;
        // Autre édition (« GTA V » → « GTA V Enhanced », 2025) : son année est fausse pour ce jeu.
        if (!match!.exact) delete meta.releaseYear;
      }
    }

    let art: Game['art'] = g.art;
    if (deps.igdb && (g.platform !== 'steam' || !meta?.criticScore)) {
      const ig = await deps.igdb.findGame(g.title);
      if (ig) {
        const { art: igArt, ...igMeta } = ig;
        if (!meta) {
          meta = { ...igMeta, fetchedAt: now.toISOString(), lang: getLanguage() };
        } else {
          const m: GameMeta = { ...meta };
          m.description ??= igMeta.description;
          m.developer ??= igMeta.developer;
          m.releaseYear ??= igMeta.releaseYear;
          if (!m.screenshots.length) m.screenshots = igMeta.screenshots;
          m.genres = union(m.genres, igMeta.genres);
          m.tags = union(m.tags, igMeta.tags);
          if (m.criticScore == null && igMeta.criticScore != null) {
            m.criticScore = igMeta.criticScore;
            m.criticSource = igMeta.criticSource;
          }
          meta = m;
        }
        art = { ...g.art };
        for (const k of ['hero', 'cover'] as const) if (!art[k] && igArt[k]) art[k] = igArt[k];
      }
    }
    if (!meta) return g;
    return { ...g, meta: { ...meta, fetchedAt: now.toISOString(), lang: getLanguage() }, art };
  } catch (e) {
    if (e instanceof HttpError) return g;
    throw e;
  }
}

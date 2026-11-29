import type { Game, GameMeta, TimeToBeat } from '@shared/types';
import { fetchJson, HttpError, RateLimiter } from '../http';

const TOKEN_URL = 'https://id.twitch.tv/oauth2/token';
const GAMES_URL = 'https://api.igdb.com/v4/games';
const TTB_URL = 'https://api.igdb.com/v4/game_time_to_beats';
const IMG = 'https://images.igdb.com/igdb/image/upload';
const FIELDS =
  'name,aggregated_rating,summary,first_release_date,genres.name,themes.name,game_modes.name,cover.image_id,screenshots.image_id,artworks.image_id,involved_companies.company.name,involved_companies.developer';

interface IgdbGame {
  name?: string; aggregated_rating?: number; summary?: string; first_release_date?: number;
  genres?: { name: string }[]; themes?: { name: string }[]; game_modes?: { name: string }[];
  cover?: { image_id: string }; screenshots?: { image_id: string }[]; artworks?: { image_id: string }[];
  involved_companies?: { developer?: boolean; company?: { name?: string } }[];
}

export type IgdbResult = GameMeta & { art: Partial<Game['art']> };

export function cleanTitle(t: string): string {
  return t
    .replace(/[™®©]/g, '')
    .replace(/\s+-\s+[^-]*(?<![\p{L}\p{N}])[eé]dition(?![\p{L}\p{N}]).*$/iu, '')
    .replace(/\s*[-:–—]?\s*(?:game of the year|definitive)\s+edition\b.*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const img = (id: string, size: string) => `${IMG}/${size}/${id}.jpg`;

export class IgdbClient {
  private token: { value: string; expiresAt: number } | null = null;

  constructor(
    private creds: { clientId: string; clientSecret: string },
    private limiter: RateLimiter = new RateLimiter(250),
  ) {}

  private async getToken(force = false): Promise<string> {
    if (!force && this.token && Date.now() < this.token.expiresAt) return this.token.value;
    const q = new URLSearchParams({ client_id: this.creds.clientId, client_secret: this.creds.clientSecret, grant_type: 'client_credentials' });
    const r = await fetchJson<{ access_token: string; expires_in: number }>(`${TOKEN_URL}?${q}`, { method: 'POST' });
    this.token = { value: r.access_token, expiresAt: Date.now() + (r.expires_in - 60) * 1000 };
    return r.access_token;
  }

  private async query<T = IgdbGame>(body: string, url: string = GAMES_URL): Promise<T[]> {
    const call = (token: string) =>
      fetchJson<T[]>(url, {
        method: 'POST',
        headers: { 'Client-ID': this.creds.clientId, Authorization: `Bearer ${token}`, Accept: 'application/json' },
        body,
      });
    return this.limiter.schedule(async () => {
      const token = await this.getToken();
      try {
        return await call(token);
      } catch (e) {
        if (e instanceof HttpError && e.status === 401) return call(await this.getToken(true));
        throw e;
      }
    });
  }

  async findGame(title: string): Promise<IgdbResult | null> {
    const clean = cleanTitle(title);
    const safe = clean.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    const results = await this.query(`search "${safe}"; fields ${FIELDS}; limit 5;`);
    if (!results.length) return null;
    const want = norm(clean);
    const g = results.find((r) => r.name && norm(r.name) === want) ?? results[0];

    const meta: GameMeta = {
      genres: g.genres?.map((x) => x.name) ?? [],
      tags: [...(g.themes ?? []), ...(g.game_modes ?? [])].map((x) => x.name),
      screenshots: g.screenshots?.map((s) => img(s.image_id, 't_1080p')) ?? [],
      fetchedAt: new Date().toISOString(),
    };
    if (g.aggregated_rating != null) { meta.criticScore = Math.round(g.aggregated_rating); meta.criticSource = 'igdb'; }
    if (g.summary) meta.description = g.summary;
    const dev = g.involved_companies?.find((c) => c.developer)?.company?.name;
    if (dev) meta.developer = dev;
    if (g.first_release_date != null) meta.releaseYear = new Date(g.first_release_date * 1000).getUTCFullYear();

    const art: Partial<Game['art']> = {};
    if (g.cover) art.cover = img(g.cover.image_id, 't_cover_big_2x');
    if (g.artworks?.[0]) art.hero = img(g.artworks[0].image_id, 't_1080p');
    return { ...meta, art };
  }

  /**
   * N° 64 : durées pour finir (endpoint officiel `game_time_to_beats`, en secondes → minutes).
   * null si le jeu ou ses durées sont introuvables.
   */
  async timeToBeat(title: string): Promise<TimeToBeat | null> {
    const clean = cleanTitle(title);
    const safe = clean.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    const found = await this.query<{ id?: number; name?: string }>(`search "${safe}"; fields id,name; limit 5;`);
    const want = norm(clean);
    const g = found.find((r) => r.name && norm(r.name) === want) ?? found[0];
    if (!g?.id) return null;
    const rows = await this.query<{ hastily?: number; normally?: number; completely?: number }>(
      `fields hastily,normally,completely; where game_id = ${Math.trunc(g.id)};`,
      TTB_URL,
    );
    const r = rows[0];
    if (!r) return null;
    const min = (s?: number) => (typeof s === 'number' && s > 0 ? Math.round(s / 60) : undefined);
    const out: TimeToBeat = { source: 'igdb' };
    const main = min(r.hastily), extra = min(r.normally), full = min(r.completely);
    if (main) out.main = main;
    if (extra) out.extra = extra;
    if (full) out.completionist = full;
    return main || extra || full ? out : null;
  }
}

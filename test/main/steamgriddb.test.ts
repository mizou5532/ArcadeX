import { describe, expect, it, vi } from 'vitest';
import { HttpError } from '../../src/main/http';
import { searchSteamGridDb } from '../../src/main/steamgriddb';

const img = (n: number, extra: Record<string, unknown> = {}) => ({ url: `https://cdn2.steamgriddb.com/grid/${n}.png`, thumb: `https://cdn2.steamgriddb.com/thumb/${n}.png`, width: 600, height: 900, ...extra });

describe('searchSteamGridDb', () => {
  it('looks a Steam game up by AppID with the key as a bearer token', async () => {
    const fetch = vi.fn(async () => ({ success: true, data: [img(1), img(2, { nsfw: true }), { url: 'http://insecure' }] }));
    const r = await searchSteamGridDb('KEY', { platform: 'steam', platformId: '367520', title: 'Hollow Knight' }, 'cover', fetch as never);
    expect(r).toEqual([{ url: img(1).url, thumb: img(1).thumb, width: 600, height: 900 }]);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/^https:\/\/www\.steamgriddb\.com\/api\/v2\/grids\/steam\/367520\?/);
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer KEY');
  });

  it('searches an Epic game by title, then lists its heroes', async () => {
    const fetch = vi.fn(async (url: string) => {
      if (url.includes('/search/autocomplete/')) return { success: true, data: [{ id: 42, name: 'Fortnite' }] };
      return { success: true, data: [img(7)] };
    });
    const r = await searchSteamGridDb('KEY', { platform: 'epic', platformId: 'Fortnite', title: 'Fortnite Battle' }, 'hero', fetch as never);
    expect(r).toHaveLength(1);
    expect(fetch.mock.calls[0][0]).toContain('/search/autocomplete/Fortnite%20Battle');
    expect(fetch.mock.calls[1][0]).toMatch(/\/heroes\/game\/42\?/);
  });

  it('falls back to the title when the AppID is unknown, and propagates a refused key', async () => {
    const fetch = vi.fn(async (url: string) => {
      if (url.includes('/steam/')) throw new HttpError(404, 'nf');
      if (url.includes('/search/')) return { success: true, data: [] };
      return { success: true, data: [] };
    });
    expect(await searchSteamGridDb('KEY', { platform: 'steam', platformId: '1', title: 'X' }, 'logo', fetch as never)).toEqual([]);
    const refused = vi.fn(async () => { throw new HttpError(401, 'no'); });
    await expect(searchSteamGridDb('BAD', { platform: 'steam', platformId: '1', title: 'X' }, 'logo', refused as never)).rejects.toMatchObject({ status: 401 });
  });
});

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanTitle, IgdbClient } from '../../src/main/igdb/client';
import { RateLimiter } from '../../src/main/http';

const games = readFileSync(path.join(__dirname, '../fixtures/igdb/games.json'), 'utf8');
afterEach(() => vi.unstubAllGlobals());
const creds = { clientId: 'CID', clientSecret: 'SECRET' };
const mk = () => new IgdbClient(creds, new RateLimiter(0));
const tok = (n = 'T1', expires = 3600) => new Response(JSON.stringify({ access_token: n, expires_in: expires }), { status: 200 });

describe('cleanTitle', () => {
  it('strips marks and edition suffixes', () => {
    expect(cleanTitle('DARK SOULS™ III - Deluxe Edition')).toBe('DARK SOULS III');
    expect(cleanTitle('Witcher 3: Game of the Year Edition')).toBe('Witcher 3');
    expect(cleanTitle('Doom Definitive Edition')).toBe('Doom');
    expect(cleanTitle('Foo®©')).toBe('Foo');
    expect(cleanTitle('Foo - Édition Collector')).toBe('Foo');
    expect(cleanTitle('Foo - Deluxe Édition')).toBe('Foo');
  });
});

describe('IgdbClient', () => {
  it('maps a result to GameMeta + art', async () => {
    const f = vi.fn(async (url: string, _init?: RequestInit) => (url.includes('twitch') ? tok() : new Response(games, { status: 200 })));
    vi.stubGlobal('fetch', f);
    const r = await mk().findGame('Hades');
    expect(r).toMatchObject({
      criticScore: 75, criticSource: 'igdb', genres: ['Role-playing (RPG)', 'Indie'], tags: ['Fantasy', 'Single player'],
      description: 'Defy the god of the dead.', developer: 'Supergiant Games', releaseYear: 2020,
      screenshots: ['https://images.igdb.com/igdb/image/upload/t_1080p/sc1.jpg', 'https://images.igdb.com/igdb/image/upload/t_1080p/sc2.jpg'],
      art: { cover: 'https://images.igdb.com/igdb/image/upload/t_cover_big_2x/co1.jpg', hero: 'https://images.igdb.com/igdb/image/upload/t_1080p/ar1.jpg' },
    });
    expect(typeof r!.fetchedAt).toBe('string');
    const call = f.mock.calls.find((c) => String(c[0]).includes('api.igdb.com'))!;
    expect(String(call[0])).toBe('https://api.igdb.com/v4/games');
    const init = call[1] as RequestInit;
    expect(String(init.body)).toContain('search "Hades";');
    expect(String(init.body)).toContain('limit 5');
    expect((init.headers as Record<string, string>)['Client-ID']).toBe('CID');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer T1');
  });

  it('prefers the normalised title match over the first result and escapes quotes', async () => {
    const f = vi.fn(async (url: string, _init?: RequestInit) => (url.includes('twitch') ? tok() : new Response(games, { status: 200 })));
    vi.stubGlobal('fetch', f);
    const r = await mk().findGame('hades');
    expect(r!.criticScore).toBe(75);
    await mk().findGame('Say "hi"');
    const bodies = f.mock.calls.filter((c) => String(c[0]).includes('igdb.com')).map((c) => String((c[1] as RequestInit).body));
    expect(bodies[1]).toContain('search "Say \\"hi\\"";');
  });

  it('returns null on empty results', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (url.includes('twitch') ? tok() : new Response('[]', { status: 200 }))));
    expect(await mk().findGame('Nope')).toBeNull();
  });

  it('caches the token and refreshes once on 401', async () => {
    let igdbCalls = 0;
    let tokens = 0;
    const f = vi.fn(async (url: string) => {
      if (url.includes('twitch')) return tok(`T${++tokens}`);
      return ++igdbCalls === 1 ? new Response('x', { status: 401 }) : new Response(games, { status: 200 });
    });
    vi.stubGlobal('fetch', f);
    const c = mk();
    expect(await c.findGame('Hades')).not.toBeNull();
    expect(tokens).toBe(2);
    await c.findGame('Hades');
    expect(tokens).toBe(2);
  });

  it('re-fetches the token after expiry', async () => {
    vi.useFakeTimers();
    try {
      let tokens = 0;
      vi.stubGlobal('fetch', vi.fn(async (url: string) => (url.includes('twitch') ? tok(`T${++tokens}`, 3600) : new Response(games, { status: 200 }))));
      const c = mk();
      await c.findGame('Hades');
      vi.advanceTimersByTime(3500 * 1000);
      await c.findGame('Hades');
      expect(tokens).toBe(1);
      vi.advanceTimersByTime(100 * 1000);
      await c.findGame('Hades');
      expect(tokens).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not retry when the token endpoint itself returns 401', async () => {
    const f = vi.fn(async () => new Response('x', { status: 401 }));
    vi.stubGlobal('fetch', f);
    await expect(mk().findGame('Hades')).rejects.toMatchObject({ status: 401 });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('does not leak secrets in errors', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('x', { status: 403 })));
    const e = await mk().findGame('Hades').catch((x) => x);
    expect(String(e.message)).not.toContain('SECRET');
    expect(e.status).toBe(403);
  });
});

describe('IgdbClient.timeToBeat (n° 64)', () => {
  it('trouve le jeu puis ses durées (secondes → minutes)', async () => {
    const bodies: string[] = [];
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes('twitch')) return tok();
      bodies.push(`${url} ${String(init?.body)}`);
      if (url.endsWith('/games')) return new Response(JSON.stringify([{ id: 7, name: 'Hades II' }, { id: 3, name: 'Hades' }]), { status: 200 });
      return new Response(JSON.stringify([{ hastily: 82800, normally: 129600, completely: 345600 }]), { status: 200 });
    });
    vi.stubGlobal('fetch', f);
    expect(await mk().timeToBeat('Hades')).toEqual({ source: 'igdb', main: 1380, extra: 2160, completionist: 5760 });
    expect(bodies[1]).toContain('game_time_to_beats');
    expect(bodies[1]).toContain('where game_id = 3;');
  });

  it('renvoie null sans jeu ou sans durées', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => (url.includes('twitch') ? tok() : new Response('[]', { status: 200 }))));
    expect(await mk().timeToBeat('Inconnu')).toBeNull();
  });
});

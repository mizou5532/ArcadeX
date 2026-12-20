import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RateLimiter } from '../../../src/main/http';
import { diskRequirementBytes, getAchievements, getAppDetails, getNews, getOwnedGames, getSteamReviews, resolveSteamId, steamArt, translateReviewDesc } from '../../../src/main/steam/api';

const fx = (n: string) => readFileSync(path.join(__dirname, '../../fixtures/steam/api', n), 'utf8');
function stub(routes: Record<string, string | number>) {
  const fn = vi.fn(async (url: string) => {
    for (const [k, v] of Object.entries(routes)) {
      if (url.includes(k)) return typeof v === 'number' ? new Response('x', { status: v }) : new Response(fx(v), { status: 200 });
    }
    return new Response('nf', { status: 404 });
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}
afterEach(() => vi.unstubAllGlobals());

describe('resolveSteamId', () => {
  it('resolves vanity from a profile URL', async () => {
    const f = stub({ ResolveVanityURL: 'ResolveVanityURL.json', GetPlayerSummaries: 'GetPlayerSummaries.json' });
    const r = await resolveSteamId('K', 'https://steamcommunity.com/id/benj/');
    expect(f.mock.calls.some((c) => String(c[0]).includes('vanityurl=benj'))).toBe(true);
    expect(r).toEqual({ steamId: '76561198000000001', personaName: 'Benj' });
  });
  it('accepts a SteamID64 and /profiles/ URLs without vanity lookup', async () => {
    const f = stub({ GetPlayerSummaries: 'GetPlayerSummaries.json' });
    expect((await resolveSteamId('K', '76561198000000001')).steamId).toBe('76561198000000001');
    expect((await resolveSteamId('K', 'https://steamcommunity.com/profiles/76561198000000001/')).steamId).toBe('76561198000000001');
    expect(f.mock.calls.some((c) => String(c[0]).includes('ResolveVanityURL'))).toBe(false);
  });
  it('throws when vanity not found', async () => {
    stub({ ResolveVanityURL: 'ResolveVanityURL.json' });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"response":{"success":42}}')));
    await expect(resolveSteamId('K', 'nobody')).rejects.toThrow();
  });
  it('returns avatarUrl from GetPlayerSummaries avatarfull (n° 26)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      response: { players: [{ personaname: 'Benj', avatarfull: 'https://avatars.steamstatic.com/abc_full.jpg' }] },
    }), { status: 200 })));
    expect(await resolveSteamId('K', '76561198000000001')).toEqual({
      steamId: '76561198000000001',
      personaName: 'Benj',
      avatarUrl: 'https://avatars.steamstatic.com/abc_full.jpg',
    });
  });
});

describe('getOwnedGames', () => {
  it('maps owned games', async () => {
    stub({ GetOwnedGames: 'GetOwnedGames.json' });
    const g = await getOwnedGames('K', '1');
    expect(g).toEqual([
      { appId: '220', name: 'Half-Life 2', playtimeMinutes: 125, lastPlayed: new Date(1700000000 * 1000).toISOString() },
      { appId: '440', name: 'Team Fortress 2', playtimeMinutes: 0, lastPlayed: null },
      { appId: '730', name: 'Counter-Strike 2', playtimeMinutes: 5000, lastPlayed: new Date(1710000000 * 1000).toISOString() },
    ]);
  });
  it("returns 'private' for an empty response", async () => {
    stub({ GetOwnedGames: 'GetOwnedGames.private.json' });
    expect(await getOwnedGames('K', '1')).toBe('private');
  });
});

describe('getAchievements', () => {
  it('merges player and schema', async () => {
    stub({ GetPlayerAchievements: 'GetPlayerAchievements.json', GetSchemaForGame: 'GetSchemaForGame.json' });
    const a = await getAchievements('K', '1', '220');
    expect(a).toEqual([
      { id: 'ACH_ONE', name: 'Premier pas', description: 'Termine le tutoriel', icon: 'https://cdn/one.jpg', unlocked: true, unlockedAt: new Date(1700000000 * 1000).toISOString() },
      { id: 'ACH_TWO', name: 'Maître', icon: 'https://cdn/two_g.jpg', unlocked: false },
    ]);
  });
  it('returns null for a game without achievements', async () => {
    stub({ GetPlayerAchievements: 400, GetSchemaForGame: 'GetSchemaForGame.json' });
    expect(await getAchievements('K', '1', '220')).toBeNull();
  });
  it('merges global rarity percentages and hidden flag from schema (n° 22)', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('GetPlayerAchievements')) {
        return new Response(JSON.stringify({
          playerstats: { success: true, achievements: [
            { apiname: 'ACH_ONE', achieved: 1, unlocktime: 1700000000 },
            { apiname: 'ACH_SECRET', achieved: 0, unlocktime: 0 },
          ] },
        }), { status: 200 });
      }
      if (url.includes('GetSchemaForGame')) {
        return new Response(JSON.stringify({
          game: { availableGameStats: { achievements: [
            { name: 'ACH_ONE', displayName: 'Premier pas', description: 'Tuto', hidden: 0 },
            { name: 'ACH_SECRET', displayName: 'Fin secrète', description: 'Chut', hidden: 1 },
          ] } },
        }), { status: 200 });
      }
      if (url.includes('GetGlobalAchievementPercentagesForApp')) {
        return new Response(JSON.stringify({
          achievementpercentages: { achievements: [
            { name: 'ACH_ONE', percent: 74.36 },
            { name: 'ACH_SECRET', percent: 2.14 },
          ] },
        }), { status: 200 });
      }
      return new Response('', { status: 404 });
    }));
    const a = await getAchievements('K', '1', '220');
    expect(a).toEqual([
      { id: 'ACH_ONE', name: 'Premier pas', description: 'Tuto', unlocked: true, unlockedAt: new Date(1700000000 * 1000).toISOString(), globalPercent: 74.4 },
      { id: 'ACH_SECRET', name: 'Fin secrète', description: 'Chut', unlocked: false, hidden: true, globalPercent: 2.1 },
    ]);
  });
});

describe('getNews', () => {
  it('cleans excerpt and classifies patches', async () => {
    stub({ GetNewsForApp: 'GetNewsForApp.json' });
    const n = await getNews('220');
    expect(n).toHaveLength(2);
    expect(n[0]).toMatchObject({ id: '1', kind: 'patch', date: new Date(1700000000 * 1000).toISOString() });
    expect(n[0].excerpt).toBe('Fixes Bug fixed & more done');
    expect(n[1].kind).toBe('news');
  });
});

describe('getAppDetails', () => {
  const fast = new RateLimiter(0);
  it('maps details', async () => {
    stub({ appdetails: 'appdetails.json' });
    const m = await getAppDetails('220', fast);
    expect(m).toMatchObject({
      criticScore: 87, criticSource: 'metacritic', genres: ['Action'], developer: 'Valve', publisher: 'Valve',
      screenshots: ['https://s/0.jpg'], releaseYear: 2004, description: 'Un jeu "culte" & fun.',
    });
    expect(m!.tags).toContain('Coopération');
    expect(typeof m!.fetchedAt).toBe('string');
  });
  it('keeps the supported systems (Mac compatibility)', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) =>
      url.includes('appdetails')
        ? new Response(JSON.stringify({ '220': { success: true, data: { platforms: { windows: true, mac: true, linux: false } } } }))
        : new Response('{}', { status: 404 }),
    ));
    expect((await getAppDetails('220', fast))!.platforms).toEqual({ windows: true, mac: true, linux: false });
  });
  it('handles missing metacritic', async () => {
    stub({ appdetails: 'appdetails.nometacritic.json' });
    const m = await getAppDetails('220', fast);
    expect(m!.criticScore).toBeUndefined();
    expect(m!.criticSource).toBeUndefined();
    expect(m!.releaseYear).toBeUndefined();
  });
  it('returns null when success is false', async () => {
    stub({ appdetails: 'appdetails.fail.json' });
    expect(await getAppDetails('220', fast)).toBeNull();
  });
  it('extracts trailerUrl from movies and upgrades http to https (n° 24)', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('appdetails')) {
        return new Response(JSON.stringify({
          '220': {
            success: true,
            data: {
              genres: [{ description: 'Action' }],
              movies: [{ mp4: { '480': 'http://video.akamai.steamstatic.com/store_trailers/220/movie480.mp4' } }],
            },
          },
        }), { status: 200 });
      }
      return new Response('', { status: 404 });
    }));
    const m = await getAppDetails('220', fast);
    expect(m?.trailerUrl).toBe('https://video.akamai.steamstatic.com/store_trailers/220/movie480.mp4');
  });
});

describe('steamArt', () => {
  it('builds CDN urls', () => {
    expect(steamArt('220')).toEqual({
      hero: 'https://cdn.cloudflare.steamstatic.com/steam/apps/220/library_hero.jpg',
      logo: 'https://cdn.cloudflare.steamstatic.com/steam/apps/220/logo.png',
      cover: 'https://cdn.cloudflare.steamstatic.com/steam/apps/220/library_600x900_2x.jpg',
      header: 'https://cdn.cloudflare.steamstatic.com/steam/apps/220/header.jpg',
    });
  });
});

describe('getSteamReviews (n° 23)', () => {
  it('translates Steam review labels to French and parses appreviews summary', async () => {
    expect(translateReviewDesc('Overwhelmingly Positive')).toBe('Extrêmement positives');
    expect(translateReviewDesc('Very Positive')).toBe('Très positives');
    expect(translateReviewDesc('Mixed')).toBe('Variables');

    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      success: 1,
      query_summary: { review_score_desc: 'Very Positive', total_positive: 9600, total_reviews: 10000 },
    }), { status: 200 })));

    expect(await getSteamReviews('220')).toEqual({ score: 96, label: 'Très positives', total: 10000 });
  });

  it('returns null when there are no reviews or on network error', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      success: 1,
      query_summary: { review_score_desc: 'No user reviews', total_positive: 0, total_reviews: 0 },
    }), { status: 200 })));
    expect(await getSteamReviews('220')).toBeNull();
  });
});

describe('getStoreAssets (ticket #6)', () => {
  it('builds hashed image addresses from the store asset list, in batches of 100', async () => {
    const { getStoreAssets } = await import('../../../src/main/steam/api');
    const urls: string[] = [];
    const fetch = vi.fn(async (url: string) => {
      urls.push(url);
      return {
        response: {
          store_items: [
            { appid: 1030300, success: 1, assets: { asset_url_format: 'steam/apps/1030300/${FILENAME}?t=17', library_capsule_2x: 'aa11/library_capsule_2x.jpg', library_hero: 'bb22/library_hero.jpg', header: 'cc33/header.jpg' } },
            { appid: 5, success: 0 },
            { appid: 6, success: 1, assets: { asset_url_format: 'steam/apps/6/${FILENAME}', library_capsule: '../../evil"x.jpg' } },
          ],
        },
      } as never;
    });
    const ids = ['1030300', 'epic', ...Array.from({ length: 150 }, (_, i) => String(i + 1))];
    const map = await getStoreAssets(ids, fetch as never);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(decodeURIComponent(urls[0])).toContain('"appid":1030300');
    expect(map.get('1030300')).toEqual({
      cover: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1030300/aa11/library_capsule_2x.jpg?t=17',
      hero: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1030300/bb22/library_hero.jpg?t=17',
      header: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1030300/cc33/header.jpg?t=17',
    });
    expect(map.has('5')).toBe(false);
    expect(map.has('6')).toBe(false);
  });
});

describe('prix et DLC (n° 66)', () => {
  it('lit les prix par lots et les DLC avec nom, image et prix', async () => {
    const { getPrices, getDlcs } = await import('../../../src/main/steam/api');
    const urls: string[] = [];
    const fetch = vi.fn(async (url: string) => {
      urls.push(url);
      if (url.includes('dlcforapp')) {
        return { status: 1, dlc: [{ id: 598190, name: 'OST &amp; Art', header_image: 'https://shared.akamai.steamstatic.com/x.jpg', price_overview: { currency: 'EUR', initial: 999, final: 499, discount_percent: 50 } }] } as never;
      }
      return { '1': { success: true, data: { price_overview: { currency: 'EUR', initial: 1999, final: 1999, discount_percent: 0 } } }, '2': { success: true, data: [] }, '3': { success: false } } as never;
    });
    const prices = await getPrices(['1', '2', '3', 'x'], fetch as never, new RateLimiter(0));
    expect(prices.get('1')).toEqual({ currency: 'EUR', initial: 1999, final: 1999, discount: 0 });
    expect(prices.get('2')).toBeNull();
    expect(prices.has('3')).toBe(false);
    expect(decodeURIComponent(urls[0])).toContain('appids=1,2,3');
    expect(await getDlcs('367520', fetch as never)).toEqual([
      { id: '598190', name: 'OST & Art', image: 'https://shared.akamai.steamstatic.com/x.jpg', price: { currency: 'EUR', initial: 999, final: 499, discount: 50 } },
    ]);
  });

  it('un jeu offert (−100 %) a un prix final à 0 même si Steam garde le prix normal dans `final`', async () => {
    const { getPrices } = await import('../../../src/main/steam/api');
    const fetch = vi.fn(async () => ({ '5711280': { success: true, data: { price_overview: { currency: 'CAD', initial: 229, final: 229, discount_percent: 100 } } } }) as never);
    const prices = await getPrices(['5711280'], fetch as never, new RateLimiter(0));
    expect(prices.get('5711280')).toEqual({ currency: 'CAD', initial: 229, final: 0, discount: 100 });
  });

  it('une entité numérique hors plage Unicode ne fait pas échouer le décodage (audit m3)', async () => {
    const { getDlcs } = await import('../../../src/main/steam/api');
    const fetch = vi.fn(async () => ({
      status: 1,
      dlc: [
        { id: 1, name: 'Pack &#1114112; X' },
        { id: 2, name: 'Pack &#x110000; Y' },
        { id: 3, name: 'Pack &#233;dition' },
      ],
    }));
    const dlcs = await getDlcs('367520', fetch as never);
    expect(dlcs.map((d) => d.name)).toEqual(['Pack &#1114112; X', 'Pack &#x110000; Y', 'Pack édition']);
  });
});

describe('diskRequirementBytes', () => {
  it("lit l'espace disque des configurations requises (français et anglais)", () => {
    expect(diskRequirementBytes({ minimum: '<ul><li><strong>Disque dur :</strong> 32 Go d’espace disque disponible<br></li></ul>' })).toBe(32 * 1024 ** 3);
    expect(diskRequirementBytes({ minimum: "<li><strong>Espace disque :</strong> 2\u00a0GB d'espace disque disponible</li>" })).toBe(2 * 1024 ** 3);
    expect(diskRequirementBytes({ minimum: '<strong>Storage:</strong> 85 GB available space', recommended: '<strong>Storage:</strong> 90 GB available space' })).toBe(90 * 1024 ** 3);
    expect(diskRequirementBytes({ minimum: '<strong>Stockage :</strong> 500 Mo' })).toBe(500 * 1024 ** 2);
    expect(diskRequirementBytes({ minimum: '<strong>Disque dur :</strong> 1,5 Go' })).toBe(1.5 * 1024 ** 3);
    expect(diskRequirementBytes({ minimum: '<strong>Mémoire vive :</strong> 8 Go de RAM' })).toBeUndefined();
    expect(diskRequirementBytes([])).toBeUndefined();
    expect(diskRequirementBytes(undefined)).toBeUndefined();
  });
});

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readEpicInstalled } from '../../../src/main/epic/manifests';
import { ensureFresh, exchangeAuthCode, extractAuthCode, type EpicSession } from '../../../src/main/epic/auth';
import { epicArt, getCatalogItems, getLatestVersions, getPlaytime, listLibraryItems } from '../../../src/main/epic/api';
import { loadEpicGames } from '../../../src/main/epic/provider';

const FX = path.join(__dirname, '../../fixtures/epic');
const api = (n: string) => readFileSync(path.join(FX, 'api', n), 'utf8');
const json = (b: string, status = 200) => new Response(b, { status });
const session: EpicSession = {
  accessToken: 'ACC0', refreshToken: 'REF0', expiresAt: '2030-01-01T00:00:00.000Z',
  refreshExpiresAt: '2030-02-01T00:00:00.000Z', accountId: 'acct1', displayName: 'Joueur',
};
const NOW = new Date('2029-12-31T00:00:00.000Z');

afterEach(() => { vi.unstubAllGlobals(); delete process.env.STEAMMM_EPIC_MANIFESTS; });

describe('readEpicInstalled', () => {
  it('reads complete manifests and ignores bad/incomplete ones', async () => {
    const r = await readEpicInstalled(path.join(FX, 'manifests'));
    expect(r.map((g) => g.appName)).toEqual(['AlphaApp', 'LocalApp']);
    expect(r[0]).toEqual({ appName: 'AlphaApp', displayName: 'Alpha Quest', namespace: 'nsA', catalogItemId: 'catA', installPath: 'C:\\Games\\Alpha', version: '1.0.0', sizeOnDisk: 1000, installedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT/) });
  });
  it('returns [] for a missing dir', async () => {
    expect(await readEpicInstalled(path.join(FX, 'nope'))).toEqual([]);
  });
  it('excludes Unreal Engine (ue) and DLC manifests', async () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'steammm-epic-'));
    try {
      writeFileSync(path.join(tmp, '1.item'), JSON.stringify({ AppName: 'RealGame', DisplayName: 'Real Game', CatalogNamespace: 'ns1', CatalogItemId: 'c1', MainGameAppName: 'RealGame', InstallLocation: 'C:\\G', AppVersionString: '1.0', InstallSize: 100 }));
      writeFileSync(path.join(tmp, '2.item'), JSON.stringify({ AppName: 'UE_5.4', DisplayName: 'Unreal Engine', CatalogNamespace: 'ue', CatalogItemId: 'u1', InstallLocation: 'C:\\UE', AppVersionString: '5.4', InstallSize: 200 }));
      writeFileSync(path.join(tmp, '3.item'), JSON.stringify({ AppName: 'RealGameDLC', DisplayName: 'DLC Pack', CatalogNamespace: 'ns1', CatalogItemId: 'c2', MainGameAppName: 'RealGame', InstallLocation: 'C:\\G\\DLC', AppVersionString: '1.0', InstallSize: 50 }));
      const r = await readEpicInstalled(tmp);
      expect(r.map((g) => g.appName)).toEqual(['RealGame']);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('extractAuthCode', () => {
  it('handles raw, quoted and JSON input', () => {
    expect(extractAuthCode('{"redirectUrl":"https://x","authorizationCode":"abc"}')).toBe('abc');
    expect(extractAuthCode('  abc123 ')).toBe('abc123');
    expect(extractAuthCode('"abc123"')).toBe('abc123');
    expect(extractAuthCode('')).toBeNull();
    expect(extractAuthCode('{"authorizationCode":null}')).toBeNull();
    expect(extractAuthCode('not a code!')).toBeNull();
  });
});

describe('auth', () => {
  it('exchanges a code with basic auth and form body', async () => {
    const f = vi.fn(async () => json(api('token.json')));
    vi.stubGlobal('fetch', f);
    const s = await exchangeAuthCode('CODE');
    expect(s).toEqual({ accessToken: 'ACC1', refreshToken: 'REF1', expiresAt: '2030-01-01T02:00:00.000Z', refreshExpiresAt: '2030-01-02T00:00:00.000Z', accountId: 'acct1', displayName: 'Joueur' });
    const [, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    const h = init.headers as Record<string, string>;
    expect(h['Content-Type']).toBe('application/x-www-form-urlencoded');
    expect(h.Authorization).toBe('basic ' + Buffer.from('34a02cf8f4414e29b15921876da36f9a:daafbccc737745039dffe53d94fc76cf').toString('base64'));
    expect(init.body).toBe('grant_type=authorization_code&code=CODE&token_type=eg1');
  });
  it('does not call the network when the token is fresh', async () => {
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    expect(await ensureFresh(session, NOW)).toBe(session);
    expect(f).not.toHaveBeenCalled();
  });
  it('refreshes when expiring within 5 minutes', async () => {
    const f = vi.fn(async () => json(api('token.json')));
    vi.stubGlobal('fetch', f);
    const s = await ensureFresh(session, new Date('2029-12-31T23:57:00.000Z'));
    expect(s.accessToken).toBe('ACC1');
    expect((f.mock.calls[0] as unknown as [string, RequestInit])[1].body).toBe('grant_type=refresh_token&refresh_token=REF0&token_type=eg1');
  });
  it('throws HttpError when refresh is refused', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json('{}', 400)));
    await expect(ensureFresh(session, new Date('2031-01-01'))).rejects.toMatchObject({ name: 'HttpError', status: 400 });
  });
});

describe('api', () => {
  it('follows pagination and drops private/nameless items', async () => {
    const f = vi.fn(async (url: string) => json(url.includes('cursor=CUR2') ? api('library-2.json') : api('library-1.json')));
    vi.stubGlobal('fetch', f);
    const items = await listLibraryItems(session);
    expect(f).toHaveBeenCalledTimes(2);
    expect(items.map((i) => i.appName)).toEqual(['AlphaApp', 'UEApp', 'AlphaDLC', 'BetaApp']);
  });
  it('stops paginating when the API keeps returning the same cursor', async () => {
    const page = JSON.stringify({
      records: [{ namespace: 'nsA', catalogItemId: 'catA', appName: 'AlphaApp', sandboxType: 'PUBLIC' }],
      responseMetadata: { nextCursor: 'SAME' },
    });
    const f = vi.fn(async () => json(page));
    vi.stubGlobal('fetch', f);
    const items = await listLibraryItems(session);
    expect(f.mock.calls.length).toBeLessThanOrEqual(3);
    expect(items.map((i) => i.appName)).toEqual(['AlphaApp', 'AlphaApp']);
  });
  it('converts playtime seconds to minutes and swallows failures', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(api('playtime.json'))));
    expect(await getPlaytime(session)).toEqual({ AlphaApp: 121, BetaApp: 0 });
    vi.stubGlobal('fetch', vi.fn(async () => json('{}', 500)));
    expect(await getPlaytime(session)).toEqual({});
  });
  it('maps latest versions', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => json(api('assets.json'))));
    expect(await getLatestVersions(session)).toEqual({ AlphaApp: '1.1.0', LocalApp: '2.0.0' });
  });
  it('maps key images to art', () => {
    const c = JSON.parse(api('catalog-nsA.json')).catA;
    expect(epicArt(c)).toEqual({ cover: 'https://img/alpha-tall.jpg', hero: 'https://img/alpha-wide.jpg', header: 'https://img/alpha-wide.jpg', logo: 'https://img/alpha-logo.png' });
  });
  it('falls back to the store and thumbnail images when the launcher ones are missing', () => {
    expect(epicArt({ title: 'X', keyImages: [
      { type: 'Thumbnail', url: 'https://cdn1.epicgames.com/thumb.jpg' },
      { type: 'OfferImageTall', url: 'https://cdn1.epicgames.com/tall.jpg' },
      { type: 'OfferImageWide', url: 'https://cdn1.epicgames.com/wide.jpg' },
      { type: 'DieselGameBoxLogo', url: 'http://insecure/logo.png' },
    ] })).toEqual({ cover: 'https://cdn1.epicgames.com/tall.jpg', hero: 'https://cdn1.epicgames.com/wide.jpg', header: 'https://cdn1.epicgames.com/wide.jpg' });
    expect(epicArt({ title: 'Y', keyImages: [{ type: 'Thumbnail', url: 'https://cdn1.epicgames.com/t.jpg' }] })).toEqual({ cover: 'https://cdn1.epicgames.com/t.jpg' });
  });
  it('batches catalog item requests in chunks of 50 ids', async () => {
    const f = vi.fn(async (url: string) => {
      const ids = new URL(url).searchParams.getAll('id');
      const body: Record<string, { title: string }> = {};
      for (const id of ids) body[id] = { title: `Game ${id}` };
      return json(JSON.stringify(body));
    });
    vi.stubGlobal('fetch', f);
    const ids = Array.from({ length: 65 }, (_, i) => `id${i}`);
    const res = await getCatalogItems(session, 'nsA', ids);
    expect(f).toHaveBeenCalledTimes(2);
    expect(Object.keys(res)).toHaveLength(65);
    expect(res.id0.title).toBe('Game id0');
    expect(res.id64.title).toBe('Game id64');
  });
});

describe('loadEpicGames', () => {
  beforeEach(() => { process.env.STEAMMM_EPIC_MANIFESTS = path.join(FX, 'manifests'); });
  const route = (over: Record<string, () => Response> = {}) => vi.fn(async (url: string) => {
    for (const [k, v] of Object.entries(over)) if (url.includes(k)) return v();
    if (url.includes('/oauth/token')) return json(api('token.json'));
    if (url.includes('/library/api/public/items')) return json(url.includes('cursor=') ? api('library-2.json') : api('library-1.json'));
    if (url.includes('/namespace/nsA/')) return json(api('catalog-nsA.json'));
    if (url.includes('/namespace/nsB/')) return json(api('catalog-nsB.json'));
    if (url.includes('/playtime/')) return json(api('playtime.json'));
    if (url.includes('/assets/Windows')) return json(api('assets.json'));
    return json('{}', 404);
  });
  const fresh: EpicSession = { ...session, expiresAt: '2999-01-01T00:00:00.000Z' };

  it('merges owned + installed, excludes ue and DLC, flags updates', async () => {
    const f = route();
    vi.stubGlobal('fetch', f);
    const { games, errors, session: s } = await loadEpicGames(fresh);
    expect(errors).toEqual([]);
    expect(s).toBe(fresh);
    expect(games.map((g) => g.id).sort()).toEqual(['epic:AlphaApp', 'epic:BetaApp', 'epic:LocalApp']);
    expect(games.find((g) => g.id === 'epic:AlphaApp')).toMatchObject({
      platform: 'epic', platformId: 'AlphaApp', title: 'Alpha Quest', installed: true, installPath: 'C:\\Games\\Alpha', sizeOnDisk: 1000,
      playtimeMinutes: 121, update: { status: 'available' }, lastPlayed: null, achievements: null, meta: null, collections: [], favorite: false,
      epic: { namespace: 'nsA', catalogItemId: 'catA', appName: 'AlphaApp' },
    });
    expect(games.find((g) => g.id === 'epic:BetaApp')).toMatchObject({ installed: false, update: null, playtimeMinutes: 0 });
    expect(games.find((g) => g.id === 'epic:LocalApp')).toMatchObject({ title: 'Local Only', installed: true, update: { status: 'up-to-date' }, playtimeMinutes: null });
    const catalogCalls = f.mock.calls.filter(([u]) => String(u).includes('/bulk/items'));
    expect(catalogCalls).toHaveLength(2);
    expect(catalogCalls.some(([u]) => String(u).includes('/namespace/ue/'))).toBe(false);
  });

  it('reads Mac support from the catalog releases', async () => {
    const withReleases = JSON.parse(api('catalog-nsA.json')) as Record<string, Record<string, unknown>>;
    withReleases.catA.releaseInfo = [{ platform: ['Windows'] }, { platform: ['Mac'] }];
    vi.stubGlobal('fetch', route({ '/namespace/nsA/': () => json(JSON.stringify(withReleases)) }));
    const { games } = await loadEpicGames(fresh);
    expect(games.find((g) => g.id === 'epic:AlphaApp')?.macSupport).toBe(true);
    const winOnly = JSON.parse(api('catalog-nsA.json')) as Record<string, Record<string, unknown>>;
    winOnly.catA.releaseInfo = [{ platform: ['Windows'] }];
    vi.stubGlobal('fetch', route({ '/namespace/nsA/': () => json(JSON.stringify(winOnly)) }));
    // AlphaApp est installé : sur un Mac, installé par le lanceur Epic de ce Mac = compatible.
    expect((await loadEpicGames(fresh)).games.find((g) => g.id === 'epic:AlphaApp')?.macSupport).toBe(process.platform === 'darwin');
    // LocalApp (installé, sans fiche catalogue) : inconnu sous Windows, compatible s'il est installé sur ce Mac.
    expect((await loadEpicGames(fresh)).games.find((g) => g.id === 'epic:LocalApp')?.macSupport).toBe(process.platform === 'darwin' ? true : undefined);
  });

  it('gives null playtime when the playtime call fails', async () => {
    vi.stubGlobal('fetch', route({ '/playtime/': () => json('{}', 500) }));
    const { games } = await loadEpicGames(fresh);
    expect(games.every((g) => g.playtimeMinutes === null)).toBe(true);
  });

  it('refresh refused -> auth error, installed only, session null', async () => {
    vi.stubGlobal('fetch', route({ '/oauth/token': () => json('{}', 400) }));
    const { games, errors, session: s } = await loadEpicGames({ ...session, expiresAt: '2000-01-01T00:00:00.000Z' });
    expect(s).toBeNull();
    expect(errors).toEqual([{ source: 'epic', code: 'auth', message: 'Reconnecte-toi à Epic pour voir toute ta bibliothèque.' }]);
    expect(games.map((g) => g.id).sort()).toEqual(['epic:AlphaApp', 'epic:LocalApp']);
    expect(games.every((g) => g.update === null && g.playtimeMinutes === null)).toBe(true);
  });

  it('no session -> auth error and installed games', async () => {
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    const { games, errors, session: s } = await loadEpicGames(null);
    expect(f).not.toHaveBeenCalled();
    expect(s).toBeNull();
    expect(errors[0].code).toBe('auth');
    expect(games).toHaveLength(2);
  });

  it('network failure keeps the session and reports network', async () => {
    vi.stubGlobal('fetch', route({ '/library/api/public/items': () => json('{}', 503) }));
    const { errors, session: s, games } = await loadEpicGames(fresh);
    expect(s).toBe(fresh);
    expect(errors[0].code).toBe('network');
    expect(games).toHaveLength(2);
  });

  it('keeps the session on a 403 from the library or a catalog call', async () => {
    vi.stubGlobal('fetch', route({ '/library/api/public/items': () => json('{}', 403) }));
    let r = await loadEpicGames(fresh);
    expect(r.session).toBe(fresh);
    expect(r.errors[0].code).toBe('network');
    vi.stubGlobal('fetch', route({ '/namespace/nsB/': () => json('{}', 403) }));
    r = await loadEpicGames(fresh);
    expect(r.session).toBe(fresh);
  });

  it('a failing namespace keeps its items (title = appName) and reports one partial error', async () => {
    vi.stubGlobal('fetch', route({ '/namespace/nsB/': () => json('{}', 500) }));
    const { games, errors, session: s } = await loadEpicGames(fresh);
    expect(s).toBe(fresh);
    expect(errors).toEqual([{ source: 'epic', code: 'network', message: "Certains jeux Epic n'ont pas pu être chargés." }]);
    expect(games.find((g) => g.id === 'epic:BetaApp')).toMatchObject({ title: 'BetaApp', art: {}, installed: false });
    expect(games.find((g) => g.id === 'epic:AlphaApp')!.title).toBe('Alpha Quest');
    expect(games.some((g) => g.id === 'epic:AlphaDLC')).toBe(false);
  });

  it('keeps owned items missing from a successful catalog response, without error', async () => {
    vi.stubGlobal('fetch', route({ '/namespace/nsB/': () => json('{}') }));
    const { games, errors } = await loadEpicGames(fresh);
    expect(errors).toEqual([]);
    expect(games.find((g) => g.id === 'epic:BetaApp')).toMatchObject({ title: 'BetaApp', art: {} });
  });

  it('treats an empty playtime result as unknown (null), not 0', async () => {
    vi.stubGlobal('fetch', route({ '/playtime/': () => json('[]') }));
    const { games } = await loadEpicGames(fresh);
    expect(games.every((g) => g.playtimeMinutes === null)).toBe(true);
  });
});

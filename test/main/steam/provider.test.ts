import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../src/main/steam/local', () => ({
  readInstalledSteamApps: vi.fn(async () => [
    { appId: '220', name: 'Half-Life 2', installPath: '/g/hl2', sizeOnDisk: 1000, update: { status: 'available' } },
    { appId: '999', name: 'Local Only', installPath: '/g/lo', sizeOnDisk: 5, update: { status: 'up-to-date' } },
  ]),
}));
import { loadSteamGames } from '../../../src/main/steam/provider';

const fx = (n: string) => readFileSync(path.join(__dirname, '../../fixtures/steam/api', n), 'utf8');
afterEach(() => vi.unstubAllGlobals());
const SECRET_KEY = 'DEADBEEF1234567890ABCDEF12345678';
const cfg = { apiKey: SECRET_KEY, steamId: '1' };

describe('loadSteamGames', () => {
  it('merges owned and installed', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(fx('GetOwnedGames.json'))));
    const { games, errors } = await loadSteamGames(cfg, '/steam');
    expect(errors).toEqual([]);
    expect(games.map((g) => g.id).sort()).toEqual(['steam:220', 'steam:440', 'steam:730', 'steam:999']);
    const hl = games.find((g) => g.id === 'steam:220')!;
    expect(hl).toMatchObject({ platform: 'steam', platformId: '220', installed: true, installPath: '/g/hl2', sizeOnDisk: 1000, playtimeMinutes: 125, update: { status: 'available' }, meta: null, achievements: null, collections: [], favorite: false });
    const tf = games.find((g) => g.id === 'steam:440')!;
    expect(tf).toMatchObject({ installed: false, update: null, lastPlayed: null, playtimeMinutes: 0 });
    expect(games.find((g) => g.id === 'steam:999')).toMatchObject({ title: 'Local Only', playtimeMinutes: null, installed: true });
  });
  it('reports private profile and keeps installed games', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(fx('GetOwnedGames.private.json'))));
    const { games, errors } = await loadSteamGames(cfg, '/steam');
    expect(errors).toEqual([{ source: 'steam', code: 'private-profile', message: "Ton profil Steam est privé : passe « Détails du jeu » en public pour voir tes jeux." }]);
    expect(games).toHaveLength(2);
  });
  it('maps 401/403 to bad-key without leaking the API key', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 403 })));
    const { games, errors } = await loadSteamGames(cfg, '/steam');
    expect(errors[0].code).toBe('bad-key');
    expect(errors[0].message).not.toContain(SECRET_KEY);
    expect(games).toHaveLength(2);
  });
  it('maps network failures to network', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('down'); }));
    expect((await loadSteamGames(cfg, '/steam')).errors[0].code).toBe('network');
  });
  it('unconfigured: installed only with null playtime, no fetch', async () => {
    const f = vi.fn();
    vi.stubGlobal('fetch', f);
    const { games, errors } = await loadSteamGames(null, '/steam', { storeAssets: async () => new Map() });
    expect(f).not.toHaveBeenCalled();
    expect(errors).toEqual([]);
    expect(games.every((g) => g.playtimeMinutes === null && g.installed)).toBe(true);
  });
  it('no steam path: owned only', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(fx('GetOwnedGames.json'))));
    const { games } = await loadSteamGames(cfg, null);
    expect(games).toHaveLength(3);
    expect(games.every((g) => !g.installed)).toBe(true);
  });
  it('uses the official (hashed) image addresses when the store lists them (ticket #6)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(fx('GetOwnedGames.json'))));
    const cover = 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/220/abc/library_capsule_2x.jpg?t=1';
    const storeAssets = vi.fn(async () => new Map([['220', { cover }]]));
    const { games } = await loadSteamGames(cfg, '/steam', { storeAssets });
    expect(storeAssets).toHaveBeenCalledWith(expect.arrayContaining(['220', '999']));
    const hl = games.find((g) => g.id === 'steam:220')!;
    expect(hl.art.cover).toBe(cover);
    expect(hl.art.hero).toBe('https://cdn.cloudflare.steamstatic.com/steam/apps/220/library_hero.jpg');
    const lo = await loadSteamGames(cfg, '/steam', { storeAssets: async () => { throw new Error('down'); } });
    expect(lo.games.find((g) => g.id === 'steam:220')!.art.cover).toBe('https://cdn.cloudflare.steamstatic.com/steam/apps/220/library_600x900_2x.jpg');
  });
});

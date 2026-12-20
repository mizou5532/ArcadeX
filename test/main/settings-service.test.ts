import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEMO_GAMES } from '@shared/demo';
import type { EpicSession } from '../../src/main/epic/auth';
import { HttpError } from '../../src/main/http';
import type { IgdbClient } from '../../src/main/igdb/client';
import { LibraryService, type LibraryDeps } from '../../src/main/library-service';
import { SettingsService, type SettingsDeps } from '../../src/main/settings-service';
import { Storage } from '../../src/main/storage';

const crypto = { encrypt: (s: string) => Buffer.from(s, 'utf8'), decrypt: (b: Buffer) => b.toString('utf8') };
const STEAM = { apiKey: 'KEY', steamId: '76561198000000001', personaName: 'Benj' };
const session = (n: number): EpicSession => ({
  accessToken: `ACC${n}`, refreshToken: `REF${n}`, expiresAt: '2030-01-01T00:00:00.000Z',
  refreshExpiresAt: '2030-02-01T00:00:00.000Z', accountId: 'acct', displayName: 'Joueur',
});

let dir: string;
let libraries: LibraryService[] = [];

beforeEach(async () => { dir = await mkdtemp(path.join(os.tmpdir(), 'steammm-')); });
afterEach(async () => {
  for (const l of libraries) { l.stopWatching(); await l.idle(); }
  libraries = [];
  await rm(dir, { recursive: true, force: true });
});

function setup(over: Partial<Omit<SettingsDeps, 'storage' | 'library'>> = {}, libraryOver: Partial<LibraryDeps> = {}) {
  const storage = new Storage(dir, crypto);
  const steamPath = over.steamPath ?? (async () => null);
  const deps = {
    storage,
    loadSteam: vi.fn<LibraryDeps['loadSteam']>(async () => ({ games: [], errors: [] })),
    loadEpic: vi.fn<LibraryDeps['loadEpic']>(async () => ({ games: [], errors: [], session: null })),
    enrich: vi.fn<LibraryDeps['enrich']>(async (g) => g),
    igdbFactory: vi.fn<LibraryDeps['igdbFactory']>(() => ({ findGame: async () => null }) as unknown as IgdbClient),
    steamPath,
    isSteamRunning: async () => false,
    steamAchievements: async () => null, // never reach the real Steam API from tests
    now: () => new Date('2026-11-28T12:00:00.000Z'),
    ...libraryOver,
  } satisfies LibraryDeps;
  const library = new LibraryService(deps);
  libraries.push(library);
  const resolveSteamId = over.resolveSteamId ?? (async () => ({ steamId: STEAM.steamId, personaName: STEAM.personaName }));
  const settings = new SettingsService({ storage, library, resolveSteamId, ...over, steamPath });
  return { storage, deps, library, settings };
}

describe('SettingsService', () => {
  it('getSettings reflects secrets and the locally detected Steam account', async () => {
    const detectSteamId = vi.fn<NonNullable<SettingsDeps['detectSteamId']>>(async () => '76561198000000009');
    const { storage, settings } = setup({ detectSteamId, steamPath: async () => '/steam' });
    expect(await settings.getSettings()).toEqual({
      steam: { configured: false, detectedSteamId: '76561198000000009' }, epic: { loggedIn: false }, igdb: { configured: false }, steamgriddb: { configured: false }, itad: { configured: false }, demo: false,
    });
    expect(detectSteamId).toHaveBeenCalledWith('/steam');
    await storage.writeSecrets({ steam: STEAM, epic: session(1), igdb: { clientId: 'a', clientSecret: 'b' } });
    expect(await settings.getSettings()).toEqual({
      steam: { configured: true, steamId: STEAM.steamId, personaName: 'Benj' }, epic: { loggedIn: true, displayName: 'Joueur' }, igdb: { configured: true }, steamgriddb: { configured: false }, itad: { configured: false }, demo: false,
    });
  });

  it('getSettings récupère et enregistre automatiquement avatarUrl quand il manque sur un ancien compte Steam', async () => {
    const avatarUrl = 'https://avatars.steamstatic.com/abc_full.jpg';
    const resolveSteamId = vi.fn<NonNullable<SettingsDeps['resolveSteamId']>>(async () => ({
      steamId: STEAM.steamId,
      personaName: 'Benj',
      avatarUrl: 'http://avatars.steamstatic.com/abc_full.jpg',
    }));
    const { storage, settings } = setup({ resolveSteamId });
    await storage.writeSecrets({ steam: STEAM });
    const first = await settings.getSettings();
    expect(first.steam.avatarUrl).toBe(avatarUrl);
    expect((await storage.readSecrets()).steam?.avatarUrl).toBe(avatarUrl);
    // Un second appel ne rappelle pas Steam pendant la session.
    await settings.getSettings();
    expect(resolveSteamId).toHaveBeenCalledTimes(1);
  });

  it('saveSteam resolves the profile, stores it and refreshes', async () => {
    const resolveSteamId = vi.fn<NonNullable<SettingsDeps['resolveSteamId']>>(async () => ({ steamId: STEAM.steamId, personaName: 'Benj' }));
    const { storage, deps, library, settings } = setup({ resolveSteamId });
    const v = await settings.saveSteam({ apiKey: ' KEY ', profile: 'https://steamcommunity.com/id/benj/' });
    expect(resolveSteamId).toHaveBeenCalledWith('KEY', 'https://steamcommunity.com/id/benj/');
    expect(v.steam).toEqual({ configured: true, steamId: STEAM.steamId, personaName: 'Benj' });
    expect((await storage.readSecrets()).steam).toEqual(STEAM);
    await library.idle();
    expect(deps.loadSteam).toHaveBeenCalledWith({ apiKey: 'KEY', steamId: STEAM.steamId }, null);
  });

  it('saveSteam maps a refused key and an unknown profile', async () => {
    const resolveSteamId = vi.fn<NonNullable<SettingsDeps['resolveSteamId']>>()
      .mockRejectedValueOnce(new HttpError(403, 'HTTP 403'))
      .mockRejectedValueOnce(new HttpError(401, 'HTTP 401'))
      .mockRejectedValueOnce(new Error('Profil Steam introuvable.'));
    const { storage, settings } = setup({ resolveSteamId });
    await expect(settings.saveSteam({ apiKey: 'K', profile: 'p' })).rejects.toThrow(/^bad-key$/);
    await expect(settings.saveSteam({ apiKey: 'K', profile: 'p' })).rejects.toThrow(/^bad-key$/);
    await expect(settings.saveSteam({ apiKey: 'K', profile: 'p' })).rejects.toThrow(/^profile-not-found$/);
    expect(await storage.readSecrets()).toEqual({});
  });

  it("saveSteam maps any other HTTP failure (5xx, 429, offline) to 'network'", async () => {
    const resolveSteamId = vi.fn<NonNullable<SettingsDeps['resolveSteamId']>>()
      .mockRejectedValueOnce(new HttpError(500, 'HTTP 500'))
      .mockRejectedValueOnce(new HttpError(429, 'HTTP 429'))
      .mockRejectedValueOnce(new HttpError(0, 'Network error (timeout)'));
    const { storage, settings } = setup({ resolveSteamId });
    for (let i = 0; i < 3; i++) await expect(settings.saveSteam({ apiKey: 'K', profile: 'p' })).rejects.toThrow(/^network$/);
    expect(await storage.readSecrets()).toEqual({});
  });

  it("epicLoginWithCode maps a 4xx exchange to 'invalid-code' and 5xx / offline to 'network'", async () => {
    const exchangeAuthCode = vi.fn<NonNullable<SettingsDeps['exchangeAuthCode']>>()
      .mockRejectedValueOnce(new HttpError(400, 'HTTP 400'))
      .mockRejectedValueOnce(new HttpError(404, 'HTTP 404'))
      .mockRejectedValueOnce(new HttpError(503, 'HTTP 503'))
      .mockRejectedValueOnce(new HttpError(0, 'Network error (timeout)'));
    const { storage, settings } = setup({ exchangeAuthCode });
    await expect(settings.epicLoginWithCode('abc')).rejects.toThrow(/^invalid-code$/);
    await expect(settings.epicLoginWithCode('abc')).rejects.toThrow(/^invalid-code$/);
    await expect(settings.epicLoginWithCode('abc')).rejects.toThrow(/^network$/);
    await expect(settings.epicLoginWithCode('abc')).rejects.toThrow(/^network$/);
    expect(await storage.readSecrets()).toEqual({});
  });

  it('logs in to Epic with a pasted code and logs out', async () => {
    const exchangeAuthCode = vi.fn<NonNullable<SettingsDeps['exchangeAuthCode']>>(async () => session(1));
    // Epic accepte la session (le chargeur la rend telle quelle) ; « session: null » voudrait dire « expirée ».
    const loadEpic = vi.fn<LibraryDeps['loadEpic']>(async (s) => ({ games: [], errors: [], session: s }));
    const { storage, settings, library } = setup({ exchangeAuthCode }, { loadEpic });
    await expect(settings.epicLoginWithCode('not a code!')).rejects.toThrow(/^invalid-code$/);
    const v = await settings.epicLoginWithCode('{"authorizationCode":"abc"}');
    expect(exchangeAuthCode).toHaveBeenCalledWith('abc');
    expect(v.epic).toEqual({ loggedIn: true, displayName: 'Joueur' });
    // L'actualisation lancée par la connexion est finie : la session est toujours là (pas d'aléa de timing).
    await library.idle();
    expect((await storage.readSecrets()).epic).toEqual(session(1));
    expect((await settings.epicLogout()).epic).toEqual({ loggedIn: false });
    expect((await storage.readSecrets()).epic).toBeUndefined();
  });

  it('epicLogout ferme aussi la session de Legendary (#6), même si elle échoue', async () => {
    const legendaryLogout = vi.fn(async () => undefined);
    const { storage, settings } = setup({ legendaryLogout });
    await storage.writeSecrets({ epic: session(1) });
    expect((await settings.epicLogout()).epic).toEqual({ loggedIn: false });
    expect(legendaryLogout).toHaveBeenCalledTimes(1);
    const failing = setup({ legendaryLogout: async () => { throw new Error('boom'); } });
    await failing.storage.writeSecrets({ epic: session(1) });
    expect((await failing.settings.epicLogout()).epic).toEqual({ loggedIn: false });
    expect((await failing.storage.readSecrets()).epic).toBeUndefined();
  });

  it('saveIgdb stores the credentials and retries enrichment with them', async () => {
    const igdbFactory = vi.fn<LibraryDeps['igdbFactory']>(() => ({ findGame: async () => null }) as unknown as IgdbClient);
    const { storage, library, settings } = setup({}, { igdbFactory });
    expect((await settings.saveIgdb({ clientId: ' id ', clientSecret: ' s ' })).igdb).toEqual({ configured: true });
    expect((await storage.readSecrets()).igdb).toEqual({ clientId: 'id', clientSecret: 's' });
    await library.idle();
    expect(igdbFactory).toHaveBeenCalledWith({ clientId: 'id', clientSecret: 's' });
  });

  it('forceDemo (STEAMMM_DEMO=1) wins over user data, setDemo toggles otherwise', async () => {
    const forced = setup({}, { forceDemo: true });
    expect((await forced.library.snapshot()).demo).toBe(true);
    expect((await forced.settings.getSettings()).demo).toBe(true);

    const { storage, library, settings } = setup();
    expect((await settings.setDemo(true)).demo).toBe(true);
    expect((await library.snapshot()).games).toEqual(DEMO_GAMES);
    expect((await storage.readUserData()).demo).toBe(true);
    expect((await settings.setDemo(false)).demo).toBe(false);
    await library.idle();
    expect((await library.snapshot()).demo).toBe(false);
  });
});

describe('SettingsService — SteamGridDB (n° 35)', () => {
  it('stores, reports and removes the key', async () => {
    const { Storage } = await import('../../src/main/storage');
    const { LibraryService } = await import('../../src/main/library-service');
    const os = await import('node:os');
    const fs = await import('node:fs/promises');
    const p = await import('node:path');
    const d = await fs.mkdtemp(p.join(os.tmpdir(), 'steammm-sgdb-'));
    const storage = new Storage(d, { encrypt: (s: string) => Buffer.from(s), decrypt: (b: Buffer) => b.toString() });
    const library = new LibraryService({
      storage, loadSteam: async () => ({ games: [], errors: [] }), loadEpic: async () => ({ games: [], errors: [], session: null }),
      enrich: async (g) => g, igdbFactory: () => ({}) as never, steamPath: async () => null, isSteamRunning: async () => false,
    });
    const { SettingsService } = await import('../../src/main/settings-service');
    const settings = new SettingsService({ storage, library, steamPath: async () => null });
    expect((await settings.saveSteamGridDb('  abc  ')).steamgriddb).toEqual({ configured: true });
    expect((await storage.readSecrets()).steamgriddb).toEqual({ apiKey: 'abc' });
    expect((await settings.saveSteamGridDb('')).steamgriddb).toEqual({ configured: false });
    expect((await storage.readSecrets()).steamgriddb).toBeUndefined();
    await library.idle();
    await fs.rm(d, { recursive: true, force: true });
  });
});

describe('SettingsService — IsThereAnyDeal (Boutique)', () => {
  it('enregistre, signale, retire la clé et prévient les services de prix', async () => {
    const onItadKeyChange = vi.fn();
    const { storage, settings } = setup({ onItadKeyChange });
    expect((await settings.saveItadKey('  my-itad-key  ')).itad).toEqual({ configured: true });
    expect((await storage.readSecrets()).itad).toEqual({ apiKey: 'my-itad-key' });
    expect(onItadKeyChange).toHaveBeenCalledTimes(1);
    expect((await settings.saveItadKey('   ')).itad).toEqual({ configured: false });
    expect((await storage.readSecrets()).itad).toBeUndefined();
    expect(onItadKeyChange).toHaveBeenCalledTimes(2);
  });

  it('refuse une clé contenant des espaces ou des retours à la ligne', async () => {
    const onItadKeyChange = vi.fn();
    const { storage, settings } = setup({ onItadKeyChange });
    await expect(settings.saveItadKey('abc def')).rejects.toThrow(/^invalid-itad-key$/);
    await expect(settings.saveItadKey('abc\ndef')).rejects.toThrow(/^invalid-itad-key$/);
    expect((await storage.readSecrets()).itad).toBeUndefined();
    expect(onItadKeyChange).not.toHaveBeenCalled();
  });
});

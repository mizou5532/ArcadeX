import { cpSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  decodeStateFlags, detectLocalSteamId, findSteamPath, parseRegQuerySteamPath,
  readInstalledSteamApps, readLibraryFolders, readLocalScreenshotFile, readLocalSteamScreenshots,
  steamIdToAccountId, watchSteamApps,
} from '../../../src/main/steam/local';

const fixture = path.resolve(__dirname, '../../fixtures/steam');
const tmps: string[] = [];
const copyFixture = () => {
  const d = mkdtempSync(path.join(tmpdir(), 'steammm-'));
  tmps.push(d);
  cpSync(fixture, d, { recursive: true });
  return d;
};
afterEach(() => { while (tmps.length) rmSync(tmps.pop()!, { recursive: true, force: true }); });

describe('decodeStateFlags', () => {
  it('decodes states', () => {
    expect(decodeStateFlags(4)).toEqual({ status: 'up-to-date' });
    expect(decodeStateFlags(6)).toEqual({ status: 'available' });
    expect(decodeStateFlags(1026, 10, 100)).toMatchObject({ status: 'queued' });
    expect(decodeStateFlags(1048582, 40, 100)).toEqual({ status: 'downloading', phase: 'downloading', bytesDone: 40, bytesTotal: 100 });
    // N° 68 : étapes et progression de l'installation (staging).
    expect(decodeStateFlags(2 + 256 + 2097152, 100, 100, 30, 60)).toEqual({ status: 'downloading', phase: 'installing', bytesDone: 30, bytesTotal: 60 });
    expect(decodeStateFlags(2 + 256 + 131072)).toEqual({ status: 'downloading', phase: 'verifying' });
    expect(decodeStateFlags(2 + 1024 + 524288)).toEqual({ status: 'queued', phase: 'preallocating' });
    expect(decodeStateFlags(518)).toEqual({ status: 'paused' });
    expect(decodeStateFlags(0)).toEqual({ status: 'up-to-date' });
    // Date de mise à jour planifiée (ScheduledAutoUpdate) conservée sur les jeux non à jour.
    expect(decodeStateFlags(6, 0, 1_300_000_000, 0, 0, 1_796_000_000)).toEqual({
      status: 'available',
      bytesDone: 0,
      bytesTotal: 1_300_000_000,
      scheduledAt: new Date(1_796_000_000 * 1000).toISOString(),
    });
    expect(decodeStateFlags(4, 0, 0, 0, 0, 1_796_000_000)).toEqual({ status: 'up-to-date' });
  });
});

describe('parseRegQuerySteamPath', () => {
  it('parses reg query output', () => {
    const out = '\r\nHKEY_CURRENT_USER\\Software\\Valve\\Steam\r\n    SteamPath    REG_SZ    c:/program files (x86)/steam\r\n\r\n';
    expect(parseRegQuerySteamPath(out)).toBe(path.normalize('c:/program files (x86)/steam'));
    expect(parseRegQuerySteamPath('nothing')).toBeNull();
  });
});

describe('findSteamPath', () => {
  it('uses env var, else null off Windows', async () => {
    const prev = process.env.STEAMMM_STEAM_PATH;
    process.env.STEAMMM_STEAM_PATH = '/x/steam';
    expect(await findSteamPath()).toBe('/x/steam');
    delete process.env.STEAMMM_STEAM_PATH;
    if (process.platform !== 'win32') expect(await findSteamPath()).toBeNull();
    if (prev !== undefined) process.env.STEAMMM_STEAM_PATH = prev;
  });
});

describe('library folders and apps', () => {
  it('lists libraries, deduped', async () => {
    const libs = await readLibraryFolders(fixture);
    expect(libs).toEqual([fixture, path.join(fixture, 'library2')]);
  });
  it('accepts the legacy format', async () => {
    const d = copyFixture();
    writeFileSync(path.join(d, 'steamapps/libraryfolders.vdf'),
      '"LibraryFolders" { "TimeNextStatsReport" "123" "ContentStatsID" "9" "1" "' + path.join(d, 'library2').replace(/\\/g, '\\\\') + '" "2" "' + d.toUpperCase() + '" }');
    const libs = await readLibraryFolders(d);
    expect(libs[0]).toBe(d);
    expect(libs).toContain(path.join(d, 'library2'));
  });
  it('does not duplicate apps when the steam path has a trailing slash', async () => {
    const apps = await readInstalledSteamApps(fixture + '/');
    expect(apps.map((a) => a.appId).sort()).toEqual(['100', '200', '300', '400']);
  });
  it('falls back to the Steam dir when libraryfolders.vdf is missing', async () => {
    const d = copyFixture();
    rmSync(path.join(d, 'steamapps/libraryfolders.vdf'));
    expect(await readLibraryFolders(d)).toEqual([d]);
  });
  it('returns [] when Steam is absent', async () => {
    expect(await readLibraryFolders('/nexiste/pas')).toEqual([]);
  });
  it('reads installed apps from both libraries', async () => {
    const apps = (await readInstalledSteamApps(fixture)).sort((a, b) => a.appId.localeCompare(b.appId));
    expect(apps.map((a) => a.appId)).toEqual(['100', '200', '300', '400']);
    expect(apps[0]).toEqual({
      appId: '100', name: 'Alpha Game', sizeOnDisk: 1000, update: { status: 'up-to-date' },
      installPath: path.join(fixture, 'steamapps', 'common', 'Alpha'),
      install: expect.objectContaining({ installedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT/) }),
    });
    expect(apps[1].name).toBe('Beta "Quest"');
    expect(apps[1].update.status).toBe('available');
    expect(apps[2].update).toEqual({ status: 'downloading', phase: 'downloading', bytesDone: 40, bytesTotal: 100 });
    expect(apps[2].installPath).toBe(path.join(fixture, 'library2', 'steamapps', 'common', 'Gamma'));
    expect(apps[3].update.status).toBe('paused');
  });
});

describe('detectLocalSteamId', () => {
  it('returns the MostRecent user', async () => {
    expect(await detectLocalSteamId(fixture)).toBe('76561198000000002');
    expect(await detectLocalSteamId('/nexiste/pas')).toBeNull();
  });
});

describe('watchSteamApps', () => {
  it('calls onChange (debounced) after a change and stop() silences it', async () => {
    const d = copyFixture();
    const file = path.join(d, 'steamapps/appmanifest_100.acf');
    let calls = 0;
    const stop = watchSteamApps(d, () => { calls++; }, 50);
    expect(typeof stop).toBe('function');
    const deadline = Date.now() + 5000;
    for (let n = 0; calls === 0 && Date.now() < deadline; n++) {
      writeFileSync(file, `"AppState" { "appid" "100" "StateFlags" "6" "n" "${n}" }`);
      await new Promise((r) => setTimeout(r, 100));
    }
    expect(calls).toBeGreaterThan(0);
    stop();
    await new Promise((r) => setTimeout(r, 100));
    const after = calls;
    writeFileSync(file, '"AppState" { "appid" "100" "StateFlags" "4" }');
    await new Promise((r) => setTimeout(r, 300));
    expect(calls).toBe(after);
  });
});

describe('local Steam screenshots (n° 21)', () => {
  it('converts a 64-bit SteamID to a 32-bit accountId', () => {
    expect(steamIdToAccountId('76561198000000002')).toBe('39734274');
    expect(steamIdToAccountId('not-a-number')).toBeNull();
    expect(steamIdToAccountId('123')).toBeNull();
  });

  it('lists screenshots newest first, ignores thumbnails/non-images, and falls back across userdata accounts', async () => {
    const d = mkdtempSync(path.join(tmpdir(), 'steammm-shots-'));
    tmps.push(d);
    const dir = path.join(d, 'userdata', '39734274', '760', 'remote', '1245620', 'screenshots');
    mkdirSync(path.join(dir, 'thumbnails'), { recursive: true });
    const oldShot = path.join(dir, '20260101100000_1.jpg');
    const newShot = path.join(dir, '20261128180000_1.png');
    writeFileSync(oldShot, new Uint8Array([0xff, 0xd8, 0xff]));
    writeFileSync(newShot, new Uint8Array([0x89, 0x50, 0x4e, 0x47]));
    writeFileSync(path.join(dir, 'notes.txt'), 'ignore');
    writeFileSync(path.join(dir, 'thumbnails', '20260101100000_1.jpg'), new Uint8Array([0xff, 0xd8]));
    utimesSync(oldShot, new Date('2026-01-01T10:00:00Z'), new Date('2026-01-01T10:00:00Z'));
    utimesSync(newShot, new Date('2026-11-28T18:00:00Z'), new Date('2026-11-28T18:00:00Z'));

    const withId = await readLocalSteamScreenshots(d, '1245620', '76561198000000002');
    expect(withId).toEqual([
      'steammm-img://screenshot/39734274/1245620/20261128180000_1.png',
      'steammm-img://screenshot/39734274/1245620/20260101100000_1.jpg',
    ]);

    const withoutId = await readLocalSteamScreenshots(d, '1245620');
    expect(withoutId).toEqual(withId);
    expect(await readLocalSteamScreenshots(d, '../bad')).toEqual([]);
  });

  it('serves a validated local screenshot and blocks path traversal or non-images', async () => {
    const d = mkdtempSync(path.join(tmpdir(), 'steammm-shots-'));
    tmps.push(d);
    const dir = path.join(d, 'userdata', '42', '760', 'remote', '570', 'screenshots');
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'shot.jpg'), new Uint8Array([1, 2, 3]));
    writeFileSync(path.join(dir, 'secret.txt'), 'nope');

    const ok = await readLocalScreenshotFile(d, '42', '570', 'shot.jpg');
    expect(ok).not.toBeNull();
    expect(ok?.contentType).toBe('image/jpeg');
    expect(Array.from(ok?.body ?? [])).toEqual([1, 2, 3]);

    expect(await readLocalScreenshotFile(d, '42', '570', 'secret.txt')).toBeNull();
    expect(await readLocalScreenshotFile(d, '42', '570', '../shot.jpg')).toBeNull();
    expect(await readLocalScreenshotFile(d, '../42', '570', 'shot.jpg')).toBeNull();
    expect(await readLocalScreenshotFile(d, '42', '570', 'missing.jpg')).toBeNull();
  });
});

describe('informations d’installation (n° 51)', () => {
  it('lit la date de mise à jour, le build et la branche bêta du manifeste', async () => {
    const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs');
    const os = await import('node:os');
    const root = mkdtempSync(path.join(os.tmpdir(), 'steammm-acf-'));
    mkdirSync(path.join(root, 'steamapps'), { recursive: true });
    writeFileSync(
      path.join(root, 'steamapps', 'appmanifest_500.acf'),
      '"AppState"\n{\n"appid" "500"\n"name" "Beta Game"\n"StateFlags" "4"\n"installdir" "Beta"\n"SizeOnDisk" "10"\n"LastUpdated" "1764331200"\n"buildid" "18273645"\n"UserConfig"\n{\n"BetaKey" "public_beta"\n}\n}\n',
    );
    const [app] = await readInstalledSteamApps(root);
    expect(app.install).toMatchObject({ updatedAt: '2025-11-28T12:00:00.000Z', buildId: '18273645', branch: 'public_beta' });
    expect(app.install?.installedAt).toMatch(/^\d{4}-/);
  });

  it('lit AutoUpdateBehavior depuis le manifeste ACF', async () => {
    const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs');
    const os = await import('node:os');
    const { readAutoUpdateBehavior } = await import('../../../src/main/steam/local');
    const root = mkdtempSync(path.join(os.tmpdir(), 'steammm-acf-auto-'));
    mkdirSync(path.join(root, 'steamapps'), { recursive: true });
    writeFileSync(
      path.join(root, 'steamapps', 'appmanifest_730.acf'),
      '"AppState"\n{\n"appid" "730"\n"name" "CS2"\n"StateFlags" "6"\n"AutoUpdateBehavior" "1"\n}\n',
    );
    expect(await readAutoUpdateBehavior(root, '730')).toBe(1);
    expect(await readAutoUpdateBehavior(root, '999')).toBeNull();
    expect(await readAutoUpdateBehavior(root, '../730')).toBeNull();
  });
});

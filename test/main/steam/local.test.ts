import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  decodeStateFlags, detectLocalSteamId, findSteamPath, parseRegQuerySteamPath,
  readInstalledSteamApps, readLibraryFolders, watchSteamApps,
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
    expect(decodeStateFlags(1048582, 40, 100)).toEqual({ status: 'downloading', bytesDone: 40, bytesTotal: 100 });
    expect(decodeStateFlags(518)).toEqual({ status: 'paused' });
    expect(decodeStateFlags(0)).toEqual({ status: 'up-to-date' });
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
    });
    expect(apps[1].name).toBe('Beta "Quest"');
    expect(apps[1].update.status).toBe('available');
    expect(apps[2].update).toEqual({ status: 'downloading', bytesDone: 40, bytesTotal: 100 });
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

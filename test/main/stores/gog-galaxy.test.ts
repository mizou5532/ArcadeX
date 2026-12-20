import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { readSqliteCopy } from '../../../src/main/stores/env';
import { detectGog, galaxyDbPath, readGalaxyInstalled, readGalaxyOwned } from '../../../src/main/stores/gog';
import { isAllowedImageUrl } from '../../../src/main/image-cache';
import type { UninstallEntry } from '../../../src/main/stores/registry';
import { fakeEnv } from './fake-env';

/** Base au format de GOG Galaxy 2 (`galaxy-2.0.db`) : tables et types de « pièces » réels. */
function galaxyDb(opts: { purchases?: string[]; library?: string[]; pieces?: [string, string, unknown][]; noPurchaseTable?: boolean; installed?: [number, string][] } = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'arcadex-galaxy-'));
  dirs.push(dir);
  const file = path.join(dir, 'galaxy-2.0.db');
  const db = new DatabaseSync(file);
  db.exec(`CREATE TABLE GamePieceTypes (id INTEGER PRIMARY KEY, type TEXT);
    CREATE TABLE GamePieces (releaseKey TEXT, gamePieceTypeId INTEGER, userId INTEGER, value TEXT);
    CREATE TABLE LibraryReleases (id INTEGER PRIMARY KEY, releaseKey TEXT, userId INTEGER);
    INSERT INTO GamePieceTypes (id, type) VALUES (1, 'title'), (2, 'originalTitle'), (3, 'originalImages'), (4, 'dlcs'), (5, 'meta');`);
  if (!opts.noPurchaseTable) db.exec('CREATE TABLE ProductPurchaseDates (gameReleaseKey TEXT, purchaseDate TEXT)');
  const types: Record<string, number> = { title: 1, originalTitle: 2, originalImages: 3, dlcs: 4, meta: 5 };
  if (opts.installed) {
    db.exec('CREATE TABLE InstalledBaseProducts (productId INTEGER, installationPath TEXT, installationDate TEXT)');
    for (const [id, p] of opts.installed) db.prepare('INSERT INTO InstalledBaseProducts VALUES (?, ?, ?)').run(id, p, '2026-12-19');
  }
  for (const k of opts.purchases ?? []) db.prepare('INSERT INTO ProductPurchaseDates VALUES (?, ?)').run(k, '2026-12-18');
  for (const k of opts.library ?? []) db.prepare('INSERT INTO LibraryReleases (releaseKey, userId) VALUES (?, 1)').run(k);
  for (const [k, t, v] of opts.pieces ?? []) db.prepare('INSERT INTO GamePieces VALUES (?, ?, 1, ?)').run(k, types[t], typeof v === 'string' ? v : JSON.stringify(v));
  db.close();
  return file;
}
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const COVER = 'https://images.gog-statics.com/abc_glx_vertical_cover.webp';
const BG = 'https://images.gog-statics.com/abc_glx_bg_top_padding_7.webp';
const CYBER = [
  ['gog_1423049311', 'title', { title: 'Cyberpunk 2077' }],
  ['gog_1423049311', 'originalImages', { verticalCover: COVER, background: BG, squareIcon: 'https://images.gog-statics.com/icon.png' }],
  ['gog_1423049311', 'dlcs', { dlcs: ['gog_2138330001'] }],
  ['gog_2138330001', 'title', { title: 'Phantom Liberty' }],
] as [string, string, unknown][];

const read = (file: string) => readSqliteCopy(file, readGalaxyOwned);

describe('readGalaxyOwned', () => {
  it('lists owned GOG games with title and images, without DLC or other platforms', async () => {
    const file = galaxyDb({ purchases: ['gog_1423049311', 'gog_2138330001', 'steam_730', 'epic_Fortnite'], pieces: CYBER });
    expect(await read(file)).toEqual([{ id: '1423049311', title: 'Cyberpunk 2077', cover: COVER, hero: BG }]);
  });

  it('falls back to the original title, then to no title, and ignores broken JSON or non-https images', async () => {
    const file = galaxyDb({
      purchases: ['gog_1', 'gog_2', 'gog_3'],
      pieces: [
        ['gog_1', 'originalTitle', { title: 'Été à Québec « spécial »' }],
        ['gog_2', 'title', '{pas du json'],
        ['gog_3', 'title', { title: '   ' }],
        ['gog_3', 'originalImages', { verticalCover: 'http://images.gog-statics.com/x.webp' }],
      ],
    });
    expect(await read(file)).toEqual([{ id: '1', title: 'Été à Québec « spécial »' }, { id: '2' }, { id: '3' }]);
  });

  it('uses LibraryReleases when ProductPurchaseDates is missing', async () => {
    const file = galaxyDb({ noPurchaseTable: true, library: ['gog_1207658930'], pieces: [['gog_1207658930', 'title', { title: 'The Witcher 3' }]] });
    expect(await read(file)).toEqual([{ id: '1207658930', title: 'The Witcher 3' }]);
  });

  it('returns [] for an empty or unrelated database, and null when the file is missing', async () => {
    expect(await read(galaxyDb())).toEqual([]);
    const dir = mkdtempSync(path.join(os.tmpdir(), 'arcadex-other-'));
    dirs.push(dir);
    const other = path.join(dir, 'other.db');
    new DatabaseSync(other).close();
    expect(await read(other)).toEqual([]);
    expect(await read(path.join(dir, 'absent.db'))).toBeNull();
  });

  it('never modifies the launcher database (reads a copy)', async () => {
    const file = galaxyDb({ purchases: ['gog_1'], pieces: [['gog_1', 'title', { title: 'A' }]] });
    const before = (await import('node:fs')).readFileSync(file);
    await read(file);
    expect((await import('node:fs')).readFileSync(file).equals(before)).toBe(true);
  });
});

describe('detectGog with the Galaxy library', () => {
  const DB = 'C:\\ProgramData\\GOG.com\\Galaxy\\storage\\galaxy-2.0.db';
  it('knows where Galaxy keeps its database', () => {
    expect(galaxyDbPath({ platform: 'win32', programData: 'C:\\ProgramData' })).toBe(DB);
  });

  it('shows a bought game that is not installed, ready to install through Galaxy', async () => {
    const file = galaxyDb({ purchases: ['gog_1423049311'], pieces: CYBER });
    const env = fakeEnv({ sqlite: { [DB]: file }, registry: { launchers: { gogGalaxy: 'C:\\Program Files (x86)\\GOG Galaxy' } } });
    const { games, detected } = await detectGog(env);
    expect(detected).toBe(true);
    expect(games).toHaveLength(1);
    expect(games[0]).toMatchObject({
      id: 'gog:1423049311', platform: 'gog', title: 'Cyberpunk 2077', installed: false,
      art: { cover: COVER, hero: BG, header: BG },
      launch: { play: { url: 'goggalaxy://openGameView/1423049311' }, install: { url: 'goggalaxy://openGameView/1423049311' } },
    });
    expect(games[0].playtimeMinutes).toBeNull();
  });

  it('does not duplicate an installed game and gives it the Galaxy cover', async () => {
    const dir = 'D:\\GOG Games\\Cyberpunk 2077';
    const entry: UninstallEntry = { key: '1423049311_is1', hive: 'HKLM32', displayName: 'Cyberpunk 2077', publisher: 'GOG.com', installLocation: `${dir}\\` };
    const file = galaxyDb({ purchases: ['gog_1423049311', 'gog_1207658930'], pieces: [...CYBER, ['gog_1207658930', 'title', { title: 'The Witcher 3' }]] });
    const env = fakeEnv({ sqlite: { [DB]: file }, registry: { uninstall: [entry] }, dirs: [dir] });
    const { games } = await detectGog(env);
    expect(games.map((g) => [g.id, g.installed])).toEqual([['gog:1423049311', true], ['gog:1207658930', false]]);
    expect(games[0].art.cover).toBe(COVER);
  });

  it('works as before when Galaxy has no database', async () => {
    const { games, detected } = await detectGog(fakeEnv());
    expect(games).toEqual([]);
    expect(detected).toBe(false);
  });
});

describe('GOG images', () => {
  it('lets the image cache serve GOG covers', () => {
    expect(isAllowedImageUrl(COVER)).toBe(true);
    expect(isAllowedImageUrl('https://evil-gog-statics.com.example.net/x.webp')).toBe(false);
  });
});

describe('detectGog on a Mac', () => {
  const MAC_DB = '/Users/Shared/GOG.com/Galaxy/Storage/galaxy-2.0.db';
  const APP = '/Applications/GOG Galaxy.app';
  const CIRCLE = [['gog_1436873431', 'title', { title: 'Circle Empires' }], ['gog_1436873431', 'originalImages', { verticalCover: COVER }]] as [string, string, unknown][];

  it('knows the Mac database path', () => {
    expect(galaxyDbPath({ platform: 'darwin', programData: '/Library/Application Support' })).toBe(MAC_DB);
  });

  it('finds Galaxy and an owned game that is not installed (bug reported on 19 Dec.)', async () => {
    const file = galaxyDb({ purchases: ['gog_1436873431'], pieces: CIRCLE });
    const env = fakeEnv({ platform: 'darwin', sqlite: { [MAC_DB]: file }, dirs: [APP] });
    const { games, detected } = await detectGog(env);
    expect(detected).toBe(true);
    expect(games).toHaveLength(1);
    expect(games[0]).toMatchObject({ id: 'gog:1436873431', title: 'Circle Empires', installed: false, art: { cover: COVER }, launch: { install: { url: 'goggalaxy://openGameView/1436873431' } } });
  });

  it('opens an installed .app directly and reads its info file in Contents/Resources', async () => {
    const game = '/Applications/Circle Empires.app';
    const file = galaxyDb({ purchases: ['gog_1436873431'], pieces: CIRCLE, installed: [[1436873431, game]] });
    const env = fakeEnv({
      platform: 'darwin',
      sqlite: { [MAC_DB]: file },
      dirs: [APP, game],
      files: { [`${game}/Contents/Resources/goggame-1436873431.info`]: JSON.stringify({ gameId: '1436873431', name: 'Circle Empires (Mac)' }) },
    });
    const { games } = await detectGog(env);
    expect(games).toHaveLength(1);
    expect(games[0]).toMatchObject({ title: 'Circle Empires (Mac)', installed: true, installPath: game, macSupport: true, launch: { play: { open: game } } });
  });

  it('says Galaxy is here even before it wrote its database, and not found without it', async () => {
    expect((await detectGog(fakeEnv({ platform: 'darwin', dirs: [APP] }))).detected).toBe(true);
    expect((await detectGog(fakeEnv({ platform: 'darwin' }))).detected).toBe(false);
  });

  it('reads InstalledBaseProducts defensively', async () => {
    expect(await readSqliteCopy(galaxyDb({ installed: [[12, '/A.app'], [13, '  ']] }), readGalaxyInstalled)).toEqual([{ id: '12', path: '/A.app' }]);
    expect(await readSqliteCopy(galaxyDb(), readGalaxyInstalled)).toEqual([]);
  });
});

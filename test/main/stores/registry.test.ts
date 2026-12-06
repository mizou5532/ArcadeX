import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createStoreEnv, folderName, joinFor, nativePath } from '../../../src/main/stores/env';
import {
  cleanExePath,
  EMPTY_REGISTRY,
  parseRegistryJson,
  readRegistrySnapshot,
  REGISTRY_SCRIPT,
  splitArgs,
  splitCommandLine,
} from '../../../src/main/stores/registry';

describe('lecture du registre Windows (un seul passage PowerShell)', () => {
  it('lit un instantané complet', () => {
    const out = JSON.stringify({
      uninstall: [
        { key: 'Uplay Install 5059', hive: 'HKLM32', displayName: "Assassin's Creed® Valhalla", publisher: 'Ubisoft', installLocation: 'D:\\Ubisoft\\ACV', uninstallString: '"C:\\Ubi\\upc.exe" uplay://uninstall/5059', displayIcon: 'D:\\Ubisoft\\ACV\\ACValhalla.exe,0', displayVersion: '1.7.0' },
        { key: '1207658930_is1', hive: 'HKLM', displayName: 'The Witcher 3: Wild Hunt — Démo', publisher: 'GOG.com' },
      ],
      ubisoftInstalls: [{ id: '5059', installDir: 'D:/Ubisoft/ACV/' }],
      gogGames: [{ id: '1207658930', name: 'The Witcher 3', path: 'C:\\GOG Games\\The Witcher 3', exe: 'C:\\GOG Games\\The Witcher 3\\bin\\x64\\witcher3.exe' }],
      rockstarGames: [{ name: 'Grand Theft Auto V', installFolder: 'C:\\Games\\GTAV' }],
      launchers: { ubisoft: 'C:\\Ubi', gogGalaxy: 'C:\\GOG Galaxy', rockstar: 'C:\\Rockstar Launcher' },
      drives: ['C:\\', 'D:\\'],
    });
    const snap = parseRegistryJson(out);
    expect(snap.uninstall).toHaveLength(2);
    expect(snap.uninstall[0]).toEqual({ key: 'Uplay Install 5059', hive: 'HKLM32', displayName: "Assassin's Creed® Valhalla", publisher: 'Ubisoft', installLocation: 'D:\\Ubisoft\\ACV', uninstallString: '"C:\\Ubi\\upc.exe" uplay://uninstall/5059', displayIcon: 'D:\\Ubisoft\\ACV\\ACValhalla.exe,0', displayVersion: '1.7.0' });
    expect(snap.uninstall[1].displayName).toBe('The Witcher 3: Wild Hunt — Démo');
    expect(snap.ubisoftInstalls).toEqual([{ id: '5059', installDir: 'D:/Ubisoft/ACV/' }]);
    expect(snap.gogGames[0].exe).toBe('C:\\GOG Games\\The Witcher 3\\bin\\x64\\witcher3.exe');
    expect(snap.rockstarGames).toEqual([{ name: 'Grand Theft Auto V', installFolder: 'C:\\Games\\GTAV' }]);
    expect(snap.launchers).toEqual({ ubisoft: 'C:\\Ubi', gogGalaxy: 'C:\\GOG Galaxy', rockstar: 'C:\\Rockstar Launcher' });
    expect(snap.drives).toEqual(['C:\\', 'D:\\']);
  });

  it('accepte un objet seul à la place d’une liste (PowerShell 5 replie les listes d’un élément)', () => {
    const snap = parseRegistryJson(JSON.stringify({
      uninstall: { key: 'Battle.net', hive: 'HKLM32', displayName: 'Battle.net' },
      ubisoftInstalls: { id: 5059, installDir: 'D:\\ACV' },
      drives: 'C:\\',
    }));
    expect(snap.uninstall).toEqual([{ key: 'Battle.net', hive: 'HKLM32', displayName: 'Battle.net' }]);
    expect(snap.ubisoftInstalls).toEqual([{ id: '5059', installDir: 'D:\\ACV' }]);
    expect(snap.drives).toEqual(['C:\\']);
  });

  it('écarte les valeurs nulles, vides ou mal formées sans perdre le reste', () => {
    const snap = parseRegistryJson(JSON.stringify({
      uninstall: [
        { key: 'A', hive: 'HKLM', displayName: null, publisher: '  ', installLocation: 42 },
        { key: 'B', hive: 'HKEY_EVIL', displayName: 'Rejeté' },
        { hive: 'HKLM', displayName: 'Sans clé' },
        null,
        'texte',
      ],
      ubisoftInstalls: [{ id: '1' }, { id: '2', installDir: 'D:\\Jeu' }],
      gogGames: [{ name: 'Sans id' }],
      rockstarGames: [{ name: 'Sans dossier' }],
      launchers: { ubisoft: null, rockstar: '' },
      drives: ['C:', 'pas un disque', 'e:\\'],
    }));
    expect(snap.uninstall).toEqual([{ key: 'A', hive: 'HKLM' }]);
    expect(snap.ubisoftInstalls).toEqual([{ id: '2', installDir: 'D:\\Jeu' }]);
    expect(snap.gogGames).toEqual([]);
    expect(snap.rockstarGames).toEqual([]);
    expect(snap.launchers).toEqual({});
    expect(snap.drives).toEqual(['C:\\', 'E:\\']);
  });

  it('retombe sur un instantané vide si la sortie est illisible, et ignore le BOM', () => {
    expect(parseRegistryJson('')).toEqual(EMPTY_REGISTRY);
    expect(parseRegistryJson('Accès refusé')).toEqual(EMPTY_REGISTRY);
    expect(parseRegistryJson('[1,2]')).toEqual(EMPTY_REGISTRY);
    expect(parseRegistryJson('null')).toEqual(EMPTY_REGISTRY);
    expect(parseRegistryJson('\uFEFF{"drives":["C:\\\\"]}').drives).toEqual(['C:\\']);
    const a = parseRegistryJson('');
    a.uninstall.push({ key: 'x', hive: 'HKLM' });
    expect(EMPTY_REGISTRY.uninstall).toEqual([]);
  });

  it('ne lance PowerShell que sous Windows, une fois, et survit à son échec', async () => {
    const run = vi.fn(async () => JSON.stringify({ drives: ['C:\\'] }));
    expect(await readRegistrySnapshot('darwin', run)).toEqual(EMPTY_REGISTRY);
    expect(await readRegistrySnapshot('linux', run)).toEqual(EMPTY_REGISTRY);
    expect(run).not.toHaveBeenCalled();
    expect((await readRegistrySnapshot('win32', run)).drives).toEqual(['C:\\']);
    expect(run).toHaveBeenCalledTimes(1);
    const [cmd, args] = run.mock.calls[0] as unknown as [string, string[]];
    expect(cmd).toBe('powershell.exe');
    expect(args).toContain('-EncodedCommand');
    expect(Buffer.from(args[args.length - 1], 'base64').toString('utf16le')).toBe(REGISTRY_SCRIPT);
    expect(await readRegistrySnapshot('win32', async () => { throw new Error('boom'); })).toEqual(EMPTY_REGISTRY);
  });

  it('lit les clés des lanceurs en UTF-8 dans le script', () => {
    for (const k of ['Uninstall', 'WOW6432Node\\Ubisoft\\Launcher\\Installs', 'WOW6432Node\\GOG.com\\Games', 'WOW6432Node\\Rockstar Games', 'ConvertTo-Json', 'UTF8Encoding']) {
      expect(REGISTRY_SCRIPT).toContain(k);
    }
  });
});

describe('chemins et lignes de commande du registre', () => {
  it('nettoie le chemin d’une icône ou d’un programme', () => {
    expect(cleanExePath('"C:\\a b\\x.exe",0')).toBe('C:\\a b\\x.exe');
    expect(cleanExePath('C:\\Games\\x.exe,0')).toBe('C:\\Games\\x.exe');
    expect(cleanExePath('  "C:\\Program Files (x86)\\Battle.net\\Battle.net.exe"  ')).toBe('C:\\Program Files (x86)\\Battle.net\\Battle.net.exe');
    expect(cleanExePath('C:\\x.exe,-101')).toBe('C:\\x.exe');
    expect(cleanExePath('')).toBeUndefined();
    expect(cleanExePath(undefined)).toBeUndefined();
    expect(cleanExePath('""')).toBeUndefined();
  });

  it('découpe des arguments entre guillemets', () => {
    expect(splitArgs('-a "b c" d')).toEqual(['-a', 'b c', 'd']);
    expect(splitArgs('  ')).toEqual([]);
    expect(splitArgs('--exec="launch Pro"')).toEqual(['--exec=launch Pro']);
  });

  it('sépare le programme de ses arguments, guillemets ou pas', () => {
    expect(splitCommandLine('"C:\\Program Files\\Amazon Games\\App\\Amazon Game Remover.exe" -m Game -p amzn1.adg.product.x')).toEqual({
      exe: 'C:\\Program Files\\Amazon Games\\App\\Amazon Game Remover.exe',
      args: ['-m', 'Game', '-p', 'amzn1.adg.product.x'],
    });
    expect(splitCommandLine('C:\\Program Files\\Rockstar Games\\Launcher\\uninstall.exe -uninstall=gta5')).toEqual({
      exe: 'C:\\Program Files\\Rockstar Games\\Launcher\\uninstall.exe',
      args: ['-uninstall=gta5'],
    });
    expect(splitCommandLine('MsiExec.exe /X{1234}')).toEqual({ exe: 'MsiExec.exe', args: ['/X{1234}'] });
    expect(splitCommandLine('')).toBeNull();
    expect(splitCommandLine(undefined)).toBeNull();
  });
});

describe('environnement des connecteurs', () => {
  let dir = '';
  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
    dir = '';
  });

  it('lit les fichiers sans BOM, liste les dossiers, et rend null pour l’absent', async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), 'arcadex-stores-'));
    await mkdir(path.join(dir, 'sub'));
    await writeFile(path.join(dir, 'a.json'), '\uFEFF{"ok":true}');
    await writeFile(path.join(dir, 'b.bin'), Buffer.from([1, 2, 3]));
    const env = createStoreEnv('linux', async () => '');
    expect(await env.readText(path.join(dir, 'a.json'))).toBe('{"ok":true}');
    expect([...(await env.readBytes(path.join(dir, 'b.bin')))!]).toEqual([1, 2, 3]);
    expect((await env.list(dir))?.sort()).toEqual(['a.json', 'b.bin', 'sub']);
    expect(await env.exists(path.join(dir, 'sub'))).toBe(true);
    expect(await env.exists(path.join(dir, 'nope'))).toBe(false);
    expect(await env.readText(path.join(dir, 'nope'))).toBeNull();
    expect(await env.readBytes(path.join(dir, 'nope'))).toBeNull();
    expect(await env.list(path.join(dir, 'nope'))).toBeNull();
  });

  it('ne lit le registre qu’une fois par environnement et donne les disques', async () => {
    const run = vi.fn(async () => JSON.stringify({ drives: ['C:\\', 'D:\\'] }));
    const env = createStoreEnv('win32', run, { ProgramData: 'C:\\ProgramData' });
    await env.registry();
    expect(await env.drives()).toEqual(['C:\\', 'D:\\']);
    expect(run).toHaveBeenCalledTimes(1);
    expect(env.programData).toBe('C:\\ProgramData');
    expect(env.programFiles).toBe('C:\\Program Files');
    expect(env.systemRoot).toBe('C:\\Windows');
    const empty = createStoreEnv('win32', async () => 'illisible', {});
    expect(await empty.drives()).toEqual(['C:\\']);
  });

  it('assemble les chemins à la façon du système visé', () => {
    const win = createStoreEnv('win32', async () => '', {});
    const mac = createStoreEnv('darwin', async () => '', {});
    expect(joinFor(win, 'C:\\ProgramData', 'Riot Games', 'x.yaml')).toBe('C:\\ProgramData\\Riot Games\\x.yaml');
    expect(joinFor(mac, '/Users/Shared', 'Riot Games', 'x.yaml')).toBe('/Users/Shared/Riot Games/x.yaml');
  });

  it('écrit un chemin lu dans un fichier à la façon du système, sans séparateur final', () => {
    expect(nativePath({ platform: 'win32' }, 'C:/Riot Games/VALORANT/live/')).toBe('C:\\Riot Games\\VALORANT\\live');
    expect(nativePath({ platform: 'win32' }, 'D:/')).toBe('D:\\');
    expect(nativePath({ platform: 'darwin' }, '/Applications/Diablo IV/')).toBe('/Applications/Diablo IV');
    expect(nativePath({ platform: 'darwin' }, '/')).toBe('/');
  });

  it('donne le nom du dernier dossier d’un chemin', () => {
    expect(folderName('D:\\GOG Games\\The Witcher 3\\')).toBe('The Witcher 3');
    expect(folderName('C:/Program Files (x86)/Overwatch')).toBe('Overwatch');
    expect(folderName('/Applications/Diablo IV')).toBe('Diablo IV');
    expect(folderName('C:\\')).toBeUndefined();
    expect(folderName('')).toBeUndefined();
  });
});

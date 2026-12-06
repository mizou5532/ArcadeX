import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { validateLaunchCommand } from '../../../src/main/stores/launch';
import { isAllowedManualPath, manualGameToGame, ManualGamesStore, titleFromPath, type ManualGame } from '../../../src/main/stores/manual';

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'arcadex-manual-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const NOW = new Date('2026-12-06T10:00:00.000Z');

describe('fichiers acceptés pour un ajout manuel', () => {
  it('accepte programme et raccourcis sous Windows, appli sur Mac', () => {
    expect(isAllowedManualPath('C:\\Games\\Hades\\Hades.exe', 'win32')).toBe(true);
    expect(isAllowedManualPath('D:/Jeux/Celeste/Celeste.EXE', 'win32')).toBe(true);
    expect(isAllowedManualPath('C:\\Users\\Moi\\Desktop\\Jeu.lnk', 'win32')).toBe(true);
    expect(isAllowedManualPath('C:\\Users\\Moi\\Desktop\\Jeu.url', 'win32')).toBe(true);
    expect(isAllowedManualPath('/Applications/Celeste.app', 'darwin')).toBe(true);
    expect(isAllowedManualPath('/Applications/Celeste.app/', 'darwin')).toBe(true);
  });

  it('refuse les chemins relatifs, les scripts, les partages réseau et l’autre système', () => {
    expect(isAllowedManualPath('Hades.exe', 'win32')).toBe(false);
    expect(isAllowedManualPath('C:\\Games\\start.bat', 'win32')).toBe(false);
    expect(isAllowedManualPath('C:\\Games\\run.ps1', 'win32')).toBe(false);
    expect(isAllowedManualPath('\\\\NAS\\Jeux\\Hades.exe', 'win32')).toBe(false);
    expect(isAllowedManualPath('C:\\Games\\Hades\u0000.exe', 'win32')).toBe(false);
    expect(isAllowedManualPath('/Applications/Celeste.app', 'win32')).toBe(false);
    expect(isAllowedManualPath('C:\\Games\\Hades\\Hades.exe', 'darwin')).toBe(false);
    expect(isAllowedManualPath('/usr/bin/game', 'darwin')).toBe(false);
    expect(isAllowedManualPath('/opt/jeu.exe', 'linux')).toBe(false);
    expect(isAllowedManualPath(42 as never, 'win32')).toBe(false);
  });

  it('propose un titre tiré du nom du fichier', () => {
    expect(titleFromPath('C:\\Games\\Hades\\Hades.exe')).toBe('Hades');
    expect(titleFromPath('C:\\Users\\Moi\\Desktop\\Hollow Knight.lnk')).toBe('Hollow Knight');
    expect(titleFromPath('/Applications/Celeste.app/')).toBe('Celeste');
  });
});

describe('jeux ajoutés à la main', () => {
  it('ajoute, liste, retire et garde la liste sur le disque', async () => {
    const store = new ManualGamesStore(dir, 'win32');
    expect(await store.list()).toEqual([]);
    const hades = await store.add({ title: '  Hades  ', path: 'C:\\Games\\Hades\\Hades.exe' }, NOW);
    expect(hades).toEqual({ id: expect.stringMatching(/^manual:[0-9a-f]{12}$/), title: 'Hades', path: 'C:\\Games\\Hades\\Hades.exe', addedAt: NOW.toISOString() });
    const celeste = await store.add({ title: '', path: 'C:\\Users\\Moi\\Desktop\\Celeste.lnk', target: 'D:\\Jeux\\Celeste\\Celeste.exe' }, NOW);
    expect(celeste.title).toBe('Celeste');
    expect(celeste.target).toBe('D:\\Jeux\\Celeste\\Celeste.exe');
    expect(hades.id).not.toBe(celeste.id);

    const reopened = new ManualGamesStore(dir, 'win32');
    expect((await reopened.list()).map((g) => g.title)).toEqual(['Hades', 'Celeste']);
    expect(await reopened.remove(hades.id)).toBe(true);
    expect(await reopened.remove('manual:000000000000')).toBe(false);
    expect((await new ManualGamesStore(dir, 'win32').list()).map((g) => g.title)).toEqual(['Celeste']);
  });

  it('n’ajoute pas deux fois le même fichier', async () => {
    const store = new ManualGamesStore(dir, 'win32');
    const a = await store.add({ title: 'Hades', path: 'C:\\Games\\Hades\\Hades.exe' }, NOW);
    const b = await store.add({ title: 'Hades bis', path: 'c:/games/hades/HADES.exe' }, NOW);
    expect(b.id).toBe(a.id);
    expect(await store.list()).toHaveLength(1);
  });

  it('refuse un fichier non accepté et ignore une cible douteuse', async () => {
    const store = new ManualGamesStore(dir, 'win32');
    await expect(store.add({ title: 'x', path: 'C:\\Games\\start.bat' }, NOW)).rejects.toThrow('manual-path-refused');
    const g = await store.add({ title: 'Jeu', path: 'C:\\Users\\Moi\\Desktop\\Jeu.lnk', target: '\\\\NAS\\jeu.exe' }, NOW);
    expect(g.target).toBeUndefined();
    expect(await store.list()).toHaveLength(1);
  });

  it('garde les ajouts faits en même temps', async () => {
    const store = new ManualGamesStore(dir, 'win32');
    await Promise.all([store.add({ title: 'A', path: 'C:\\A\\a.exe' }, NOW), store.add({ title: 'B', path: 'C:\\B\\b.exe' }, NOW), store.add({ title: 'C', path: 'C:\\C\\c.exe' }, NOW)]);
    expect((await new ManualGamesStore(dir, 'win32').list()).map((g) => g.title).sort()).toEqual(['A', 'B', 'C']);
  });

  it('repart d’une liste vide si manual-games.json est abîmé, et écarte les entrées douteuses', async () => {
    await writeFile(path.join(dir, 'manual-games.json'), '{abîmé');
    expect(await new ManualGamesStore(dir, 'win32').list()).toEqual([]);
    await writeFile(
      path.join(dir, 'manual-games.json'),
      JSON.stringify([
        { id: 'manual:0123456789ab', title: 'Hades', path: 'C:\\Games\\Hades\\Hades.exe', addedAt: NOW.toISOString() },
        { id: 'manual:bad', title: 'Mauvais id', path: 'C:\\x.exe', addedAt: NOW.toISOString() },
        { id: 'manual:aaaaaaaaaaaa', title: 'Script', path: 'C:\\x.bat', addedAt: NOW.toISOString() },
        { id: 'manual:bbbbbbbbbbbb', title: '', path: 'C:\\y.exe', addedAt: NOW.toISOString() },
        'texte',
      ]),
    );
    expect((await new ManualGamesStore(dir, 'win32').list()).map((g) => g.id)).toEqual(['manual:0123456789ab']);
  });

  it('écrit un fichier JSON lisible', async () => {
    const store = new ManualGamesStore(dir, 'win32');
    await store.add({ title: 'Hades', path: 'C:\\Games\\Hades\\Hades.exe' }, NOW);
    const saved = JSON.parse(await readFile(path.join(dir, 'manual-games.json'), 'utf8'));
    expect(saved).toEqual([expect.objectContaining({ title: 'Hades', path: 'C:\\Games\\Hades\\Hades.exe' })]);
  });
});

describe('jeu manuel dans la bibliothèque', () => {
  const base: ManualGame = { id: 'manual:0123456789ab', title: 'Hades', path: 'C:\\Games\\Hades\\Hades.exe', addedAt: NOW.toISOString() };

  it('lance un programme dans son dossier et suit le temps de jeu de ce dossier', () => {
    const g = manualGameToGame(base, true);
    expect(g).toMatchObject({ id: 'manual:0123456789ab', platform: 'manual', platformId: '0123456789ab', title: 'Hades', installed: true, installPath: 'C:\\Games\\Hades', addedAt: NOW.toISOString(), playtimeMinutes: null });
    expect(g.launch?.play).toEqual({ exe: 'C:\\Games\\Hades\\Hades.exe', cwd: 'C:\\Games\\Hades' });
    expect(validateLaunchCommand(g.launch?.play)).toEqual(g.launch?.play);
  });

  it('ouvre un raccourci, et ne suit un dossier que si sa cible est connue', () => {
    const lnk = manualGameToGame({ ...base, path: 'C:\\Users\\Moi\\Desktop\\Hades.lnk', target: 'C:\\Games\\Hades\\Hades.exe' }, true);
    expect(lnk.launch?.play).toEqual({ open: 'C:\\Users\\Moi\\Desktop\\Hades.lnk' });
    expect(lnk.installPath).toBe('C:\\Games\\Hades');
    const url = manualGameToGame({ ...base, path: 'C:\\Users\\Moi\\Desktop\\Hades.url' }, false);
    expect(url).toMatchObject({ installed: false });
    expect(url.installPath).toBeUndefined();
    expect(validateLaunchCommand(url.launch?.play)).toEqual(url.launch?.play);
  });

  it('suit une appli Mac par son paquet .app', () => {
    const app = manualGameToGame({ ...base, path: '/Applications/Celeste.app' }, true);
    expect(app.launch?.play).toEqual({ open: '/Applications/Celeste.app' });
    expect(app.installPath).toBe('/Applications/Celeste.app');
  });
});

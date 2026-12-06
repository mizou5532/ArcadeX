import { describe, expect, it, vi } from 'vitest';
import type { Game } from '@shared/types';
import { detectRunningSteamAppId, isSteamRunning, launchUrl, parseRunningAppId, parseSteamIo, runningProcesses, steamIo, storeUrl, trackedGameFromProcesses } from '../../src/main/launcher';

const base: Omit<Game, 'id' | 'platform' | 'platformId' | 'title'> = {
  installed: true, playtimeMinutes: null, lastPlayed: null, achievements: null, art: {}, meta: null,
  collections: [], favorite: false, update: null,
};
const steamGame: Game = { ...base, id: 'steam:367520', platform: 'steam', platformId: '367520', title: 'Hollow Knight' };
const epicGame: Game = {
  ...base, id: 'epic:app', platform: 'epic', platformId: 'app', title: 'Jeu Epic',
  epic: { namespace: 'ns', catalogItemId: 'cat', appName: 'app' },
};

describe('launchUrl', () => {
  it('builds Steam protocol urls', () => {
    expect(launchUrl(steamGame, 'play')).toBe('steam://rungameid/367520');
    expect(launchUrl(steamGame, 'install')).toBe('steam://install/367520');
    expect(launchUrl(steamGame, 'update')).toBe('steam://validate/367520');
    expect(launchUrl(steamGame, 'update', { steamUpdate: 'downloads' })).toBe('steam://open/downloads');
  });
  it('builds Epic launcher urls', () => {
    expect(launchUrl(epicGame, 'install')).toBe('com.epicgames.launcher://apps/ns%3Acat%3Aapp?action=install');
    expect(launchUrl(epicGame, 'play')).toBe('com.epicgames.launcher://apps/ns%3Acat%3Aapp?action=launch&silent=true');
    expect(launchUrl(epicGame, 'update')).toBe('com.epicgames.launcher://apps/ns%3Acat%3Aapp?action=launch&silent=true');
  });
  it('rejects an Epic game without launcher ids', () => {
    expect(() => launchUrl({ ...epicGame, epic: undefined }, 'play')).toThrow();
  });
});

describe('storeUrl', () => {
  it('points to the Steam store page or an Epic store search', () => {
    expect(storeUrl(steamGame)).toBe('https://store.steampowered.com/app/367520/');
    expect(storeUrl(epicGame)).toBe('https://store.epicgames.com/fr/browse?q=Jeu%20Epic');
    const xbox: Game = { ...base, id: 'xbox:Microsoft.624F8B84B80', platform: 'xbox', platformId: 'Microsoft.624F8B84B80', title: 'Forza Horizon 5', launch: { store: 'https://www.xbox.com/fr-CA/games/store/-/9NKX70BBCDRN' } };
    expect(storeUrl(xbox)).toBe('https://www.xbox.com/fr-CA/games/store/-/9NKX70BBCDRN');
    expect(storeUrl({ ...xbox, launch: {} })).toBeNull();
    expect(storeUrl({ ...xbox, launch: { store: 'http://www.xbox.com/x' } })).toBeNull();
    expect(storeUrl({ ...xbox, launch: { store: 'javascript:alert(1)' } })).toBeNull();
    expect(storeUrl({ ...xbox, launch: { store: 'https://www.xbox.com/a b' } })).toBeNull();
  });
});

describe('isSteamRunning', () => {
  it('is false outside Windows without spawning anything', async () => {
    const run = vi.fn();
    expect(await isSteamRunning('linux', run)).toBe(false);
    expect(run).not.toHaveBeenCalled();
  });
  it('reads tasklist output on Windows', async () => {
    const run = vi.fn(async () => 'steam.exe                    1234 Console                    1     45 000 Ko');
    expect(await isSteamRunning('win32', run)).toBe(true);
    expect(run).toHaveBeenCalledWith('tasklist', ['/FI', 'IMAGENAME eq steam.exe', '/NH']);
    expect(await isSteamRunning('win32', async () => 'INFO: Aucune tâche en service ne correspond aux critères spécifiés.')).toBe(false);
    expect(await isSteamRunning('win32', async () => { throw new Error('boom'); })).toBe(false);
  });
});

describe('detectRunningSteamAppId (n° 42)', () => {
  it('parses REG_DWORD hex or decimal RunningAppID and returns null for 0', () => {
    expect(parseRunningAppId('    RunningAppID    REG_DWORD    0x59b68')).toBe('367464');
    expect(parseRunningAppId('    RunningAppID    REG_DWORD    0x0')).toBeNull();
    expect(parseRunningAppId('    RunningAppID    REG_DWORD    1245620')).toBe('1245620');
    expect(parseRunningAppId('no match')).toBeNull();
  });

  it('queries Windows registry and returns null off Windows', async () => {
    const run = vi.fn(async () => '    RunningAppID    REG_DWORD    0x1301f4');
    expect(await detectRunningSteamAppId('linux', run)).toBeNull();
    expect(run).not.toHaveBeenCalled();
    expect(await detectRunningSteamAppId('win32', run)).toBe('1245684');
  });
});

describe('trackedGameFromProcesses (A2, connecteurs)', () => {
  const games = [
    { id: 'epic:a', installPath: 'D:\\Epic Games\\Jeu' },
    { id: 'epic:b', installPath: 'D:\\Epic Games\\Jeu Deux\\' },
    { id: 'epic:racine', installPath: 'D:\\' },
    { id: 'epic:sans' },
    { id: 'riot:valorant', installPath: 'C:\\Riot Games\\VALORANT\\live', launch: { processNames: ['VALORANT-Win64-Shipping'] } },
  ];
  /** Programmes vus avec leur chemin (nom = fichier sans « .exe »). */
  const at = (...paths: string[]) => paths.map((p) => ({ name: p.split(/[\\/]/).pop()!.replace(/\.exe$/i, ''), path: p }));

  it('trouve le jeu dont le dossier contient un programme en cours, sans confondre les préfixes', () => {
    expect(trackedGameFromProcesses(at('d:/epic games/jeu deux/bin/x.exe'), games)).toBe('epic:b');
    expect(trackedGameFromProcesses(at('D:\\Epic Games\\Jeu\\Jeu.exe'), games)).toBe('epic:a');
    expect(trackedGameFromProcesses(at('D:\\Autre\\x.exe', 'C:\\Windows\\explorer.exe'), games)).toBeNull();
  });

  it('le dossier le plus long gagne, dans n’importe quel ordre', () => {
    const nested = [{ id: 'gog:outer', installPath: 'D:\\Jeux\\Outer' }, { id: 'gog:inner', installPath: 'D:\\Jeux\\Outer\\Inner' }];
    expect(trackedGameFromProcesses(at('D:\\Jeux\\Outer\\Inner\\x.exe'), nested)).toBe('gog:inner');
    expect(trackedGameFromProcesses(at('D:\\Jeux\\Outer\\Inner\\x.exe'), [...nested].reverse())).toBe('gog:inner');
    expect(trackedGameFromProcesses(at('D:\\Jeux\\Outer\\x.exe'), nested)).toBe('gog:outer');
  });

  it('reconnaît un programme par son nom quand son chemin est illisible', () => {
    expect(trackedGameFromProcesses([{ name: 'valorant-win64-shipping' }], games)).toBe('riot:valorant');
    expect(trackedGameFromProcesses([{ name: 'VALORANT-Win64-Shipping.exe' }], games)).toBe('riot:valorant');
    expect(trackedGameFromProcesses([{ name: 'VALORANT' }, { name: 'explorer', path: 'C:\\Windows\\explorer.exe' }], games)).toBeNull();
  });

  it('préfère un dossier reconnu au seul nom d’un programme', () => {
    expect(trackedGameFromProcesses([{ name: 'VALORANT-Win64-Shipping' }, ...at('D:\\Epic Games\\Jeu\\Jeu.exe')], games)).toBe('epic:a');
  });
});

describe('runningProcesses', () => {
  it('lit le nom et le chemin de chaque programme (Windows), le nom seul quand le chemin est protégé', async () => {
    const listing = 'explorer\tC:\\Windows\\explorer.exe\r\nVALORANT-Win64-Shipping\t\r\n\r\nSystem\t\nHades\tD:\\Jeux vidéo\\Hades\\Hades.exe';
    const run = vi.fn(async () => `${Buffer.from(listing, 'utf8').toString('base64')}\r\n`);
    expect(await runningProcesses('win32', run)).toEqual([
      { name: 'explorer', path: 'C:\\Windows\\explorer.exe' },
      { name: 'VALORANT-Win64-Shipping' },
      { name: 'System' },
      { name: 'Hades', path: 'D:\\Jeux vidéo\\Hades\\Hades.exe' },
    ]);
    const [cmd, args] = run.mock.calls[0] as unknown as [string, string[]];
    expect(cmd).toBe('powershell.exe');
    expect(args.slice(0, 3)).toEqual(['-NoProfile', '-NonInteractive', '-EncodedCommand']);
    expect(Buffer.from(args[3], 'base64').toString('utf16le')).toContain('Get-Process');
  });

  it('rend une liste vide en cas d’échec, et ne lance rien hors Windows et Mac', async () => {
    expect(await runningProcesses('win32', async () => { throw new Error('x'); })).toEqual([]);
    const run = vi.fn(async () => 'x');
    expect(await runningProcesses('linux', run)).toEqual([]);
    expect(run).not.toHaveBeenCalled();
  });
});

describe('steamIo', () => {
  it('lit les compteurs de Steam et du réseau (Windows), null ailleurs ou en cas d\'échec', async () => {
    expect(parseSteamIo('123 456 789\r\n')).toEqual({ read: 123, write: 456, net: 789 });
    expect(parseSteamIo('123 456 0')).toEqual({ read: 123, write: 456 });
    expect(parseSteamIo('')).toBeNull();
    const run = vi.fn(async () => '10 20 30\r\n');
    expect(await steamIo('win32', run)).toEqual({ read: 10, write: 20, net: 30 });
    expect((run.mock.calls[0] as unknown as [string, string[]])[1]).toContain('-EncodedCommand');
    expect(await steamIo('win32', async () => { throw new Error('x'); })).toBeNull();
    expect(await steamIo('darwin', run)).toBeNull();
    expect(run).toHaveBeenCalledTimes(1);
  });
});

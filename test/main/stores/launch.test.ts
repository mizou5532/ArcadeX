import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { isAllowedLaunchUrl, runLaunchCommand, storeLaunchCommand, validateLaunchCommand, type LaunchDeps } from '../../../src/main/stores/launch';
import { exeCommand, slugId, storeGame } from '../../../src/main/stores/game';

describe('adresses de lancement autorisées', () => {
  it('accepte les lanceurs connus', () => {
    for (const url of [
      'uplay://launch/5059/0',
      'amazon-games://play/amzn1.adg.product.6c3a8a6e-1b2c',
      'goggalaxy://openGameView/1207658930',
      'origin2://game/launch?offerIds=1026023',
      'battlenet://Pro',
      'msxbox://game/?productId=9NKX70BBCDRN',
      'ms-settings:gaming-gamebar',
      'steam://rungameid/570',
      'com.epicgames.launcher://apps/x%3Ay%3Az?action=launch&silent=true',
    ]) expect(isAllowedLaunchUrl(url), url).toBe(true);
  });

  it('refuse tout le reste, y compris des espaces glissés dans une adresse permise', () => {
    for (const url of ['javascript:alert(1)', 'file:///C:/Windows/System32/calc.exe', 'https://example.com', 'shell:startup', 'uplay://launch/5059/0 & calc', 'uplay://x\n', '', 'pas une adresse']) {
      expect(isAllowedLaunchUrl(url), url).toBe(false);
    }
    expect(isAllowedLaunchUrl(42 as unknown as string)).toBe(false);
  });
});

describe('vérification d’une commande de lancement (cache possiblement modifié)', () => {
  it('garde une adresse permise ou un programme au chemin absolu', () => {
    expect(validateLaunchCommand({ url: 'uplay://launch/5059/0' })).toEqual({ url: 'uplay://launch/5059/0' });
    expect(validateLaunchCommand({ exe: 'C:\\g\\g.exe', args: ['-x'] })).toEqual({ exe: 'C:\\g\\g.exe', args: ['-x'] });
    expect(validateLaunchCommand({ exe: 'D:/Riot Games/Riot Client/RiotClientServices.exe', args: ['--launch-product=valorant'], cwd: 'D:/Riot Games' })).toEqual({
      exe: 'D:/Riot Games/Riot Client/RiotClientServices.exe',
      args: ['--launch-product=valorant'],
      cwd: 'D:/Riot Games',
    });
    expect(validateLaunchCommand({ exe: '/Users/Shared/Riot Games/Riot Client.app/Contents/MacOS/RiotClientServices' })).toEqual({ exe: '/Users/Shared/Riot Games/Riot Client.app/Contents/MacOS/RiotClientServices' });
    expect(validateLaunchCommand({ open: 'C:\\Users\\moi\\Desktop\\Hades.lnk' })).toEqual({ open: 'C:\\Users\\moi\\Desktop\\Hades.lnk' });
    expect(validateLaunchCommand({ open: '/Applications/Hades.app' })).toEqual({ open: '/Applications/Hades.app' });
  });

  it('refuse les commandes douteuses', () => {
    for (const cmd of [
      { url: 'javascript:x' },
      { exe: 'game.exe' },
      { exe: 'C:\\g\\script.bat' },
      { exe: 'C:\\g\\g.exe', args: ['ok', 3] },
      { exe: 'C:\\g\\g.exe', args: 'pas une liste' },
      { exe: 'C:\\g\\g.exe', args: ['a\u0000b'] },
      { exe: 'C:\\g\\g.exe', cwd: 'relatif' },
      { exe: '\\\\serveur\\partage\\g.exe' },
      { open: 'Hades.lnk' },
      { open: 'C:\\x\\virus.bat' },
      { open: 'C:\\x\\notes.txt' },
      { exe: 'C:\\g\\g.exe', args: Array.from({ length: 40 }, () => 'x') },
      {},
      null,
      'uplay://launch/1/0',
    ]) expect(validateLaunchCommand(cmd), JSON.stringify(cmd)).toBeNull();
  });
});

function fakeDeps(spawnOutcome: 'spawn' | 'error' = 'spawn') {
  const child = Object.assign(new EventEmitter(), { unref: vi.fn() });
  const deps: LaunchDeps = {
    openExternal: vi.fn(async () => undefined),
    openPath: vi.fn(async () => ''),
    spawn: vi.fn(() => {
      queueMicrotask(() => (spawnOutcome === 'spawn' ? child.emit('spawn') : child.emit('error', new Error('ENOENT'))));
      return child;
    }),
  };
  return { deps, child };
}

describe('exécution d’une commande de lancement', () => {
  it('ouvre une adresse avec le système', async () => {
    const { deps } = fakeDeps();
    await runLaunchCommand({ url: 'uplay://launch/5059/0' }, deps);
    expect(deps.openExternal).toHaveBeenCalledWith('uplay://launch/5059/0');
    expect(deps.spawn).not.toHaveBeenCalled();
  });

  it('démarre un programme détaché, avec ses arguments et son dossier', async () => {
    const { deps, child } = fakeDeps();
    await runLaunchCommand({ exe: 'C:\\Riot\\RiotClientServices.exe', args: ['--launch-product=valorant', '--launch-patchline=live'], cwd: 'C:\\Riot' }, deps);
    expect(deps.spawn).toHaveBeenCalledWith('C:\\Riot\\RiotClientServices.exe', ['--launch-product=valorant', '--launch-patchline=live'], expect.objectContaining({ cwd: 'C:\\Riot', detached: true, stdio: 'ignore' }));
    expect(child.unref).toHaveBeenCalled();
  });

  it('échoue si le programme ne démarre pas', async () => {
    const { deps } = fakeDeps('error');
    await expect(runLaunchCommand({ exe: 'C:\\absent\\jeu.exe' }, deps)).rejects.toThrow('ENOENT');
  });

  it('ouvre un raccourci, et échoue si le système le refuse', async () => {
    const { deps } = fakeDeps();
    await runLaunchCommand({ open: 'C:\\Jeux\\Hades.lnk' }, deps);
    expect(deps.openPath).toHaveBeenCalledWith('C:\\Jeux\\Hades.lnk');
    deps.openPath = vi.fn(async () => 'Fichier introuvable');
    await expect(runLaunchCommand({ open: 'C:\\Jeux\\Hades.lnk' }, deps)).rejects.toThrow('Fichier introuvable');
  });

  it('refuse sans rien exécuter une commande non conforme', async () => {
    const { deps } = fakeDeps();
    await expect(runLaunchCommand({ url: 'javascript:alert(1)' }, deps)).rejects.toThrow('launch-refused');
    await expect(runLaunchCommand({ exe: 'calc.exe' } as never, deps)).rejects.toThrow('launch-refused');
    expect(deps.openExternal).not.toHaveBeenCalled();
    expect(deps.spawn).not.toHaveBeenCalled();
  });
});

describe('jeu trouvé par un connecteur', () => {
  it('compose l’identifiant et part d’un temps de jeu inconnu', () => {
    const g = storeGame('riot', 'valorant', 'VALORANT', { installPath: 'C:\\Riot Games\\VALORANT\\live' });
    expect(g).toMatchObject({ id: 'riot:valorant', platform: 'riot', platformId: 'valorant', title: 'VALORANT', installed: true, playtimeMinutes: null, lastPlayed: null, installPath: 'C:\\Riot Games\\VALORANT\\live', collections: [], favorite: false, update: null });
  });

  it('remplace les caractères qu’un identifiant ne peut pas porter', () => {
    expect(storeGame('rockstar', 'Grand Theft Auto V', 'Grand Theft Auto V').id).toBe('rockstar:Grand-Theft-Auto-V');
    expect(storeGame('ea', 'x'.repeat(200), 'Long').platformId).toHaveLength(120);
  });

  it('fabrique un identifiant lisible à partir d’un titre', () => {
    expect(slugId('Battlefield™ 1')).toBe('battlefield-1');
    expect(slugId('L.A. Noire')).toBe('l-a-noire');
    expect(slugId('  Pokémon : Édition Œuf  ')).toBe('pokemon-edition-uf');
    expect(slugId('™')).toBe('');
  });

  it('écrit une commande de programme sans arguments ni dossier vides', () => {
    expect(exeCommand('C:\\Jeux\\x.exe')).toEqual({ exe: 'C:\\Jeux\\x.exe' });
    expect(exeCommand('C:\\Jeux\\x.exe', [])).toEqual({ exe: 'C:\\Jeux\\x.exe' });
    expect(exeCommand('C:\\Jeux\\x.exe', ['-a'], 'C:\\Jeux')).toEqual({ exe: 'C:\\Jeux\\x.exe', args: ['-a'], cwd: 'C:\\Jeux' });
  });
});

describe('commande d’un jeu des connecteurs pour une action', () => {
  const ac = storeGame('ubisoft', '13504', "Assassin's Creed Valhalla", {
    launch: { play: { url: 'uplay://launch/13504/0' }, install: { url: 'uplay://install/13504' }, uninstall: { url: 'uplay://uninstall/13504' } },
  });

  it('prend la commande de l’action demandée, vérifiée', () => {
    expect(storeLaunchCommand(ac, 'play')).toEqual({ url: 'uplay://launch/13504/0' });
    expect(storeLaunchCommand(ac, 'install')).toEqual({ url: 'uplay://install/13504' });
    expect(storeLaunchCommand(ac, 'uninstall')).toEqual({ url: 'uplay://uninstall/13504' });
  });

  it('rejette une action sans commande (« no-launch ») et une commande douteuse (« launch-refused »)', () => {
    expect(() => storeLaunchCommand(ac, 'update')).toThrow(/^no-launch$/);
    expect(() => storeLaunchCommand(storeGame('ea', 'x', 'X'), 'play')).toThrow(/^no-launch$/);
    expect(() => storeLaunchCommand(storeGame('gog', '1', 'Y', { launch: { play: { exe: 'C:\\x.bat' } } }), 'play')).toThrow(/^launch-refused$/);
  });

  it('jeu Xbox joué seulement sur console : Jouer et Installer l’expliquent (« console-only »)', () => {
    const halo = storeGame('xbox', 't1144039928', 'Halo MCC', { installed: false, xbox: { titleId: '1144039928', consoleOnly: true } });
    expect(() => storeLaunchCommand(halo, 'play')).toThrow(/^console-only$/);
    expect(() => storeLaunchCommand(halo, 'install')).toThrow(/^console-only$/);
    const pc = storeGame('xbox', 't1', 'PC', { installed: false, xbox: { titleId: '1' }, launch: { install: { url: 'msxbox://game/?productId=9NKX70BBCDRN' } } });
    expect(storeLaunchCommand(pc, 'install')).toEqual({ url: 'msxbox://game/?productId=9NKX70BBCDRN' });
  });
});

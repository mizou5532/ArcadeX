import { describe, expect, it } from 'vitest';
import { detectGog, parseGogInfo } from '../../../src/main/stores/gog';
import { validateLaunchCommand } from '../../../src/main/stores/launch';
import type { UninstallEntry } from '../../../src/main/stores/registry';
import { fakeEnv } from './fake-env';

const WITCHER = 'D:\\GOG Games\\The Witcher 3 Wild Hunt GOTY';
const WITCHER_INFO = JSON.stringify({
  gameId: '1207658930',
  name: 'The Witcher 3: Wild Hunt - Game of the Year Edition',
  playTasks: [
    { category: 'document', name: 'Manuel', path: 'manual.pdf', type: 'FileTask' },
    { category: 'game', isPrimary: true, name: 'The Witcher 3', path: 'bin\\x64\\witcher3.exe', type: 'FileTask', arguments: '-net "mode lan"', workingDir: 'bin\\x64' },
    { category: 'tool', name: 'REDkit', path: 'redkit\\redkit.exe', type: 'FileTask' },
    { category: 'document', link: 'https://support.gog.com', name: 'Support', type: 'URLTask' },
  ],
});

const witcherEntry: UninstallEntry = {
  key: '1207658930_is1',
  hive: 'HKLM32',
  displayName: 'The Witcher 3: Wild Hunt - Game of the Year Edition',
  publisher: 'GOG.com',
  installLocation: `${WITCHER}\\`,
  uninstallString: `"${WITCHER}\\unins000.exe"`,
};

describe('goggame-<id>.info', () => {
  it('prend la tâche principale du jeu', () => {
    expect(parseGogInfo(WITCHER_INFO)).toEqual({
      gameId: '1207658930',
      name: 'The Witcher 3: Wild Hunt - Game of the Year Edition',
      play: { path: 'bin\\x64\\witcher3.exe', arguments: '-net "mode lan"', workingDir: 'bin\\x64' },
    });
  });

  it('se rabat sur la première tâche « jeu », et rend null si le fichier est abîmé', () => {
    const info = JSON.stringify({ gameId: 1207664643, name: 'Hollow Knight', playTasks: [{ category: 'game', path: 'hollow_knight.exe', type: 'FileTask' }] });
    expect(parseGogInfo(info)).toEqual({ gameId: '1207664643', name: 'Hollow Knight', play: { path: 'hollow_knight.exe' } });
    expect(parseGogInfo(JSON.stringify({ name: 'Sans tâche' }))).toEqual({ name: 'Sans tâche' });
    expect(parseGogInfo('{abîmé')).toBeNull();
    expect(parseGogInfo('[1, 2]')).toBeNull();
  });
});

describe('détection des jeux GOG', () => {
  it('lance The Witcher 3 par son programme, dans son dossier de travail', async () => {
    const env = fakeEnv({
      files: { [`${WITCHER}\\goggame-1207658930.info`]: WITCHER_INFO, [`${WITCHER}\\bin\\x64\\witcher3.exe`]: 'x' },
      registry: { uninstall: [witcherEntry], launchers: { gogGalaxy: 'C:\\Program Files (x86)\\GOG Galaxy' } },
    });
    const scan = await detectGog(env);
    expect(scan.detected).toBe(true);
    const w3 = scan.games[0];
    expect(w3).toMatchObject({ id: 'gog:1207658930', platform: 'gog', title: 'The Witcher 3: Wild Hunt - Game of the Year Edition', installed: true, installPath: WITCHER });
    expect(w3.launch?.play).toEqual({ exe: `${WITCHER}\\bin\\x64\\witcher3.exe`, args: ['-net', 'mode lan'], cwd: `${WITCHER}\\bin\\x64` });
    expect(w3.launch?.install).toEqual({ url: 'goggalaxy://openGameView/1207658930' });
    expect(w3.launch?.uninstall).toEqual({ exe: `${WITCHER}\\unins000.exe` });
    for (const cmd of [w3.launch?.play, w3.launch?.install, w3.launch?.uninstall]) expect(validateLaunchCommand(cmd)).toEqual(cmd);
  });

  it('lit la clé GOG.com\\Games quand il n’y a pas de fichier .info', async () => {
    const env = fakeEnv({
      files: { 'C:\\GOG Games\\Cyberpunk 2077\\bin\\x64\\Cyberpunk2077.exe': 'x' },
      registry: {
        gogGames: [
          { id: '1423049311', name: 'Cyberpunk 2077', path: 'C:\\GOG Games\\Cyberpunk 2077', exe: 'C:\\GOG Games\\Cyberpunk 2077\\bin\\x64\\Cyberpunk2077.exe', launchParam: '--launcher-skip', workingDir: 'C:\\GOG Games\\Cyberpunk 2077\\bin\\x64' },
        ],
      },
    });
    const [cp] = (await detectGog(env)).games;
    expect(cp).toMatchObject({ id: 'gog:1423049311', title: 'Cyberpunk 2077', installed: true, installPath: 'C:\\GOG Games\\Cyberpunk 2077' });
    expect(cp.launch?.play).toEqual({ exe: 'C:\\GOG Games\\Cyberpunk 2077\\bin\\x64\\Cyberpunk2077.exe', args: ['--launcher-skip'], cwd: 'C:\\GOG Games\\Cyberpunk 2077\\bin\\x64' });
  });

  it('démarre dans le dossier du programme quand la tâche n’en donne pas', async () => {
    const env = fakeEnv({
      files: { 'C:\\GOG Games\\Hollow Knight\\goggame-1207664643.info': JSON.stringify({ name: 'Hollow Knight', playTasks: [{ category: 'game', path: 'hollow_knight.exe', type: 'FileTask' }] }) },
      registry: { uninstall: [{ key: '1207664643_is1', hive: 'HKLM32', displayName: 'Hollow Knight', publisher: 'GOG.com', installLocation: 'C:\\GOG Games\\Hollow Knight' }] },
    });
    const [hk] = (await detectGog(env)).games;
    expect(hk.launch?.play).toEqual({ exe: 'C:\\GOG Games\\Hollow Knight\\hollow_knight.exe', cwd: 'C:\\GOG Games\\Hollow Knight' });
  });

  it('passe par GOG Galaxy si aucun programme n’est connu, et garde un jeu au dossier disparu', async () => {
    const env = fakeEnv({
      files: { 'C:\\GOG Games\\Old Game\\goggame-1207660000.info': JSON.stringify({ name: 'Old Game', playTasks: [{ isPrimary: true, path: 'DOSBOX\\start.bat', type: 'FileTask' }] }) },
      registry: {
        uninstall: [
          { key: '1207660000_is1', hive: 'HKLM32', displayName: 'Old Game', publisher: 'GOG.com', installLocation: 'C:\\GOG Games\\Old Game' },
          { key: '1207661111_is1', hive: 'HKLM32', displayName: 'Gone Game', publisher: 'GOG.com', installLocation: 'C:\\GOG Games\\Gone Game' },
        ],
      },
    });
    const scan = await detectGog(env);
    const old = scan.games.find((g) => g.id === 'gog:1207660000')!;
    expect(old.launch?.play).toEqual({ url: 'goggalaxy://openGameView/1207660000' });
    expect(scan.games.find((g) => g.id === 'gog:1207661111')).toMatchObject({ title: 'Gone Game', installed: false });
  });

  it('fusionne la clé GOG.com\\Games et l’entrée de désinstallation d’un même jeu', async () => {
    const env = fakeEnv({
      files: { [`${WITCHER}\\goggame-1207658930.info`]: WITCHER_INFO },
      registry: { uninstall: [witcherEntry], gogGames: [{ id: '1207658930', name: 'The Witcher 3', path: WITCHER }] },
    });
    expect((await detectGog(env)).games).toHaveLength(1);
  });

  it('ignore les installeurs d’autres éditeurs et les identifiants douteux', async () => {
    const env = fakeEnv({
      registry: {
        uninstall: [
          { key: '12345_is1', hive: 'HKLM', displayName: 'Autre logiciel', publisher: 'Contoso', installLocation: 'C:\\Contoso' },
          { key: 'abc_is1', hive: 'HKLM', displayName: 'Douteux', publisher: 'GOG.com', installLocation: 'C:\\x' },
        ],
      },
    });
    expect(await detectGog(env)).toEqual({ games: [], detected: false });
  });

  it('ne trouve rien avec un registre vide, ni hors Windows', async () => {
    expect(await detectGog(fakeEnv())).toEqual({ games: [], detected: false });
    expect(await detectGog(fakeEnv({ platform: 'darwin', registry: { uninstall: [witcherEntry] } }))).toEqual({ games: [], detected: false });
  });
});

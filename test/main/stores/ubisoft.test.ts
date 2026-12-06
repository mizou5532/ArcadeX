import { describe, expect, it } from 'vitest';
import { detectUbisoft } from '../../../src/main/stores/ubisoft';
import { validateLaunchCommand } from '../../../src/main/stores/launch';
import { fakeEnv } from './fake-env';

const VALHALLA = "D:\\Ubisoft\\Assassin's Creed Valhalla";

describe('détection des jeux Ubisoft Connect', () => {
  it('trouve Assassin’s Creed Valhalla et le lance par uplay://', async () => {
    const env = fakeEnv({
      files: { [`${VALHALLA}\\ACValhalla.exe`]: 'x' },
      registry: {
        launchers: { ubisoft: 'C:\\Program Files (x86)\\Ubisoft\\Ubisoft Game Launcher\\' },
        ubisoftInstalls: [{ id: '5059', installDir: "D:/Ubisoft/Assassin's Creed Valhalla/" }],
        uninstall: [{ key: 'Uplay Install 5059', hive: 'HKLM32', displayName: "Assassin's Creed® Valhalla", installLocation: VALHALLA }],
      },
    });
    const scan = await detectUbisoft(env);
    expect(scan.detected).toBe(true);
    expect(scan.games).toHaveLength(1);
    const ac = scan.games[0];
    expect(ac).toMatchObject({ id: 'ubisoft:5059', platform: 'ubisoft', title: "Assassin's Creed® Valhalla", installed: true, installPath: VALHALLA, playtimeMinutes: null });
    expect(ac.launch).toEqual({ play: { url: 'uplay://launch/5059/0' }, install: { url: 'uplay://install/5059' }, uninstall: { url: 'uplay://uninstall/5059' } });
    for (const cmd of [ac.launch?.play, ac.launch?.install, ac.launch?.uninstall]) expect(validateLaunchCommand(cmd)).toEqual(cmd);
  });

  it('nomme d’après le dossier sans entrée de désinstallation, et marque un dossier disparu non installé', async () => {
    const env = fakeEnv({
      registry: { ubisoftInstalls: [{ id: '635', installDir: "C:/Program Files (x86)/Ubisoft/Ubisoft Game Launcher/games/Tom Clancy's Rainbow Six Siege" }] },
    });
    const scan = await detectUbisoft(env);
    expect(scan.detected).toBe(true);
    expect(scan.games[0]).toMatchObject({ id: 'ubisoft:635', title: "Tom Clancy's Rainbow Six Siege", installed: false });
  });

  it('écarte un identifiant qui n’est pas un nombre', async () => {
    const env = fakeEnv({
      registry: {
        ubisoftInstalls: [
          { id: '../evil', installDir: 'C:/x' },
          { id: '46', installDir: 'C:/Games/Far Cry 3' },
        ],
      },
    });
    expect((await detectUbisoft(env)).games.map((g) => g.id)).toEqual(['ubisoft:46']);
  });

  it('voit Ubisoft Connect installé sans aucun jeu', async () => {
    expect(await detectUbisoft(fakeEnv({ registry: { launchers: { ubisoft: 'C:\\Ubisoft' } } }))).toEqual({ games: [], detected: true });
  });

  it('ne trouve rien avec un registre vide, ni hors Windows', async () => {
    expect(await detectUbisoft(fakeEnv())).toEqual({ games: [], detected: false });
    expect(await detectUbisoft(fakeEnv({ platform: 'darwin', registry: { ubisoftInstalls: [{ id: '46', installDir: '/x' }] } }))).toEqual({ games: [], detected: false });
  });
});

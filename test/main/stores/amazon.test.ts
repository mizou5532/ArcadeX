import { describe, expect, it } from 'vitest';
import { detectAmazon } from '../../../src/main/stores/amazon';
import { validateLaunchCommand } from '../../../src/main/stores/launch';
import type { UninstallEntry } from '../../../src/main/stores/registry';
import { fakeEnv } from './fake-env';

const REMOVER = 'C:\\Users\\Moi\\AppData\\Local\\Amazon Games\\App\\Amazon Game Remover.exe';
const QUAKE_ID = 'amzn1.adg.product.11111111-2222-3333-4444-555555555555';
const QUAKE = 'C:\\Amazon Games\\Library\\Quake';

const quakeEntry: UninstallEntry = {
  key: 'AmazonGames/Quake',
  hive: 'HKCU',
  displayName: 'Quake',
  publisher: 'id Software',
  installLocation: QUAKE,
  uninstallString: `"${REMOVER}" -m Game -p ${QUAKE_ID}`,
};
const amazonApp: UninstallEntry = {
  key: 'Amazon Games',
  hive: 'HKCU',
  displayName: 'Amazon Games',
  publisher: 'Amazon.com Services, Inc.',
  uninstallString: '"C:\\Users\\Moi\\AppData\\Local\\Amazon Games\\Uninstall Amazon Games.exe"',
};

describe('détection des jeux Amazon Games', () => {
  it('trouve Quake par la commande du désinstalleur Amazon et le lance par amazon-games://', async () => {
    const env = fakeEnv({ files: { [`${QUAKE}\\Quake.exe`]: 'x' }, registry: { uninstall: [quakeEntry, amazonApp] } });
    const scan = await detectAmazon(env);
    expect(scan.detected).toBe(true);
    expect(scan.games).toHaveLength(1);
    const quake = scan.games[0];
    expect(quake).toMatchObject({ id: `amazon:${QUAKE_ID}`, platform: 'amazon', title: 'Quake', installed: true, installPath: QUAKE });
    expect(quake.launch?.play).toEqual({ url: `amazon-games://play/${QUAKE_ID}` });
    expect(quake.launch?.uninstall).toEqual({ exe: REMOVER, args: ['-m', 'Game', '-p', QUAKE_ID] });
    for (const cmd of [quake.launch?.play, quake.launch?.uninstall]) expect(validateLaunchCommand(cmd)).toEqual(cmd);
  });

  it('marque non installé un jeu dont le dossier a disparu', async () => {
    const [quake] = (await detectAmazon(fakeEnv({ registry: { uninstall: [quakeEntry] } }))).games;
    expect(quake.installed).toBe(false);
  });

  it('ignore une commande sans identifiant ou avec un identifiant douteux', async () => {
    const env = fakeEnv({
      registry: {
        uninstall: [
          { ...quakeEntry, key: 'a', uninstallString: `"${REMOVER}" -m Game` },
          { ...quakeEntry, key: 'b', uninstallString: `"${REMOVER}" -m Game -p "amzn1 & calc"` },
          { ...quakeEntry, key: 'c', uninstallString: `"C:\\Autre\\remover.exe" -m Game -p ${QUAKE_ID}` },
        ],
      },
    });
    expect(await detectAmazon(env)).toEqual({ games: [], detected: false });
  });

  it('voit l’appli Amazon Games sans jeu, et rien avec un registre vide ou hors Windows', async () => {
    expect(await detectAmazon(fakeEnv({ registry: { uninstall: [amazonApp] } }))).toEqual({ games: [], detected: true });
    expect(await detectAmazon(fakeEnv())).toEqual({ games: [], detected: false });
    expect(await detectAmazon(fakeEnv({ platform: 'darwin', registry: { uninstall: [quakeEntry] } }))).toEqual({ games: [], detected: false });
  });
});

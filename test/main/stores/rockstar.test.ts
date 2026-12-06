import { describe, expect, it } from 'vitest';
import { detectRockstar } from '../../../src/main/stores/rockstar';
import { validateLaunchCommand } from '../../../src/main/stores/launch';
import type { UninstallEntry } from '../../../src/main/stores/registry';
import { fakeEnv } from './fake-env';

const LAUNCHER_DIR = 'C:\\Program Files\\Rockstar Games\\Launcher';
const LAUNCHER = `${LAUNCHER_DIR}\\Launcher.exe`;
const GTA = 'D:\\Rockstar\\Grand Theft Auto V';
const RDR2 = 'D:\\Rockstar\\Red Dead Redemption 2';

const entry = (displayName: string, titleId: string, installLocation?: string): UninstallEntry => ({
  key: `{${titleId}}`,
  hive: 'HKLM32',
  displayName,
  publisher: 'Rockstar Games',
  ...(installLocation ? { installLocation } : {}),
  uninstallString: `"${LAUNCHER_DIR}\\uninstall.exe" -uninstall=${titleId}`,
});

function rockstarPc() {
  return fakeEnv({
    files: { [`${GTA}\\PlayGTAV.exe`]: 'x', [`${GTA}\\GTA5.exe`]: 'x', [`${RDR2}\\RDR2.exe`]: 'x', [LAUNCHER]: 'x', 'E:\\Bully\\Bully.exe': 'x' },
    registry: {
      launchers: { rockstar: LAUNCHER_DIR },
      rockstarGames: [
        { name: 'Grand Theft Auto V', installFolder: `${GTA}\\` },
        { name: 'Red Dead Redemption 2', installFolder: RDR2 },
        { name: 'Launcher', installFolder: LAUNCHER_DIR },
        { name: 'Rockstar Games Social Club', installFolder: 'C:\\Program Files\\Rockstar Games\\Social Club' },
        { name: 'L.A. Noire', installFolder: 'D:\\Rockstar\\L.A. Noire' },
      ],
      uninstall: [
        entry('Grand Theft Auto V', 'gta5', GTA),
        entry('Red Dead Redemption 2', 'rdr2', `${RDR2}\\`),
        entry('Bully: Scholarship Edition', 'bully', 'E:\\Bully'),
        entry('Rockstar Games Launcher', 'launcher', LAUNCHER_DIR),
        { key: 'Rockstar Games Social Club', hive: 'HKLM32', displayName: 'Rockstar Games Social Club', publisher: 'Rockstar Games', uninstallString: '"C:\\Program Files\\Rockstar Games\\Social Club\\uninstallRGSCRedistributable.exe"' },
      ],
    },
  });
}

describe('détection des jeux Rockstar Games', () => {
  it('lance GTA V par PlayGTAV.exe et Red Dead Redemption 2 par le lanceur Rockstar', async () => {
    const scan = await detectRockstar(rockstarPc());
    expect(scan.detected).toBe(true);
    const gta = scan.games.find((g) => g.id === 'rockstar:gta5')!;
    expect(gta).toMatchObject({ platform: 'rockstar', title: 'Grand Theft Auto V', installed: true, installPath: GTA });
    expect(gta.launch?.play).toEqual({ exe: `${GTA}\\PlayGTAV.exe`, cwd: GTA });
    expect(gta.launch?.uninstall).toEqual({ exe: `${LAUNCHER_DIR}\\uninstall.exe`, args: ['-uninstall=gta5'] });
    const rdr2 = scan.games.find((g) => g.id === 'rockstar:rdr2')!;
    expect(rdr2.launch?.play).toEqual({ exe: LAUNCHER, args: ['-launchTitleInFolder', RDR2] });
    for (const cmd of [gta.launch?.play, gta.launch?.uninstall, rdr2.launch?.play]) expect(validateLaunchCommand(cmd)).toEqual(cmd);
  });

  it('réunit la clé de registre et l’entrée de désinstallation, sans le lanceur ni le Social Club', async () => {
    const scan = await detectRockstar(rockstarPc());
    expect(scan.games.map((g) => g.id).sort()).toEqual(['rockstar:bully', 'rockstar:gta5', 'rockstar:l-a-noire', 'rockstar:rdr2']);
    expect(scan.games.find((g) => g.id === 'rockstar:bully')).toMatchObject({ title: 'Bully: Scholarship Edition', installed: true, installPath: 'E:\\Bully' });
    expect(scan.games.find((g) => g.id === 'rockstar:l-a-noire')).toMatchObject({ title: 'L.A. Noire', installed: false });
  });

  it('ne fabrique pas de commande quand le lanceur est introuvable', async () => {
    const env = fakeEnv({ files: { [`${RDR2}\\RDR2.exe`]: 'x' }, registry: { rockstarGames: [{ name: 'Red Dead Redemption 2', installFolder: RDR2 }] } });
    const [rdr2] = (await detectRockstar(env)).games;
    expect(rdr2).toMatchObject({ id: 'rockstar:red-dead-redemption-2', installed: true });
    expect(rdr2.launch?.play).toBeUndefined();
  });

  it('ne trouve rien avec un registre vide, ni hors Windows', async () => {
    expect(await detectRockstar(fakeEnv())).toEqual({ games: [], detected: false });
    expect(await detectRockstar(fakeEnv({ platform: 'darwin', registry: { rockstarGames: [{ name: 'GTA', installFolder: '/x' }] } }))).toEqual({ games: [], detected: false });
  });
});

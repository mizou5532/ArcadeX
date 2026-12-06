import { describe, expect, it } from 'vitest';
import { detectEa, parseInstallerData } from '../../../src/main/stores/ea';
import { validateLaunchCommand } from '../../../src/main/stores/launch';
import type { UninstallEntry } from '../../../src/main/stores/registry';
import { fakeEnv } from './fake-env';

const BF1 = 'D:\\EA\\Battlefield 1';
const BF1_DATA = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<DiPManifest version="4.0">
  <!-- <contentID>999</contentID> -->
  <contentIDs>
    <contentID>1026023</contentID>
    <contentID>1026500</contentID>
  </contentIDs>
  <gameTitles>
    <gameTitle locale="en_US">Battlefield™ 1</gameTitle>
    <gameTitle locale="fr_FR">Battlefield™ 1 &amp; Révolution</gameTitle>
  </gameTitles>
  <runtime>
    <launcher uid="bf1-trial">
      <filePath>[HKEY_LOCAL_MACHINE\\SOFTWARE\\EA Games\\Battlefield 1\\Install Dir]bf1_trial.exe</filePath>
      <trial>true</trial>
    </launcher>
    <launcher uid="bf1">
      <filePath>[HKEY_LOCAL_MACHINE\\SOFTWARE\\EA Games\\Battlefield 1\\Install Dir]bf1.exe</filePath>
      <parameters>-dataPath "Data Win"</parameters>
      <trial>false</trial>
    </launcher>
  </runtime>
</DiPManifest>`;

const bf1Entry: UninstallEntry = {
  key: '{BF1-GUID}',
  hive: 'HKLM32',
  displayName: 'Battlefield™ 1',
  publisher: 'Electronic Arts',
  installLocation: `${BF1}\\`,
  uninstallString: '"C:\\Program Files\\Common Files\\EAInstaller\\Battlefield 1\\Cleanup.exe" uninstall_game -autologging',
};
const eaApp: UninstallEntry = { key: 'EA app', hive: 'HKLM', displayName: 'EA app', publisher: 'Electronic Arts', installLocation: 'C:\\Program Files\\Electronic Arts\\EA Desktop' };

describe('installerdata.xml', () => {
  it('lit l’identifiant, le titre (français d’abord) et le programme hors version d’essai', () => {
    expect(parseInstallerData(BF1_DATA)).toEqual({
      contentId: '1026023',
      title: 'Battlefield™ 1 & Révolution',
      filePath: '[HKEY_LOCAL_MACHINE\\SOFTWARE\\EA Games\\Battlefield 1\\Install Dir]bf1.exe',
      parameters: '-dataPath "Data Win"',
    });
  });

  it('comprend l’ancien format (localeInfo / title) et un fichier sans programme', () => {
    const old = '<game manifestVersion="2.0"><metadata><localeInfo locale="en_US"><title>Mass Effect™ 2</title></localeInfo></metadata><contentIDs><contentID>70377</contentID></contentIDs></game>';
    expect(parseInstallerData(old)).toEqual({ contentId: '70377', title: 'Mass Effect™ 2' });
    expect(parseInstallerData('pas du xml')).toEqual({});
  });
});

describe('détection des jeux EA app', () => {
  it('trouve Battlefield 1 et le lance par son programme (l’EA app démarre d’elle-même)', async () => {
    const env = fakeEnv({
      files: { [`${BF1}\\__Installer\\installerdata.xml`]: BF1_DATA, [`${BF1}\\bf1.exe`]: 'x' },
      registry: { uninstall: [bf1Entry, eaApp] },
    });
    const scan = await detectEa(env);
    expect(scan.detected).toBe(true);
    expect(scan.games).toHaveLength(1);
    const bf1 = scan.games[0];
    expect(bf1).toMatchObject({ id: 'ea:1026023', platform: 'ea', title: 'Battlefield™ 1', installed: true, installPath: BF1 });
    expect(bf1.launch?.play).toEqual({ exe: 'D:\\EA\\Battlefield 1\\bf1.exe', args: ['-dataPath', 'Data Win'], cwd: BF1 });
    expect(bf1.launch?.uninstall).toEqual({ exe: 'C:\\Program Files\\Common Files\\EAInstaller\\Battlefield 1\\Cleanup.exe', args: ['uninstall_game', '-autologging'] });
    for (const cmd of [bf1.launch?.play, bf1.launch?.uninstall]) expect(validateLaunchCommand(cmd)).toEqual(cmd);
  });

  it('se rabat sur l’icône de désinstallation et sur un identifiant tiré du titre', async () => {
    const env = fakeEnv({
      files: { 'D:\\EA\\Mass Effect LE\\__Installer\\installerdata.xml': '<DiPManifest><gameTitles><gameTitle locale="en_US">Mass Effect™ Legendary Edition</gameTitle></gameTitles></DiPManifest>' },
      registry: {
        uninstall: [
          { key: 'MELE', hive: 'HKLM32', displayName: 'Mass Effect™ Legendary Edition', publisher: 'Electronic Arts', installLocation: 'D:\\EA\\Mass Effect LE', displayIcon: '"D:\\EA\\Mass Effect LE\\Game\\Launcher\\MassEffectLauncher.exe",0' },
        ],
      },
    });
    const [me] = (await detectEa(env)).games;
    expect(me.id).toBe('ea:mass-effect-legendary-edition');
    expect(me.launch?.play).toEqual({ exe: 'D:\\EA\\Mass Effect LE\\Game\\Launcher\\MassEffectLauncher.exe', cwd: 'D:\\EA\\Mass Effect LE\\Game\\Launcher' });
  });

  it('résout un chemin relatif ou absolu du programme', async () => {
    const data = (filePath: string) => `<DiPManifest><contentIDs><contentID>1</contentID></contentIDs><runtime><launcher><filePath>${filePath}</filePath></launcher></runtime></DiPManifest>`;
    const env = fakeEnv({
      files: {
        'D:\\EA\\Rel\\__Installer\\installerdata.xml': data('bin\\game.exe'),
        'D:\\EA\\Abs\\__Installer\\installerdata.xml': data('D:\\EA\\Abs\\x64\\abs.exe').replace('<contentID>1<', '<contentID>2<'),
      },
      registry: {
        uninstall: [
          { key: 'Rel', hive: 'HKLM32', displayName: 'Rel', publisher: 'Electronic Arts', installLocation: 'D:\\EA\\Rel' },
          { key: 'Abs', hive: 'HKLM32', displayName: 'Abs', publisher: 'Electronic Arts', installLocation: 'D:\\EA\\Abs' },
        ],
      },
    });
    const scan = await detectEa(env);
    expect(scan.games.find((g) => g.id === 'ea:1')?.launch?.play).toEqual({ exe: 'D:\\EA\\Rel\\bin\\game.exe', cwd: 'D:\\EA\\Rel\\bin' });
    expect(scan.games.find((g) => g.id === 'ea:2')?.launch?.play).toEqual({ exe: 'D:\\EA\\Abs\\x64\\abs.exe', cwd: 'D:\\EA\\Abs\\x64' });
  });

  it('ignore l’EA app, les autres éditeurs et un jeu dont le dossier a disparu', async () => {
    const env = fakeEnv({
      files: { 'C:\\Contoso\\__Installer\\installerdata.xml': BF1_DATA },
      registry: {
        uninstall: [eaApp, bf1Entry, { key: 'Contoso', hive: 'HKLM', displayName: 'Contoso', publisher: 'Contoso', installLocation: 'C:\\Contoso' }],
      },
    });
    expect(await detectEa(env)).toEqual({ games: [], detected: true });
  });

  it('ne trouve rien avec un registre vide, ni hors Windows', async () => {
    expect(await detectEa(fakeEnv())).toEqual({ games: [], detected: false });
    expect(await detectEa(fakeEnv({ platform: 'darwin', registry: { uninstall: [eaApp] } }))).toEqual({ games: [], detected: false });
  });
});

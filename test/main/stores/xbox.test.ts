import { describe, expect, it } from 'vitest';
import {
  detectXbox,
  packageFamilyName,
  parseAppxManifest,
  parseGamingRoot,
  parseMicrosoftGameConfig,
  publisherId,
} from '../../../src/main/stores/xbox';
import { validateLaunchCommand } from '../../../src/main/stores/launch';
import { fakeEnv } from './fake-env';

const MS = 'CN=Microsoft Corporation, O=Microsoft Corporation, L=Redmond, S=Washington, C=US';
const EXPLORER = 'C:\\Windows\\explorer.exe';

/** Fichier `.GamingRoot` : « RGBX », nombre de dossiers (32 bits), chemins UTF-16 terminés par un zéro. */
function gamingRoot(...folders: string[]): Buffer {
  const count = Buffer.alloc(4);
  count.writeUInt32LE(folders.length);
  return Buffer.concat([Buffer.from('RGBX', 'latin1'), count, ...folders.map((f) => Buffer.from(`${f}\0`, 'utf16le'))]);
}

function manifest({ name = 'Microsoft.624F8B84B80', publisher = MS, displayName = 'ms-resource:ApplicationDisplayName', appId = 'ForzaHorizon5' as string | null } = {}) {
  return `<?xml version="1.0" encoding="utf-8"?>
<Package xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10" xmlns:uap="http://schemas.microsoft.com/appx/manifest/uap/windows10">
  <!-- <Identity Name="Commented.Out" Publisher="CN=Personne" /> -->
  <Identity Name="${name}" Publisher="${publisher}" Version="3.464.913.0" ProcessorArchitecture="x64" />
  <Properties>
    <DisplayName>${displayName}</DisplayName>
    <PublisherDisplayName>Xbox Game Studios</PublisherDisplayName>
  </Properties>
  <Applications>${appId === null ? '' : `
    <Application Id="${appId}" Executable="gamelaunchhelper.exe" EntryPoint="Windows.FullTrustApplication">
      <uap:VisualElements DisplayName="ms-resource:AppName" />
    </Application>`}
  </Applications>
</Package>`;
}

function gameConfig({ displayName = 'Forza Horizon 5', storeId = '9NKX70BBCDRN' as string | null } = {}) {
  return `<?xml version="1.0" encoding="utf-8"?>
<Game configVersion="1">
  <Identity Name="Microsoft.624F8B84B80" Publisher="${MS}" Version="3.464.913.0" />
  ${storeId === null ? '' : `<StoreId>${storeId}</StoreId>`}
  <ShellVisuals DefaultDisplayName="${displayName}" PublisherDisplayName="Xbox Game Studios" />
  <ExecutableList>
    <Executable Name="ForzaHorizon5.exe" Id="ForzaHorizon5" TargetDeviceFamily="PC" />
    <Executable Name='Tools\\Crash Reporter.exe' Id='Reporter' />
  </ExecutableList>
</Game>`;
}

describe('fichier .GamingRoot', () => {
  it('lit le dossier des jeux d’un disque (28 octets pour « XboxGames »)', () => {
    const buf = gamingRoot('XboxGames');
    expect(buf.length).toBe(28);
    expect(parseGamingRoot(buf)).toEqual(['XboxGames']);
    expect(parseGamingRoot(gamingRoot('XboxGames', 'Jeux\\Game Pass'))).toEqual(['XboxGames', 'Jeux\\Game Pass']);
    expect(parseGamingRoot(gamingRoot())).toEqual([]);
  });

  it('refuse une mauvaise signature ou un fichier tronqué', () => {
    const buf = gamingRoot('XboxGames');
    expect(parseGamingRoot(Buffer.concat([Buffer.from('RGBY', 'latin1'), buf.subarray(4)]))).toBeNull();
    expect(parseGamingRoot(buf.subarray(0, 20))).toBeNull();
    expect(parseGamingRoot(buf.subarray(0, 6))).toBeNull();
    expect(parseGamingRoot(Buffer.alloc(0))).toBeNull();
    const tooMany = Buffer.from(buf);
    tooMany.writeUInt32LE(5, 4);
    expect(parseGamingRoot(tooMany)).toBeNull();
  });
});

describe('identifiant d’éditeur Windows', () => {
  it('calcule les identifiants publics connus de Microsoft', () => {
    expect(publisherId(MS)).toBe('8wekyb3d8bbwe');
    expect(publisherId('CN=Microsoft Windows, O=Microsoft Corporation, L=Redmond, S=Washington, C=US')).toBe('cw5n1h2txyewy');
  });

  it('assemble le nom de famille du paquet', () => {
    expect(packageFamilyName('Microsoft.624F8B84B80', MS)).toBe('Microsoft.624F8B84B80_8wekyb3d8bbwe');
  });
});

describe('manifestes Xbox', () => {
  it('lit l’identité, le nom et l’application, entités XML comprises', () => {
    expect(parseAppxManifest(manifest({ displayName: 'Forza Horizon 5 &amp; Hot Wheels&#8482; &#xE9;dition' }))).toEqual({
      name: 'Microsoft.624F8B84B80',
      publisher: MS,
      version: '3.464.913.0',
      displayName: 'Forza Horizon 5 & Hot Wheels™ édition',
      appId: 'ForzaHorizon5',
    });
  });

  it('rend null sans identité, et pas d’application quand il n’y en a pas', () => {
    expect(parseAppxManifest('<Package><Properties /></Package>')).toBeNull();
    expect(parseAppxManifest('pas du xml')).toBeNull();
    expect(parseAppxManifest(manifest({ appId: null }))?.appId).toBeUndefined();
  });

  it('lit MicrosoftGame.config : StoreId et nom affiché', () => {
    expect(parseMicrosoftGameConfig(gameConfig())).toEqual({ storeId: '9NKX70BBCDRN', displayName: 'Forza Horizon 5' });
    expect(parseMicrosoftGameConfig('<Game />')).toEqual({});
  });
});

const FORZA = 'D:\\XboxGames\\Forza Horizon 5';

function xboxPc(files: Record<string, string | Buffer> = {}, drives = ['C:\\', 'D:\\']) {
  return fakeEnv({
    drives,
    files: {
      'D:\\.GamingRoot': gamingRoot('XboxGames'),
      [`${FORZA}\\Content\\appxmanifest.xml`]: manifest(),
      [`${FORZA}\\Content\\MicrosoftGame.config`]: gameConfig(),
      'D:\\XboxGames\\GameSave\\wgs\\data.bin': 'x',
      ...files,
    },
  });
}

describe('détection des jeux Xbox / Game Pass', () => {
  it('trouve Forza Horizon 5 sur le disque D: et le lance par shell:AppsFolder', async () => {
    const scan = await detectXbox(xboxPc());
    expect(scan.detected).toBe(true);
    expect(scan.games).toHaveLength(1);
    const forza = scan.games[0];
    expect(forza).toMatchObject({ id: 'xbox:Microsoft.624F8B84B80', platform: 'xbox', title: 'Forza Horizon 5', installed: true, installPath: FORZA, version: '3.464.913.0', playtimeMinutes: null });
    expect(forza.launch?.play).toEqual({ exe: EXPLORER, args: ['shell:AppsFolder\\Microsoft.624F8B84B80_8wekyb3d8bbwe!ForzaHorizon5'] });
    expect(forza.launch?.install).toEqual({ url: 'msxbox://game/?productId=9NKX70BBCDRN' });
    expect(forza.launch?.store).toBe('https://www.xbox.com/fr-CA/games/store/-/9NKX70BBCDRN');
    expect(forza.launch?.uninstall).toEqual({ url: 'ms-settings:appsfeatures' });
    // Ces commandes passent la vérification faite avant chaque lancement.
    for (const cmd of [forza.launch?.play, forza.launch?.install, forza.launch?.uninstall]) expect(validateLaunchCommand(cmd)).toEqual(cmd);
  });

  it('lit aussi C:\\XboxGames et ModifiableWindowsApps, manifeste dans Content ou à la racine du jeu', async () => {
    const scan = await detectXbox(
      xboxPc({
        'C:\\XboxGames\\Halo Infinite\\appxmanifest.xml': manifest({ name: 'Microsoft.254428597CFE2', displayName: 'Halo Infinite', appId: 'HaloInfinite' }),
        'C:\\Program Files\\ModifiableWindowsApps\\Gears5\\appxmanifest.xml': manifest({ name: 'Microsoft.HalifaxBaseGame', displayName: 'Gears 5', appId: 'Game' }),
      }),
    );
    expect(scan.games.map((g) => g.title).sort()).toEqual(['Forza Horizon 5', 'Gears 5', 'Halo Infinite']);
    const halo = scan.games.find((g) => g.platformId === 'Microsoft.254428597CFE2')!;
    expect(halo.installPath).toBe('C:\\XboxGames\\Halo Infinite');
    expect(halo.launch?.play).toEqual({ exe: EXPLORER, args: ['shell:AppsFolder\\Microsoft.254428597CFE2_8wekyb3d8bbwe!HaloInfinite'] });
    expect(halo.launch?.install).toBeUndefined();
    expect(halo.launch?.store).toBeUndefined();
  });

  it('nomme le jeu par MicrosoftGame.config, sinon par son dossier', async () => {
    const scan = await detectXbox(
      xboxPc({
        [`${FORZA}\\Content\\MicrosoftGame.config`]: gameConfig({ displayName: 'ms-resource:Titre' }),
      }),
    );
    expect(scan.games[0].title).toBe('Forza Horizon 5');
    const fromConfig = await detectXbox(xboxPc({ [`${FORZA}\\Content\\MicrosoftGame.config`]: gameConfig({ displayName: 'Forza Horizon 5 Premium' }) }));
    expect(fromConfig.games[0].title).toBe('Forza Horizon 5 Premium');
  });

  it('lit un MicrosoftGame.config enregistré en UTF-16 (accents compris)', async () => {
    const utf16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(gameConfig({ displayName: 'Jeu d’été™' }), 'utf16le')]);
    const scan = await detectXbox(xboxPc({ [`${FORZA}\\Content\\MicrosoftGame.config`]: utf16 }));
    expect(scan.games[0].title).toBe('Jeu d’été™');
    expect(scan.games[0].launch?.install).toEqual({ url: 'msxbox://game/?productId=9NKX70BBCDRN' });
  });

  it('ignore un StoreId douteux, un paquet sans application et un dossier sans manifeste', async () => {
    const scan = await detectXbox(
      xboxPc({
        [`${FORZA}\\Content\\MicrosoftGame.config`]: gameConfig({ storeId: '9NKX70BB&evil=1' }),
        'D:\\XboxGames\\Outil\\Content\\appxmanifest.xml': manifest({ name: 'Contoso.Tool', appId: null }),
      }),
    );
    expect(scan.games.map((g) => g.id)).toEqual(['xbox:Microsoft.624F8B84B80']);
    expect(scan.games[0].launch?.install).toBeUndefined();
    expect(scan.games[0].launch?.store).toBeUndefined();
  });

  it('écarte un paquet dont le nom ou l’application pourrait détourner la commande', async () => {
    const scan = await detectXbox(
      xboxPc({
        'D:\\XboxGames\\Piège\\Content\\appxmanifest.xml': manifest({ name: 'Contoso.Trap', appId: 'Game!..\\..\\calc' }),
        'D:\\XboxGames\\Piège 2\\Content\\appxmanifest.xml': manifest({ name: 'Contoso Trap" /select', appId: 'Game' }),
      }),
    );
    expect(scan.games.map((g) => g.id)).toEqual(['xbox:Microsoft.624F8B84B80']);
  });

  it('ne compte qu’une fois un dossier cité deux fois et un même paquet', async () => {
    const scan = await detectXbox(
      fakeEnv({
        files: {
          'C:\\.GamingRoot': gamingRoot('XboxGames', 'C:\\XboxGames'),
          'C:\\XboxGames\\Forza Horizon 5\\Content\\appxmanifest.xml': manifest(),
          'C:\\XboxGames\\Forza (copie)\\Content\\appxmanifest.xml': manifest(),
        },
      }),
    );
    expect(scan.games).toHaveLength(1);
  });

  it('suit un .GamingRoot abîmé sans perdre le dossier par défaut', async () => {
    const scan = await detectXbox(
      fakeEnv({
        drives: ['C:\\', 'E:\\'],
        files: {
          'E:\\.GamingRoot': Buffer.from('RGBX', 'latin1'),
          'C:\\XboxGames\\Halo Infinite\\Content\\appxmanifest.xml': manifest({ name: 'Microsoft.254428597CFE2', displayName: 'Halo Infinite', appId: 'HaloInfinite' }),
        },
      }),
    );
    expect(scan.games.map((g) => g.title)).toEqual(['Halo Infinite']);
  });

  it('accepte un dossier .GamingRoot écrit avec un antislash de tête', async () => {
    const scan = await detectXbox(
      fakeEnv({
        drives: ['C:\\', 'E:\\'],
        files: {
          'E:\\.GamingRoot': gamingRoot('\\Jeux\\Xbox'),
          'E:\\Jeux\\Xbox\\Starfield\\Content\\appxmanifest.xml': manifest({ name: 'BethesdaSoftworks.ProjectGold', publisher: 'CN=Bethesda', displayName: 'Starfield', appId: 'Game' }),
        },
      }),
    );
    expect(scan.games[0]).toMatchObject({ title: 'Starfield', installPath: 'E:\\Jeux\\Xbox\\Starfield' });
    expect(scan.games[0].launch?.play).toEqual({ exe: EXPLORER, args: [`shell:AppsFolder\\BethesdaSoftworks.ProjectGold_${publisherId('CN=Bethesda')}!Game`] });
  });

  it('ne trouve rien sans dossier de jeux Xbox, ni hors Windows', async () => {
    expect(await detectXbox(fakeEnv())).toEqual({ games: [], detected: false });
    expect(await detectXbox(fakeEnv({ platform: 'darwin' }))).toEqual({ games: [], detected: false });
  });
});

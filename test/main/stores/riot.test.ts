import { describe, expect, it } from 'vitest';
import { detectRiot, parseProductSettings, parseRiotClientInstalls, RIOT_PRODUCTS, riotProductFromFile } from '../../../src/main/stores/riot';
import { validateLaunchCommand } from '../../../src/main/stores/launch';
import { fakeEnv } from './fake-env';

const META = 'C:\\ProgramData\\Riot Games\\Metadata';
const CLIENT = 'C:/Riot Games/Riot Client/RiotClientServices.exe';
const CLIENT_WIN = 'C:\\Riot Games\\Riot Client\\RiotClientServices.exe';

const settings = (full: string, root = 'C:/Riot Games') =>
  `product_install_full_path: "${full}"\r\nproduct_install_root: "${root}"\r\nsettings:\r\n  create_shortcut: true\r\n  locale: "fr_FR"\r\nshould_repair: false\r\n`;

describe('fichiers de réglages Riot (YAML)', () => {
  it('lit les clés du premier niveau, entre guillemets ou non, et ignore le reste', () => {
    const yaml = [
      'product_install_full_path: "C:/Riot Games/VALORANT/live"',
      "product_install_root: 'C:/Riot Games'",
      'settings:',
      '  locale: "fr_FR"',
      'shortcut_name: VALORANT # raccourci du bureau',
      'escaped: "C:\\\\Riot Games\\\\Évènement \\"spécial\\""',
      "single: 'L''atelier'",
      '# commentaire',
      'vide:',
    ].join('\n');
    expect(parseProductSettings(yaml)).toEqual({
      product_install_full_path: 'C:/Riot Games/VALORANT/live',
      product_install_root: 'C:/Riot Games',
      settings: '',
      shortcut_name: 'VALORANT',
      escaped: 'C:\\Riot Games\\Évènement "spécial"',
      single: "L'atelier",
      vide: '',
    });
  });

  it('reconnaît le produit et la version d’un nom de fichier', () => {
    expect(riotProductFromFile('valorant.live.product_settings.yaml')).toEqual({ product: 'valorant', patchline: 'live' });
    expect(riotProductFromFile('league_of_legends.pbe.product_settings.yaml')).toEqual({ product: 'league_of_legends', patchline: 'pbe' });
    expect(riotProductFromFile('riot_client.product_settings.yaml')).toEqual({ product: 'riot_client', patchline: 'live' });
    expect(riotProductFromFile('notes.txt')).toBeNull();
  });

  it('lit RiotClientInstalls.json, et rend null s’il est abîmé', () => {
    expect(parseRiotClientInstalls(JSON.stringify({ associated_client: { 'C:/Riot Games/VALORANT/live/': CLIENT }, rc_default: CLIENT, rc_live: CLIENT }))).toEqual({
      associated: { 'C:/Riot Games/VALORANT/live/': CLIENT },
      rcDefault: CLIENT,
      rcLive: CLIENT,
    });
    expect(parseRiotClientInstalls('{"rc_default": 3, "associated_client": "x"}')).toEqual({ associated: {} });
    expect(parseRiotClientInstalls('{tronqué')).toBeNull();
  });

  it('enlève la marque BOM et comprend les échappements \\u, \\n et \\t', () => {
    expect(parseProductSettings('\uFEFFproduct_install_full_path: "C:/Jeux/Caf\\u00e9"\nligne: "a\\tb\\nc"')).toEqual({
      product_install_full_path: 'C:/Jeux/Café',
      ligne: 'a\tb\nc',
    });
    expect(parseRiotClientInstalls(`\uFEFF${JSON.stringify({ rc_default: CLIENT })}`)).toEqual({ associated: {}, rcDefault: CLIENT });
  });

  it('connaît les jeux Riot et leurs programmes', () => {
    expect(RIOT_PRODUCTS.valorant.title).toBe('VALORANT');
    expect(RIOT_PRODUCTS.valorant.processNames).toContain('VALORANT-Win64-Shipping');
    expect(RIOT_PRODUCTS.league_of_legends.title).toBe('League of Legends');
    expect(RIOT_PRODUCTS.bacon.title).toBe('Legends of Runeterra');
    expect(RIOT_PRODUCTS.lion.title).toBe('2XKO');
  });
});

function windowsRiot(extra: Record<string, string> = {}) {
  return fakeEnv({
    files: {
      'C:\\ProgramData\\Riot Games\\RiotClientInstalls.json': JSON.stringify({
        associated_client: { 'c:/riot games/valorant/live/': CLIENT, 'C:/Riot Games/League of Legends/': CLIENT },
        rc_default: CLIENT,
        rc_live: CLIENT,
      }),
      [`${META}\\valorant.live\\valorant.live.product_settings.yaml`]: settings('C:/Riot Games/VALORANT/live'),
      [`${META}\\valorant.pbe\\valorant.pbe.product_settings.yaml`]: settings('C:/Riot Games/VALORANT/pbe'),
      [`${META}\\league_of_legends.live\\league_of_legends.live.product_settings.yaml`]: settings('C:/Riot Games/League of Legends'),
      [`${META}\\riot_client\\riot_client.product_settings.yaml`]: settings('C:/Riot Games/Riot Client'),
      [`${META}\\mystery_game.live\\mystery_game.live.product_settings.yaml`]: settings('C:/Riot Games/Mystery Game/live'),
      [`${META}\\broken.live\\broken.live.product_settings.yaml`]: '::: pas du yaml :::',
      'C:\\Riot Games\\VALORANT\\live\\VALORANT.exe': 'x',
      'C:\\Riot Games\\VALORANT\\pbe\\VALORANT.exe': 'x',
      'C:\\Riot Games\\Mystery Game\\live\\Game.exe': 'x',
      ...extra,
    },
  });
}

describe('détection des jeux Riot', () => {
  it('trouve VALORANT et le lance par le Riot Client', async () => {
    const scan = await detectRiot(windowsRiot());
    expect(scan.detected).toBe(true);
    const valorant = scan.games.find((g) => g.id === 'riot:valorant')!;
    expect(valorant).toMatchObject({ platform: 'riot', platformId: 'valorant', title: 'VALORANT', installed: true, installPath: 'C:\\Riot Games\\VALORANT\\live', playtimeMinutes: null });
    expect(valorant.launch?.play).toEqual({ exe: CLIENT_WIN, args: ['--launch-product=valorant', '--launch-patchline=live'] });
    expect(valorant.launch?.install).toEqual(valorant.launch?.play);
    expect(valorant.launch?.uninstall).toEqual({ exe: CLIENT_WIN, args: ['--uninstall-product=valorant', '--uninstall-patchline=live'] });
    expect(valorant.launch?.processNames).toContain('VALORANT-Win64-Shipping');
    for (const cmd of [valorant.launch?.play, valorant.launch?.uninstall]) expect(validateLaunchCommand(cmd)).toEqual(cmd);
  });

  it('distingue une autre version (PBE) et retombe sur le client par défaut', async () => {
    const pbe = (await detectRiot(windowsRiot())).games.find((g) => g.id === 'riot:valorant.pbe')!;
    expect(pbe.title).toBe('VALORANT (PBE)');
    expect(pbe.launch?.play).toEqual({ exe: CLIENT_WIN, args: ['--launch-product=valorant', '--launch-patchline=pbe'] });
  });

  it('garde un jeu dont le dossier a disparu comme non installé', async () => {
    const lol = (await detectRiot(windowsRiot())).games.find((g) => g.id === 'riot:league_of_legends')!;
    expect(lol).toMatchObject({ title: 'League of Legends', installed: false, installPath: 'C:\\Riot Games\\League of Legends' });
  });

  it('nomme un produit inconnu d’après son dossier, ignore le Riot Client et un fichier abîmé', async () => {
    const scan = await detectRiot(windowsRiot());
    expect(scan.games.find((g) => g.id === 'riot:mystery_game')?.title).toBe('Mystery Game');
    expect(scan.games.some((g) => g.platformId.startsWith('riot_client'))).toBe(false);
    expect(scan.games.some((g) => g.platformId.startsWith('broken'))).toBe(false);
    expect(scan.games.map((g) => g.id).sort()).toEqual(['riot:league_of_legends', 'riot:mystery_game', 'riot:valorant', 'riot:valorant.pbe']);
  });

  it('nomme un produit inconnu d’après son dernier dossier, même sans racine connue', async () => {
    const env = fakeEnv({
      files: {
        [`${META}\\mystery_game.live\\mystery_game.live.product_settings.yaml`]: 'product_install_full_path: "D:/Jeux/Projet Mystère/live"\n',
        [`${META}\\other_thing.live\\other_thing.live.product_settings.yaml`]: 'product_install_full_path: "E:/"\n',
      },
    });
    const scan = await detectRiot(env);
    expect(scan.games.find((g) => g.id === 'riot:mystery_game')?.title).toBe('Projet Mystère');
    expect(scan.games.find((g) => g.id === 'riot:other_thing')?.title).toBe('Other Thing');
  });

  it('lit aussi un fichier posé directement dans Metadata, sans doublon', async () => {
    const env = fakeEnv({
      files: {
        [`${META}\\bacon.live.product_settings.yaml`]: settings('C:/Riot Games/LoR/live'),
        [`${META}\\bacon.live\\bacon.live.product_settings.yaml`]: settings('C:/Riot Games/LoR/live'),
        [`${META}\\lion.live.product_settings.yaml`]: settings('C:/Riot Games/2XKO/live'),
        'C:\\Riot Games\\LoR\\live\\LoR.exe': 'x',
      },
    });
    const scan = await detectRiot(env);
    expect(scan.games.map((g) => g.id).sort()).toEqual(['riot:bacon', 'riot:lion']);
    const lor = scan.games.find((g) => g.id === 'riot:bacon')!;
    expect(lor).toMatchObject({ title: 'Legends of Runeterra', installed: true });
    expect(lor.launch?.processNames).toEqual(['LoR']);
    expect(scan.games.find((g) => g.id === 'riot:lion')).toMatchObject({ title: '2XKO', installed: false });
  });

  it('voit le Riot Client installé même sans aucun jeu', async () => {
    const env = fakeEnv({ files: { 'C:\\ProgramData\\Riot Games\\RiotClientInstalls.json': JSON.stringify({ rc_default: CLIENT }) } });
    expect(await detectRiot(env)).toEqual({ games: [], detected: true });
  });

  it('se passe du client quand RiotClientInstalls.json manque', async () => {
    const env = fakeEnv({
      files: {
        [`${META}\\valorant.live\\valorant.live.product_settings.yaml`]: settings('C:/Riot Games/VALORANT/live'),
        'C:\\Riot Games\\VALORANT\\live\\VALORANT.exe': 'x',
      },
    });
    const [valorant] = (await detectRiot(env)).games;
    expect(valorant.title).toBe('VALORANT');
    expect(valorant.launch?.play).toBeUndefined();
  });

  it('ne trouve rien sans dossier Riot, ni hors Windows et Mac', async () => {
    expect(await detectRiot(fakeEnv())).toEqual({ games: [], detected: false });
    expect(await detectRiot(fakeEnv({ platform: 'linux' }))).toEqual({ games: [], detected: false });
  });

  it('lit le dossier partagé de Mac', async () => {
    const macClient = '/Users/Shared/Riot Games/Riot Client.app/Contents/MacOS/RiotClientServices';
    const env = fakeEnv({
      platform: 'darwin',
      files: {
        '/Users/Shared/Riot Games/RiotClientInstalls.json': JSON.stringify({ associated_client: { '/Applications/League of Legends.app/Contents/LoL/': macClient }, rc_default: macClient }),
        '/Users/Shared/Riot Games/Metadata/league_of_legends.live/league_of_legends.live.product_settings.yaml': settings('/Applications/League of Legends.app', '/Applications'),
        '/Applications/League of Legends.app/Contents/Info.plist': 'x',
      },
    });
    const scan = await detectRiot(env);
    expect(scan.detected).toBe(true);
    expect(scan.games[0]).toMatchObject({ id: 'riot:league_of_legends', installed: true, installPath: '/Applications/League of Legends.app' });
    expect(scan.games[0].launch?.play).toEqual({ exe: macClient, args: ['--launch-product=league_of_legends', '--launch-patchline=live'] });
    expect(validateLaunchCommand(scan.games[0].launch?.play)).toEqual(scan.games[0].launch?.play);
  });
});

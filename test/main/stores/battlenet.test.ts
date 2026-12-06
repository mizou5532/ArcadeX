import { describe, expect, it } from 'vitest';
import { BATTLENET_GAMES, battleNetLaunchCode, decodeProductDb, detectBattleNet, readProtoFields } from '../../../src/main/stores/battlenet';
import { validateLaunchCommand } from '../../../src/main/stores/launch';
import { fakeEnv } from './fake-env';

// Petit encodeur protobuf pour fabriquer de faux product.db.
const varint = (n: number | bigint) => {
  let v = BigInt(n);
  const out: number[] = [];
  do {
    let b = Number(v & 0x7fn);
    v >>= 7n;
    if (v) b |= 0x80;
    out.push(b);
  } while (v);
  return Buffer.from(out);
};
const tag = (field: number, wire: number) => varint((field << 3) | wire);
const bytes = (field: number, b: Buffer) => Buffer.concat([tag(field, 2), varint(b.length), b]);
const str = (field: number, s: string) => bytes(field, Buffer.from(s, 'utf8'));
const msg = (field: number, ...parts: Buffer[]) => bytes(field, Buffer.concat(parts));
const num = (field: number, n: number | bigint) => Buffer.concat([tag(field, 0), varint(n)]);
const fixed64 = (field: number) => Buffer.concat([tag(field, 1), Buffer.alloc(8, 7)]);
const fixed32 = (field: number) => Buffer.concat([tag(field, 5), Buffer.alloc(4, 9)]);

function install(uid: string, code: string, path?: string, state?: { installed?: boolean; playable?: boolean }) {
  return msg(
    1,
    str(1, uid),
    str(2, code),
    ...(path ? [msg(3, str(1, path), str(2, 'EU'), fixed32(30))] : []),
    ...(state ? [msg(4, msg(1, ...(state.installed ? [num(1, 1)] : []), ...(state.playable ? [num(2, 1)] : []), str(7, '2.5.0')))] : []),
    num(99, 12),
  );
}

const DB = 'C:\\ProgramData\\Battle.net\\Agent\\product.db';
const LAUNCHER = 'C:\\Program Files (x86)\\Battle.net\\Battle.net.exe';
const OK = { installed: true, playable: true };

describe('lecture protobuf', () => {
  it('lit les nombres au-delà de 2^32 et les blocs de texte', () => {
    expect(readProtoFields(Buffer.concat([num(3, 2n ** 40n + 5n), str(1000, 'Élan')]))).toEqual([
      { field: 3, wire: 0, value: 2n ** 40n + 5n },
      { field: 1000, wire: 2, bytes: Buffer.from('Élan', 'utf8') },
    ]);
  });

  it('saute les champs de taille fixe', () => {
    expect(readProtoFields(Buffer.concat([fixed64(7), str(1, 'x'), fixed32(8)]))).toEqual([{ field: 1, wire: 2, bytes: Buffer.from('x') }]);
  });

  it('refuse un fichier tronqué ou invalide', () => {
    expect(() => readProtoFields(str(1, 'bonjour').subarray(0, 4))).toThrow();
    expect(() => readProtoFields(Buffer.from([0x08, 0xff]))).toThrow();
    expect(() => readProtoFields(fixed64(2).subarray(0, 5))).toThrow();
    expect(() => readProtoFields(Buffer.from([0x0b]))).toThrow(); // groupe (type 3)
    expect(() => readProtoFields(Buffer.from([0x02, 0x00]))).toThrow(); // champ 0
    expect(() => readProtoFields(Buffer.from([0x08, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x01]))).toThrow();
  });
});

describe('product.db', () => {
  it('rend chaque installation avec son dossier et son état', () => {
    const db = Buffer.concat([
      install('prometheus', 'Pro', 'C:/Program Files (x86)/Overwatch', OK),
      install('fenris', 'Fen', 'D:/Jeux/Diablo IV — Édition', { playable: true }),
      install('osi', 'OSI', 'D:/Jeux/Diablo II Resurrected', {}),
      fixed64(9),
      msg(2, str(1, 'Pro'), str(2, 'prometheus')),
    ]);
    expect(decodeProductDb(db)).toEqual([
      { uid: 'prometheus', productCode: 'Pro', installPath: 'C:/Program Files (x86)/Overwatch', state: { installed: true, playable: true } },
      { uid: 'fenris', productCode: 'Fen', installPath: 'D:/Jeux/Diablo IV — Édition', state: { installed: false, playable: true } },
      { uid: 'osi', productCode: 'OSI', installPath: 'D:/Jeux/Diablo II Resurrected', state: { installed: false, playable: false } },
    ]);
    expect(decodeProductDb(Buffer.alloc(0))).toEqual([]);
    expect(() => decodeProductDb(install('prometheus', 'Pro').subarray(0, 9))).toThrow();
  });

  it('connaît les codes de lancement des jeux Blizzard', () => {
    expect(BATTLENET_GAMES.prometheus).toEqual({ title: 'Overwatch 2', code: 'Pro' });
    expect(BATTLENET_GAMES.fenris).toEqual({ title: 'Diablo IV', code: 'Fen' });
    expect(BATTLENET_GAMES.hs_beta.code).toBe('WTCG');
    expect(battleNetLaunchCode({ uid: 'prometheus', productCode: 'prometheus' })).toBe('Pro');
    expect(battleNetLaunchCode({ uid: 'mystery_uid', productCode: 'MYST' })).toBe('MYST');
    expect(battleNetLaunchCode({ uid: 'toString' })).toBe('toString');
  });
});

function windowsPc(db: Buffer, files: Record<string, string | Buffer> = {}) {
  return fakeEnv({
    files: {
      [DB]: db,
      'C:\\Program Files (x86)\\Overwatch\\Overwatch.exe': 'x',
      'D:\\Jeux\\Diablo IV\\Diablo IV.exe': 'x',
      'C:\\Jeux\\Mystère Arena\\Arena.exe': 'x',
      ...files,
    },
    registry: {
      uninstall: [
        { key: 'Battle.net', hive: 'HKLM32', displayName: 'Battle.net', displayIcon: `"${LAUNCHER}",0` },
        {
          key: 'Overwatch',
          hive: 'HKLM32',
          displayName: 'Overwatch',
          uninstallString: '"C:\\ProgramData\\Battle.net\\Agent\\Blizzard Uninstaller.exe" --lang=frFR --uid=prometheus --displayname="Overwatch"',
        },
      ],
    },
  });
}

const STANDARD = Buffer.concat([
  install('prometheus', 'Pro', 'C:/Program Files (x86)/Overwatch', OK),
  install('fenris', 'Fen', 'D:/Jeux/Diablo IV/', OK),
  install('agent', 'agent', 'C:/ProgramData/Battle.net/Agent', OK),
  install('battle.net', 'bna', 'C:/Program Files (x86)/Battle.net', OK),
]);

describe('détection des jeux Battle.net', () => {
  it('trouve Overwatch 2 et Diablo IV, sans l’agent ni l’appli Battle.net', async () => {
    const scan = await detectBattleNet(windowsPc(STANDARD));
    expect(scan.detected).toBe(true);
    expect(scan.games.map((g) => [g.id, g.title])).toEqual([
      ['battlenet:prometheus', 'Overwatch 2'],
      ['battlenet:fenris', 'Diablo IV'],
    ]);
    const ow = scan.games[0];
    expect(ow).toMatchObject({ platform: 'battlenet', installed: true, installPath: 'C:\\Program Files (x86)\\Overwatch', playtimeMinutes: null });
    expect(ow.launch?.play).toEqual({ exe: LAUNCHER, args: ['--exec=launch Pro'] });
    expect(ow.launch?.install).toEqual({ exe: LAUNCHER, args: ['--game=Pro'] });
    expect(ow.launch?.uninstall).toEqual({
      exe: 'C:\\ProgramData\\Battle.net\\Agent\\Blizzard Uninstaller.exe',
      args: ['--lang=frFR', '--uid=prometheus', '--displayname=Overwatch'],
    });
    expect(scan.games[1].installPath).toBe('D:\\Jeux\\Diablo IV');
    expect(scan.games[1].launch?.uninstall).toBeUndefined();
    for (const cmd of [ow.launch?.play, ow.launch?.install, ow.launch?.uninstall]) expect(validateLaunchCommand(cmd)).toEqual(cmd);
  });

  it('nomme un jeu inconnu d’après son dossier et le lance avec son code produit', async () => {
    const scan = await detectBattleNet(windowsPc(install('mystery_uid', 'MYST', 'C:/Jeux/Mystère Arena', OK)));
    expect(scan.games[0]).toMatchObject({ id: 'battlenet:mystery_uid', title: 'Mystère Arena', installed: true });
    expect(scan.games[0].launch?.play).toEqual({ exe: LAUNCHER, args: ['--exec=launch MYST'] });
  });

  it('marque non installé un jeu désinstallé ou dont le dossier a disparu', async () => {
    const scan = await detectBattleNet(
      windowsPc(
        Buffer.concat([
          install('osi', 'OSI', 'D:/Jeux/Diablo IV', {}),
          install('s2', 'S2', 'C:/Jeux/StarCraft II', OK),
          install('wow', 'WoW', 'C:/Program Files (x86)/Overwatch'),
        ]),
      ),
    );
    expect(scan.games.map((g) => [g.platformId, g.installed])).toEqual([
      ['osi', false],
      ['s2', false],
      ['wow', true],
    ]);
  });

  it('ne fabrique aucune commande avec un code produit douteux', async () => {
    const scan = await detectBattleNet(windowsPc(install('mystery_uid', 'MYST" --evil', 'C:/Jeux/Mystère Arena', OK)));
    expect(scan.games[0].launch?.play).toBeUndefined();
    expect(scan.games[0].launch?.install).toBeUndefined();
  });

  it('garde les jeux sans commande quand Battle.net.exe est introuvable', async () => {
    const env = fakeEnv({ files: { [DB]: install('prometheus', 'Pro', 'C:/Program Files (x86)/Overwatch', OK) } });
    const [ow] = (await detectBattleNet(env)).games;
    expect(ow.title).toBe('Overwatch 2');
    expect(ow.launch?.play).toBeUndefined();
  });

  it('échoue sur un product.db abîmé (les autres plateformes ne sont pas touchées)', async () => {
    await expect(detectBattleNet(windowsPc(STANDARD.subarray(0, STANDARD.length - 3)))).rejects.toThrow();
  });

  it('utilise battlenet://<code> sur Mac', async () => {
    const env = fakeEnv({
      platform: 'darwin',
      files: {
        '/Users/Shared/Battle.net/Agent/product.db': install('fenris', 'Fen', '/Applications/Diablo IV', OK),
        '/Applications/Diablo IV/Diablo IV.app/Contents/Info.plist': 'x',
      },
    });
    const scan = await detectBattleNet(env);
    expect(scan.games[0]).toMatchObject({ id: 'battlenet:fenris', title: 'Diablo IV', installed: true, installPath: '/Applications/Diablo IV' });
    expect(scan.games[0].launch?.play).toEqual({ url: 'battlenet://Fen' });
    expect(scan.games[0].launch?.install).toEqual({ url: 'battlenet://Fen' });
    expect(validateLaunchCommand(scan.games[0].launch?.play)).toEqual({ url: 'battlenet://Fen' });
  });

  it('ne trouve rien sans product.db, ni sous Linux', async () => {
    expect(await detectBattleNet(fakeEnv())).toEqual({ games: [], detected: false });
    expect(await detectBattleNet(fakeEnv({ platform: 'linux', files: { '/Users/Shared/Battle.net/Agent/product.db': STANDARD } }))).toEqual({ games: [], detected: false });
  });
});

import { lstat, mkdtemp, mkdir, readdir, readFile, readlink, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SaveBackupService, detectGameSavePath, restoreTargetProblem, sanitizeGameDir, steamAccountIdFromSteamId64 } from '../../src/main/saves';

describe('sauvegarde des parties (n° 75)', () => {
  let root: string;
  let userDataDir: string;
  let backupRoot: string;
  let steamPath: string;
  let homeDir: string;

  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'steammm-saves-'));
    userDataDir = path.join(root, 'userData');
    backupRoot = path.join(root, 'backups');
    steamPath = path.join(root, 'steam');
    homeDir = path.join(root, 'home');
    await mkdir(userDataDir, { recursive: true });
    await mkdir(backupRoot, { recursive: true });
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('convertit un SteamID64 en AccountID et nettoie les noms de dossier', () => {
    expect(steamAccountIdFromSteamId64('76561198000000000')).toBe('39734272');
    expect(steamAccountIdFromSteamId64('invalide')).toBeNull();
    expect(sanitizeGameDir('steam:367520')).toBe('steam_367520');
    expect(sanitizeGameDir('../evil/path')).toBe('.._evil_path');
  });

  it('détecte automatiquement Steam userdata/<accountId>/<appId>/remote et Documents/My Games', async () => {
    const remote = path.join(steamPath, 'userdata', '39734272', '367520', 'remote');
    await mkdir(remote, { recursive: true });
    await writeFile(path.join(remote, 'user1.dat'), 'save-data');

    const detectedSteam = await detectGameSavePath(
      { platform: 'steam', platformId: '367520', title: 'Hollow Knight', meta: null },
      { steamPath, steamId: '76561198000000000', homeDir, platform: 'win32' },
    );
    expect(detectedSteam).toBe(remote);

    const myGames = path.join(homeDir, 'Documents', 'My Games', 'Hades');
    await mkdir(myGames, { recursive: true });
    await writeFile(path.join(myGames, 'Profile1.sav'), 'hades-save');

    const detectedDoc = await detectGameSavePath(
      { platform: 'epic', platformId: 'hades', title: 'Hades', meta: null },
      { steamPath, homeDir, platform: 'win32' },
    );
    expect(detectedDoc).toBe(myGames);
  });

  it('crée un backup horodaté, restaure avec copie de sécurité automatique et supprime une copie', async () => {
    const saveDir = path.join(root, 'game-save');
    await mkdir(path.join(saveDir, 'sub'), { recursive: true });
    await writeFile(path.join(saveDir, 'slot1.sav'), 'version-1');
    await writeFile(path.join(saveDir, 'sub', 'meta.bin'), '123456');

    let tick = 0;
    const svc = new SaveBackupService({
      userDataDir,
      getBackupRoot: () => backupRoot,
      steamPath: async () => steamPath,
      now: () => new Date(Date.UTC(2026, 10, 29, 15, 0, tick++)),
      detectEnv: { homeDir, platform: 'linux' },
    });

    const game = { id: 'steam:367520', platform: 'steam' as const, platformId: '367520', title: 'Hollow Knight', meta: null };
    await svc.setCustomSavePath(game.id, saveDir);

    const afterBackup = await svc.backup(game);
    expect(afterBackup.backups).toHaveLength(1);
    const firstBackup = afterBackup.backups[0];
    expect(firstBackup.fileCount).toBe(2);
    expect(firstBackup.sizeBytes).toBe(15);

    // Modifie la sauvegarde courante et ajoute un fichier parasite
    await writeFile(path.join(saveDir, 'slot1.sav'), 'version-2-corrompue');
    await writeFile(path.join(saveDir, 'extra.tmp'), 'extra');

    // Restauration -> doit créer une copie automatique "Avant restauration" puis restaurer version-1
    const afterRestore = await svc.restore(game, firstBackup.id);
    expect(afterRestore.backups).toHaveLength(2);
    expect(afterRestore.backups.some((b) => b.note === 'Avant restauration')).toBe(true);
    expect(await readFile(path.join(saveDir, 'slot1.sav'), 'utf8')).toBe('version-1');
    expect(await readFile(path.join(saveDir, 'sub', 'meta.bin'), 'utf8')).toBe('123456');

    // Refuse les identifiants suspects (path traversal)
    await expect(svc.restore(game, '../other')).rejects.toThrow(/invalide/i);
    await expect(svc.remove(game, '../other')).rejects.toThrow(/invalide/i);

    // Suppression d'une copie
    const afterDelete = await svc.remove(game, firstBackup.id);
    expect(afterDelete.backups).toHaveLength(1);
  });

  // N° 10 (audit) : une restauration ne doit jamais effacer de fichiers sans copie.
  describe('restauration sans perte (n° 10)', () => {
    const game = { id: 'steam:367520', platform: 'steam' as const, platformId: '367520', title: 'Hollow Knight', meta: null };
    let saveDir: string;
    let svc: SaveBackupService;

    beforeEach(async () => {
      saveDir = path.join(root, 'game-save');
      await mkdir(saveDir, { recursive: true });
      await writeFile(path.join(saveDir, 'slot1.sav'), 'version-1');
      let tick = 0;
      svc = new SaveBackupService({
        userDataDir,
        getBackupRoot: () => backupRoot,
        steamPath: async () => steamPath,
        now: () => new Date(Date.UTC(2026, 10, 29, 15, 0, tick++)),
        detectEnv: { homeDir, platform: 'linux' },
      });
      await svc.setCustomSavePath(game.id, saveDir);
    });

    it('met le dossier actuel de côté (fichiers très profonds et liens compris) au lieu de le vider', async () => {
      const { backups } = await svc.backup(game);
      const deep = path.join(saveDir, ...Array.from({ length: 14 }, (_, i) => `n${i}`));
      await mkdir(deep, { recursive: true });
      await writeFile(path.join(deep, 'profond.sav'), 'tres-profond');
      await writeFile(path.join(root, 'cible.txt'), 'cible');
      await symlink(path.join(root, 'cible.txt'), path.join(saveDir, 'lien.sav'));
      await writeFile(path.join(saveDir, 'slot1.sav'), 'version-2');

      const after = await svc.restore(game, backups[0].id);
      expect(await readFile(path.join(saveDir, 'slot1.sav'), 'utf8')).toBe('version-1');

      // Le dossier d'avant est intact, à côté, avec un nom daté « avant-restauration ».
      const siblings = (await readdir(root)).filter((n) => n.startsWith('game-save.avant-restauration-'));
      expect(siblings).toHaveLength(1);
      const aside = path.join(root, siblings[0]);
      expect(await readFile(path.join(aside, 'slot1.sav'), 'utf8')).toBe('version-2');
      const deepAside = path.join(aside, ...Array.from({ length: 14 }, (_, i) => `n${i}`), 'profond.sav');
      expect(await readFile(deepAside, 'utf8')).toBe('tres-profond');
      expect((await lstat(path.join(aside, 'lien.sav'))).isSymbolicLink()).toBe(true);

      // La copie de sécurité « Avant restauration » contient aussi le fichier profond (plus de limite à 12 niveaux)
      // et garde le lien comme lien, sans le suivre.
      const safety = after.backups.find((b) => b.note === 'Avant restauration');
      expect(safety).toBeDefined();
      const safetyFiles = path.join(backupRoot, 'steam_367520', safety!.id, 'files');
      const deepSafety = path.join(safetyFiles, ...Array.from({ length: 14 }, (_, i) => `n${i}`), 'profond.sav');
      expect(await readFile(deepSafety, 'utf8')).toBe('tres-profond');
      expect((await lstat(path.join(safetyFiles, 'lien.sav'))).isSymbolicLink()).toBe(true);
      expect(await readlink(path.join(safetyFiles, 'lien.sav'))).toBe(path.join(root, 'cible.txt'));
    });

    it('remet le dossier d’origine en place si la copie échoue (et ne saute rien en silence)', async () => {
      const { backups } = await svc.backup(game);
      // Une copie trop profonde (au-delà de la limite de sécurité) doit faire échouer la copie bruyamment.
      const filesDir = path.join(backupRoot, 'steam_367520', backups[0].id, 'files');
      const tooDeep = path.join(filesDir, ...Array.from({ length: 80 }, () => 'd'));
      await mkdir(tooDeep, { recursive: true });
      await writeFile(path.join(tooDeep, 'x.sav'), 'x');
      await writeFile(path.join(saveDir, 'slot1.sav'), 'version-2');

      await expect(svc.restore(game, backups[0].id)).rejects.toThrow(/profond/i);
      // Rien n'a bougé : la partie actuelle est toujours là, et aucun dossier « avant-restauration » ne traîne.
      expect(await readFile(path.join(saveDir, 'slot1.sav'), 'utf8')).toBe('version-2');
      expect((await readdir(root)).filter((n) => n.includes('avant-restauration'))).toHaveLength(0);
    });
  });

  // N° 11 (audit) : une sauvegarde coupée en plein milieu ne doit pas passer pour complète.
  describe('sauvegarde interrompue (n° 11)', () => {
    const game = { id: 'steam:367520', platform: 'steam' as const, platformId: '367520', title: 'Hollow Knight', meta: null };
    let saveDir: string;
    let svc: SaveBackupService;
    const gameBackups = () => path.join(backupRoot, 'steam_367520');

    beforeEach(async () => {
      saveDir = path.join(root, 'game-save');
      await mkdir(saveDir, { recursive: true });
      await writeFile(path.join(saveDir, 'slot1.sav'), 'version-1');
      let tick = 0;
      svc = new SaveBackupService({
        userDataDir,
        getBackupRoot: () => backupRoot,
        steamPath: async () => steamPath,
        now: () => new Date(Date.UTC(2026, 10, 29, 15, 0, tick++)),
        detectEnv: { homeDir, platform: 'linux' },
      });
      await svc.setCustomSavePath(game.id, saveDir);
    });

    it('n’ajoute rien à la liste si la copie échoue en cours de route', async () => {
      const tooDeep = path.join(saveDir, ...Array.from({ length: 80 }, () => 'd'));
      await mkdir(tooDeep, { recursive: true });
      await writeFile(path.join(tooDeep, 'x.sav'), 'x');
      await expect(svc.backup(game)).rejects.toThrow(/profond/i);
      const info = await svc.getGameSaveInfo(game);
      expect(info.backups).toHaveLength(0);
      // Le dossier temporaire est nettoyé : aucun dossier de copie ne reste derrière.
      expect(await readdir(gameBackups())).toEqual([]);
    });

    it('écrit la copie complète d’un coup : meta.json présent dès que le dossier final existe', async () => {
      const { backups } = await svc.backup(game);
      expect(backups).toHaveLength(1);
      expect(backups[0].incomplete).toBeUndefined();
      expect(await readdir(gameBackups())).toEqual([backups[0].id]);
      const meta = JSON.parse(await readFile(path.join(gameBackups(), backups[0].id, 'meta.json'), 'utf8'));
      expect(meta.fileCount).toBe(1);
    });

    it('montre une ancienne copie sans meta.json comme « incomplète », après les copies complètes', async () => {
      const { backups } = await svc.backup(game);
      // Copie interrompue laissée par une ancienne version : plus récente, mais sans meta.json.
      const broken = path.join(gameBackups(), '2026-12-01_10-00-00', 'files');
      await mkdir(broken, { recursive: true });
      await writeFile(path.join(broken, 'partiel.sav'), 'p');

      const info = await svc.getGameSaveInfo(game);
      expect(info.backups.map((b) => b.id)).toEqual([backups[0].id, '2026-12-01_10-00-00']);
      expect(info.backups[1].incomplete).toBe(true);

      // La restaurer demande une confirmation explicite.
      await expect(svc.restore(game, '2026-12-01_10-00-00')).rejects.toThrow(/incomplète/i);
      expect(await readFile(path.join(saveDir, 'slot1.sav'), 'utf8')).toBe('version-1');
      await svc.restore(game, '2026-12-01_10-00-00', { allowIncomplete: true });
      expect(await readFile(path.join(saveDir, 'partiel.sav'), 'utf8')).toBe('p');
    });
  });

  // N° 12 (audit) : la restauration ne vise que le dossier connu sur ce PC, jamais un chemin lu dans la copie.
  describe('dossier de destination de la restauration (n° 12)', () => {
    const game = { id: 'steam:367520', platform: 'steam' as const, platformId: '367520', title: 'Hollow Knight', meta: null };
    let saveDir: string;
    let svc: SaveBackupService;

    beforeEach(async () => {
      saveDir = path.join(root, 'game-save');
      await mkdir(saveDir, { recursive: true });
      await mkdir(homeDir, { recursive: true });
      await writeFile(path.join(saveDir, 'slot1.sav'), 'version-1');
      let tick = 0;
      svc = new SaveBackupService({
        userDataDir,
        getBackupRoot: () => backupRoot,
        steamPath: async () => steamPath,
        now: () => new Date(Date.UTC(2026, 10, 29, 15, 0, tick++)),
        detectEnv: { homeDir, platform: 'linux' },
      });
      await svc.setCustomSavePath(game.id, saveDir);
    });

    it('n’utilise jamais le chemin noté dans la copie quand le dossier du jeu est inconnu sur ce PC', async () => {
      const { backups } = await svc.backup(game);
      // La copie vient d'un autre PC (ou son meta.json est abîmé) : sourcePath pointe vers un autre dossier.
      const victim = path.join(root, 'autre-dossier');
      await mkdir(victim, { recursive: true });
      await writeFile(path.join(victim, 'important.doc'), 'ne pas toucher');
      const metaFile = path.join(backupRoot, 'steam_367520', backups[0].id, 'meta.json');
      const meta = JSON.parse(await readFile(metaFile, 'utf8'));
      await writeFile(metaFile, JSON.stringify({ ...meta, sourcePath: victim }));
      await svc.setCustomSavePath(game.id, null);

      await expect(svc.restore(game, backups[0].id)).rejects.toThrow(/Choisis d’abord le dossier/);
      expect(await readdir(victim)).toEqual(['important.doc']);
      expect((await readdir(root)).filter((n) => n.includes('avant-restauration'))).toHaveLength(0);
    });

    it('refuse un dossier de destination dangereux ou absent', async () => {
      const { backups } = await svc.backup(game);
      await writeFile(path.join(homeDir, 'perso.txt'), 'perso');
      const cases: [string, RegExp][] = [
        [homeDir, /dossier personnel/i],
        [root, /dossier personnel/i], // parent du dossier personnel
        [userDataDir, /ArcadeX/],
        [path.join(backupRoot, 'steam_367520'), /ArcadeX/],
        [path.join(root, 'nexiste-pas'), /n’existe pas/i],
      ];
      for (const [dest, re] of cases) {
        await svc.setCustomSavePath(game.id, dest);
        await expect(svc.restore(game, backups[0].id), dest).rejects.toThrow(re);
      }
      expect(await readFile(path.join(homeDir, 'perso.txt'), 'utf8')).toBe('perso');
      expect((await readdir(root)).filter((n) => n.includes('avant-restauration'))).toHaveLength(0);
      // Un fichier n'est pas un dossier.
      await svc.setCustomSavePath(game.id, path.join(homeDir, 'perso.txt'));
      await expect(svc.restore(game, backups[0].id)).rejects.toThrow(/n’existe pas/i);
    });

    it('reconnaît les racines de disque et les dossiers système sous Windows', () => {
      const ctx = {
        platform: 'win32' as const,
        homeDir: 'C:\\Users\\joueur',
        userDataDir: 'C:\\Users\\joueur\\AppData\\Roaming\\ArcadeX',
        backupRoot: 'D:\\Backups',
        systemRoot: 'C:\\Windows',
      };
      expect(restoreTargetProblem('C:\\', ctx)).toBe('root');
      expect(restoreTargetProblem('D:\\', ctx)).toBe('root');
      expect(restoreTargetProblem('C:\\Windows\\System32\\config', ctx)).toBe('system');
      expect(restoreTargetProblem('C:\\Program Files', ctx)).toBe('system');
      expect(restoreTargetProblem('c:\\users', ctx)).toBe('home');
      expect(restoreTargetProblem('C:\\Users\\Joueur', ctx)).toBe('home');
      expect(restoreTargetProblem('C:\\Users\\joueur\\AppData\\Roaming\\ArcadeX\\cache', ctx)).toBe('app');
      expect(restoreTargetProblem('D:\\Backups\\steam_1', ctx)).toBe('app');
      expect(restoreTargetProblem('C:\\Users\\joueur\\Saved Games\\Hades', ctx)).toBeNull();
      expect(restoreTargetProblem('C:\\Program Files (x86)\\Steam\\userdata\\1\\2\\remote', ctx)).toBeNull();
    });
  });
});

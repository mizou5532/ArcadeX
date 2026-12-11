import { cp, lstat, mkdir, readdir, readFile, readlink, realpath, rename, rm, rmdir, stat, symlink, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import type { Game, GameSaveInfo, SaveBackupEntry } from '@shared/types';
import { t } from '@shared/i18n';

/**
 * N° 75 : sauvegarde et restauration des parties (backups horodatés).
 * Les chemins de sauvegarde par jeu sont stockés localement (`save-paths.json`, propre à chaque machine)
 * et le dossier racine de backup est lu depuis `SystemPrefs.backupFolder` (disque local, cloud ou partage réseau).
 */

const SAFE_BACKUP_ID_RE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}_[0-9]{2}-[0-9]{2}-[0-9]{2}(?:-[a-z0-9]{1,8})?$/;
/**
 * Limite de sécurité contre les boucles de dossiers. Une copie qui la dépasse échoue avec un message clair :
 * on ne saute jamais un fichier en silence (audit n° 10, l'ancienne limite à 12 niveaux perdait des fichiers).
 */
const MAX_DEPTH = 64;

export function sanitizeGameDir(gameId: string): string {
  const cleaned = gameId
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
  return cleaned || 'game';
}

export function formatBackupId(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_` +
    `${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`
  );
}

/** Convertit un SteamID64 en AccountID (SteamID3) utilisé dans `<Steam>/userdata/<accountId>/`. */
export function steamAccountIdFromSteamId64(steamId64?: string): string | null {
  if (!steamId64 || !/^\d{17}$/.test(steamId64)) return null;
  try {
    const base = 76561197960265728n;
    const acc = BigInt(steamId64) - base;
    return acc > 0n ? acc.toString() : null;
  } catch {
    return null;
  }
}

async function isDir(p: string): Promise<boolean> {
  try {
    return (await stat(p)).isDirectory();
  } catch {
    return false;
  }
}

async function hasAnyEntry(dir: string): Promise<boolean> {
  try {
    const entries = await readdir(dir);
    return entries.length > 0;
  } catch {
    return false;
  }
}

/** Calcule récursivement la taille totale et le nombre de fichiers (ignore les liens symboliques). */
export async function dirStats(dir: string, depth = 0): Promise<{ sizeBytes: number; fileCount: number }> {
  if (depth > MAX_DEPTH) return { sizeBytes: 0, fileCount: 0 };
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return { sizeBytes: 0, fileCount: 0 };
  }
  let sizeBytes = 0;
  let fileCount = 0;
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    let st;
    try {
      st = await lstat(full);
    } catch {
      continue;
    }
    if (st.isSymbolicLink()) continue;
    if (st.isDirectory()) {
      const sub = await dirStats(full, depth + 1);
      sizeBytes += sub.sizeBytes;
      fileCount += sub.fileCount;
    } else if (st.isFile()) {
      sizeBytes += st.size;
      fileCount += 1;
    }
  }
  return { sizeBytes, fileCount };
}

async function pathExists(p: string): Promise<boolean> {
  try {
    await lstat(p);
    return true;
  } catch {
    return false;
  }
}

/** Recopie un lien symbolique tel quel (sans suivre sa cible). */
async function copySymlink(from: string, to: string): Promise<void> {
  const target = await readlink(from);
  const targetIsDir = await stat(from).then((st) => st.isDirectory()).catch(() => false);
  const type = targetIsDir ? (process.platform === 'win32' ? 'junction' : 'dir') : 'file';
  try {
    await symlink(target, to, type);
  } catch {
    throw new Error(t('Impossible de copier le lien « {name} » : copie arrêtée pour ne rien perdre.', { name: path.basename(from) }));
  }
}

/**
 * Copie récursive. Les liens symboliques sont recopiés comme liens (jamais suivis).
 * Au-delà de MAX_DEPTH niveaux, la copie échoue au lieu d'ignorer des fichiers.
 */
async function copyTree(src: string, dest: string, depth = 0): Promise<void> {
  if (depth > MAX_DEPTH) {
    throw new Error(t('Dossier trop profond (plus de {max} niveaux) : copie arrêtée pour ne rien perdre.', { max: MAX_DEPTH }));
  }
  await mkdir(dest, { recursive: true });
  const entries = await readdir(src, { withFileTypes: true });
  for (const entry of entries) {
    const from = path.join(src, entry.name);
    const to = path.join(dest, entry.name);
    const st = await lstat(from);
    if (st.isSymbolicLink()) {
      await copySymlink(from, to);
    } else if (st.isDirectory()) {
      await copyTree(from, to, depth + 1);
    } else if (st.isFile()) {
      await cp(from, to, { force: true });
    }
  }
}

function titleVariants(title: string): string[] {
  const clean = title.replace(/[™®©:<>|"?*/\\]/g, '').replace(/\s+/g, ' ').trim();
  const compact = clean.replace(/\s+/g, '');
  const out = [clean];
  if (compact && compact !== clean) out.push(compact);
  return out.filter(Boolean);
}

export interface SaveDetectEnv {
  steamPath?: string | null;
  steamId?: string;
  platform?: NodeJS.Platform;
  homeDir?: string;
  appData?: string;
  localAppData?: string;
}

/**
 * Détection heuristique d'un dossier de sauvegarde local pour un jeu :
 * 1) Steam Cloud local : `<Steam>/userdata/<accountId>/<appId>/remote`
 * 2) Emplacements usuels (Documents/My Games, Saved Games, AppData/LocalLow, AppData/Local, AppData/Roaming, macOS Application Support).
 */
export async function detectGameSavePath(
  game: Pick<Game, 'platform' | 'platformId' | 'title' | 'meta'>,
  env: SaveDetectEnv = {},
): Promise<string | null> {
  const plat = env.platform ?? process.platform;
  const home = env.homeDir ?? homedir();

  // 1. Steam userdata/<accountId>/<appId>/remote
  if (game.platform === 'steam' && /^\d+$/.test(game.platformId) && env.steamPath) {
    const userdata = path.join(env.steamPath, 'userdata');
    const preferredAcc = steamAccountIdFromSteamId64(env.steamId);
    const accounts: string[] = [];
    if (preferredAcc) accounts.push(preferredAcc);
    try {
      const dirs = await readdir(userdata);
      for (const d of dirs) {
        if (/^\d+$/.test(d) && !accounts.includes(d)) accounts.push(d);
      }
    } catch {
      /* userdata absent */
    }
    for (const acc of accounts) {
      const remote = path.join(userdata, acc, game.platformId, 'remote');
      if (await isDir(remote)) return remote;
    }
  }

  // 2. Emplacements standards par OS
  const names = titleVariants(game.title);
  const dev = game.meta?.developer ? titleVariants(game.meta.developer)[0] : null;
  const candidates: string[] = [];

  if (plat === 'win32') {
    const docs = path.join(home, 'Documents');
    const savedGames = path.join(home, 'Saved Games');
    const local = env.localAppData || path.join(home, 'AppData', 'Local');
    const localLow = path.join(home, 'AppData', 'LocalLow');
    const roaming = env.appData || path.join(home, 'AppData', 'Roaming');
    for (const n of names) {
      candidates.push(
        path.join(docs, 'My Games', n),
        path.join(savedGames, n),
        path.join(local, n, 'Saved', 'SaveGames'),
        path.join(local, n),
        path.join(roaming, n),
      );
      if (dev) {
        candidates.push(path.join(localLow, dev, n), path.join(roaming, dev, n), path.join(docs, dev, n));
      }
    }
  } else if (plat === 'darwin') {
    const appSupport = path.join(home, 'Library', 'Application Support');
    for (const n of names) {
      candidates.push(path.join(appSupport, n));
      if (dev) candidates.push(path.join(appSupport, dev, n));
    }
  } else {
    const xdgData = path.join(home, '.local', 'share');
    const xdgConfig = path.join(home, '.config');
    for (const n of names) {
      candidates.push(path.join(xdgData, n), path.join(xdgConfig, n));
    }
  }

  for (const dir of candidates) {
    if ((await isDir(dir)) && (await hasAnyEntry(dir))) return dir;
  }
  return null;
}

/** N° 12 : pourquoi un dossier ne peut pas recevoir une restauration (null = d'accord). */
export type RestoreTargetProblem = 'root' | 'system' | 'home' | 'app';

export interface RestoreTargetContext {
  platform: NodeJS.Platform;
  homeDir: string;
  /** Données d'ArcadeX (userData). */
  userDataDir: string;
  /** Dossier global des backups. */
  backupRoot: string | null;
  /** Dossier Windows (%SystemRoot%), C:\Windows par défaut. */
  systemRoot?: string;
}

/**
 * Refuse les dossiers qu'une restauration ne doit jamais viser (elle déplace le dossier entier de côté) :
 * racine d'un disque, dossiers système, dossier personnel ou un de ses parents, données d'ArcadeX et dossier de backups.
 */
export function restoreTargetProblem(target: string, ctx: RestoreTargetContext): RestoreTargetProblem | null {
  const win = ctx.platform === 'win32';
  const p = win ? path.win32 : path.posix;
  const norm = (x: string) => {
    const r = p.resolve(x);
    return win ? r.toLowerCase() : r;
  };
  const inside = (child: string, parent: string) => {
    const rel = p.relative(parent, child);
    return rel === '' || (rel !== '..' && !rel.startsWith(`..${p.sep}`) && !p.isAbsolute(rel));
  };
  const dest = norm(target);
  if (p.parse(dest).root === dest) return 'root';

  if (win) {
    const sysRoot = norm(ctx.systemRoot || 'C:\\Windows');
    const drive = p.parse(sysRoot).root;
    if (inside(dest, sysRoot)) return 'system';
    const exact = ['Program Files', 'Program Files (x86)', 'ProgramData'].map((n) => norm(p.join(drive, n)));
    if (exact.includes(dest)) return 'system';
  } else {
    const insideSys = ['/bin', '/sbin', '/usr', '/etc', '/System', '/proc', '/sys', '/dev', '/boot', '/lib', '/lib64'];
    const exactSys = ['/Applications', '/Library', '/opt', '/var', '/private', '/tmp', '/home', '/Users', '/Volumes', '/mnt', '/media'];
    if (insideSys.some((d) => inside(dest, d)) || exactSys.includes(dest)) return 'system';
  }

  // Le dossier personnel lui-même ou un de ses parents (ex. C:\Users).
  if (inside(norm(ctx.homeDir), dest)) return 'home';

  // Les données d'ArcadeX et le dossier de backups : ni dedans, ni un de leurs parents.
  for (const own of [ctx.userDataDir, ctx.backupRoot]) {
    if (!own) continue;
    const o = norm(own);
    if (inside(dest, o) || inside(o, dest)) return 'app';
  }
  return null;
}

async function realOr(p: string): Promise<string> {
  return realpath(p).catch(() => path.resolve(p));
}

/** Vérifie qu'un dossier existe, est bien un dossier et peut recevoir une restauration ; lève une erreur claire sinon. */
export async function assertRestoreTarget(target: string, ctx: RestoreTargetContext): Promise<void> {
  const st = await stat(target).catch(() => null);
  if (!st || !st.isDirectory()) {
    throw new Error(t('Le dossier de destination n’existe pas (ou n’est pas un dossier). Choisis-le de nouveau.'));
  }
  const real = await realOr(target);
  const realCtx: RestoreTargetContext = {
    ...ctx,
    homeDir: await realOr(ctx.homeDir),
    userDataDir: await realOr(ctx.userDataDir),
    backupRoot: ctx.backupRoot ? await realOr(ctx.backupRoot) : null,
  };
  const problem = restoreTargetProblem(target, ctx) ?? restoreTargetProblem(real, realCtx);
  if (problem === 'root') throw new Error(t('Impossible de restaurer à la racine d’un disque. Choisis le dossier de sauvegarde du jeu.'));
  if (problem === 'system') throw new Error(t('Impossible de restaurer dans un dossier système. Choisis le dossier de sauvegarde du jeu.'));
  if (problem === 'home') throw new Error(t('Impossible de restaurer dans ton dossier personnel ou un dossier qui le contient. Choisis le dossier de sauvegarde du jeu.'));
  if (problem === 'app') throw new Error(t('Impossible de restaurer dans les données d’ArcadeX ou le dossier des backups. Choisis le dossier de sauvegarde du jeu.'));
}

interface BackupMetaFile {
  id: string;
  gameId: string;
  gameTitle: string;
  createdAt: string;
  sourcePath?: string;
  sizeBytes?: number;
  fileCount?: number;
  note?: string;
}

/** Lit meta.json ; null si absent ou illisible (copie incomplète). */
async function readBackupMeta(dir: string): Promise<BackupMetaFile | null> {
  try {
    const raw = JSON.parse(await readFile(path.join(dir, 'meta.json'), 'utf8')) as unknown;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const meta = raw as BackupMetaFile;
    return typeof meta.createdAt === 'string' ? meta : null;
  } catch {
    return null;
  }
}

/** Préfixe des dossiers de copie en cours d'écriture (jamais listés comme sauvegardes). */
const TEMP_PREFIX = '.en-cours-';
/** Un dossier temporaire plus vieux que ça vient d'une copie interrompue : on peut le retirer. */
const STALE_TEMP_MS = 24 * 60 * 60 * 1000;

export interface SaveBackupDeps {
  /** Dossier userData local (pour stocker save-paths.json). */
  userDataDir: string;
  /** Dossier racine de backup choisi par l'utilisateur (null si non configuré). */
  getBackupRoot: () => string | null;
  /** Chemin Steam détecté (pour userdata/<accountId>/<appId>/remote). */
  steamPath: () => Promise<string | null>;
  /** SteamID64 courant (facultatif, pour privilégier le bon compte dans userdata). */
  steamId?: () => Promise<string | undefined>;
  now?: () => Date;
  detectEnv?: Partial<SaveDetectEnv>;
}

export class SaveBackupService {
  private readonly pathsFile: string;
  private customPaths: Record<string, string> | null = null;
  private readonly now: () => Date;

  constructor(private readonly deps: SaveBackupDeps) {
    this.pathsFile = path.join(deps.userDataDir, 'save-paths.json');
    this.now = deps.now ?? (() => new Date());
  }

  private async loadPaths(): Promise<Record<string, string>> {
    if (this.customPaths) return this.customPaths;
    try {
      const raw = JSON.parse(await readFile(this.pathsFile, 'utf8')) as unknown;
      const out: Record<string, string> = {};
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
        for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
          if (typeof v === 'string' && v.trim()) out[k] = v.trim();
        }
      }
      this.customPaths = out;
    } catch {
      this.customPaths = {};
    }
    return this.customPaths;
  }

  private async savePaths(): Promise<void> {
    const map = await this.loadPaths();
    await mkdir(path.dirname(this.pathsFile), { recursive: true });
    const tmp = `${this.pathsFile}.tmp`;
    await writeFile(tmp, JSON.stringify(map, null, 2));
    await rename(tmp, this.pathsFile);
  }

  private restoreContext(backupRoot: string | null): RestoreTargetContext {
    return {
      // Les vrais chemins du disque suivent le vrai système, même quand la détection est simulée.
      platform: process.platform,
      homeDir: this.deps.detectEnv?.homeDir ?? homedir(),
      userDataDir: this.deps.userDataDir,
      backupRoot,
      systemRoot: process.env.SystemRoot || process.env.windir,
    };
  }

  /** N° 12 : refuse un dossier choisi à la main qui ne peut pas servir de dossier de sauvegarde du jeu. */
  async checkSaveFolder(folder: string): Promise<void> {
    await assertRestoreTarget(folder, this.restoreContext(this.deps.getBackupRoot()));
  }

  async setCustomSavePath(gameId: string, folder: string | null): Promise<void> {
    const map = await this.loadPaths();
    if (!folder || !folder.trim()) {
      delete map[gameId];
    } else {
      map[gameId] = folder.trim();
    }
    await this.savePaths();
  }

  private async listBackups(backupRoot: string, gameId: string): Promise<SaveBackupEntry[]> {
    const gameDir = path.join(backupRoot, sanitizeGameDir(gameId));
    let names: string[];
    try {
      names = await readdir(gameDir);
    } catch {
      return [];
    }
    const items: SaveBackupEntry[] = [];
    for (const id of names) {
      if (!SAFE_BACKUP_ID_RE.test(id)) continue;
      const dir = path.join(gameDir, id);
      if (!(await isDir(dir))) continue;
      const meta = await readBackupMeta(dir);
      const filesDir = path.join(dir, 'files');
      let sizeBytes = meta?.sizeBytes;
      let fileCount = meta?.fileCount;
      if (typeof sizeBytes !== 'number' || typeof fileCount !== 'number') {
        const stats = await dirStats((await isDir(filesDir)) ? filesDir : dir);
        sizeBytes = stats.sizeBytes;
        fileCount = stats.fileCount;
      }
      let createdAt = meta?.createdAt;
      if (!createdAt || Number.isNaN(Date.parse(createdAt))) {
        const st = await stat(dir).catch(() => null);
        createdAt = st ? st.mtime.toISOString() : new Date(0).toISOString();
      }
      items.push({
        id,
        createdAt,
        sizeBytes,
        fileCount,
        ...(meta?.sourcePath ? { sourcePath: meta.sourcePath } : {}),
        ...(meta?.note ? { note: meta.note } : {}),
        // N° 11 : meta.json est écrit en dernier ; sans lui, la copie a été coupée en cours de route.
        ...(meta ? {} : { incomplete: true }),
      });
    }
    // Les copies complètes d'abord (la plus récente en tête), les incomplètes à la fin.
    items.sort(
      (a, b) =>
        Number(Boolean(a.incomplete)) - Number(Boolean(b.incomplete)) ||
        Date.parse(b.createdAt) - Date.parse(a.createdAt) ||
        b.id.localeCompare(a.id),
    );
    return items;
  }

  async getGameSaveInfo(game: Pick<Game, 'id' | 'platform' | 'platformId' | 'title' | 'meta'>): Promise<GameSaveInfo> {
    const backupRoot = this.deps.getBackupRoot();
    const map = await this.loadPaths();
    const customPath = map[game.id] ?? null;
    const sp = await this.deps.steamPath().catch(() => null);
    const steamId = await this.deps.steamId?.().catch(() => undefined);
    const detectedPath = await detectGameSavePath(game, {
      steamPath: sp,
      steamId,
      ...this.deps.detectEnv,
    });
    const savePath = customPath ?? detectedPath;
    const sourceExists = savePath ? await isDir(savePath) : false;
    const backups = backupRoot ? await this.listBackups(backupRoot, game.id) : [];
    return {
      gameId: game.id,
      backupRoot,
      savePath,
      detectedPath,
      customPath,
      sourceExists,
      backups,
    };
  }

  /** Retire les dossiers temporaires laissés par une copie interrompue il y a longtemps. */
  private async removeStaleTemps(gameDir: string, now: Date): Promise<void> {
    let names: string[];
    try {
      names = await readdir(gameDir);
    } catch {
      return;
    }
    for (const name of names) {
      if (!name.startsWith(TEMP_PREFIX)) continue;
      const full = path.join(gameDir, name);
      const st = await lstat(full).catch(() => null);
      if (st && now.getTime() - st.mtime.getTime() > STALE_TEMP_MS) {
        await rm(full, { recursive: true, force: true }).catch(() => undefined);
      }
    }
  }

  private async createBackupInternal(
    game: Pick<Game, 'id' | 'title'>,
    backupRoot: string,
    sourcePath: string,
    note?: string,
  ): Promise<SaveBackupEntry> {
    const gameDir = path.join(backupRoot, sanitizeGameDir(game.id));
    await mkdir(gameDir, { recursive: true });
    const now = this.now();
    const baseId = formatBackupId(now);
    await this.removeStaleTemps(gameDir, now);
    // N° 11 : tout est écrit dans un dossier temporaire (ignoré par la liste), meta.json en dernier,
    // puis renommé d'un coup : une copie coupée en plein milieu n'apparaît jamais comme complète.
    // Le dossier temporaire est créé sans `recursive` : deux copies lancées la même seconde ne se marchent pas dessus.
    let id = baseId;
    let suffix = 1;
    let tempDir = '';
    for (;;) {
      if (!(await pathExists(path.join(gameDir, id)))) {
        tempDir = path.join(gameDir, `${TEMP_PREFIX}${id}`);
        try {
          await mkdir(tempDir);
          break;
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
        }
      }
      id = `${baseId}-${++suffix}`;
    }
    const targetDir = path.join(gameDir, id);
    const filesDir = path.join(tempDir, 'files');
    let meta: BackupMetaFile;
    let stats: { sizeBytes: number; fileCount: number };
    try {
      await copyTree(sourcePath, filesDir);
      stats = await dirStats(filesDir);
      meta = {
        id,
        gameId: game.id,
        gameTitle: game.title,
        createdAt: now.toISOString(),
        sourcePath,
        sizeBytes: stats.sizeBytes,
        fileCount: stats.fileCount,
        ...(note ? { note } : {}),
      };
      await writeFile(path.join(tempDir, 'meta.json'), JSON.stringify(meta, null, 2));
      await rename(tempDir, targetDir);
    } catch (e) {
      await rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
      throw e;
    }
    return {
      id,
      createdAt: meta.createdAt,
      sizeBytes: stats.sizeBytes,
      fileCount: stats.fileCount,
      sourcePath,
      ...(note ? { note } : {}),
    };
  }

  async backup(game: Pick<Game, 'id' | 'platform' | 'platformId' | 'title' | 'meta'>): Promise<GameSaveInfo> {
    const current = await this.getGameSaveInfo(game);
    if (!current.backupRoot) {
      throw new Error(t('Choisis d’abord un dossier de sauvegarde global dans les Réglages.'));
    }
    if (!current.savePath || !current.sourceExists) {
      throw new Error(t('Dossier de sauvegarde du jeu introuvable. Sélectionne-le manuellement.'));
    }
    const stats = await dirStats(current.savePath);
    if (stats.fileCount === 0) {
      throw new Error(t('Le dossier de sauvegarde est vide : rien à copier.'));
    }
    await this.createBackupInternal(game, current.backupRoot, current.savePath);
    return this.getGameSaveInfo(game);
  }

  async restore(
    game: Pick<Game, 'id' | 'platform' | 'platformId' | 'title' | 'meta'>,
    backupId: string,
    options: { allowIncomplete?: boolean } = {},
  ): Promise<GameSaveInfo> {
    if (!SAFE_BACKUP_ID_RE.test(backupId)) {
      throw new Error(t('Identifiant de sauvegarde invalide.'));
    }
    const current = await this.getGameSaveInfo(game);
    if (!current.backupRoot) {
      throw new Error(t('Aucun dossier de sauvegarde global configuré.'));
    }
    const backupDir = path.join(current.backupRoot, sanitizeGameDir(game.id), backupId);
    const filesDir = path.join(backupDir, 'files');
    if (!(await isDir(filesDir))) {
      throw new Error(t('Sauvegarde introuvable.'));
    }
    const meta = await readBackupMeta(backupDir);
    if (!meta && !options.allowIncomplete) {
      throw new Error(t('Cette copie est incomplète (sauvegarde interrompue) : des fichiers peuvent manquer.'));
    }
    // N° 12 : seulement le dossier du jeu connu sur CE PC. Le chemin noté dans la copie (meta.sourcePath)
    // peut venir d'un autre PC ou être abîmé : il n'est jamais utilisé comme destination.
    const destination = current.savePath;
    if (!destination) {
      throw new Error(t('Choisis d’abord le dossier de sauvegarde du jeu pour restaurer.'));
    }
    await assertRestoreTarget(destination, this.restoreContext(current.backupRoot));
    // Filet de sécurité n° 1 : copie « Avant restauration » visible dans la liste.
    // Si elle échoue (dossier trop profond, lien impossible à copier…), on s'arrête avant de toucher à quoi que ce soit.
    const destExists = await pathExists(destination);
    const destHadEntries = destExists && (await hasAnyEntry(destination));
    if (destHadEntries) {
      await this.createBackupInternal(game, current.backupRoot, destination, t('Avant restauration'));
    }
    // Filet de sécurité n° 2 : le dossier actuel est déplacé tel quel (même disque, rien n'est effacé)
    // dans un dossier voisin daté « avant-restauration », puis la copie choisie est recopiée à sa place.
    let aside: string | null = null;
    if (destExists) {
      const base = `${path.resolve(destination)}.avant-restauration-${formatBackupId(this.now())}`;
      aside = base;
      let n = 1;
      while (await pathExists(aside)) aside = `${base}-${++n}`;
      try {
        await rename(destination, aside);
      } catch {
        throw new Error(t('Impossible de mettre de côté le dossier actuel (le jeu est peut-être ouvert). Rien n’a été modifié.'));
      }
    }
    try {
      await copyTree(filesDir, destination);
    } catch (e) {
      // Retour en arrière : on retire la copie partielle et on remet le dossier d'origine.
      await rm(destination, { recursive: true, force: true }).catch(() => undefined);
      if (aside) await rename(aside, destination);
      throw e;
    }
    // Un dossier d'origine vide n'a rien à garder : on ne laisse pas traîner un dossier vide.
    if (aside && !destHadEntries) await rmdir(aside).catch(() => undefined);
    return this.getGameSaveInfo(game);
  }

  async remove(game: Pick<Game, 'id' | 'platform' | 'platformId' | 'title' | 'meta'>, backupId: string): Promise<GameSaveInfo> {
    if (!SAFE_BACKUP_ID_RE.test(backupId)) {
      throw new Error(t('Identifiant de sauvegarde invalide.'));
    }
    const backupRoot = this.deps.getBackupRoot();
    if (!backupRoot) {
      throw new Error(t('Aucun dossier de sauvegarde global configuré.'));
    }
    const target = path.join(backupRoot, sanitizeGameDir(game.id), backupId);
    await rm(target, { recursive: true, force: true });
    return this.getGameSaveInfo(game);
  }
}

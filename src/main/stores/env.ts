import { execFile } from 'node:child_process';
import { access, copyFile, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { readRegistrySnapshot, type RegistrySnapshot } from './registry';

/**
 * Connecteurs : tout ce qu'un détecteur lit sur le PC passe par cet environnement, pour être
 * remplacé par un faux dans les tests (fichiers, registre, disques, système).
 */
export interface StoreEnv {
  platform: NodeJS.Platform;
  /** C:\ProgramData */
  programData: string;
  /** C:\Program Files */
  programFiles: string;
  /** C:\Program Files (x86) */
  programFilesX86: string;
  /** C:\Windows */
  systemRoot: string;
  /** Texte UTF-8 sans BOM ; null si absent ou illisible. */
  readText(p: string): Promise<string | null>;
  readBytes(p: string): Promise<Buffer | null>;
  /** Noms des entrées d'un dossier ; null s'il n'existe pas. */
  list(p: string): Promise<string[] | null>;
  exists(p: string): Promise<boolean>;
  /** Instantané du registre, lu une seule fois par environnement. */
  registry(): Promise<RegistrySnapshot>;
  /** Disques fixes (« C:\ », « D:\ ») ; « / » hors Windows. */
  drives(): Promise<string[]>;
  /**
   * Lit une base SQLite d'un lanceur (ex. GOG Galaxy) **sur une copie** : le lanceur peut la garder
   * ouverte et elle n'est jamais modifiée. null si elle est absente ou illisible.
   */
  sqlite<T>(p: string, read: (db: SqliteReader) => T): Promise<T | null>;
}

/** Lecture seule d'une base SQLite : chaque requête rend ses lignes. */
export interface SqliteReader {
  all(sql: string, ...params: (string | number)[]): Record<string, unknown>[];
}

type SqliteModule = { DatabaseSync: new (p: string, o?: { readOnly?: boolean }) => { prepare(sql: string): { all(...p: (string | number)[]): unknown[] }; close(): void } };

/** `node:sqlite` (intégré à Node 22.5+ et à Electron), chargé à la demande : absent → null. */
function loadSqlite(): SqliteModule | null {
  try {
    return (process.getBuiltinModule?.('node:sqlite') as SqliteModule | undefined) ?? null;
  } catch {
    return null;
  }
}

/** Copie la base (et ses fichiers -wal/-shm de journal) dans un dossier temporaire, la lit, puis efface la copie. */
export async function readSqliteCopy<T>(p: string, read: (db: SqliteReader) => T): Promise<T | null> {
  const sqlite = loadSqlite();
  if (!sqlite) return null;
  let dir: string | null = null;
  try {
    await access(p);
    dir = await mkdtemp(path.join(tmpdir(), 'arcadex-db-'));
    const copy = path.join(dir, 'library.db');
    await copyFile(p, copy);
    for (const ext of ['-wal', '-shm']) await copyFile(p + ext, copy + ext).catch(() => undefined);
    const db = new sqlite.DatabaseSync(copy);
    try {
      return read({ all: (sql, ...params) => db.prepare(sql).all(...params) as Record<string, unknown>[] });
    } finally {
      db.close();
    }
  } catch (err) {
    console.warn('[connecteurs] base SQLite illisible :', err instanceof Error ? err.message : err);
    return null;
  } finally {
    if (dir) await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

type Run = (cmd: string, args: string[]) => Promise<string>;

const runCommand: Run = (cmd, args) =>
  new Promise((resolve, reject) => {
    execFile(cmd, args, { windowsHide: true, maxBuffer: 32 * 1024 * 1024, timeout: 60_000 }, (err, stdout) => (err ? reject(err) : resolve(String(stdout))));
  });

/** Chemin assemblé à la façon du système visé (antislashs sous Windows). */
export function joinFor(env: Pick<StoreEnv, 'platform'>, ...parts: string[]): string {
  return env.platform === 'win32' ? path.win32.join(...parts) : path.posix.join(...parts);
}

/** Chemin lu dans un fichier de lanceur, réécrit à la façon du système, sans séparateur final (« D:\\ » gardé). */
export function nativePath(env: Pick<StoreEnv, 'platform'>, p: string): string {
  if (env.platform !== 'win32') return p.replace(/\/+$/, '') || '/';
  const s = p.replace(/\//g, '\\');
  return /^[A-Za-z]:\\*$/.test(s) ? `${s.slice(0, 2)}\\` : s.replace(/\\+$/, '');
}

/** Nom du dernier dossier d'un chemin (« D:\\GOG Games\\Jeu\\ » → « Jeu ») ; rien pour une racine de disque. */
export function folderName(p: string): string | undefined {
  const name = p.replace(/[\\/]+$/, '').split(/[\\/]/).pop();
  return name && !/^[A-Za-z]:$/.test(name) ? name : undefined;
}

export function createStoreEnv(platform: NodeJS.Platform = process.platform, run: Run = runCommand, vars: NodeJS.ProcessEnv = process.env): StoreEnv {
  let snapshot: Promise<RegistrySnapshot> | null = null;
  const registry = () => (snapshot ??= readRegistrySnapshot(platform, run));
  return {
    platform,
    programData: vars.ProgramData || vars.PROGRAMDATA || 'C:\\ProgramData',
    programFiles: vars.ProgramFiles || vars.PROGRAMFILES || 'C:\\Program Files',
    programFilesX86: vars['ProgramFiles(x86)'] || vars['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)',
    systemRoot: vars.SystemRoot || vars.SYSTEMROOT || 'C:\\Windows',
    async readText(p) {
      try {
        return (await readFile(p, 'utf8')).replace(/^\uFEFF/, '');
      } catch {
        return null;
      }
    },
    async readBytes(p) {
      try {
        return await readFile(p);
      } catch {
        return null;
      }
    },
    async list(p) {
      try {
        return await readdir(p);
      } catch {
        return null;
      }
    },
    async exists(p) {
      try {
        await access(p);
        return true;
      } catch {
        return false;
      }
    },
    registry,
    async drives() {
      if (platform !== 'win32') return ['/'];
      const found = (await registry()).drives;
      return found.length ? found : ['C:\\'];
    },
    sqlite: readSqliteCopy,
  };
}

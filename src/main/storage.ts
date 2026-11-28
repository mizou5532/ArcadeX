import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Game } from '@shared/types';
import type { EpicSession } from './epic/auth';

export interface UserData { favorites: string[]; collections: Record<string, string[]>; demo: boolean } // gameId → collections
export interface Secrets {
  steam?: { apiKey: string; steamId: string; personaName: string };
  epic?: EpicSession;
  /** Set when Epic refused to refresh the stored login: keeps "Reconnecte-toi à Epic" until login/logout. */
  epicExpired?: boolean;
  igdb?: { clientId: string; clientSecret: string };
}
export interface CachedLibrary { games: Game[]; refreshedAt: string | null }
export interface Crypto { encrypt(s: string): Buffer; decrypt(b: Buffer): string }

let tmpCounter = 0;
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStringArray = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');

/**
 * Files under the app data dir: cache/library.json (disposable), user-data.json (collections,
 * favourites — never touched by clearCache) and secrets.bin (encrypted with the injected crypto).
 */
export class Storage {
  private readonly cacheDir: string;

  constructor(private readonly dir: string, private readonly crypto: Crypto) {
    this.cacheDir = path.join(dir, 'cache');
  }

  private async read(file: string): Promise<Buffer | null> {
    try {
      return await readFile(file);
    } catch {
      return null;
    }
  }

  /** Write to a temp file then rename, so a crash never leaves a half-written file. */
  private async write(file: string, data: string | Buffer): Promise<void> {
    await mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.${++tmpCounter}.tmp`;
    await writeFile(tmp, data);
    await rename(tmp, file);
  }

  private async readJson(file: string): Promise<unknown> {
    const buf = await this.read(file);
    if (!buf) return null;
    try {
      return JSON.parse(buf.toString('utf8'));
    } catch {
      return null;
    }
  }

  async readCache(): Promise<CachedLibrary | null> {
    const v = await this.readJson(path.join(this.cacheDir, 'library.json'));
    if (!isObject(v) || !Array.isArray(v.games)) return null;
    return { games: v.games as Game[], refreshedAt: typeof v.refreshedAt === 'string' ? v.refreshedAt : null };
  }

  async writeCache(c: CachedLibrary): Promise<void> {
    await this.write(path.join(this.cacheDir, 'library.json'), JSON.stringify(c));
  }

  async clearCache(): Promise<void> {
    await rm(this.cacheDir, { recursive: true, force: true });
  }

  async readUserData(): Promise<UserData> {
    const v = await this.readJson(path.join(this.dir, 'user-data.json'));
    const o = isObject(v) ? v : {};
    const collections: Record<string, string[]> = {};
    if (isObject(o.collections)) {
      for (const [id, list] of Object.entries(o.collections)) if (isStringArray(list)) collections[id] = list;
    }
    return { favorites: isStringArray(o.favorites) ? o.favorites : [], collections, demo: o.demo === true };
  }

  async writeUserData(u: UserData): Promise<void> {
    await this.write(path.join(this.dir, 'user-data.json'), JSON.stringify(u, null, 2));
  }

  async readSecrets(): Promise<Secrets> {
    const buf = await this.read(path.join(this.dir, 'secrets.bin'));
    if (!buf) return {};
    try {
      const v: unknown = JSON.parse(this.crypto.decrypt(buf));
      return isObject(v) ? (v as Secrets) : {};
    } catch {
      return {};
    }
  }

  async writeSecrets(s: Secrets): Promise<void> {
    await this.write(path.join(this.dir, 'secrets.bin'), this.crypto.encrypt(JSON.stringify(s)));
  }
}

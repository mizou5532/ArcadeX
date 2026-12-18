import { readSqliteCopy, type StoreEnv } from '../../../src/main/stores/env';
import type { RegistrySnapshot } from '../../../src/main/stores/registry';

export interface FakeEnvOptions {
  platform?: NodeJS.Platform;
  /** Chemin → contenu (texte ou octets). Les dossiers parents existent d'office. */
  files?: Record<string, string | Buffer>;
  /** Dossiers vides à créer. */
  dirs?: string[];
  registry?: Partial<RegistrySnapshot>;
  drives?: string[];
  /** Chemin du faux PC → vraie base SQLite sur le disque des tests. */
  sqlite?: Record<string, string>;
}

/**
 * Faux PC pour les connecteurs : sous Windows, chemins insensibles à la casse et aux « / » ;
 * aucune lecture du vrai disque ni du vrai registre.
 */
export function fakeEnv(o: FakeEnvOptions = {}): StoreEnv & { registryCalls: () => number } {
  const platform = o.platform ?? 'win32';
  const win = platform === 'win32';
  const split = (p: string) => (win ? p.replace(/\//g, '\\').split('\\') : p.split('/')).filter((x, i) => x !== '' || i === 0);
  const key = (parts: string[]) => (win ? parts.join('\\').toLowerCase() : parts.join('/') || '/');
  const files = new Map<string, string | Buffer>();
  const children = new Map<string, Set<string>>();
  /** Chaque dossier parent connaît le nom (avec sa casse) de l'entrée suivante. */
  const addAncestors = (parts: string[]) => {
    if (!children.has(key(parts.slice(0, 1)))) children.set(key(parts.slice(0, 1)), new Set());
    for (let i = 1; i < parts.length; i++) {
      const dir = key(parts.slice(0, i));
      const set = children.get(dir) ?? new Set<string>();
      set.add(parts[i]);
      children.set(dir, set);
    }
  };
  for (const [p, content] of Object.entries(o.files ?? {})) {
    const parts = split(p);
    files.set(key(parts), content);
    addAncestors(parts);
  }
  for (const d of o.dirs ?? []) {
    const parts = split(d);
    addAncestors(parts);
    if (!children.has(key(parts))) children.set(key(parts), new Set());
  }
  let calls = 0;
  const snapshot: RegistrySnapshot = { uninstall: [], ubisoftInstalls: [], gogGames: [], rockstarGames: [], launchers: {}, drives: [], ...o.registry };
  return {
    platform,
    programData: win ? 'C:\\ProgramData' : '/Library/Application Support',
    programFiles: 'C:\\Program Files',
    programFilesX86: 'C:\\Program Files (x86)',
    systemRoot: 'C:\\Windows',
    async readText(p) {
      const c = files.get(key(split(p)));
      if (c === undefined) return null;
      return (typeof c === 'string' ? c : c.toString('utf8')).replace(/^\uFEFF/, '');
    },
    async readBytes(p) {
      const c = files.get(key(split(p)));
      if (c === undefined) return null;
      return typeof c === 'string' ? Buffer.from(c, 'utf8') : c;
    },
    async list(p) {
      const set = children.get(key(split(p)));
      return set ? [...set] : null;
    },
    async exists(p) {
      const k = key(split(p));
      return files.has(k) || children.has(k);
    },
    async registry() {
      calls++;
      return snapshot;
    },
    async drives() {
      return o.drives ?? (win ? ['C:\\'] : ['/']);
    },
    async sqlite(p, read) {
      const real = Object.entries(o.sqlite ?? {}).find(([fake]) => key(split(fake)) === key(split(p)))?.[1];
      return real ? readSqliteCopy(real, read) : null;
    },
    registryCalls: () => calls,
  };
}

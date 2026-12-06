import { createHash } from 'node:crypto';
import path from 'node:path';
import type { Game, GameLaunch } from '@shared/types';
import { joinFor, type StoreEnv } from './env';
import { storeGame, type StoreDetector } from './game';

/**
 * Connecteur Xbox / Game Pass PC (jeux GDK) : chaque disque peut avoir un fichier `.GamingRoot`
 * qui nomme son dossier de jeux (« XboxGames ») ; chaque jeu y a `Content\appxmanifest.xml`
 * (identité du paquet, application) et `MicrosoftGame.config` (StoreId, nom affiché).
 * Lancement : `explorer.exe shell:AppsFolder\<famille du paquet>!<application>`.
 */

/** `.GamingRoot` : « RGBX », nombre de dossiers (32 bits), puis chaque chemin en UTF-16 terminé par un zéro. */
export function parseGamingRoot(buf: Buffer): string[] | null {
  if (buf.length < 8 || buf.toString('latin1', 0, 4) !== 'RGBX') return null;
  const count = buf.readUInt32LE(4);
  const folders: string[] = [];
  let pos = 8;
  for (let n = 0; n < count; n++) {
    let end = pos;
    while (end + 1 < buf.length && (buf[end] !== 0 || buf[end + 1] !== 0)) end += 2;
    if (end + 1 >= buf.length) return null; // pas de zéro final : fichier tronqué
    folders.push(buf.toString('utf16le', pos, end));
    pos = end + 2;
  }
  return folders;
}

const CROCKFORD = '0123456789abcdefghjkmnpqrstvwxyz';

/** Identifiant d'éditeur Windows : SHA-256 de l'éditeur (UTF-16), 8 premiers octets + un bit nul, en base 32 Crockford. */
export function publisherId(publisher: string): string {
  const hash = createHash('sha256').update(Buffer.from(publisher, 'utf16le')).digest();
  const bits = hash.readBigUInt64BE(0) << 1n; // 65 bits = 13 caractères de 5 bits
  let out = '';
  for (let i = 12; i >= 0; i--) out += CROCKFORD[Number((bits >> BigInt(i * 5)) & 31n)];
  return out;
}

export function packageFamilyName(name: string, publisher: string): string {
  return `${name}_${publisherId(publisher)}`;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g, (whole, e: string) => {
    if (!e.startsWith('#')) return ENTITIES[e];
    const code = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}

const withoutComments = (xml: string) => xml.replace(/^\uFEFF/, '').replace(/<!--[\s\S]*?-->/g, '');

/** Attributs de la première balise `<name …>` (valeurs entre guillemets, « > » permis dedans). */
function element(xml: string, name: string): Record<string, string> | null {
  const m = new RegExp(`<${name}((?:\\s+[\\w:.-]+\\s*=\\s*(?:"[^"]*"|'[^']*'))*)\\s*/?>`).exec(xml);
  if (!m) return null;
  const attrs: Record<string, string> = {};
  for (const a of m[1].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[a[1]] = decodeEntities(a[2] ?? a[3]).trim();
  return attrs;
}

/** Texte de la première balise `<name>…</name>`. */
function text(xml: string, name: string): string | undefined {
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([^<]*)</${name}>`).exec(xml);
  return (m && decodeEntities(m[1]).trim()) || undefined;
}

export interface AppxManifest {
  name: string;
  publisher: string;
  version?: string;
  displayName?: string;
  appId?: string;
}

export function parseAppxManifest(xml: string): AppxManifest | null {
  const doc = withoutComments(xml);
  const identity = element(doc, 'Identity');
  if (!identity?.Name || !identity.Publisher) return null;
  const out: AppxManifest = { name: identity.Name, publisher: identity.Publisher };
  if (identity.Version) out.version = identity.Version;
  const displayName = text(doc, 'DisplayName');
  if (displayName) out.displayName = displayName;
  const appId = element(doc, 'Application')?.Id;
  if (appId) out.appId = appId;
  return out;
}

export interface GameConfig {
  storeId?: string;
  displayName?: string;
}

export function parseMicrosoftGameConfig(xml: string): GameConfig {
  const doc = withoutComments(xml);
  const out: GameConfig = {};
  const storeId = text(doc, 'StoreId');
  if (storeId) out.storeId = storeId;
  const displayName = element(doc, 'ShellVisuals')?.DefaultDisplayName;
  if (displayName) out.displayName = displayName;
  return out;
}

/** Nom de paquet et application tels que Windows les permet : rien qui puisse détourner la commande d'explorer. */
const PACKAGE_NAME = /^[A-Za-z0-9.-]{3,50}$/;
const APP_ID = /^[A-Za-z][A-Za-z0-9]*(\.[A-Za-z][A-Za-z0-9]*)*$/;
const STORE_ID = /^[A-Za-z0-9]{6,20}$/;

/** Les fichiers Microsoft sont en UTF-8, parfois en UTF-16 (avec sa marque FF FE). */
function decode(buf: Buffer): string {
  return buf[0] === 0xff && buf[1] === 0xfe ? buf.toString('utf16le', 2) : buf.toString('utf8').replace(/^\uFEFF/, '');
}

async function readXml(env: StoreEnv, p: string): Promise<string | null> {
  const buf = await env.readBytes(p);
  return buf ? decode(buf) : null;
}

/** « ms-resource:… » renvoie aux ressources compilées du paquet : illisible ici. */
const readable = (s: string | undefined) => (s && !/^ms-resource:/i.test(s) ? s : undefined);

/** Dossiers de jeux : ceux des `.GamingRoot`, `C:\XboxGames`, `C:\Program Files\ModifiableWindowsApps`. */
async function libraryFolders(env: StoreEnv): Promise<string[]> {
  const folders: string[] = [];
  const add = (p: string) => {
    const clean = p.replace(/[\\/]+$/, '');
    if (!folders.some((f) => f.toLowerCase() === clean.toLowerCase())) folders.push(clean);
  };
  for (const drive of await env.drives()) {
    const buf = await env.readBytes(joinFor(env, drive, '.GamingRoot'));
    for (const raw of (buf && parseGamingRoot(buf)) ?? []) {
      const folder = raw.trim().replace(/\//g, '\\');
      if (!folder) continue;
      add(/^[A-Za-z]:\\/.test(folder) ? path.win32.normalize(folder) : joinFor(env, drive, folder));
    }
  }
  const systemDrive = /^[A-Za-z]:/.exec(env.systemRoot)?.[0] ?? 'C:';
  add(joinFor(env, `${systemDrive}\\`, 'XboxGames'));
  add(joinFor(env, env.programFiles, 'ModifiableWindowsApps'));
  return folders;
}

export const detectXbox: StoreDetector = async (env) => {
  if (env.platform !== 'win32') return { games: [], detected: false };
  const explorer = joinFor(env, env.systemRoot, 'explorer.exe');
  const games: Game[] = [];
  const seen = new Set<string>();
  let detected = false;
  for (const folder of await libraryFolders(env)) {
    const entries = await env.list(folder);
    if (!entries) continue;
    detected = true;
    for (const entry of entries) {
      const dir = joinFor(env, folder, entry);
      let contentDir = joinFor(env, dir, 'Content');
      let xml = await readXml(env, joinFor(env, contentDir, 'appxmanifest.xml'));
      if (xml === null) {
        contentDir = dir;
        xml = await readXml(env, joinFor(env, dir, 'appxmanifest.xml'));
      }
      const pkg = xml === null ? null : parseAppxManifest(xml);
      if (!pkg?.appId || !PACKAGE_NAME.test(pkg.name) || !APP_ID.test(pkg.appId)) continue;
      if (seen.has(pkg.name.toLowerCase())) continue;
      seen.add(pkg.name.toLowerCase());

      const configXml = await readXml(env, joinFor(env, contentDir, 'MicrosoftGame.config'));
      const config = configXml === null ? {} : parseMicrosoftGameConfig(configXml);
      const launch: GameLaunch = {
        play: { exe: explorer, args: [`shell:AppsFolder\\${packageFamilyName(pkg.name, pkg.publisher)}!${pkg.appId}`] },
        // Les jeux Xbox se désinstallent depuis les applications installées de Windows.
        uninstall: { url: 'ms-settings:appsfeatures' },
      };
      if (config.storeId && STORE_ID.test(config.storeId)) {
        launch.install = { url: `msxbox://game/?productId=${config.storeId}` };
        launch.store = `https://www.xbox.com/fr-CA/games/store/-/${config.storeId}`;
      }
      const title = readable(pkg.displayName) ?? readable(config.displayName) ?? entry;
      games.push(storeGame('xbox', pkg.name, title, { installPath: dir, launch, ...(pkg.version ? { version: pkg.version } : {}) }));
    }
  }
  return { games, detected };
};

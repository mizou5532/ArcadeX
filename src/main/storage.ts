import { copyFile, mkdir, open, readFile, rename, rm, unlink } from 'node:fs/promises';
import path from 'node:path';
import type { CollectionStyles, CustomArt, Dlc, Game, GameLink, GameStatus, GameUserNote, JournalEntry, LinkedFriend, PlaySession, SmartCollection, TodoItem } from '@shared/types';
import { cleanFriendLinks } from '@shared/friend-links';
import { cleanJournal, cleanTodos } from '@shared/journal';
import { cleanLinks } from '@shared/links';
import { sanitizeSmartRules } from '@shared/smart-collections';
import type { EpicSession } from './epic/auth';

export interface UserData {
  favorites: string[];
  /** N° 46 : jeux masqués de la bibliothèque. */
  hidden: string[];
  collections: Record<string, string[]>; // gameId → collections
  demo: boolean;
  /** N° 14 : ordre et couleur des collections. */
  collectionOrder: string[];
  collectionStyles: CollectionStyles;
  /** N° 88 : collections intelligentes (remplies automatiquement par règles). */
  smartCollections?: SmartCollection[];
  /** N° 40 : statut personnel, note sur 5 et notes libres par jeu. */
  notes?: Record<string, GameUserNote>;
  /** N° 35 : images personnalisées par jeu (adresse https ou steammm-img://custom/…). */
  customArt?: Record<string, CustomArt>;
  /** Images de remplacement trouvées automatiquement (SteamGridDB / IGDB) pour des images introuvables. */
  autoArt?: Record<string, CustomArt>;
  /** N° 52 : liens perso par jeu. */
  links?: Record<string, GameLink[]>;
  /** N° 55 et 56 : journal de partie et liste « À faire » par jeu. */
  journal?: Record<string, JournalEntry[]>;
  todos?: Record<string, TodoItem[]>;
  /** N° 80 : prix réellement payé (centimes) et date d'achat (YYYY-MM-DD) par jeu. */
  purchases?: Record<string, { paidPrice?: number; purchasedAt?: string }>;
  /** Amis multi-plateformes : une fiche par personne avec ses comptes (spec 2026-12-06-amis-multiplateformes). */
  friendLinks?: LinkedFriend[];
}
export interface Secrets {
  steam?: { apiKey: string; steamId: string; personaName: string; avatarUrl?: string };
  epic?: EpicSession;
  /** Set when Epic refused to refresh the stored login: keeps "Reconnecte-toi à Epic" until login/logout. */
  epicExpired?: boolean;
  igdb?: { clientId: string; clientSecret: string };
  /** N° 35 : clé API SteamGridDB (facultative). */
  steamgriddb?: { apiKey: string };
  /** Boutique : clé API IsThereAnyDeal (facultative, prix toutes boutiques et plus bas historique). */
  itad?: { apiKey: string };
  /** Compte Xbox : jeton de renouvellement Microsoft et identité (jetons Xbox courts : en mémoire seulement). */
  xbox?: { refreshToken: string; xuid: string; gamertag: string; avatarUrl?: string };
}
export interface CachedLibrary { games: Game[]; refreshedAt: string | null }
/** N° 41 : historique quotidien du temps de jeu et dernière session Epic déduite. */
export interface PlaytimeHistory {
  lastSeen: Record<string, number>;
  epicLastPlayed: Record<string, string>;
  days: Record<string, { minutes: number; games: string[] }>;
  /** N° 47 : date ISO de première détection par jeu (pour le badge « Nouveau »). */
  firstSeen?: Record<string, string>;
  /** N° 54 : minutes par jeu et par jour (YYYY-MM-DD). */
  perGame?: Record<string, Record<string, number>>;
  /** N° 54 : sessions par jeu (200 dernières). */
  sessions?: Record<string, PlaySession[]>;
  /** N° 54 : minutes chronométrées en direct pas encore retrouvées dans le temps de jeu de la plateforme. */
  liveCounted?: Record<string, number>;
}
export interface Crypto { encrypt(s: string): Buffer; decrypt(b: Buffer): string }

let tmpCounter = 0;
/** Fichier tenu ouvert un instant par l'antivirus, OneDrive, l'indexation… : on réessaie le renommage. */
const RETRY_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
const RENAME_ATTEMPTS = 5;

/**
 * Écriture atomique : fichier temporaire (caché) écrit et forcé sur le disque, puis renommé. Une coupure de courant
 * laisse l'ancien fichier ou le nouveau, jamais un fichier à moitié écrit. Renommage refusé un instant (EPERM, EBUSY,
 * EACCES) : nouvel essai ; échec final : le temporaire est supprimé et l'erreur remonte (jamais avalée ici).
 */
export async function writeFileAtomic(file: string, data: string | Buffer, retryDelayMs = 250): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.${++tmpCounter}.tmp`);
  try {
    const fh = await open(tmp, 'w');
    try {
      await fh.writeFile(data);
      await fh.sync();
    } finally {
      await fh.close();
    }
    for (let attempt = 1; ; attempt++) {
      try {
        await rename(tmp, file);
        return;
      } catch (e) {
        const code = (e as NodeJS.ErrnoException).code;
        if (attempt >= RENAME_ATTEMPTS || !code || !RETRY_CODES.has(code)) throw e;
        await new Promise((r) => setTimeout(r, retryDelayMs * 2 ** (attempt - 1)));
      }
    }
  } catch (e) {
    await unlink(tmp).catch(() => undefined);
    throw e;
  }
}

/** JSON lu, ou undefined s'il est illisible (vide, coupé, abîmé). */
const parseJson = (buf: Buffer): unknown => {
  try {
    return JSON.parse(buf.toString('utf8'));
  } catch {
    return undefined;
  }
};
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/**
 * Clés qui, recopiées dans un objet ordinaire, en changeraient le prototype (fichier venu d'ailleurs) : jamais gardées,
 * pas plus qu'une clé démesurée.
 */
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
export const MAX_KEY_LENGTH = 300;
export const safeKey = (k: string): boolean => !FORBIDDEN_KEYS.has(k) && k.length <= MAX_KEY_LENGTH;
const entries = (o: object): [string, unknown][] => Object.entries(o).filter(([k]) => safeKey(k));
const MAX_TEXT = 20_000;
const MAX_URL = 4096;
const MAX_NAME_LENGTH = 200;
/** Date lisible (ISO ou AAAA-MM-JJ), de taille raisonnable. */
const isDate = (v: unknown): v is string => typeof v === 'string' && v.length <= 40 && !Number.isNaN(Date.parse(v));
/** Liste de textes : les éléments d'un autre type ou démesurés sont ignorés (les autres restent). */
const stringList = (v: unknown, max = MAX_KEY_LENGTH): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.length <= max) : []);

/** Données perso revérifiées (types, valeurs permises) : ce qui ne convient pas est ignoré. */
export function cleanUserData(v: unknown): UserData {
  const o = isObject(v) ? v : {};
  const collections: Record<string, string[]> = {};
  if (isObject(o.collections)) {
    for (const [id, list] of entries(o.collections)) if (Array.isArray(list)) collections[id] = stringList(list, MAX_NAME_LENGTH);
  }
  const collectionStyles: CollectionStyles = {};
  if (isObject(o.collectionStyles)) {
    for (const [name, st] of entries(o.collectionStyles)) {
      if (isObject(st) && typeof st.color === 'string' && st.color.length <= 64) collectionStyles[name] = { color: st.color };
    }
  }
  const VALID_STATUS = new Set<GameStatus>(['backlog', 'playing', 'completed', '100%', 'abandoned']);
  const notes: Record<string, GameUserNote> = {};
  if (isObject(o.notes)) {
    for (const [id, raw] of entries(o.notes)) {
      if (!isObject(raw)) continue;
      const entry: GameUserNote = {};
      if (typeof raw.status === 'string' && VALID_STATUS.has(raw.status as GameStatus)) entry.status = raw.status as GameStatus;
      if (typeof raw.rating === 'number' && raw.rating >= 1 && raw.rating <= 5) entry.rating = Math.round(raw.rating);
      if (typeof raw.note === 'string' && raw.note.trim()) entry.note = raw.note.slice(0, MAX_TEXT);
      if (entry.status || entry.rating || entry.note) notes[id] = entry;
    }
  }
  const out: UserData = {
    favorites: stringList(o.favorites),
    hidden: stringList(o.hidden),
    collections,
    demo: o.demo === true,
    collectionOrder: stringList(o.collectionOrder, MAX_NAME_LENGTH),
    collectionStyles,
  };
  if (Array.isArray(o.smartCollections)) {
    const smart: SmartCollection[] = [];
    for (const raw of o.smartCollections) {
      if (!isObject(raw) || typeof raw.id !== 'string' || !raw.id || typeof raw.name !== 'string' || !raw.name.trim()) continue;
      smart.push({ id: raw.id.slice(0, 80), name: raw.name.trim().slice(0, 60), rules: sanitizeSmartRules(raw.rules) });
    }
    if (smart.length > 0) out.smartCollections = smart;
  }
  if (isObject(o.purchases)) {
    const purchases: NonNullable<UserData['purchases']> = {};
    for (const [id, raw] of entries(o.purchases)) {
      if (!isObject(raw)) continue;
      const entry: { paidPrice?: number; purchasedAt?: string } = {};
      if (typeof raw.paidPrice === 'number' && Number.isFinite(raw.paidPrice) && raw.paidPrice >= 0) {
        entry.paidPrice = Math.round(raw.paidPrice);
      }
      if (typeof raw.purchasedAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.purchasedAt)) {
        entry.purchasedAt = raw.purchasedAt;
      }
      if (entry.paidPrice !== undefined || entry.purchasedAt !== undefined) purchases[id] = entry;
    }
    if (Object.keys(purchases).length > 0) out.purchases = purchases;
  }
  if (Object.keys(notes).length > 0) out.notes = notes;
  const artMap = (v: unknown): Record<string, CustomArt> => {
    const map: Record<string, CustomArt> = {};
    if (!isObject(v)) return map;
    for (const [id, raw] of entries(v)) {
      if (!isObject(raw)) continue;
      const entry: CustomArt = {};
      for (const k of ['cover', 'hero', 'logo'] as const) {
        const url = raw[k];
        if (typeof url === 'string' && url && url.length <= MAX_URL) entry[k] = url;
      }
      if (Object.keys(entry).length > 0) map[id] = entry;
    }
    return map;
  };
  const customArt = artMap(o.customArt);
  if (Object.keys(customArt).length > 0) out.customArt = customArt;
  const links: Record<string, GameLink[]> = {};
  if (isObject(o.links)) {
    for (const [id, list] of entries(o.links)) {
      const clean = cleanLinks(list);
      if (clean.length > 0) links[id] = clean;
    }
  }
  if (Object.keys(links).length > 0) out.links = links;
  for (const [key, clean] of [['journal', cleanJournal], ['todos', cleanTodos]] as const) {
    const map: Record<string, unknown[]> = {};
    const src = o[key];
    if (isObject(src)) {
      for (const [id, list] of entries(src)) {
        const c = clean(list);
        if (c.length > 0) map[id] = c;
      }
    }
    if (Object.keys(map).length > 0) (out as unknown as Record<string, unknown>)[key] = map;
  }
  const autoArt = artMap(o.autoArt);
  if (Object.keys(autoArt).length > 0) out.autoArt = autoArt;
  const friendLinks = cleanFriendLinks(o.friendLinks);
  if (friendLinks.length > 0) out.friendLinks = friendLinks;
  return out;
}

/** Historique de jeu revérifié (nombres, dates) : ce qui ne convient pas est ignoré. */
export function cleanHistory(v: unknown): PlaytimeHistory {
  const o = isObject(v) ? v : {};
  const lastSeen: Record<string, number> = {};
  if (isObject(o.lastSeen)) {
    for (const [id, n] of entries(o.lastSeen)) if (typeof n === 'number' && Number.isFinite(n)) lastSeen[id] = n;
  }
  const epicLastPlayed: Record<string, string> = {};
  if (isObject(o.epicLastPlayed)) {
    for (const [id, iso] of entries(o.epicLastPlayed)) if (isDate(iso)) epicLastPlayed[id] = iso;
  }
  const days: PlaytimeHistory['days'] = {};
  if (isObject(o.days)) {
    for (const [d, raw] of entries(o.days)) {
      if (!isObject(raw) || typeof raw.minutes !== 'number') continue;
      days[d] = { minutes: Math.max(0, raw.minutes), games: stringList(raw.games) };
    }
  }
  const firstSeen: Record<string, string> = {};
  if (isObject(o.firstSeen)) {
    for (const [id, iso] of entries(o.firstSeen)) if (isDate(iso)) firstSeen[id] = iso;
  }
  const out: PlaytimeHistory = { lastSeen, epicLastPlayed, days };
  if (Object.keys(firstSeen).length > 0) out.firstSeen = firstSeen;
  const perGame: NonNullable<PlaytimeHistory['perGame']> = {};
  if (isObject(o.perGame)) {
    for (const [id, raw] of entries(o.perGame)) {
      if (!isObject(raw)) continue;
      const m: Record<string, number> = {};
      for (const [d, n] of entries(raw)) if (/^\d{4}-\d\d-\d\d$/.test(d) && typeof n === 'number' && n > 0) m[d] = n;
      if (Object.keys(m).length) perGame[id] = m;
    }
  }
  if (Object.keys(perGame).length) out.perGame = perGame;
  const sessions: NonNullable<PlaytimeHistory['sessions']> = {};
  if (isObject(o.sessions)) {
    for (const [id, raw] of entries(o.sessions)) {
      if (!Array.isArray(raw)) continue;
      const list = raw.filter(
        (x): x is PlaySession => isObject(x) && isDate(x.start) && typeof x.minutes === 'number' && x.minutes > 0,
      ).map((x) => (x.live ? { start: x.start, minutes: x.minutes, live: true } : { start: x.start, minutes: x.minutes }));
      if (list.length) sessions[id] = list;
    }
  }
  if (Object.keys(sessions).length) out.sessions = sessions;
  const liveCounted: Record<string, number> = {};
  if (isObject(o.liveCounted)) {
    for (const [id, n] of entries(o.liveCounted)) if (typeof n === 'number' && n > 0) liveCounted[id] = n;
  }
  if (Object.keys(liveCounted).length) out.liveCounted = liveCounted;
  return out;
}

/**
 * Files under the app data dir: cache/library.json (disposable), user-data.json (collections,
 * favourites — never touched by clearCache) and secrets.bin (encrypted with the injected crypto).
 */
export class Storage {
  private readonly cacheDir: string;

  constructor(private readonly dir: string, private readonly crypto: Crypto, private readonly retryDelayMs = 250) {
    this.cacheDir = path.join(dir, 'cache');
  }

  private async read(file: string): Promise<Buffer | null> {
    try {
      return await readFile(file);
    } catch {
      return null;
    }
  }

  /** Write to a temp file then rename, so a crash never leaves a half-written file (see writeFileAtomic). */
  private write(file: string, data: string | Buffer): Promise<void> {
    return writeFileAtomic(file, data, this.retryDelayMs);
  }

  /**
   * `keepDamaged` (données perso) : un fichier présent mais illisible est copié en `<fichier>.bak` avant d'être
   * remplacé par la prochaine écriture, comme secrets.bin — sinon tout ce qu'il contenait serait perdu pour de bon.
   */
  private async readJson(file: string, keepDamaged = false): Promise<unknown> {
    const buf = await this.read(file);
    if (!buf) return null;
    try {
      return JSON.parse(buf.toString('utf8'));
    } catch {
      if (keepDamaged && buf.toString('utf8').trim()) {
        await copyFile(file, `${file}.bak`).catch(() => undefined);
        console.warn(`[storage] ${path.basename(file)} illisible : copie gardée dans ${path.basename(file)}.bak`);
      }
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

  /** N° 85 : cache local des DLC Steam par jeu (nettoyé par clearCache). */
  async readDlcCache(): Promise<Record<string, { at: string; dlcs: Dlc[] }>> {
    const v = await this.readJson(path.join(this.cacheDir, 'dlc.json'));
    if (!isObject(v)) return {};
    const out: Record<string, { at: string; dlcs: Dlc[] }> = {};
    for (const [id, entry] of entries(v)) {
      if (isObject(entry) && typeof entry.at === 'string' && Array.isArray(entry.dlcs)) {
        out[id] = { at: entry.at, dlcs: entry.dlcs as Dlc[] };
      }
    }
    return out;
  }

  async writeDlcCache(c: Record<string, { at: string; dlcs: Dlc[] }>): Promise<void> {
    await this.write(path.join(this.cacheDir, 'dlc.json'), JSON.stringify(c));
  }

  async clearCache(): Promise<void> {
    await rm(this.cacheDir, { recursive: true, force: true });
  }

  /**
   * État de la dernière lecture de user-data.json : `restored` = fichier abîmé (coupure de courant…) remplacé par la
   * dernière copie saine (`user-data.json.bak`) ; `damaged` = ni le fichier ni sa copie ne se lisent : les données
   * rendues (vides) ne sont pas fiables, la synchro ne doit surtout pas les propager.
   */
  userDataHealth: 'ok' | 'restored' | 'damaged' = 'ok';

  async readUserData(): Promise<UserData> {
    const file = path.join(this.dir, 'user-data.json');
    const bak = `${file}.bak`;
    this.userDataHealth = 'ok';
    const buf = await this.read(file);
    if (!buf) return cleanUserData(null);
    const parsed = parseJson(buf);
    if (parsed !== undefined) return cleanUserData(parsed);
    // Fichier présent mais illisible (même vide : écriture coupée) : il est mis de côté, jamais écrasé.
    const aside = `${file}.corrupt-${new Date().toISOString().replace(/[:.]/g, '-')}`;
    await copyFile(file, aside).catch(() => undefined);
    const backup = await this.read(bak);
    const fromBak = backup ? parseJson(backup) : undefined;
    if (fromBak !== undefined && isObject(fromBak)) {
      await this.write(file, backup!).catch(() => undefined);
      this.userDataHealth = 'restored';
      console.warn(`[storage] user-data.json illisible (copie gardée : ${path.basename(aside)}) : dernière copie saine restaurée`);
      return cleanUserData(fromBak);
    }
    this.userDataHealth = 'damaged';
    console.warn(`[storage] user-data.json illisible (copie gardée : ${path.basename(aside)}) et aucune copie saine : données perso non fiables`);
    return cleanUserData(null);
  }

  async writeUserData(u: UserData): Promise<void> {
    const text = JSON.stringify(u, null, 2);
    await this.write(path.join(this.dir, 'user-data.json'), text);
    // Dernière copie saine, relue si le fichier principal est un jour abîmé.
    await this.write(path.join(this.dir, 'user-data.json.bak'), text).catch((e) => console.warn('[storage] copie user-data.json.bak non écrite', e));
  }

  async readHistory(): Promise<PlaytimeHistory> {
    return cleanHistory(await this.readJson(path.join(this.dir, 'history.json'), true));
  }

  async writeHistory(h: PlaytimeHistory): Promise<void> {
    await this.write(path.join(this.dir, 'history.json'), JSON.stringify(h));
  }

  /** null when the file cannot be decrypted or parsed. */
  private decodeSecrets(buf: Buffer): Secrets | null {
    try {
      const v: unknown = JSON.parse(this.crypto.decrypt(buf));
      return isObject(v) ? (v as Secrets) : null;
    } catch {
      return null;
    }
  }

  /** An unreadable file counts as empty (the user re-enters what is missing); see writeSecrets. */
  async readSecrets(): Promise<Secrets> {
    const buf = await this.read(path.join(this.dir, 'secrets.bin'));
    return (buf && this.decodeSecrets(buf)) ?? {};
  }

  /**
   * Writes are read-modify-write of what readSecrets returned, so an undecryptable file would
   * silently lose its other keys: it is first copied to secrets.bin.bak.
   */
  async writeSecrets(s: Secrets): Promise<void> {
    const file = path.join(this.dir, 'secrets.bin');
    const current = await this.read(file);
    if (current && this.decodeSecrets(current) === null) await copyFile(file, `${file}.bak`);
    await this.write(file, this.crypto.encrypt(JSON.stringify(s)));
  }
}

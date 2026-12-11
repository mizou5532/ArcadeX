import { cleanFriendLinks } from '@shared/friend-links';
import type { PlaySession } from '@shared/types';
import { cleanHistory, cleanUserData, safeKey, type PlaytimeHistory, type UserData } from './storage';

/**
 * Synchronisation PC ↔ Mac (spec 2026-11-29-macos-sync-design §6) : logique pure.
 *
 * Données perso : fusion à trois branches (dernière version synchronisée, locale, distante) élément
 * par élément, pour qu'une suppression d'un côté soit propagée. Historique de jeu : fusion par maximum
 * (les deux machines observent les mêmes totaux Steam : jamais de somme).
 */

/** Données perso « à plat » : une clé par élément synchronisable. */
export type SyncItems = Record<string, unknown>;

const isWebUrl = (u: unknown): u is string => typeof u === 'string' && u.startsWith('https://');

/** Type d'un élément : `fav`, `col`, `friend`… (avant le premier « : »). */
const kindOf = (key: string) => {
  const i = key.indexOf(':');
  return i < 0 ? key : key.slice(0, i);
};

/**
 * Types d'éléments apparus après les premières versions synchronisées. Le fichier dit lesquels son auteur connaît
 * (`kinds`) : une version plus ancienne les perd en les relisant, puis les « supprimerait » à sa synchro suivante.
 */
export const LATE_KINDS: readonly string[] = ['friend'];

/** Date de création puis identifiant : l'ordre de nettoyage des fiches d'amis, le même sur chaque machine. */
function friendOrder(a: unknown, b: unknown): number {
  const key = (v: unknown) => {
    const o = typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {};
    return `${typeof o.createdAt === 'string' ? o.createdAt : ''}\u0000${typeof o.id === 'string' ? o.id : ''}`;
  };
  const ka = key(a);
  const kb = key(b);
  return ka < kb ? -1 : ka > kb ? 1 : 0;
}

/** Éclate les données perso en éléments. Non synchronisés : mode démo, images trouvées automatiquement, images de fichiers locaux. */
export function flattenUserData(u: UserData): SyncItems {
  const out: SyncItems = {};
  for (const id of u.favorites) out[`fav:${id}`] = true;
  for (const id of u.hidden) out[`hid:${id}`] = true;
  for (const [id, cols] of Object.entries(u.collections)) if (cols.length) out[`col:${id}`] = [...cols].sort();
  if (u.collectionOrder.length) out.colOrder = u.collectionOrder;
  for (const [name, style] of Object.entries(u.collectionStyles)) out[`colStyle:${name}`] = style;
  for (const [id, n] of Object.entries(u.notes ?? {})) out[`note:${id}`] = n;
  for (const [id, art] of Object.entries(u.customArt ?? {})) {
    const web = Object.fromEntries(Object.entries(art).filter(([, v]) => isWebUrl(v)));
    if (Object.keys(web).length) out[`art:${id}`] = web;
  }
  for (const [id, l] of Object.entries(u.links ?? {})) if (l.length) out[`link:${id}`] = l;
  for (const [id, j] of Object.entries(u.journal ?? {})) if (j.length) out[`journal:${id}`] = j;
  for (const [id, t] of Object.entries(u.todos ?? {})) if (t.length) out[`todo:${id}`] = t;
  for (const sc of u.smartCollections ?? []) out[`smartCol:${sc.id}`] = sc;
  for (const [id, p] of Object.entries(u.purchases ?? {})) out[`purchase:${id}`] = p;
  for (const p of u.friendLinks ?? []) out[`friend:${p.id}`] = p;
  return out;
}

/** Reconstruit les données perso ; garde de `local` ce qui n'est pas synchronisé. */
export function unflattenUserData(items: SyncItems, local: UserData): UserData {
  const out: UserData = {
    favorites: [], hidden: [], collections: {}, demo: local.demo, collectionOrder: [], collectionStyles: {},
    ...(local.autoArt ? { autoArt: local.autoArt } : {}),
  };
  const notes: NonNullable<UserData['notes']> = {};
  const art: NonNullable<UserData['customArt']> = {};
  const links: NonNullable<UserData['links']> = {};
  const journal: NonNullable<UserData['journal']> = {};
  const todos: NonNullable<UserData['todos']> = {};
  const smartCollections: NonNullable<UserData['smartCollections']> = [];
  const purchases: NonNullable<UserData['purchases']> = {};
  const friends: unknown[] = [];
  for (const [key, value] of Object.entries(items)) {
    const kind = kindOf(key);
    const id = key.slice(kind.length + 1);
    switch (kind) {
      case 'fav': out.favorites.push(id); break;
      case 'hid': out.hidden.push(id); break;
      case 'col': out.collections[id] = value as string[]; break;
      case 'colOrder': out.collectionOrder = value as string[]; break;
      case 'colStyle': out.collectionStyles[id] = value as UserData['collectionStyles'][string]; break;
      case 'note': notes[id] = value as NonNullable<UserData['notes']>[string]; break;
      case 'art': art[id] = value as NonNullable<UserData['customArt']>[string]; break;
      case 'link': links[id] = value as NonNullable<UserData['links']>[string]; break;
      case 'journal': journal[id] = value as NonNullable<UserData['journal']>[string]; break;
      case 'todo': todos[id] = value as NonNullable<UserData['todos']>[string]; break;
      case 'smartCol': smartCollections.push(value as NonNullable<UserData['smartCollections']>[number]); break;
      case 'purchase': purchases[id] = value as NonNullable<UserData['purchases']>[string]; break;
      case 'friend': friends.push(value); break;
      default: break;
    }
  }
  // Images perso prises dans un fichier de cette machine : elles restent (elles ne voyagent pas).
  for (const [id, a] of Object.entries(local.customArt ?? {})) {
    const localFiles = Object.fromEntries(Object.entries(a).filter(([, v]) => !isWebUrl(v)));
    if (Object.keys(localFiles).length) art[id] = { ...localFiles, ...(art[id] ?? {}) };
  }
  if (Object.keys(notes).length) out.notes = notes;
  if (smartCollections.length) out.smartCollections = smartCollections.sort((a, b) => a.id.localeCompare(b.id));
  if (Object.keys(purchases).length) out.purchases = purchases;
  if (Object.keys(art).length) out.customArt = art;
  if (Object.keys(links).length) out.links = links;
  if (Object.keys(journal).length) out.journal = journal;
  if (Object.keys(todos).length) out.todos = todos;
  // Fiches d'amis revérifiées (le fichier vient d'ailleurs) ; un compte réclamé par deux fiches reste à la plus ancienne.
  const friendLinks = cleanFriendLinks(friends.sort(friendOrder));
  if (friendLinks.length) out.friendLinks = friendLinks;
  return out;
}

/** Types d'éléments connus de cette version (revérifiés avant la fusion). */
const KNOWN_KINDS = new Set(['fav', 'hid', 'col', 'colOrder', 'colStyle', 'note', 'art', 'link', 'journal', 'todo', 'smartCol', 'purchase', 'friend']);
/** Taille maximale (JSON) d'un élément d'un type que cette version ne connaît pas : il est gardé tel quel, sans plus. */
const MAX_UNKNOWN_ITEM = 100_000;

/**
 * Éléments venus du fichier de synchro, revérifiés avec les mêmes règles que les données locales (types, tailles,
 * clés comme `__proto__` refusées) avant la fusion. Un élément refusé ne compte pas comme une suppression : on reprend
 * la base (« inchangé »), pour qu'un fichier abîmé ou trafiqué n'efface rien ici (ex. une image perso).
 */
export function cleanRemoteItems(raw: SyncItems, base: SyncItems): SyncItems {
  const known: SyncItems = {};
  const out: SyncItems = {};
  for (const [key, value] of Object.entries(raw)) {
    const kind = kindOf(key);
    if (!safeKey(key) || !safeKey(key.slice(kind.length + 1)) || !safeKey(kind)) continue;
    if (KNOWN_KINDS.has(kind)) known[key] = value;
    else if ((JSON.stringify(value) ?? '').length <= MAX_UNKNOWN_ITEM) out[key] = value;
  }
  const empty: UserData = { favorites: [], hidden: [], collections: {}, demo: false, collectionOrder: [], collectionStyles: {} };
  const cleaned = flattenUserData(cleanUserData(unflattenUserData(known, empty)));
  for (const [k, v] of Object.entries(cleaned)) if (Object.hasOwn(known, k)) out[k] = v;
  for (const key of Object.keys(known)) if (!Object.hasOwn(out, key) && Object.hasOwn(base, key)) out[key] = base[key];
  return out;
}

/** JSON à clés triées : deux contenus égaux donnent le même texte, quel que soit l'ordre des clés. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v as Record<string, unknown>)
      .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}
export const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);

/** Heure de dernière modification (ms) de chaque élément. */
export type SyncTimes = Record<string, number>;

/**
 * Fusion à trois branches. Pour chaque élément : seul un côté a changé depuis la base → ce côté ;
 * les deux ont changé (différemment) → `localWins` décide, élément par élément (la modification la plus récente).
 * Absent = supprimé.
 */
export function mergeItems(base: SyncItems, local: SyncItems, remote: SyncItems, localWins: boolean | ((key: string) => boolean)): SyncItems {
  const wins = typeof localWins === 'function' ? localWins : () => localWins;
  const out: SyncItems = {};
  for (const key of new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)])) {
    const b = base[key];
    const l = local[key];
    const r = remote[key];
    let v: unknown;
    if (same(l, r)) v = l;
    else if (same(l, b)) v = r;
    else if (same(r, b)) v = l;
    else v = wins(key) ? l : r;
    if (v !== undefined) out[key] = v;
  }
  return out;
}

/** Seuil de la garde « perte massive » : à partir de combien d'éléments synchronisés, et ce qu'il doit en rester. */
export const MASS_LOSS_MIN_ITEMS = 20;
const MASS_LOSS_KEPT_RATIO = 0.1;

/**
 * Vrai si un côté a perdu presque tout ce que contenait la dernière version synchronisée (fichier abîmé, données
 * effacées par erreur, ancienne version…) : ces « suppressions » ne doivent pas être propagées sans que l'utilisateur
 * agisse, on garde alors tout ce qui existe des deux côtés.
 */
export function massLoss(base: SyncItems, side: SyncItems): boolean {
  const keys = Object.keys(base);
  if (keys.length < MASS_LOSS_MIN_ITEMS) return false;
  const kept = keys.filter((k) => k in side).length;
  return kept < keys.length * MASS_LOSS_KEPT_RATIO;
}

const maxIso = (a?: string, b?: string) => (!a ? b : !b ? a : Date.parse(a) >= Date.parse(b) ? a : b);
const minIso = (a?: string, b?: string) => (!a ? b : !b ? a : Date.parse(a) <= Date.parse(b) ? a : b);
const MAX_SESSIONS = 200;

/** Historique de jeu : maximum par (jeu, jour), sessions sans doublon ; `liveCounted` reste local. */
export function mergeHistory(local: PlaytimeHistory, remote: PlaytimeHistory): PlaytimeHistory {
  const lastSeen: Record<string, number> = { ...local.lastSeen };
  for (const [k, v] of Object.entries(remote.lastSeen ?? {})) lastSeen[k] = Math.max(lastSeen[k] ?? 0, v);
  const epicLastPlayed: Record<string, string> = { ...local.epicLastPlayed };
  for (const [k, v] of Object.entries(remote.epicLastPlayed ?? {})) epicLastPlayed[k] = maxIso(epicLastPlayed[k], v)!;
  const days: PlaytimeHistory['days'] = { ...local.days };
  for (const [d, v] of Object.entries(remote.days ?? {})) {
    const l = days[d];
    days[d] = l ? { minutes: Math.max(l.minutes, v.minutes), games: [...new Set([...l.games, ...v.games])].sort() } : v;
  }
  const out: PlaytimeHistory = { lastSeen, epicLastPlayed, days };
  if (local.firstSeen || remote.firstSeen) {
    const firstSeen: Record<string, string> = { ...(local.firstSeen ?? {}) };
    for (const [k, v] of Object.entries(remote.firstSeen ?? {})) firstSeen[k] = minIso(firstSeen[k], v)!;
    out.firstSeen = firstSeen;
  }
  if (local.perGame || remote.perGame) {
    const perGame: Record<string, Record<string, number>> = {};
    for (const src of [local.perGame ?? {}, remote.perGame ?? {}]) {
      for (const [g, byDay] of Object.entries(src)) {
        const t = (perGame[g] ??= {});
        for (const [d, m] of Object.entries(byDay)) t[d] = Math.max(t[d] ?? 0, m);
      }
    }
    out.perGame = perGame;
  }
  // Total du jour : au moins la somme des jeux (un jeu joué sur chaque machine le même jour s'additionne).
  if (out.perGame) {
    const sums: Record<string, number> = {};
    for (const byDay of Object.values(out.perGame)) for (const [d, m] of Object.entries(byDay)) sums[d] = (sums[d] ?? 0) + m;
    for (const [d, sum] of Object.entries(sums)) if (days[d] && sum > days[d].minutes) days[d] = { ...days[d], minutes: sum };
  }
  if (local.sessions || remote.sessions) {
    const sessions: Record<string, PlaySession[]> = {};
    for (const g of new Set([...Object.keys(local.sessions ?? {}), ...Object.keys(remote.sessions ?? {})])) {
      const byStart = new Map<string, PlaySession>();
      for (const s of [...(local.sessions?.[g] ?? []), ...(remote.sessions?.[g] ?? [])]) {
        const prev = byStart.get(s.start);
        if (!prev || s.minutes > prev.minutes) byStart.set(s.start, s);
      }
      sessions[g] = [...byStart.values()].sort((a, b) => Date.parse(a.start) - Date.parse(b.start)).slice(-MAX_SESSIONS);
    }
    out.sessions = sessions;
  }
  if (local.liveCounted) out.liveCounted = local.liveCounted;
  return out;
}

/** Contenu du fichier `ArcadeX-sync.json`. */
export interface SyncFile {
  v: 1; updatedAt: string; device: string; items: SyncItems; history: PlaytimeHistory;
  /** Identifiant de cette version du fichier, et de celle dont elle est issue (détection des écritures croisées). */
  rev?: string; parent?: string | null;
  /**
   * Révisions précédentes du fichier (la plus récente d'abord, `parent` compris) : un ordinateur resté éteint pendant que
   * l'autre a écrit plusieurs fois reconnaît ainsi sa dernière version synchronisée, et ne fait pas revenir ce qui a été
   * supprimé entre-temps. Absent des fichiers écrits par les anciennes versions (on retombe alors sur `parent`).
   */
  ancestors?: string[];
  /** Heure de dernière modification de chaque élément (horloge de l'ordinateur qui l'a modifié). */
  times?: SyncTimes;
  /** Types d'éléments récents (`LATE_KINDS`) que connaît la version qui a écrit le fichier. */
  kinds?: string[];
}

/**
 * Éléments du fichier tels qu'on peut les croire : pour un type récent que son auteur ne connaît pas, ce qu'il en dit
 * ne compte pas (on reprend la base : « inchangé ») ; nos fiches d'amis ne sont jamais effacées par une ancienne version.
 */
export function remoteItemsFor(remote: SyncFile, base: SyncItems): SyncItems {
  const known = new Set(remote.kinds ?? []);
  const ignored = (key: string) => LATE_KINDS.includes(kindOf(key)) && !known.has(kindOf(key));
  const out: SyncItems = {};
  for (const [k, v] of Object.entries(remote.items)) if (!ignored(k)) out[k] = v;
  for (const [k, v] of Object.entries(base)) if (ignored(k)) out[k] = v;
  return out;
}

/**
 * Heure de modification d'un élément du fichier, ramenée à l'horloge de cet ordinateur : jamais après l'écriture du
 * fichier lui-même, et si le fichier semble écrit dans le futur, l'horloge de l'autre ordinateur avance d'au moins
 * cet écart : on le retire (une horloge en avance ne gagne plus les conflits avec de vieilles données).
 * Anciens fichiers sans heure par élément : l'heure d'écriture du fichier.
 */
export function remoteTimeOf(remote: SyncFile, now: number): (key: string) => number {
  const parsed = Date.parse(remote.updatedAt);
  const written = Number.isFinite(parsed) ? parsed : now;
  const skew = Math.max(0, written - now);
  return (key) => Math.min(remote.times?.[key] ?? written, written) - skew;
}

/** Heures par élément lues dans un fichier ou la base : seulement des nombres valides. */
export function parseTimes(v: unknown): SyncTimes | undefined {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return undefined;
  const out: SyncTimes = {};
  for (const [k, n] of Object.entries(v)) if (safeKey(k) && typeof n === 'number' && Number.isFinite(n) && n > 0) out[k] = n;
  return out;
}

/** Nombre de révisions précédentes gardées dans le fichier (environ 11 Ko). */
export const MAX_ANCESTORS = 300;

/** La version `rev` est-elle `remote` ou l'une de celles dont il descend ? */
export function descendsFrom(remote: SyncFile, rev: string): boolean {
  return remote.rev === rev || remote.parent === rev || (remote.ancestors ?? []).includes(rev);
}

/** Révisions précédentes à écrire dans un fichier qui remplace `remote`. */
export function ancestorsAfter(remote: SyncFile | null): string[] {
  if (!remote?.rev) return [];
  const older = remote.ancestors ?? (remote.parent ? [remote.parent] : []);
  return [...new Set([remote.rev, ...older])].slice(0, MAX_ANCESTORS);
}

export function parseSyncFile(v: unknown): SyncFile | 'future' | null {
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Record<string, unknown>;
  if (typeof o.v === 'number' && o.v > 1) return 'future';
  if (o.v !== 1 || typeof o.updatedAt !== 'string' || typeof o.items !== 'object' || o.items === null || typeof o.history !== 'object' || o.history === null) return null;
  // Historique revérifié comme celui de cet ordinateur ; `liveCounted` reste toujours local.
  const { liveCounted: _live, ...h } = cleanHistory(o.history);
  return {
    v: 1,
    updatedAt: o.updatedAt,
    device: typeof o.device === 'string' ? o.device : '?',
    // Une clé comme `__proto__`, recopiée plus loin dans un objet ordinaire, en changerait le prototype : écartée dès ici.
    items: Object.fromEntries(Object.entries(o.items).filter(([k]) => safeKey(k))),
    ...(typeof o.rev === 'string' ? { rev: o.rev } : {}),
    ...(typeof o.parent === 'string' ? { parent: o.parent } : {}),
    ...(Array.isArray(o.ancestors) ? { ancestors: o.ancestors.filter((r): r is string => typeof r === 'string').slice(0, MAX_ANCESTORS) } : {}),
    ...(parseTimes(o.times) ? { times: parseTimes(o.times) } : {}),
    ...(Array.isArray(o.kinds) ? { kinds: o.kinds.filter((k): k is string => typeof k === 'string') } : {}),
    history: h,
  };
}

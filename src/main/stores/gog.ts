import path from 'node:path';
import type { Game, LaunchCommand } from '@shared/types';
import { folderName, joinFor, nativePath, type SqliteReader } from './env';
import { exeCommand, storeGame, type StoreDetector } from './game';
import { splitArgs, splitCommandLine } from './registry';

/**
 * Connecteur GOG (GOG Galaxy ou installeurs hors ligne) : entrées de désinstallation `<id>_is1` d'éditeur
 * GOG.com et clés `GOG.com\Games\<id>` ; le fichier `goggame-<id>.info` du jeu donne son programme principal.
 * Les jeux GOG sans DRM se lancent directement ; sinon, GOG Galaxy ouvre la page du jeu.
 *
 * Jeux possédés mais pas installés : GOG Galaxy 2 garde la bibliothèque du compte dans sa base locale
 * `%ProgramData%\GOG.com\Galaxy\storage\galaxy-2.0.db` (SQLite), lue sur une copie, sans connexion de plus.
 */

/** Jeu de la bibliothèque GOG Galaxy (compte connecté dans Galaxy). */
export interface GalaxyOwned {
  id: string;
  title?: string;
  cover?: string;
  hero?: string;
}

const json = (v: unknown): Record<string, unknown> | null => {
  if (typeof v !== 'string') return null;
  try {
    const o = JSON.parse(v) as unknown;
    return o && typeof o === 'object' && !Array.isArray(o) ? (o as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};
const https = (v: unknown) => (typeof v === 'string' && v.startsWith('https://') ? v : undefined);

/**
 * Jeux GOG du compte dans la base de Galaxy : achats (`ProductPurchaseDates`, sinon `LibraryReleases`),
 * titres et images (`GamePieces` typés par `GamePieceTypes`). Les DLC (listés dans le champ `dlcs` d'un jeu)
 * et les jeux d'autres plateformes reliées à Galaxy (Steam, Epic…) sont écartés.
 */
export function readGalaxyOwned(db: SqliteReader): GalaxyOwned[] {
  const tables = new Set(db.all("SELECT name FROM sqlite_master WHERE type = 'table'").map((r) => String(r.name)));
  if (!tables.has('GamePieces') || !tables.has('GamePieceTypes')) return [];
  const source = tables.has('ProductPurchaseDates')
    ? 'SELECT DISTINCT gameReleaseKey AS k FROM ProductPurchaseDates'
    : tables.has('LibraryReleases')
      ? 'SELECT DISTINCT releaseKey AS k FROM LibraryReleases'
      : null;
  if (!source) return [];
  const owned = new Set(db.all(source).map((r) => String(r.k)).filter((k) => /^gog_\d{1,15}$/.test(k)));
  if (!owned.size) return [];
  const types = new Map(db.all('SELECT id, type FROM GamePieceTypes').map((r) => [Number(r.id), String(r.type)]));
  const wanted = [...types].filter(([, t]) => ['title', 'originalTitle', 'originalImages', 'dlcs'].includes(t)).map(([id]) => id);
  if (!wanted.length) return [];
  const pieces = db.all(
    `SELECT releaseKey, gamePieceTypeId, value FROM GamePieces WHERE gamePieceTypeId IN (${wanted.map(() => '?').join(',')}) AND releaseKey LIKE 'gog\\_%' ESCAPE '\\'`,
    ...wanted,
  );
  const byKey = new Map<string, Record<string, Record<string, unknown>>>();
  const dlcs = new Set<string>();
  for (const p of pieces) {
    const key = String(p.releaseKey);
    const type = types.get(Number(p.gamePieceTypeId));
    const value = json(p.value);
    if (!type || !value) continue;
    if (type === 'dlcs' && Array.isArray(value.dlcs)) for (const d of value.dlcs) if (typeof d === 'string') dlcs.add(d);
    const rec = byKey.get(key) ?? {};
    rec[type] ??= value;
    byKey.set(key, rec);
  }
  const out: GalaxyOwned[] = [];
  for (const key of [...owned].sort()) {
    if (dlcs.has(key)) continue;
    const rec = byKey.get(key) ?? {};
    const title = nonEmpty(rec.title?.title) ?? nonEmpty(rec.originalTitle?.title);
    const img = rec.originalImages ?? {};
    const cover = https(img.verticalCover);
    const hero = https(img.background);
    out.push({ id: key.slice(4), ...(title ? { title } : {}), ...(cover ? { cover } : {}), ...(hero ? { hero } : {}) });
  }
  return out;
}

export function galaxyDbPath(env: { platform: NodeJS.Platform; programData: string }): string {
  return joinFor(env, env.programData, 'GOG.com', 'Galaxy', 'storage', 'galaxy-2.0.db');
}

export interface GogInfo {
  gameId?: string;
  name?: string;
  play?: { path: string; arguments?: string; workingDir?: string };
}

type Task = { type?: unknown; path?: unknown; isPrimary?: unknown; category?: unknown; arguments?: unknown; workingDir?: unknown };

const isFileTask = (t: unknown): t is Task & { path: string } =>
  typeof t === 'object' && t !== null && (t as Task).type === 'FileTask' && typeof (t as Task).path === 'string' && !!((t as Task).path as string).trim();

const nonEmpty = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

/** `goggame-<id>.info` (JSON) : nom et tâche principale du jeu ; null si le fichier est illisible. */
export function parseGogInfo(text: string): GogInfo | null {
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^﻿/, ''));
  } catch {
    return null;
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return null;
  const o = data as Record<string, unknown>;
  const out: GogInfo = {};
  const gameId = typeof o.gameId === 'number' && Number.isFinite(o.gameId) ? String(o.gameId) : nonEmpty(o.gameId);
  if (gameId) out.gameId = gameId;
  const name = nonEmpty(o.name);
  if (name) out.name = name;
  const tasks = Array.isArray(o.playTasks) ? o.playTasks.filter(isFileTask) : [];
  const task = tasks.find((t) => t.isPrimary === true) ?? tasks.find((t) => t.category === 'game');
  if (task) {
    const args = nonEmpty(task.arguments);
    const workingDir = nonEmpty(task.workingDir);
    out.play = { path: task.path.trim(), ...(args ? { arguments: args } : {}), ...(workingDir ? { workingDir } : {}) };
  }
  return out;
}

const GOG_ID = /^\d{1,15}$/;
const WIN_EXE = /^[A-Za-z]:\\.*\.exe$/i;

/** Programme lançable directement (chemin absolu en .exe), dossier de travail par défaut : le sien. */
function program(exe: string, args: string | undefined, cwd: string | undefined): LaunchCommand | undefined {
  return WIN_EXE.test(exe) ? exeCommand(exe, splitArgs(args ?? ''), cwd ?? path.win32.dirname(exe)) : undefined;
}

function galaxyArt(o: GalaxyOwned): Game['art'] {
  return { ...(o.cover ? { cover: o.cover } : {}), ...(o.hero ? { hero: o.hero, header: o.hero } : {}) };
}

interface Found {
  name?: string;
  dir?: string;
  uninstall?: string;
  exe?: string;
  launchParam?: string;
  workingDir?: string;
}

export const detectGog: StoreDetector = async (env) => {
  if (env.platform !== 'win32') return { games: [], detected: false };
  const reg = await env.registry();
  const found = new Map<string, Found>();
  for (const e of reg.uninstall) {
    const id = /^(\d+)_is1$/i.exec(e.key)?.[1];
    if (!id || !GOG_ID.test(id) || !/gog/i.test(e.publisher ?? '')) continue;
    const f = found.get(id) ?? {};
    found.set(id, { ...f, name: f.name ?? e.displayName, dir: f.dir ?? e.installLocation, uninstall: e.uninstallString });
  }
  for (const r of reg.gogGames) {
    if (!GOG_ID.test(r.id)) continue;
    const f = found.get(r.id) ?? {};
    found.set(r.id, { ...f, name: f.name ?? r.name, dir: f.dir ?? r.path, exe: r.exe, launchParam: r.launchParam, workingDir: r.workingDir });
  }

  // Bibliothèque du compte (Galaxy) : ajoute les jeux possédés pas encore installés, et leurs images.
  const owned = (await env.sqlite(galaxyDbPath(env), readGalaxyOwned)) ?? [];
  const ownedById = new Map(owned.map((o) => [o.id, o]));

  const games: Game[] = [];
  for (const [id, f] of found) {
    const installPath = f.dir ? nativePath(env, f.dir) : undefined;
    const infoText = installPath ? await env.readText(joinFor(env, installPath, `goggame-${id}.info`)) : null;
    const info = infoText === null ? null : parseGogInfo(infoText);
    const galaxy = { url: `goggalaxy://openGameView/${id}` };
    const fromInfo =
      info?.play && installPath
        ? program(joinFor(env, installPath, info.play.path), info.play.arguments, info.play.workingDir && joinFor(env, installPath, info.play.workingDir))
        : undefined;
    const fromRegistry = f.exe ? program(nativePath(env, f.exe), f.launchParam, f.workingDir && nativePath(env, f.workingDir)) : undefined;
    const uninstall = splitCommandLine(f.uninstall);
    const o = ownedById.get(id);
    const title = info?.name ?? f.name ?? o?.title ?? (installPath && folderName(installPath)) ?? `GOG ${id}`;
    games.push(
      storeGame('gog', id, title, {
        ...(o ? { art: galaxyArt(o) } : {}),
        installed: installPath ? await env.exists(installPath) : false,
        ...(installPath ? { installPath } : {}),
        launch: {
          play: fromInfo ?? fromRegistry ?? galaxy,
          install: galaxy,
          ...(uninstall ? { uninstall: exeCommand(uninstall.exe, uninstall.args) } : {}),
        },
      }),
    );
  }
  for (const o of owned) {
    if (found.has(o.id)) continue;
    const galaxy = { url: `goggalaxy://openGameView/${o.id}` };
    games.push(storeGame('gog', o.id, o.title ?? `GOG ${o.id}`, { installed: false, art: galaxyArt(o), launch: { play: galaxy, install: galaxy } }));
  }
  return { games, detected: games.length > 0 || !!reg.launchers.gogGalaxy || owned.length > 0 };
};

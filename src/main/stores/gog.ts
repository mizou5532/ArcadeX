import path from 'node:path';
import type { Game, LaunchCommand } from '@shared/types';
import { folderName, joinFor, nativePath } from './env';
import { exeCommand, storeGame, type StoreDetector } from './game';
import { splitArgs, splitCommandLine } from './registry';

/**
 * Connecteur GOG (GOG Galaxy ou installeurs hors ligne) : entrées de désinstallation `<id>_is1` d'éditeur
 * GOG.com et clés `GOG.com\Games\<id>` ; le fichier `goggame-<id>.info` du jeu donne son programme principal.
 * Les jeux GOG sans DRM se lancent directement ; sinon, GOG Galaxy ouvre la page du jeu.
 */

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
    const title = info?.name ?? f.name ?? (installPath && folderName(installPath)) ?? `GOG ${id}`;
    games.push(
      storeGame('gog', id, title, {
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
  return { games, detected: games.length > 0 || !!reg.launchers.gogGalaxy };
};

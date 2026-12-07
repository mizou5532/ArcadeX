import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Game, LaunchCommand } from '@shared/types';
import { exeCommand, storeGame } from './game';
import { t } from '@shared/i18n';

/**
 * Jeux ajoutés à la main (`manual-games.json`, propre à cet ordinateur, non synchronisé) :
 * un programme `.exe`, un raccourci `.lnk` / `.url` sous Windows, une appli `.app` sur Mac.
 */

export interface ManualGame {
  /** « manual:<12 caractères hexadécimaux> ». */
  id: string;
  title: string;
  path: string;
  /** Programme visé par un raccourci `.lnk` (pour suivre le temps de jeu). */
  target?: string;
  addedAt: string;
}

const WIN_ABS = /^[A-Za-z]:[\\/]/;
const MANUAL_ID = /^manual:[0-9a-f]{12}$/;
const MAX_TITLE = 200;

const plainPath = (p: unknown): p is string => typeof p === 'string' && p.length > 0 && p.length <= 1024 && !p.includes('\u0000');

/** Fichier qu'on peut ajouter : chemin absolu local, `.exe` / `.lnk` / `.url` sous Windows, `.app` sur Mac. */
export function isAllowedManualPath(p: unknown, platform: NodeJS.Platform): p is string {
  if (!plainPath(p)) return false;
  if (platform === 'win32') return WIN_ABS.test(p) && /\.(exe|lnk|url)$/i.test(p);
  if (platform === 'darwin') return p.startsWith('/') && !p.startsWith('//') && /\.app\/?$/i.test(p);
  return false;
}

/** Titre proposé : le nom du fichier sans son extension. */
export function titleFromPath(p: string): string {
  const name = p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? '';
  return name.replace(/\.(exe|lnk|url|app)$/i, '').trim();
}

function normalize(p: string, platform: NodeJS.Platform): string {
  return platform === 'win32' ? p.replace(/\//g, '\\') : p.replace(/\/+$/, '');
}

const cleanTitle = (t: unknown) => (typeof t === 'string' ? t.trim().slice(0, MAX_TITLE) : '');

/** Cible d'un raccourci : programme `.exe` au chemin absolu local (Windows seulement). */
function cleanTarget(t: unknown, platform: NodeJS.Platform): string | undefined {
  return platform === 'win32' && plainPath(t) && WIN_ABS.test(t) && /\.exe$/i.test(t) ? normalize(t, platform) : undefined;
}

function sanitize(raw: unknown, platform: NodeJS.Platform): ManualGame[] {
  if (!Array.isArray(raw)) return [];
  const out: ManualGame[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) continue;
    const o = item as Record<string, unknown>;
    const title = cleanTitle(o.title);
    if (typeof o.id !== 'string' || !MANUAL_ID.test(o.id) || out.some((g) => g.id === o.id)) continue;
    if (!title || !isAllowedManualPath(o.path, platform) || typeof o.addedAt !== 'string') continue;
    const target = cleanTarget(o.target, platform);
    out.push({ id: o.id, title, path: normalize(o.path, platform), ...(target ? { target } : {}), addedAt: o.addedAt });
  }
  return out;
}

export class ManualGamesStore {
  private readonly file: string;
  private games: Promise<ManualGame[]> | null = null;
  /** Les modifications passent l'une après l'autre (pas d'écriture croisée du fichier). */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(dir: string, private readonly platform: NodeJS.Platform = process.platform) {
    this.file = path.join(dir, 'manual-games.json');
  }

  private load(): Promise<ManualGame[]> {
    this.games ??= readFile(this.file, 'utf8')
      .then((text) => sanitize(JSON.parse(text), this.platform))
      .catch(() => []);
    return this.games;
  }

  async list(): Promise<ManualGame[]> {
    return (await this.load()).map((g) => ({ ...g }));
  }

  private change<T>(edit: (list: ManualGame[]) => { list: ManualGame[]; result: T }): Promise<T> {
    const run = this.queue.then(async () => {
      const current = await this.load();
      const { list, result } = edit(current);
      if (list !== current) {
        await mkdir(path.dirname(this.file), { recursive: true });
        const tmp = `${this.file}.tmp`;
        await writeFile(tmp, JSON.stringify(list, null, 2));
        await rename(tmp, this.file);
        this.games = Promise.resolve(list);
      }
      return result;
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** Ajoute un jeu (le même fichier n'est jamais ajouté deux fois) ; « manual-path-refused » si le fichier n'est pas accepté. */
  add(input: { title: string; path: string; target?: string }, now: Date = new Date()): Promise<ManualGame> {
    if (!isAllowedManualPath(input.path, this.platform)) return Promise.reject(new Error('manual-path-refused'));
    const file = normalize(input.path, this.platform);
    const key = (p: string) => (this.platform === 'win32' ? p.toLowerCase() : p);
    return this.change((list) => {
      const existing = list.find((g) => key(g.path) === key(file));
      if (existing) return { list, result: { ...existing } };
      let id: string;
      do id = `manual:${randomBytes(6).toString('hex')}`;
      while (list.some((g) => g.id === id));
      const target = cleanTarget(input.target, this.platform);
      const game: ManualGame = { id, title: cleanTitle(input.title) || titleFromPath(file) || t('Jeu'), path: file, ...(target ? { target } : {}), addedAt: now.toISOString() };
      return { list: [...list, game], result: { ...game } };
    });
  }

  /** Retire un jeu ajouté à la main ; false s'il n'existait pas. */
  remove(id: string): Promise<boolean> {
    return this.change((list) => {
      const next = list.filter((g) => g.id !== id);
      return next.length === list.length ? { list, result: false } : { list: next, result: true };
    });
  }
}

/**
 * Jeu de la bibliothèque : un programme se lance dans son dossier, un raccourci ou une appli s'ouvre.
 * Le temps de jeu suit le dossier du programme (ou de la cible du raccourci), ou le paquet `.app`.
 */
export function manualGameToGame(m: ManualGame, exists: boolean): Game {
  const dirname = WIN_ABS.test(m.path) ? path.win32.dirname : path.posix.dirname;
  const isExe = /\.exe$/i.test(m.path);
  const play: LaunchCommand = isExe ? exeCommand(m.path, [], dirname(m.path)) : { open: m.path };
  const program = isExe ? m.path : m.target;
  const installPath = program ? path.win32.dirname(program) : /\.app$/i.test(m.path) ? m.path : undefined;
  return storeGame('manual', m.id.slice('manual:'.length), m.title, {
    installed: exists,
    ...(installPath ? { installPath } : {}),
    addedAt: m.addedAt,
    launch: { play },
  });
}

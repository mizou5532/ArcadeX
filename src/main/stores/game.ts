import type { Game, LaunchCommand, StorePlatform } from '@shared/types';
import type { StoreEnv } from './env';

/** Résultat d'un connecteur : ses jeux, et si son lanceur a été trouvé sur ce PC. */
export interface StoreScan {
  games: Game[];
  detected: boolean;
  error?: string;
}

export type StoreDetector = (env: StoreEnv) => Promise<StoreScan>;

/** Identifiant utilisable partout (raccourcis `--play=`, adresses) : 120 caractères sûrs au plus. */
export function safePlatformId(raw: string): string {
  return raw.trim().replace(/[^A-Za-z0-9._:-]+/g, '-').slice(0, 120);
}

/** Jeu trouvé par un connecteur : installé, temps de jeu inconnu (« — ») tant qu'ArcadeX ne l'a pas mesuré. */
export function storeGame(platform: StorePlatform, platformId: string, title: string, extra: Partial<Game> = {}): Game {
  const id = safePlatformId(platformId);
  return {
    id: `${platform}:${id}`,
    platform,
    platformId: id,
    title: title.trim() || id,
    installed: true,
    playtimeMinutes: null,
    lastPlayed: null,
    achievements: null,
    art: {},
    meta: null,
    collections: [],
    favorite: false,
    update: null,
    ...extra,
  };
}

/** Identifiant tiré d'un titre quand le lanceur n'en donne pas (« L.A. Noire » → « l-a-noire »). */
export function slugId(title: string): string {
  return title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Commande de programme, sans arguments ni dossier de travail vides. */
export function exeCommand(exe: string, args: string[] = [], cwd?: string): LaunchCommand {
  return { exe, ...(args.length ? { args } : {}), ...(cwd ? { cwd } : {}) };
}

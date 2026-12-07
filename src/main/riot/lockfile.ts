import path from 'node:path';

/**
 * Lockfile du Riot Client (spec 2026-12-07-connexion-xbox-riot §6.1) : « nom:pid:port:mot de passe:protocole ».
 * Le mot de passe local n'est jamais enregistré.
 */
export interface Lockfile { port: number; password: string }

export function lockfilePath(platform: NodeJS.Platform, env: { LOCALAPPDATA?: string; HOME?: string }): string | null {
  if (platform === 'win32') return env.LOCALAPPDATA ? path.win32.join(env.LOCALAPPDATA, 'Riot Games', 'Riot Client', 'Config', 'lockfile') : null;
  if (platform === 'darwin') return env.HOME ? path.posix.join(env.HOME, 'Library', 'Application Support', 'Riot Games', 'Riot Client', 'Config', 'lockfile') : null;
  return null;
}

export function parseLockfile(text: string): Lockfile | null {
  const parts = text.trim().split(':');
  if (parts.length < 5) return null;
  const port = Number(parts[2]);
  const password = parts[3];
  if (!Number.isInteger(port) || port < 1 || port > 65535 || !password) return null;
  return { port, password };
}

import { execFile } from 'node:child_process';
import type { Game } from '@shared/types';

export type LaunchAction = 'play' | 'install' | 'update';

export const STEAM_MAIN_URL = 'steam://open/main';
export const STEAM_DOWNLOADS_URL = 'steam://open/downloads';

/** Protocol URL handing the action to the game's launcher (the app never downloads anything itself). */
export function launchUrl(g: Game, action: LaunchAction): string {
  if (g.platform === 'steam') {
    if (action === 'play') return `steam://rungameid/${g.platformId}`;
    if (action === 'install') return `steam://install/${g.platformId}`;
    return STEAM_DOWNLOADS_URL;
  }
  if (!g.epic) throw new Error(`Identifiants Epic manquants pour ${g.id}`);
  const { namespace, catalogItemId, appName } = g.epic;
  const app = [namespace, catalogItemId, appName].map(encodeURIComponent).join('%3A');
  // Epic applies a pending update before launching ("Mettre à jour et jouer").
  const query = action === 'install' ? 'action=install' : 'action=launch&silent=true';
  return `com.epicgames.launcher://apps/${app}?${query}`;
}

export function storeUrl(g: Game): string {
  if (g.platform === 'steam') return `https://store.steampowered.com/app/${g.platformId}/`;
  return `https://store.epicgames.com/fr/browse?q=${encodeURIComponent(g.title)}`;
}

type Run = (cmd: string, args: string[]) => Promise<string>;

const runCommand: Run = (cmd, args) =>
  new Promise((resolve, reject) => {
    execFile(cmd, args, { windowsHide: true }, (err, stdout) => (err ? reject(err) : resolve(stdout)));
  });

export async function isSteamRunning(platform: NodeJS.Platform = process.platform, run: Run = runCommand): Promise<boolean> {
  if (platform !== 'win32') return false;
  try {
    const out = await run('tasklist', ['/FI', 'IMAGENAME eq steam.exe', '/NH']);
    return /^steam\.exe\s/im.test(out);
  } catch {
    return false;
  }
}

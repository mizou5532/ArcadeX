import type { Game } from '@shared/types';
import { folderName, nativePath } from './env';
import { exeCommand, storeGame, type StoreDetector } from './game';
import { splitCommandLine } from './registry';

/**
 * Connecteur Amazon Games : chaque jeu installé laisse une entrée de désinstallation dont la commande est
 * `Amazon Game Remover.exe -m Game -p <identifiant produit>`. Lancement : `amazon-games://play/<id>`.
 */

const REMOVER = /(^|[\\/])amazon game remover\.exe$/i;
const AMAZON_ID = /^[A-Za-z0-9._-]{1,120}$/;

export const detectAmazon: StoreDetector = async (env) => {
  if (env.platform !== 'win32') return { games: [], detected: false };
  const entries = (await env.registry()).uninstall;
  const appInstalled = entries.some((e) => e.displayName === 'Amazon Games' && /amazon/i.test(e.publisher ?? ''));
  const games: Game[] = [];
  const seen = new Set<string>();
  for (const e of entries) {
    const cmd = splitCommandLine(e.uninstallString);
    if (!cmd || !REMOVER.test(cmd.exe)) continue;
    const p = cmd.args.findIndex((a) => a.toLowerCase() === '-p');
    const id = p >= 0 ? cmd.args[p + 1] : undefined;
    if (!id || !AMAZON_ID.test(id) || seen.has(id)) continue;
    seen.add(id);
    const installPath = e.installLocation ? nativePath(env, e.installLocation) : undefined;
    const title = e.displayName ?? (installPath && folderName(installPath)) ?? id;
    games.push(
      storeGame('amazon', id, title, {
        installed: installPath ? await env.exists(installPath) : false,
        ...(installPath ? { installPath } : {}),
        launch: { play: { url: `amazon-games://play/${id}` }, uninstall: exeCommand(cmd.exe, cmd.args) },
      }),
    );
  }
  return { games, detected: appInstalled || games.length > 0 };
};

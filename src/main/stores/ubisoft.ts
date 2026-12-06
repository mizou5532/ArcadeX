import type { Game } from '@shared/types';
import { folderName, nativePath } from './env';
import { storeGame, type StoreDetector } from './game';

/**
 * Connecteur Ubisoft Connect : `HKLM\SOFTWARE\WOW6432Node\Ubisoft\Launcher\Installs\<id>` (InstallDir),
 * nom affiché par l'entrée de désinstallation « Uplay Install <id> ». Tout passe par les adresses `uplay://`.
 */

const UBISOFT_ID = /^\d{1,10}$/;

export const detectUbisoft: StoreDetector = async (env) => {
  if (env.platform !== 'win32') return { games: [], detected: false };
  const reg = await env.registry();
  const games: Game[] = [];
  for (const { id, installDir } of reg.ubisoftInstalls) {
    if (!UBISOFT_ID.test(id)) continue;
    const installPath = nativePath(env, installDir);
    const entry = reg.uninstall.find((e) => e.key.toLowerCase() === `uplay install ${id}`);
    const title = entry?.displayName ?? folderName(installPath) ?? `Ubisoft ${id}`;
    games.push(
      storeGame('ubisoft', id, title, {
        installed: await env.exists(installPath),
        installPath,
        launch: {
          play: { url: `uplay://launch/${id}/0` },
          install: { url: `uplay://install/${id}` },
          uninstall: { url: `uplay://uninstall/${id}` },
        },
      }),
    );
  }
  return { games, detected: games.length > 0 || !!reg.launchers.ubisoft };
};

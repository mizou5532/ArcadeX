import path from 'node:path';
import type { Game, GameLaunch } from '@shared/types';
import { folderName, joinFor, nativePath, type StoreEnv } from './env';
import { exeCommand, slugId, storeGame, type StoreDetector } from './game';
import { cleanExePath, splitArgs, splitCommandLine } from './registry';
import { decodeEntities, withoutComments } from './xml';

/**
 * Connecteur EA app : entrées de désinstallation d'éditeur Electronic Arts dont le dossier contient
 * `__Installer\installerdata.xml` (identifiant de contenu, titre, programme). Le jeu se lance par son
 * programme : l'EA app démarre d'elle-même si besoin.
 */

export interface InstallerData {
  contentId?: string;
  title?: string;
  /** Souvent « [HKEY_LOCAL_MACHINE\…\Install Dir]bf1.exe » : le préfixe désigne le dossier du jeu. */
  filePath?: string;
  parameters?: string;
}

const inner = (block: string, tag: string) => {
  const m = new RegExp(`<${tag}(?:\\s[^>]*)?>([^<]*)</${tag}>`).exec(block);
  return (m && decodeEntities(m[1]).trim()) || undefined;
};

export function parseInstallerData(xml: string): InstallerData {
  const doc = withoutComments(xml);
  const out: InstallerData = {};
  const contentId = inner(doc, 'contentID');
  if (contentId) out.contentId = contentId;

  const titles = [...doc.matchAll(/<gameTitle\b([^>]*)>([^<]*)<\/gameTitle>/g)].map((m) => ({
    locale: /locale\s*=\s*["']([^"']+)["']/.exec(m[1])?.[1],
    title: decodeEntities(m[2]).trim(),
  }));
  const pick = (locale: string) => titles.find((t) => t.locale === locale && t.title)?.title;
  const title = pick('fr_FR') ?? pick('en_US') ?? titles.find((t) => t.title)?.title ?? inner(doc, 'title');
  if (title) out.title = title;

  const launchers = [...doc.matchAll(/<launcher\b[^>]*>([\s\S]*?)<\/launcher>/g)]
    .map((m) => ({ filePath: inner(m[1], 'filePath'), parameters: inner(m[1], 'parameters'), trial: inner(m[1], 'trial') === 'true' }))
    .filter((l) => l.filePath);
  const launcher = launchers.find((l) => !l.trial) ?? launchers[0];
  if (launcher?.filePath) out.filePath = launcher.filePath;
  if (launcher?.parameters) out.parameters = launcher.parameters;
  return out;
}

const WIN_EXE = /^[A-Za-z]:\\.*\.exe$/i;

/** Programme d'installerdata.xml : préfixe de registre → dossier du jeu, chemin relatif → dans ce dossier. */
function resolveFilePath(env: StoreEnv, installPath: string, filePath: string): string {
  const rest = filePath.replace(/^\[[^\]]*\]/, '');
  return /^[A-Za-z]:[\\/]/.test(rest) ? nativePath(env, rest) : joinFor(env, installPath, rest);
}

export const detectEa: StoreDetector = async (env) => {
  if (env.platform !== 'win32') return { games: [], detected: false };
  const entries = (await env.registry()).uninstall.filter((e) => /electronic arts/i.test(e.publisher ?? ''));
  const games: Game[] = [];
  const seen = new Set<string>();
  for (const e of entries) {
    if (!e.installLocation) continue;
    const installPath = nativePath(env, e.installLocation);
    const xml = await env.readText(joinFor(env, installPath, '__Installer', 'installerdata.xml'));
    // Pas de fichier : l'EA app elle-même, ou un jeu dont le dossier a disparu (la bibliothèque le garde « non installé »).
    if (xml === null) continue;
    const data = parseInstallerData(xml);
    const title = e.displayName ?? data.title ?? folderName(installPath) ?? 'EA';
    const id = data.contentId ?? slugId(title);
    if (!id || seen.has(id)) continue;
    seen.add(id);

    const launch: GameLaunch = {};
    const exe = [data.filePath && resolveFilePath(env, installPath, data.filePath), cleanExePath(e.displayIcon)].find((p): p is string => !!p && WIN_EXE.test(p));
    if (exe) launch.play = exeCommand(exe, splitArgs(data.parameters ?? ''), path.win32.dirname(exe));
    const uninstall = splitCommandLine(e.uninstallString);
    if (uninstall) launch.uninstall = exeCommand(uninstall.exe, uninstall.args);
    games.push(storeGame('ea', id, title, { installPath, launch }));
  }
  return { games, detected: entries.length > 0 };
};

import { existsSync } from 'node:fs';
import path from 'node:path';
import type { SalonInfo } from '@shared/types';

/**
 * N° 77 : Mode salon (Sunshine sur le PC + Moonlight sur la télé).
 * Détecte Sunshine localement et fournit la commande `--salon` prête à coller dans Sunshine.
 */

export const SALON_ARG = '--salon';

export function hasSalonArg(argv: readonly string[]): boolean {
  return argv.includes(SALON_ARG);
}

/** Emplacements standards de Sunshine selon la plateforme. */
export function sunshineCandidatePaths(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  if (platform === 'win32') {
    const out: string[] = [];
    const pf = env.ProgramFiles || 'C:\\Program Files';
    out.push(path.win32.join(pf, 'Sunshine', 'sunshine.exe'));
    if (env.LOCALAPPDATA) {
      out.push(path.win32.join(env.LOCALAPPDATA, 'Programs', 'Sunshine', 'sunshine.exe'));
    }
    return out;
  }
  if (platform === 'darwin') {
    return ['/Applications/Sunshine.app', '/opt/homebrew/bin/sunshine', '/usr/local/bin/sunshine'];
  }
  return ['/usr/bin/sunshine', '/usr/local/bin/sunshine'];
}

export function detectSalonInfo(
  execPath: string,
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  exists: (p: string) => boolean = existsSync,
): SalonInfo {
  const candidates = sunshineCandidatePaths(platform, env);
  const found = candidates.find((p) => {
    try {
      return exists(p);
    } catch {
      return false;
    }
  });
  return {
    sunshineInstalled: Boolean(found),
    ...(found ? { sunshinePath: found } : {}),
    launchCommand: `"${execPath}" ${SALON_ARG}`,
    platform,
  };
}

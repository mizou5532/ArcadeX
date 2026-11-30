import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import type { GameBarGuideStatus, SalonInfo } from '@shared/types';

const execFileAsync = promisify(execFile);

/**
 * N° 77 : Mode salon (Sunshine sur le PC + Moonlight sur la télé).
 * Détecte Sunshine localement, fournit la commande `--salon`, et permet de désactiver
 * l'ouverture de la Xbox Game Bar sur le bouton PS/Guide de la manette sous Windows.
 */

export const SALON_ARG = '--salon';
const GAMEBAR_REG_KEY = 'HKCU\\Software\\Microsoft\\GameBar';
const GAMEBAR_REG_VAL = 'UseNexusForGameBarEnabled';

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

export type RegRunner = (args: string[]) => Promise<string>;
const defaultRegRunner: RegRunner = async (args) => {
  const { stdout } = await execFileAsync('reg.exe', args, { timeout: 2500, windowsHide: true });
  return stdout;
};

/** Lit le réglage Windows HKCU « Ouvrir la Xbox Game Bar avec le bouton central de la manette ». */
export async function readGameBarGuideStatus(
  platform: NodeJS.Platform = process.platform,
  runReg: RegRunner = defaultRegRunner,
): Promise<GameBarGuideStatus> {
  if (platform !== 'win32') return { supported: false, disabled: false };
  try {
    const out = await runReg(['query', GAMEBAR_REG_KEY, '/v', GAMEBAR_REG_VAL]);
    const match = /UseNexusForGameBarEnabled\s+REG_DWORD\s+0x([0-9a-f]+)/i.exec(out);
    if (!match) return { supported: true, disabled: false };
    return { supported: true, disabled: Number.parseInt(match[1], 16) === 0 };
  } catch {
    // Clé absente = valeur par défaut Windows (activée)
    return { supported: true, disabled: false };
  }
}

/** Active ou désactive l'ouverture de la Xbox Game Bar via le bouton PS/Guide (registre utilisateur HKCU, réversible). */
export async function writeGameBarGuideDisabled(
  disabled: boolean,
  platform: NodeJS.Platform = process.platform,
  runReg: RegRunner = defaultRegRunner,
): Promise<GameBarGuideStatus> {
  if (platform !== 'win32') return { supported: false, disabled: false };
  await runReg(['add', GAMEBAR_REG_KEY, '/v', GAMEBAR_REG_VAL, '/t', 'REG_DWORD', '/d', disabled ? '0' : '1', '/f']);
  return { supported: true, disabled };
}

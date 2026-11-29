import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { WorkshopMod } from '@shared/types';
import { readLibraryFolders } from './local';
import { parseVdf } from './vdf';

/**
 * N° 81 : lecture locale des abonnements Steam Workshop (`steamapps/workshop/appworkshop_<appId>.acf`).
 * Zéro appel réseau : tout vient des manifestes locaux Steam.
 */

const unixIso = (v: unknown): string | undefined => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? new Date(n * 1000).toISOString() : undefined;
};

/** Extrait la liste des mods d'un fichier `appworkshop_<appId>.acf`. */
export function parseAppWorkshopAcf(content: string): WorkshopMod[] {
  let root: Record<string, any>;
  try {
    root = parseVdf(content);
  } catch {
    return [];
  }
  const ws = root.AppWorkshop ?? root.appworkshop;
  if (!ws || typeof ws !== 'object') return [];

  const installed = (ws.WorkshopItemsInstalled ?? ws.workshopitemsinstalled ?? {}) as Record<string, any>;
  const details = (ws.WorkshopItemDetails ?? ws.workshopitemdetails ?? {}) as Record<string, any>;

  const ids = new Set<string>();
  for (const k of Object.keys(installed)) if (/^\d+$/.test(k)) ids.add(k);
  for (const k of Object.keys(details)) if (/^\d+$/.test(k)) ids.add(k);

  const out: WorkshopMod[] = [];
  for (const id of ids) {
    const inst = installed[id] && typeof installed[id] === 'object' ? installed[id] : {};
    const det = details[id] && typeof details[id] === 'object' ? details[id] : {};
    const sizeNum = Number(inst.size ?? det.size);
    const updatedAt = unixIso(inst.timeupdated ?? det.timeupdated);
    const rawTitle = typeof det.title === 'string' && det.title.trim() ? det.title.trim() : undefined;
    const mod: WorkshopMod = {
      id,
      title: rawTitle ?? `Mod #${id}`,
      url: `https://steamcommunity.com/sharedfiles/filedetails/?id=${id}`,
    };
    if (Number.isFinite(sizeNum) && sizeNum > 0) mod.size = sizeNum;
    if (updatedAt) mod.updatedAt = updatedAt;
    out.push(mod);
  }

  out.sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '') || a.id.localeCompare(b.id));
  return out;
}

/** Compte les mods Workshop par AppID Steam sur tous les dossiers de bibliothèque locaux. */
export async function readInstalledWorkshopCounts(steamPath: string): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  for (const lib of await readLibraryFolders(steamPath)) {
    const dir = path.join(lib, 'steamapps', 'workshop');
    let files: string[];
    try {
      files = await readdir(dir);
    } catch {
      continue;
    }
    for (const f of files) {
      const m = /^appworkshop_(\d+)\.acf$/i.exec(f);
      if (!m) continue;
      const appId = m[1];
      const text = await readFile(path.join(dir, f), 'utf8').catch(() => '');
      if (!text) continue;
      const mods = parseAppWorkshopAcf(text);
      if (mods.length > 0) {
        counts.set(appId, Math.max(counts.get(appId) ?? 0, mods.length));
      }
    }
  }
  return counts;
}

/** Lit la liste complète des mods Workshop pour un jeu Steam donné. */
export async function readGameWorkshopMods(steamPath: string, appId: string): Promise<WorkshopMod[]> {
  if (!/^\d+$/.test(appId)) return [];
  const merged = new Map<string, WorkshopMod>();
  for (const lib of await readLibraryFolders(steamPath)) {
    const file = path.join(lib, 'steamapps', 'workshop', `appworkshop_${appId}.acf`);
    const text = await readFile(file, 'utf8').catch(() => '');
    if (!text) continue;
    for (const mod of parseAppWorkshopAcf(text)) {
      if (!merged.has(mod.id)) merged.set(mod.id, mod);
    }
  }
  return [...merged.values()].sort(
    (a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '') || a.id.localeCompare(b.id),
  );
}

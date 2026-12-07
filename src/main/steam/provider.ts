import type { Game, SourceError } from '@shared/types';
import { HttpError } from '../http';
import { getOwnedGames, getStoreAssets, steamArt, type OwnedGame } from './api';
import { readInstalledSteamApps, type InstalledSteamApp } from './local';
import { readInstalledWorkshopCounts } from './workshop';
import { isSteamTool } from './tools';
import { t } from '@shared/i18n';

function toError(e: unknown): SourceError {
  if (e instanceof HttpError && (e.status === 401 || e.status === 403)) {
    return { source: 'steam', code: 'bad-key', message: t('Clé API Steam refusée : vérifie ta clé dans les réglages.') };
  }
  return { source: 'steam', code: 'network', message: t('Impossible de joindre Steam. Réessaie plus tard.') };
}

export async function loadSteamGames(
  cfg: { apiKey: string; steamId: string } | null,
  steamPath: string | null,
  opts: { storeAssets?: typeof getStoreAssets } = {},
): Promise<{ games: Game[]; errors: SourceError[] }> {
  const errors: SourceError[] = [];
  let owned: OwnedGame[] | null = null;
  if (cfg) {
    try {
      const r = await getOwnedGames(cfg.apiKey, cfg.steamId);
      if (r === 'private') {
        errors.push({ source: 'steam', code: 'private-profile', message: t('Ton profil Steam est privé : passe « Détails du jeu » en public pour voir tes jeux.') });
      } else owned = r;
    } catch (e) {
      errors.push(toError(e));
    }
  }
  let installed: InstalledSteamApp[] = [];
  let workshopCounts = new Map<string, number>();
  if (steamPath) {
    try {
      [installed, workshopCounts] = await Promise.all([
        readInstalledSteamApps(steamPath),
        readInstalledWorkshopCounts(steamPath).catch(() => new Map<string, number>()),
      ]);
    } catch (err) {
      console.warn('[steam] failed to read local manifests:', err instanceof Error ? err.message : String(err));
      installed = [];
    }
  }
  const inst = new Map(installed.map((a) => [a.appId, a]));
  const ownedMap = new Map((owned ?? []).map((g) => [g.appId, g]));
  const ids = new Set([...ownedMap.keys(), ...inst.keys()].filter((id) => !isSteamTool(id, ownedMap.get(id)?.name ?? inst.get(id)?.name)));
  // Ticket #6 : vraies adresses des images (jeux récents) ; en cas d'échec, chemins fixes.
  const assets = await (opts.storeAssets ?? getStoreAssets)([...ids]).catch(() => new Map<string, Partial<Game['art']>>());
  const games: Game[] = [...ids].map((appId) => {
    const o = ownedMap.get(appId);
    const i = inst.get(appId);
    const game: Game = {
      id: `steam:${appId}`, platform: 'steam', platformId: appId,
      title: o?.name ?? i!.name,
      installed: !!i && i.fullyInstalled !== false,
      playtimeMinutes: o ? o.playtimeMinutes : null,
      lastPlayed: o?.lastPlayed ?? null,
      achievements: null, art: { ...steamArt(appId), ...assets.get(appId) }, meta: null, collections: [], favorite: false,
      update: i ? i.update : null,
    };
    if (i) {
      game.installPath = i.installPath;
      game.sizeOnDisk = i.sizeOnDisk;
      if (i.install && Object.keys(i.install).length > 0) game.install = i.install;
    }
    const modCount = workshopCounts.get(appId);
    if (modCount && modCount > 0) game.workshopModCount = modCount;
    if (o?.playtime2Weeks && o.playtime2Weeks > 0) game.playtime2Weeks = o.playtime2Weeks;
    return game;
  });
  return { games, errors };
}

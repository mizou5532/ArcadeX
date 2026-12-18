import type { Game, SourceError, UpdateState } from '@shared/types';
import { HttpError } from '../http';
import { epicArt, getCatalogItems, getLatestVersions, getPlaytime, listLibraryItems, type CatalogItem, type EpicLibraryItem } from './api';
import { ensureFresh, type EpicSession } from './auth';
import { readAllEpicInstalled, type EpicInstalled } from './manifests';
import { t } from '@shared/i18n';

const authError = (): SourceError => ({ source: 'epic', code: 'auth', message: t('Reconnecte-toi à Epic pour voir toute ta bibliothèque.') });
const networkError = (): SourceError => ({ source: 'epic', code: 'network', message: t('Impossible de joindre Epic. Réessaie plus tard.') });
const isAuthRefusal = (e: unknown) => e instanceof HttpError && [400, 401, 403].includes(e.status); // token endpoint only

function updateFor(version: string, latest: string | undefined): UpdateState | null {
  if (!latest) return null;
  return { status: version !== latest ? 'available' : 'up-to-date' };
}

export async function loadEpicGames(
  session: EpicSession | null,
): Promise<{ games: Game[]; errors: SourceError[]; session: EpicSession | null }> {
  const errors: SourceError[] = [];
  const installed: EpicInstalled[] = await readAllEpicInstalled(); // never throws: missing dirs -> []

  let s = session;
  let owned: { item: EpicLibraryItem; catalog: CatalogItem | null }[] | null = null;
  let playtime: Record<string, number> | null = null;
  let latest: Record<string, string> = {};

  if (s) {
    let fresh: EpicSession | null = null;
    try {
      fresh = await ensureFresh(s);
      s = fresh;
    } catch (e) {
      // Only a refused refresh means the stored login is lost.
      if (isAuthRefusal(e)) { errors.push(authError()); s = null; } else errors.push(networkError());
    }
    if (fresh) {
      try {
        const items = await listLibraryItems(fresh);
        const byNs = new Map<string, string[]>();
        for (const i of items) byNs.set(i.namespace, [...(byNs.get(i.namespace) ?? []), i.catalogItemId]);
        const catalog = new Map<string, CatalogItem>();
        const failedNs = new Set<string>();
        for (const [ns, ids] of byNs) {
          if (ns === 'ue') continue;
          try {
            const res = await getCatalogItems(fresh, ns, ids);
            for (const [id, c] of Object.entries(res)) catalog.set(`${ns}/${id}`, c);
          } catch (err) {
            console.warn(`[epic] catalog load failed for namespace ${ns}:`, err instanceof Error ? err.message : String(err));
            failedNs.add(ns);
          }
        }
        if (failedNs.size) errors.push({ source: 'epic', code: 'network', message: t("Certains jeux Epic n'ont pas pu être chargés.") });
        const seen = new Set<string>();
        owned = [];
        for (const item of items) {
          if (item.namespace === 'ue' || seen.has(item.appName)) continue;
          const c = failedNs.has(item.namespace) ? undefined : catalog.get(`${item.namespace}/${item.catalogItemId}`);
          // Catalog unknown (failed or missing): keep the item, the DLC/games filter cannot be evaluated.
          if (c && (c.mainGameItem || !c.categories?.some((k) => k.path === 'games'))) continue;
          seen.add(item.appName);
          owned.push({ item, catalog: c ?? null });
        }
        const [pt, lv] = await Promise.all([getPlaytime(fresh), getLatestVersions(fresh).catch(() => ({}))]);
        // getPlaytime returns {} on failure; an empty result is treated as unknown (null), never 0.
        playtime = Object.keys(pt).length || owned.length === 0 ? pt : null;
        latest = lv;
      } catch (e) {
        owned = null;
        if (e instanceof HttpError && e.status === 401) { errors.push(authError()); s = null; } else errors.push(networkError());
      }
    }
  } else {
    errors.push(authError());
  }

  const inst = new Map(installed.map((i) => [i.appName, i]));
  const ownedMap = new Map((owned ?? []).map((o) => [o.item.appName, o]));
  const names = new Set([...ownedMap.keys(), ...inst.keys()]);
  const games: Game[] = [...names].map((appName) => {
    const o = ownedMap.get(appName);
    const i = inst.get(appName);
    const namespace = o?.item.namespace ?? i!.namespace;
    const catalogItemId = o?.item.catalogItemId ?? i!.catalogItemId;
    const game: Game = {
      id: `epic:${appName}`, platform: 'epic', platformId: appName,
      title: o?.catalog?.title ?? i?.displayName ?? appName,
      installed: !!i,
      playtimeMinutes: playtime && appName in playtime ? playtime[appName] : null,
      lastPlayed: null, achievements: null,
      art: o?.catalog ? epicArt(o.catalog) : {},
      meta: null, collections: [], favorite: false,
      update: i ? updateFor(i.version, latest[appName]) : null,
      epic: { namespace, catalogItemId, appName, ...(i?.newLauncher ? { newLauncher: true as const } : {}) },
    };
    // Compatibilité Mac : installé par le lanceur Epic de ce Mac, sinon les systèmes du catalogue.
    const releases = o?.catalog?.releaseInfo?.filter((r) => Array.isArray(r.platform)) ?? [];
    if (i && process.platform === 'darwin') game.macSupport = true;
    else if (releases.length) game.macSupport = releases.some((r) => r.platform!.some((p) => p.toLowerCase() === 'mac'));
    if (i) {
      game.installPath = i.installPath;
      if (i.sizeOnDisk > 0) game.sizeOnDisk = i.sizeOnDisk; // inconnue (nouveau lanceur) : « — », jamais 0
      if (i.version) game.version = i.version;
      if (i.installedAt) game.install = { installedAt: i.installedAt };
    }
    return game;
  });
  return { games, errors, session: s };
}

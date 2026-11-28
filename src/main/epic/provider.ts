import type { Game, SourceError, UpdateState } from '@shared/types';
import { HttpError } from '../http';
import { epicArt, getCatalogItems, getLatestVersions, getPlaytime, listLibraryItems, type CatalogItem, type EpicLibraryItem } from './api';
import { ensureFresh, type EpicSession } from './auth';
import { readEpicInstalled, type EpicInstalled } from './manifests';

const AUTH_ERROR: SourceError = { source: 'epic', code: 'auth', message: 'Reconnecte-toi à Epic pour voir toute ta bibliothèque.' };
const NETWORK_ERROR: SourceError = { source: 'epic', code: 'network', message: 'Impossible de joindre Epic. Réessaie plus tard.' };
const isAuthRefusal = (e: unknown) => e instanceof HttpError && [400, 401, 403].includes(e.status);

function updateFor(version: string, latest: string | undefined): UpdateState | null {
  if (!latest) return null;
  return { status: version !== latest ? 'available' : 'up-to-date' };
}

export async function loadEpicGames(
  session: EpicSession | null,
): Promise<{ games: Game[]; errors: SourceError[]; session: EpicSession | null }> {
  const errors: SourceError[] = [];
  let installed: EpicInstalled[] = [];
  try { installed = await readEpicInstalled(); } catch { installed = []; }

  let s = session;
  let owned: { item: EpicLibraryItem; catalog: CatalogItem }[] | null = null;
  let playtime: Record<string, number> | null = null;
  let latest: Record<string, string> = {};

  if (s) {
    try {
      s = await ensureFresh(s);
      const fresh = s;
      const items = await listLibraryItems(fresh);
      const byNs = new Map<string, string[]>();
      for (const i of items) byNs.set(i.namespace, [...(byNs.get(i.namespace) ?? []), i.catalogItemId]);
      const catalog = new Map<string, CatalogItem>();
      for (const [ns, ids] of byNs) {
        if (ns === 'ue') continue;
        const res = await getCatalogItems(fresh, ns, ids);
        for (const [id, c] of Object.entries(res)) catalog.set(`${ns}/${id}`, c);
      }
      const seen = new Set<string>();
      owned = [];
      for (const item of items) {
        if (item.namespace === 'ue' || seen.has(item.appName)) continue;
        const c = catalog.get(`${item.namespace}/${item.catalogItemId}`);
        if (!c || c.mainGameItem || !c.categories?.some((k) => k.path === 'games')) continue;
        seen.add(item.appName);
        owned.push({ item, catalog: c });
      }
      const [pt, lv] = await Promise.all([getPlaytime(fresh), getLatestVersions(fresh).catch(() => ({}))]);
      playtime = Object.keys(pt).length || owned.length === 0 ? pt : null;
      latest = lv;
    } catch (e) {
      owned = null;
      if (isAuthRefusal(e)) { errors.push(AUTH_ERROR); s = null; } else errors.push(NETWORK_ERROR);
    }
  } else {
    errors.push(AUTH_ERROR);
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
      title: o?.catalog.title ?? i!.displayName,
      installed: !!i,
      playtimeMinutes: playtime && appName in playtime ? playtime[appName] : null,
      lastPlayed: null, achievements: null,
      art: o ? epicArt(o.catalog) : {},
      meta: null, collections: [], favorite: false,
      update: i ? updateFor(i.version, latest[appName]) : null,
      epic: { namespace, catalogItemId, appName },
    };
    if (i) { game.installPath = i.installPath; game.sizeOnDisk = i.sizeOnDisk; }
    return game;
  });
  return { games, errors, session: s };
}

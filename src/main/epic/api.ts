import { epicLocale } from '../content-language';
import type { Game } from '@shared/types';
import { fetchJson } from '../http';
import type { EpicSession } from './auth';

const LIBRARY = 'https://library-service.live.use1a.on.epicgames.com/library/api/public';
const CATALOG = 'https://catalog-public-service-prod06.ol.epicgames.com/catalog/api/shared/namespace';
const ASSETS = 'https://launcher-public-service-prod06.ol.epicgames.com/launcher/api/public/assets/Windows?label=Live';

export interface CatalogItem {
  title: string;
  keyImages?: { type: string; url: string }[];
  categories?: { path: string }[];
  mainGameItem?: unknown;
  developer?: string;
  description?: string;
  /** Versions publiées et leurs systèmes (« Windows », « Mac »). */
  releaseInfo?: { platform?: string[] }[];
}
export interface EpicLibraryItem { namespace: string; catalogItemId: string; appName: string }

const auth = (s: EpicSession) => ({ headers: { Authorization: `bearer ${s.accessToken}` } });

export async function listLibraryItems(s: EpicSession): Promise<EpicLibraryItem[]> {
  interface Page {
    records?: { namespace?: string; catalogItemId?: string; appName?: string; sandboxType?: string }[];
    responseMetadata?: { nextCursor?: string };
  }
  const out: EpicLibraryItem[] = [];
  // Bornes de sécurité : si l'API renvoie un curseur déjà vu (ou ne s'arrête jamais), on garde
  // les pages déjà lues plutôt que de boucler indéfiniment en accumulant en mémoire.
  const MAX_PAGES = 100;
  const seenCursors = new Set<string>();
  let cursor: string | undefined;
  let pages = 0;
  do {
    const url = `${LIBRARY}/items?includeMetadata=true${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
    const page = await fetchJson<Page>(url, auth(s));
    pages++;
    for (const r of page.records ?? []) {
      if (r.sandboxType === 'PRIVATE' || !r.appName || !r.namespace || !r.catalogItemId) continue;
      out.push({ namespace: r.namespace, catalogItemId: r.catalogItemId, appName: r.appName });
    }
    const next = page.responseMetadata?.nextCursor || undefined;
    if (next && seenCursors.has(next)) break;
    if (next) seenCursors.add(next);
    cursor = next;
  } while (cursor && pages < MAX_PAGES);
  return out;
}

const CATALOG_BATCH_SIZE = 50;

export async function getCatalogItems(s: EpicSession, namespace: string, ids: string[]): Promise<Record<string, CatalogItem>> {
  const unique = [...new Set(ids)];
  if (!unique.length) return {};
  const merged: Record<string, CatalogItem> = {};
  for (let i = 0; i < unique.length; i += CATALOG_BATCH_SIZE) {
    const chunk = unique.slice(i, i + CATALOG_BATCH_SIZE);
    const q = new URLSearchParams();
    for (const id of chunk) q.append('id', id);
    q.set('includeMainGameDetails', 'true');
    q.set('country', 'FR');
    q.set('locale', epicLocale());
    const res = await fetchJson<Record<string, CatalogItem>>(
      `${CATALOG}/${encodeURIComponent(namespace)}/bulk/items?${q}`,
      auth(s),
    );
    Object.assign(merged, res);
  }
  return merged;
}

export async function getPlaytime(s: EpicSession): Promise<Record<string, number>> {
  try {
    const rows = await fetchJson<{ artifactId?: string; totalTime?: number }[]>(
      `${LIBRARY}/playtime/account/${encodeURIComponent(s.accountId)}/all`, auth(s));
    const out: Record<string, number> = {};
    for (const r of rows) if (r.artifactId && typeof r.totalTime === 'number') out[r.artifactId] = Math.round(r.totalTime / 60);
    return out;
  } catch { return {}; }
}

export async function getLatestVersions(s: EpicSession): Promise<Record<string, string>> {
  const rows = await fetchJson<{ appName?: string; buildVersion?: string }[]>(ASSETS, auth(s));
  const out: Record<string, string> = {};
  for (const r of rows) if (r.appName && r.buildVersion) out[r.appName] = r.buildVersion;
  return out;
}

/**
 * Images d'un jeu Epic. Les fiches du catalogue n'utilisent pas toutes les mêmes types d'images :
 * on essaie, dans l'ordre, les variantes connues (lanceur, boutique, codes, vignette).
 */
const COVER_TYPES = ['DieselGameBoxTall', 'OfferImageTall', 'DieselStoreFrontTall', 'CodeRedemption_340x440', 'Thumbnail', 'ProductLogo_Tall'];
const WIDE_TYPES = ['DieselGameBox', 'OfferImageWide', 'DieselStoreFrontWide', 'Featured', 'VaultClosed', 'ComingSoon'];
const LOGO_TYPES = ['DieselGameBoxLogo', 'ProductLogo', 'Logo'];

export function epicArt(item: CatalogItem): Game['art'] {
  const first = (types: string[]) => {
    for (const t of types) {
      const u = item.keyImages?.find((k) => k.type === t && typeof k.url === 'string' && k.url.startsWith('https://'))?.url;
      if (u) return u;
    }
    return undefined;
  };
  const art: Game['art'] = {};
  const cover = first(COVER_TYPES), wide = first(WIDE_TYPES), logo = first(LOGO_TYPES);
  if (cover) art.cover = cover;
  if (wide) { art.hero = wide; art.header = wide; }
  if (logo) art.logo = logo;
  return art;
}

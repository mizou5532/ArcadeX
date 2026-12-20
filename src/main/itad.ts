import { readFile, rm } from 'node:fs/promises';
import type { HistoricalLow } from '@shared/types';
import { fetchJson, RateLimiter } from './http';
import { writeFileAtomic } from './storage';
import {
  CHEAPSHARK_API,
  CHEAPSHARK_OFFICIAL_STORE_IDS,
  PUBLIC_USER_AGENT,
  convertUsdCents,
  type RawCheapSharkDeal,
  type RawCheapSharkGameEntry,
} from './store-public';

/**
 * N° 86 : badge « Plus bas prix historique » via IsThereAnyDeal (si clé configurée) ou CheapShark
 * sans clé (taux Banque du Canada USD → CAD estimé).
 * Contrainte boutique : requêtes groupées uniquement, cache disque `cache/itad-lows.json` (TTL 12 h),
 * repli silencieux si indisponible.
 */

const LOOKUP_URL = 'https://api.isthereanydeal.com/lookup/id/shop/61/v1';
const OVERVIEW_URL = 'https://api.isthereanydeal.com/games/overview/v2';
const CACHE_TTL_MS = 12 * 60 * 60_000;
const MAX_CACHE_ENTRIES = 1000;

interface CachedLowEntry {
  at: string;
  low: HistoricalLow | null;
}

export interface ItadDeps {
  cacheFile: string;
  apiKey?: () => string | undefined | Promise<string | undefined>;
  post?: <T>(url: string, body: unknown, headers?: Record<string, string>) => Promise<T>;
  /** Requête GET pour le mode sans clé (CheapShark). */
  get?: <T>(url: string, headers?: Record<string, string>) => Promise<T>;
  /** Taux USD → CAD (Banque du Canada) pour convertir les plus bas CheapShark. */
  usdToCad?: () => Promise<number | null>;
  now?: () => Date;
}

/** Vrai si le prix actuel (centimes) égale le plus bas historique (tolérance 2 % + 5 cts). */
export function isCurrentAtHistoricalLow(currentAmountInt: number, lowestAmountInt: number): boolean {
  if (currentAmountInt <= 0 || lowestAmountInt <= 0) return false;
  return currentAmountInt <= Math.round(lowestAmountInt * 1.02) + 5;
}

interface RawOverviewPrice {
  id?: string;
  current?: { price?: { amountInt?: number; currency?: string }; cut?: number };
  lowest?: { price?: { amountInt?: number; currency?: string }; cut?: number; timestamp?: string };
}

export function parseItadOverview(
  idToAppId: Map<string, string>,
  raw: { prices?: RawOverviewPrice[] },
): Record<string, HistoricalLow> {
  const out: Record<string, HistoricalLow> = {};
  for (const p of raw?.prices ?? []) {
    if (!p.id) continue;
    const appId = idToAppId.get(p.id);
    if (!appId) continue;
    const lowAmt = p.lowest?.price?.amountInt;
    const lowCur = p.lowest?.price?.currency;
    if (typeof lowAmt !== 'number' || lowAmt <= 0 || typeof lowCur !== 'string') continue;
    const curAmt = p.current?.price?.amountInt;
    const isCurrentLow = typeof curAmt === 'number' && isCurrentAtHistoricalLow(curAmt, lowAmt);
    const entry: HistoricalLow = {
      amount: lowAmt,
      currency: lowCur,
      cut: typeof p.lowest?.cut === 'number' ? p.lowest.cut : 0,
      isCurrentLow,
    };
    if (typeof p.lowest?.timestamp === 'string') entry.at = p.lowest.timestamp;
    out[appId] = entry;
  }
  return out;
}

function parseUsdPriceCents(raw: string | undefined): number | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!/^\d+(?:\.\d{1,4})?$/.test(trimmed)) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null;
}

async function defaultPost<T>(url: string, body: unknown, headers?: Record<string, string>): Promise<T> {
  return fetchJson<T>(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

async function defaultGet<T>(url: string, headers?: Record<string, string>): Promise<T> {
  return fetchJson<T>(url, { headers });
}

export class ItadLowService {
  private cache: Record<string, CachedLowEntry> | null = null;
  private readonly postFn: <T>(url: string, body: unknown, headers?: Record<string, string>) => Promise<T>;
  private readonly getFn: <T>(url: string, headers?: Record<string, string>) => Promise<T>;
  private readonly now: () => Date;
  private readonly csLimiter: RateLimiter;

  constructor(private readonly deps: ItadDeps) {
    this.postFn = deps.post ?? defaultPost;
    this.getFn = deps.get ?? defaultGet;
    this.now = deps.now ?? (() => new Date());
    this.csLimiter = new RateLimiter(deps.get ? 0 : 150);
  }

  private async loadCache(): Promise<Record<string, CachedLowEntry>> {
    if (this.cache) return this.cache;
    try {
      const raw = JSON.parse(await readFile(this.deps.cacheFile, 'utf8')) as unknown;
      this.cache = typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? (raw as Record<string, CachedLowEntry>) : {};
    } catch {
      this.cache = {};
    }
    return this.cache;
  }

  private async saveCache(): Promise<void> {
    if (!this.cache) return;
    const nowMs = this.now().getTime();
    const entries = Object.entries(this.cache).filter(([, v]) => nowMs - Date.parse(v.at) < CACHE_TTL_MS);
    if (entries.length > MAX_CACHE_ENTRIES) {
      entries.sort((a, b) => Date.parse(b[1].at) - Date.parse(a[1].at));
      entries.length = MAX_CACHE_ENTRIES;
    }
    const pruned = Object.fromEntries(entries);
    for (const k of Object.keys(this.cache)) if (!(k in pruned)) delete this.cache[k];
    await writeFileAtomic(this.deps.cacheFile, JSON.stringify(this.cache));
  }

  /** Vide le cache mémoire et disque (appelé quand la clé IsThereAnyDeal change ou que l'utilisateur vide le cache). */
  async clearCache(): Promise<void> {
    this.cache = {};
    await rm(this.deps.cacheFile, { force: true }).catch(() => undefined);
  }

  /** Mode sans clé : plus bas historique CheapShark par lots (Steam AppID → gameID → cheapestPriceEver). */
  private async fetchCheapSharkLows(appIds: readonly string[]): Promise<Record<string, HistoricalLow>> {
    const headers = { 'User-Agent': PUBLIC_USER_AGENT };
    const appToGame = new Map<string, string>();
    const currentUsdByApp = new Map<string, number>();

    // storeID=1 renvoie au plus 1 ligne par jeu Steam → 25 jeux tiennent sans troncature dans pageSize=60.
    for (let i = 0; i < appIds.length; i += 25) {
      const chunk = appIds.slice(i, i + 25);
      const raw = await this.csLimiter.schedule(() =>
        this.getFn<RawCheapSharkDeal[]>(
          `${CHEAPSHARK_API}/deals?storeID=1&steamAppID=${chunk.join(',')}&pageSize=60`,
          headers,
        ),
      );
      if (!Array.isArray(raw)) continue;
      for (const d of raw) {
        const appId = typeof d?.steamAppID === 'string' && /^\d+$/.test(d.steamAppID) ? d.steamAppID : null;
        const gameId = typeof d?.gameID === 'string' && /^\d+$/.test(d.gameID) ? d.gameID : null;
        if (!appId || !gameId) continue;
        if (!appToGame.has(appId)) appToGame.set(appId, gameId);
        const saleUsd = parseUsdPriceCents(d.salePrice);
        if (saleUsd != null) {
          const prev = currentUsdByApp.get(appId);
          if (prev == null || saleUsd < prev) currentUsdByApp.set(appId, saleUsd);
        }
      }
    }

    const uniqueGameIds = [...new Set(appToGame.values())];
    if (uniqueGameIds.length === 0) return {};

    const fxRate = (await this.deps.usdToCad?.().catch(() => null)) ?? null;
    const byGame = new Map<string, RawCheapSharkGameEntry>();
    for (let i = 0; i < uniqueGameIds.length; i += 25) {
      const chunk = uniqueGameIds.slice(i, i + 25);
      const raw = await this.csLimiter.schedule(() =>
        this.getFn<Record<string, RawCheapSharkGameEntry>>(
          `${CHEAPSHARK_API}/games?ids=${chunk.join(',')}`,
          headers,
        ),
      );
      if (raw && typeof raw === 'object') {
        for (const [gid, entry] of Object.entries(raw)) byGame.set(gid, entry);
      }
    }

    const out: Record<string, HistoricalLow> = {};
    for (const [appId, gameId] of appToGame) {
      const entry = byGame.get(gameId);
      const lowUsd = parseUsdPriceCents(entry?.cheapestPriceEver?.price);
      if (lowUsd == null) continue;
      let minDealUsd = currentUsdByApp.get(appId) ?? null;
      let maxRetailUsd = 0;
      for (const d of entry?.deals ?? []) {
        const sid = Number(d.storeID);
        if (!Number.isInteger(sid) || !CHEAPSHARK_OFFICIAL_STORE_IDS.has(sid)) continue;
        const p = parseUsdPriceCents(d.price);
        if (p != null && (minDealUsd == null || p < minDealUsd)) minDealUsd = p;
        const r = parseUsdPriceCents(d.retailPrice);
        if (r != null && r > maxRetailUsd) maxRetailUsd = r;
      }
      const isCurrentLow = minDealUsd != null && isCurrentAtHistoricalLow(minDealUsd, lowUsd);
      const cut = maxRetailUsd > 0 ? Math.max(0, Math.min(100, Math.round((1 - lowUsd / maxRetailUsd) * 100))) : 0;
      const conv = convertUsdCents(lowUsd, fxRate);
      const ts = entry?.cheapestPriceEver?.date;
      const low: HistoricalLow = {
        amount: conv.amount,
        currency: conv.currency,
        cut,
        isCurrentLow,
        ...(conv.estimated ? { estimated: true } : {}),
        ...(typeof ts === 'number' && ts > 0 ? { at: new Date(ts * 1000).toISOString() } : {}),
      };
      out[appId] = low;
    }
    return out;
  }

  async getLows(steamAppIds: readonly string[]): Promise<Record<string, HistoricalLow>> {
    const clean = [...new Set(steamAppIds.filter((id) => /^\d+$/.test(id)))].slice(0, 60);
    if (clean.length === 0) return {};

    const cache = await this.loadCache();
    const nowMs = this.now().getTime();
    const result: Record<string, HistoricalLow> = {};
    const missing: string[] = [];

    for (const id of clean) {
      const entry = cache[id];
      if (entry && nowMs - Date.parse(entry.at) < CACHE_TTL_MS) {
        if (entry.low) result[id] = entry.low;
      } else {
        missing.push(id);
      }
    }

    if (missing.length === 0) return result;

    try {
      const rawKey = (await this.deps.apiKey?.()) ?? process.env.ARCADEX_ITAD_KEY;
      const key = rawKey?.trim() || undefined;
      let fetched: Record<string, HistoricalLow>;

      if (key || (this.deps.post && !this.deps.get)) {
        // Clé envoyée uniquement par en-tête HTTP (jamais dans l'URL) pour ne jamais fuiter dans un journal.
        const headers = key ? { 'ITAD-API-Key': key } : undefined;
        const lookupBody = missing.map((id) => `app/${id}`);
        const lookup = headers
          ? await this.postFn<Record<string, string | null>>(LOOKUP_URL, lookupBody, headers)
          : await this.postFn<Record<string, string | null>>(LOOKUP_URL, lookupBody);

        const idToAppId = new Map<string, string>();
        const uuids: string[] = [];
        for (const appId of missing) {
          const uuid = lookup?.[`app/${appId}`];
          if (typeof uuid === 'string' && uuid) {
            idToAppId.set(uuid, appId);
            uuids.push(uuid);
          }
        }

        fetched =
          uuids.length > 0
            ? parseItadOverview(
                idToAppId,
                headers
                  ? await this.postFn<{ prices?: RawOverviewPrice[] }>(`${OVERVIEW_URL}?country=CA`, uuids, headers)
                  : await this.postFn<{ prices?: RawOverviewPrice[] }>(`${OVERVIEW_URL}?country=CA`, uuids),
              )
            : {};
      } else {
        fetched = await this.fetchCheapSharkLows(missing);
      }

      const nowIso = this.now().toISOString();
      for (const appId of missing) {
        const low = fetched[appId] ?? null;
        cache[appId] = { at: nowIso, low };
        if (low) result[appId] = low;
      }
      await this.saveCache().catch(() => undefined);
    } catch {
      // Repli silencieux : ne ralentit jamais ni ne bloque l'affichage
    }

    return result;
  }
}

import { steamLanguage } from './content-language';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { demoWishlistSnapshot } from '@shared/demo-wishlist';
import type { Price, WishlistAddInput, WishlistItem, WishlistSettings, WishlistSnapshot } from '@shared/types';
import { DEFAULT_WISHLIST_SETTINGS, countWishlistAlerts } from '@shared/wishlist';
import { fetchJson } from './http';
import { getPrices, getStoreAssets, steamArt, STORE_COUNTRY, STORE_CURRENCY } from './steam/api';
import { t } from '@shared/i18n';

/**
 * N° 72 : service de wishlist unifiée Steam + Epic.
 * Contrainte boutique : cache disque (`cache/wishlist.json`), rafraîchissement au lancement
 * seulement (TTL 6 h), requêtes groupées (`IWishlistService/GetWishlist/v1`,
 * `IStoreBrowseService/GetItems/v1`, et `getPrices` par lots de 100). Aucun appel par jeu affiché.
 */

interface PersistedUserWishlist {
  manualItems: WishlistItem[];
  targets: Record<string, { targetPrice?: number; targetDiscount?: number }>;
  hiddenIds: string[];
  settings: WishlistSettings;
}

interface PersistedWishlistCache {
  updatedAt: string;
  steamItems: WishlistItem[];
}

export interface WishlistServiceDeps {
  dir: string;
  getSteamId: () => Promise<string | null>;
  isDemo: () => Promise<boolean>;
  fetch?: <T>(url: string) => Promise<T>;
  steamPrices?: (appIds: string[]) => Promise<Map<string, Price | null>>;
  /** Vraies adresses des images de la boutique (remplaçable dans les tests). */
  storeAssets?: (appIds: readonly string[]) => Promise<Map<string, { header?: string; cover?: string }>>;
  now?: () => Date;
}

const CACHE_TTL_MS = 6 * 60 * 60_000;
const STORE_ITEMS_URL = 'https://api.steampowered.com/IStoreBrowseService/GetItems/v1/';
const STEAM_WISHLIST_URL = 'https://api.steampowered.com/IWishlistService/GetWishlist/v1/';

/**
 * Les jeux récents rangent leurs images sous une adresse « hachée »
 * (`store_item_assets/steam/apps/<id>/<hash>/header.jpg`) : l'adresse fixe de `steamArt` renvoie 404.
 * Une image venue de la boutique contient toujours `/store_item_assets/` : elle est déjà résolue.
 */
const isResolvedImage = (url: string | undefined): boolean => !!url && url.includes('/store_item_assets/');

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

let tmpCounter = 0;
/** Écritures sérialisées par fichier : deux sauvegardes concurrentes du même fichier ne partagent
 *  jamais le même temporaire et ne se renomment jamais l'une par-dessus l'autre dans le désordre. */
const writeChains = new Map<string, Promise<void>>();

async function writeAtomic(file: string, data: string): Promise<void> {
  const prev = writeChains.get(file) ?? Promise.resolve();
  const run = prev.then(async () => {
    await mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.${++tmpCounter}.tmp`;
    await writeFile(tmp, data, 'utf8');
    await rename(tmp, file);
  });
  writeChains.set(file, run.catch(() => undefined));
  return run;
}

/** Parse la réponse de `IWishlistService/GetWishlist/v1/` (liste d'AppIDs + date d'ajout). */
export function parseSteamWishlistIds(raw: unknown): { appId: string; addedAt?: string }[] {
  const items = (raw as { response?: { items?: { appid?: number; date_added?: number }[] } })?.response?.items;
  if (!Array.isArray(items)) return [];
  const out: { appId: string; addedAt?: string }[] = [];
  for (const it of items) {
    if (typeof it.appid !== 'number' || it.appid <= 0) continue;
    const entry: { appId: string; addedAt?: string } = { appId: String(it.appid) };
    if (typeof it.date_added === 'number' && it.date_added > 0) {
      entry.addedAt = new Date(it.date_added * 1000).toISOString();
    }
    out.push(entry);
  }
  return out;
}

export class WishlistService {
  private readonly userFile: string;
  private readonly cacheFile: string;
  private readonly fetchFn: <T>(url: string) => Promise<T>;
  private readonly pricesFn: (appIds: string[]) => Promise<Map<string, Price | null>>;
  private readonly assetsFn: (appIds: readonly string[]) => Promise<Map<string, { header?: string; cover?: string }>>;
  private readonly now: () => Date;
  /** Jeux dont l'image a déjà été demandée à la boutique pendant cette session (une seule fois). */
  private readonly imageTried = new Set<string>();

  private user: PersistedUserWishlist | null = null;
  private cache: PersistedWishlistCache | null = null;
  private loaded = false;
  /** Promesse de chargement partagée : tous les appelants concurrents attendent la même lecture. */
  private loadPromise: Promise<void> | null = null;
  private inflight: Promise<WishlistSnapshot> | null = null;

  constructor(private readonly deps: WishlistServiceDeps) {
    this.userFile = path.join(deps.dir, 'wishlist-user.json');
    this.cacheFile = path.join(deps.dir, 'cache', 'wishlist.json');
    this.fetchFn = deps.fetch ?? ((url) => fetchJson(url));
    this.pricesFn = deps.steamPrices ?? getPrices;
    this.assetsFn = deps.storeAssets ?? ((ids) => getStoreAssets(ids, this.fetchFn));
    this.now = deps.now ?? (() => new Date());
  }

  private async ensureLoaded(): Promise<void> {
    if (this.loaded) return;
    if (!this.loadPromise) this.loadPromise = this.doLoad();
    await this.loadPromise;
  }

  private async doLoad(): Promise<void> {
    try {
      const raw = JSON.parse(await readFile(this.userFile, 'utf8')) as unknown;
      const o = isObject(raw) ? raw : {};
      const threshold =
        isObject(o.settings) && typeof o.settings.defaultDiscountThreshold === 'number'
          ? Math.max(0, Math.min(99, Math.round(o.settings.defaultDiscountThreshold)))
          : DEFAULT_WISHLIST_SETTINGS.defaultDiscountThreshold;
      this.user = {
        manualItems: Array.isArray(o.manualItems) ? (o.manualItems as WishlistItem[]) : [],
        targets: isObject(o.targets) ? (o.targets as PersistedUserWishlist['targets']) : {},
        hiddenIds: Array.isArray(o.hiddenIds) ? o.hiddenIds.filter((x): x is string => typeof x === 'string') : [],
        settings: { defaultDiscountThreshold: threshold },
      };
    } catch {
      this.user = {
        manualItems: [],
        targets: {},
        hiddenIds: [],
        settings: { ...DEFAULT_WISHLIST_SETTINGS },
      };
    }

    try {
      const raw = JSON.parse(await readFile(this.cacheFile, 'utf8')) as unknown;
      if (isObject(raw) && typeof raw.updatedAt === 'string' && Array.isArray(raw.steamItems)) {
        const items = raw.steamItems as WishlistItem[];
        const hasWrongCurrency = items.some((it) => it.steamPrice && !it.steamPrice.free && it.steamPrice.currency !== STORE_CURRENCY);
        this.cache = hasWrongCurrency ? null : { updatedAt: raw.updatedAt, steamItems: items };
      }
    } catch {
      this.cache = null;
    }
    this.loaded = true;
  }

  private async saveUser(): Promise<void> {
    if (!this.user) return;
    await writeAtomic(this.userFile, JSON.stringify(this.user));
  }

  private async saveCache(): Promise<void> {
    if (!this.cache) return;
    await writeAtomic(this.cacheFile, JSON.stringify(this.cache));
  }

  private buildSnapshot(): WishlistSnapshot {
    const user = this.user!;
    const hidden = new Set(user.hiddenIds);
    const merged = new Map<string, WishlistItem>();

    for (const item of this.cache?.steamItems ?? []) {
      if (hidden.has(item.id)) continue;
      merged.set(item.id, { ...item });
    }
    for (const item of user.manualItems) {
      if (hidden.has(item.id)) continue;
      const existing = merged.get(item.id);
      merged.set(item.id, existing ? { ...existing, ...item, steamPrice: item.steamPrice ?? existing.steamPrice } : { ...item });
    }

    const items = [...merged.values()].map((item) => {
      const target = user.targets[item.id];
      if (!target) return item;
      return {
        ...item,
        ...(target.targetPrice != null ? { targetPrice: target.targetPrice } : {}),
        ...(target.targetDiscount != null ? { targetDiscount: target.targetDiscount } : {}),
      };
    });

    items.sort((a, b) => a.title.localeCompare(b.title, 'fr'));
    return {
      items,
      settings: { ...user.settings },
      updatedAt: this.cache?.updatedAt ?? null,
      alertCount: countWishlistAlerts(items, user.settings),
    };
  }

  async get(): Promise<WishlistSnapshot> {
    if (await this.deps.isDemo()) return demoWishlistSnapshot();
    await this.ensureLoaded();
    const nowMs = this.now().getTime();
    const fresh = this.cache && nowMs - Date.parse(this.cache.updatedAt) < CACHE_TTL_MS;
    if (!fresh) return this.refresh();
    if (await this.resolveImages()) {
      await this.saveCache().catch(() => undefined);
      await this.saveUser().catch(() => undefined);
    }
    return this.buildSnapshot();
  }

  async refresh(): Promise<WishlistSnapshot> {
    if (await this.deps.isDemo()) return demoWishlistSnapshot();
    await this.ensureLoaded();
    if (this.inflight) return this.inflight;
    this.inflight = this.doRefresh().finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }

  private async doRefresh(): Promise<WishlistSnapshot> {
    const steamId = await this.deps.getSteamId().catch(() => null);
    let steamEntries: { appId: string; addedAt?: string }[] = [];

    if (steamId) {
      try {
        const raw = await this.fetchFn<unknown>(`${STEAM_WISHLIST_URL}?steamid=${encodeURIComponent(steamId)}`);
        steamEntries = parseSteamWishlistIds(raw).slice(0, 150);
      } catch {
        // Wishlist privée ou erreur réseau : on garde le cache existant si présent
      }
    }

    // Inclut aussi les jeux Steam ajoutés manuellement pour rafraîchir leurs prix en un seul lot.
    const manualSteamIds = (this.user?.manualItems ?? [])
      .filter((i) => i.platform === 'steam' && /^\d+$/.test(i.platformId))
      .map((i) => i.platformId);
    const allSteamIds = [...new Set([...steamEntries.map((e) => e.appId), ...manualSteamIds])];

    const prices = allSteamIds.length > 0
      ? await this.pricesFn(allSteamIds).catch(() => new Map<string, Price | null>())
      : new Map<string, Price | null>();

    // Noms des jeux Steam importés en une requête groupée (IStoreBrowseService/GetItems/v1).
    const titles = new Map<string, string>();
    const existingById = new Map((this.cache?.steamItems ?? []).map((i) => [i.platformId, i]));
    const missingTitleIds = steamEntries.map((e) => e.appId).filter((id) => !existingById.has(id));
    if (missingTitleIds.length > 0) {
      for (let i = 0; i < missingTitleIds.length; i += 100) {
        const batch = missingTitleIds.slice(i, i + 100);
        try {
          const input = JSON.stringify({
            ids: batch.map((id) => ({ appid: Number(id) })),
            context: { language: steamLanguage(), country_code: STORE_COUNTRY },
            data_request: { include_basic_info: true },
          });
          type StoreRes = { response?: { store_items?: { appid?: number; name?: string }[] } };
          const res = await this.fetchFn<StoreRes>(`${STORE_ITEMS_URL}?input_json=${encodeURIComponent(input)}`);
          for (const item of res?.response?.store_items ?? []) {
            if (item.appid && item.name) titles.set(String(item.appid), item.name);
          }
        } catch {
          // Repli silencieux : titre par défaut
        }
      }
    }

    const nowIso = this.now().toISOString();
    if (steamEntries.length > 0) {
      const steamItems: WishlistItem[] = steamEntries.map((e) => {
        const prev = existingById.get(e.appId);
        const title = titles.get(e.appId) ?? prev?.title ?? t('Jeu Steam #{appId}', { appId: e.appId });
        const item: WishlistItem = {
          id: `steam:${e.appId}`,
          title,
          platform: 'steam',
          platformId: e.appId,
          image: prev?.image ?? steamArt(e.appId).header,
          steamPrice: prices.has(e.appId) ? prices.get(e.appId) : (prev?.steamPrice ?? null),
          epicPrice: prev?.epicPrice ?? null,
          steamUrl: `https://store.steampowered.com/app/${e.appId}`,
          ...(e.addedAt ? { addedAt: e.addedAt } : {}),
        };
        return item;
      });
      this.cache = { updatedAt: nowIso, steamItems };
    } else if (this.cache) {
      // Actualise au moins les prix du cache Steam existant
      this.cache = {
        updatedAt: nowIso,
        steamItems: this.cache.steamItems.map((it) =>
          prices.has(it.platformId) ? { ...it, steamPrice: prices.get(it.platformId) } : it,
        ),
      };
    } else {
      this.cache = { updatedAt: nowIso, steamItems: [] };
    }

    // Actualise aussi les prix des jeux Steam ajoutés manuellement.
    if (this.user && manualSteamIds.length > 0 && prices.size > 0) {
      let changed = false;
      this.user.manualItems = this.user.manualItems.map((it) => {
        if (it.platform === 'steam' && prices.has(it.platformId)) {
          changed = true;
          return { ...it, steamPrice: prices.get(it.platformId) };
        }
        return it;
      });
      if (changed) await this.saveUser().catch(() => undefined);
    }

    if ((await this.resolveImages()) && this.user) await this.saveUser().catch(() => undefined);
    await this.saveCache().catch(() => undefined);
    return this.buildSnapshot();
  }

  /**
   * Remplace les images Steam encore à l'adresse fixe par la vraie adresse donnée par la boutique
   * (une requête groupée pour tous les jeux concernés). Rend true si une image a changé.
   */
  private async resolveImages(): Promise<boolean> {
    const lists = [this.cache?.steamItems ?? [], this.user?.manualItems ?? []];
    const ids = new Set<string>();
    for (const list of lists) {
      for (const it of list) {
        if (it.platform !== 'steam' || !/^\d+$/.test(it.platformId)) continue;
        if (isResolvedImage(it.image) || this.imageTried.has(it.platformId)) continue;
        ids.add(it.platformId);
      }
    }
    if (ids.size === 0) return false;
    for (const id of ids) this.imageTried.add(id);
    const assets = await this.assetsFn([...ids]).catch(() => new Map<string, { header?: string; cover?: string }>());
    let changed = false;
    const fix = (it: WishlistItem): WishlistItem => {
      if (it.platform !== 'steam' || isResolvedImage(it.image)) return it;
      const a = assets.get(it.platformId);
      const image = a?.header ?? a?.cover;
      if (!image || image === it.image) return it;
      changed = true;
      return { ...it, image };
    };
    if (this.cache) this.cache = { ...this.cache, steamItems: this.cache.steamItems.map(fix) };
    if (this.user) this.user.manualItems = this.user.manualItems.map(fix);
    return changed;
  }

  async addItem(input: WishlistAddInput): Promise<WishlistSnapshot> {
    if (await this.deps.isDemo()) return demoWishlistSnapshot();
    await this.ensureLoaded();
    const title = input.title.trim();
    if (!title) return this.buildSnapshot();

    const cleanPlatformId = (input.platformId ?? '').trim() || title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60);
    const id = `${input.platform}:${cleanPlatformId}`;
    const item: WishlistItem = {
      id,
      title,
      platform: input.platform,
      platformId: cleanPlatformId,
      manual: true,
      addedAt: this.now().toISOString(),
    };
    if (input.platform === 'steam' && /^\d+$/.test(cleanPlatformId)) {
      item.steamUrl = `https://store.steampowered.com/app/${cleanPlatformId}`;
      item.image = steamArt(cleanPlatformId).header;
      const prices = await this.pricesFn([cleanPlatformId]).catch(() => new Map<string, Price | null>());
      if (prices.has(cleanPlatformId)) item.steamPrice = prices.get(cleanPlatformId);
    }
    if (input.steamUrl?.startsWith('https://store.steampowered.com/')) item.steamUrl = input.steamUrl;
    if (input.epicUrl?.startsWith('https://store.epicgames.com/')) item.epicUrl = input.epicUrl;
    if (typeof input.targetPrice === 'number' && input.targetPrice > 0) {
      this.user!.targets[id] = { ...this.user!.targets[id], targetPrice: Math.round(input.targetPrice) };
    }

    this.user!.hiddenIds = this.user!.hiddenIds.filter((x) => x !== id);
    this.user!.manualItems = [...this.user!.manualItems.filter((x) => x.id !== id), item];
    this.imageTried.delete(cleanPlatformId);
    if (await this.resolveImages()) await this.saveCache().catch(() => undefined);
    await this.saveUser();
    return this.buildSnapshot();
  }

  async removeItem(id: string): Promise<WishlistSnapshot> {
    if (await this.deps.isDemo()) return demoWishlistSnapshot();
    await this.ensureLoaded();
    const wasManual = this.user!.manualItems.some((x) => x.id === id);
    this.user!.manualItems = this.user!.manualItems.filter((x) => x.id !== id);
    delete this.user!.targets[id];
    if (!wasManual && !this.user!.hiddenIds.includes(id)) {
      this.user!.hiddenIds.push(id);
    }
    await this.saveUser();
    return this.buildSnapshot();
  }

  async updateTarget(id: string, targetPrice: number | null, targetDiscount?: number | null): Promise<WishlistSnapshot> {
    if (await this.deps.isDemo()) return demoWishlistSnapshot();
    await this.ensureLoaded();
    const cur = { ...(this.user!.targets[id] ?? {}) };
    if (targetPrice === null) delete cur.targetPrice;
    else if (typeof targetPrice === 'number' && targetPrice > 0) cur.targetPrice = Math.round(targetPrice);
    if (targetDiscount === null) delete cur.targetDiscount;
    else if (typeof targetDiscount === 'number' && targetDiscount > 0) cur.targetDiscount = Math.min(99, Math.round(targetDiscount));
    if (cur.targetPrice == null && cur.targetDiscount == null) delete this.user!.targets[id];
    else this.user!.targets[id] = cur;
    await this.saveUser();
    return this.buildSnapshot();
  }

  async setSettings(patch: Partial<WishlistSettings>): Promise<WishlistSnapshot> {
    if (await this.deps.isDemo()) return demoWishlistSnapshot();
    await this.ensureLoaded();
    if (typeof patch.defaultDiscountThreshold === 'number' && Number.isFinite(patch.defaultDiscountThreshold)) {
      this.user!.settings.defaultDiscountThreshold = Math.max(0, Math.min(99, Math.round(patch.defaultDiscountThreshold)));
    }
    await this.saveUser();
    return this.buildSnapshot();
  }
}

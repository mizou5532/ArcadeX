import { steamLanguage } from './content-language';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { demoWishlistSnapshot } from '@shared/demo-wishlist';
import { bundleGames, compareOffers, isOfficialShop, normalizeStoreTitle, type StoreBundles, type StoreOffer } from '@shared/store';
import type { Platform, Price, WishlistAddInput, WishlistItem, WishlistSettings, WishlistSnapshot } from '@shared/types';
import { DEFAULT_WISHLIST_SETTINGS, countWishlistAlerts } from '@shared/wishlist';
import { fetchJson } from './http';
import { isAllowedImageUrl } from './image-cache';
import { storeArtScore, upgradeStoreImage } from './store-art';
import { isAllowedExternalLink } from './navigation';
import { getPrices, getStoreAssets, steamArt, STORE_COUNTRY, STORE_CURRENCY } from './steam/api';
import { t } from '@shared/i18n';

/**
 * N° 72 : service de wishlist multi-boutiques (Steam, Epic et toutes les boutiques officielles via IsThereAnyDeal).
 * Contrainte boutique : cache disque (`cache/wishlist.json`), rafraîchissement au lancement
 * seulement (TTL 6 h), requêtes groupées (`IWishlistService/GetWishlist/v1`,
 * `IStoreBrowseService/GetItems/v1`, `getPrices` par lots de 100 et `priceDetailsForIds` en un lot). Aucun appel par jeu affiché.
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

export interface WishlistStoreBridge {
  idsForSteamApps(appIds: string[]): Promise<Map<string, string>>;
  priceDetailsForIds(
    ids: string[],
  ): Promise<Map<string, { offers: StoreOffer[]; historyLow: number | null; historyLowEstimated?: boolean; currency: string }>>;
  bundles(): Promise<StoreBundles>;
  /** Images nettes par titre pour les jeux hors Steam (ou sans image), quand la Boutique en trouve. */
  artFor?(items: { title: string; appId?: string; image?: string }[]): Promise<Map<string, string>>;
}

export interface WishlistServiceDeps {
  dir: string;
  getSteamId: () => Promise<string | null>;
  isDemo: () => Promise<boolean>;
  fetch?: <T>(url: string) => Promise<T>;
  steamPrices?: (appIds: string[]) => Promise<Map<string, Price | null>>;
  /** Vraies adresses des images de la boutique (remplaçable dans les tests). */
  storeAssets?: (appIds: readonly string[]) => Promise<Map<string, { header?: string; cover?: string }>>;
  /** Service boutique (CheapShark sans clé / IsThereAnyDeal avec clé) : offres toutes boutiques et bundles en cours. */
  store?: WishlistStoreBridge;
  /** Vrai si la Boutique est activée (false → aucun appel boutique). */
  isStoreEnabled?: () => boolean;
  /** Vrai si `get()` automatique peut enrichir via la Boutique (évite les appels dès le démarrage). */
  shouldEnrichStoreOnGet?: () => boolean;
  now?: () => Date;
}

const CACHE_TTL_MS = 6 * 60 * 60_000;
const STORE_ITEMS_URL = 'https://api.steampowered.com/IStoreBrowseService/GetItems/v1/';
const STEAM_WISHLIST_URL = 'https://api.steampowered.com/IWishlistService/GetWishlist/v1/';
const VALID_PLATFORMS = new Set<Platform>(['steam', 'epic', 'xbox', 'riot', 'battlenet', 'ubisoft', 'ea', 'gog', 'amazon', 'rockstar', 'manual']);

/**
 * Les jeux récents rangent leurs images sous une adresse « hachée »
 * (`store_item_assets/steam/apps/<id>/<hash>/header.jpg`) : l'adresse fixe de `steamArt` renvoie 404.
 * Une image venue de la boutique contient toujours `/store_item_assets/` : elle est déjà résolue.
 */
const isResolvedImage = (url: string | undefined): boolean => !!url && url.includes('/store_item_assets/');

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Nettoie la meilleure offre et les autres. Si la meilleure est refusée (ex. ancienne offre d’un revendeur,
 * retirée depuis le choix « boutiques des lanceurs seulement »), la moins chère des offres restantes la remplace.
 */
function sanitizeOfferSet(rawBest: unknown, rawOthers: unknown): { best: StoreOffer | null; others: StoreOffer[] } {
  const best = sanitizeStoreOffer(rawBest);
  const others = (Array.isArray(rawOthers) ? rawOthers : []).map(sanitizeStoreOffer).filter((o): o is StoreOffer => o !== null);
  if (best) return { best, others: others.slice(0, 4) };
  const sorted = [...others].sort(compareOffers);
  return { best: sorted[0] ?? null, others: sorted.slice(1, 5) };
}

function sanitizeStoreOffer(raw: unknown): StoreOffer | null {
  if (!isObject(raw)) return null;
  if (typeof raw.shopId !== 'number' || !Number.isInteger(raw.shopId) || raw.shopId <= 0) return null;
  if (typeof raw.shop !== 'string' || !raw.shop.trim() || raw.shop.length > 80) return null;
  // Boutiques des lanceurs seulement (même règle que la Boutique) : retire aussi les vieilles offres enregistrées.
  if (!isOfficialShop(raw.shop)) return null;
  if (typeof raw.price !== 'number' || !Number.isFinite(raw.price) || raw.price < 0) return null;
  if (typeof raw.regular !== 'number' || !Number.isFinite(raw.regular) || raw.regular < 0) return null;
  if (typeof raw.cut !== 'number' || !Number.isFinite(raw.cut)) return null;
  if (typeof raw.url !== 'string' || raw.url.length > 2048 || !isAllowedExternalLink(raw.url)) return null;
  const offer: StoreOffer = {
    shopId: raw.shopId,
    shop: raw.shop.trim(),
    price: Math.round(raw.price),
    regular: Math.max(Math.round(raw.regular), Math.round(raw.price)),
    cut: Math.max(0, Math.min(100, Math.round(raw.cut))),
    currency: typeof raw.currency === 'string' && raw.currency.length <= 8 ? raw.currency : 'CAD',
    url: raw.url,
  };
  if (typeof raw.expiry === 'string' && !Number.isNaN(Date.parse(raw.expiry))) offer.expiry = raw.expiry;
  if (typeof raw.storeLow === 'number' && Number.isFinite(raw.storeLow) && raw.storeLow >= 0) offer.storeLow = Math.round(raw.storeLow);
  if (raw.estimated === true) offer.estimated = true;
  return offer;
}

function sanitizeHistoryLow(raw: unknown): { price: number; currency: string; estimated?: boolean } | null {
  if (!isObject(raw)) return null;
  if (typeof raw.price !== 'number' || !Number.isFinite(raw.price) || raw.price < 0) return null;
  return {
    price: Math.round(raw.price),
    currency: typeof raw.currency === 'string' && raw.currency.length <= 8 ? raw.currency : 'CAD',
    ...(raw.estimated === true ? { estimated: true } : {}),
  };
}

function sanitizeWishlistItem(raw: unknown): WishlistItem | null {
  if (!isObject(raw)) return null;
  if (typeof raw.id !== 'string' || !raw.id || typeof raw.title !== 'string' || !raw.title.trim()) return null;
  if (typeof raw.platform !== 'string' || !VALID_PLATFORMS.has(raw.platform as Platform)) return null;
  if (typeof raw.platformId !== 'string' || !raw.platformId) return null;
  const item: WishlistItem = {
    id: raw.id.slice(0, 140),
    title: raw.title.trim().slice(0, 200),
    platform: raw.platform as Platform,
    platformId: raw.platformId.slice(0, 120),
    manual: raw.manual === true,
  };
  if (typeof raw.addedAt === 'string' && !Number.isNaN(Date.parse(raw.addedAt))) item.addedAt = raw.addedAt;
  if (typeof raw.itadId === 'string' && raw.itadId.trim() && raw.itadId.length <= 120) item.itadId = raw.itadId.trim();
  if (typeof raw.image === 'string' && raw.image.length <= 2048 && isAllowedImageUrl(raw.image)) item.image = raw.image;
  if (isObject(raw.steamPrice)) item.steamPrice = raw.steamPrice as unknown as Price;
  if (isObject(raw.epicPrice)) item.epicPrice = raw.epicPrice as unknown as Price;
  if (typeof raw.steamUrl === 'string' && isAllowedExternalLink(raw.steamUrl)) item.steamUrl = raw.steamUrl;
  if (typeof raw.epicUrl === 'string' && isAllowedExternalLink(raw.epicUrl)) item.epicUrl = raw.epicUrl;
  const { best, others } = sanitizeOfferSet(raw.bestStoreOffer, raw.otherOffers);
  if (best) item.bestStoreOffer = best;
  if (others.length > 0) item.otherOffers = others;
  if (typeof raw.offerCount === 'number' && Number.isFinite(raw.offerCount) && raw.offerCount > 0) item.offerCount = Math.min(200, Math.round(raw.offerCount));
  const hl = sanitizeHistoryLow(raw.historyLow);
  if (hl) item.historyLow = hl;
  if (Array.isArray(raw.inBundles)) {
    const bundles = raw.inBundles
      .filter((b): b is { id: string; title: string; shop: string; url: string } =>
        isObject(b) && typeof b.id === 'string' && typeof b.title === 'string' && typeof b.shop === 'string' && typeof b.url === 'string' && isAllowedExternalLink(b.url),
      )
      .slice(0, 10);
    if (bundles.length > 0) item.inBundles = bundles;
  }
  return item;
}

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
  private forceStoreEnrichNext = false;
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
        manualItems: Array.isArray(o.manualItems) ? (o.manualItems as WishlistItem[]).map(sanitizeWishlistItem).filter((x): x is WishlistItem => x !== null) : [],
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

  /** Vide le cache disque et mémoire (ex. changement de clé IsThereAnyDeal ou vidage du cache). */
  async clearCache(): Promise<void> {
    this.cache = null;
    this.forceStoreEnrichNext = true;
    await rm(this.cacheFile, { force: true }).catch(() => undefined);
  }

  async get(): Promise<WishlistSnapshot> {
    if (await this.deps.isDemo()) return demoWishlistSnapshot();
    await this.ensureLoaded();
    const nowMs = this.now().getTime();
    const fresh = this.cache && nowMs - Date.parse(this.cache.updatedAt) < CACHE_TTL_MS;
    if (!fresh) {
      const force = this.forceStoreEnrichNext;
      this.forceStoreEnrichNext = false;
      const storeEnabled = this.deps.isStoreEnabled ? this.deps.isStoreEnabled() : true;
      const enrich = force
        ? storeEnabled
        : this.deps.shouldEnrichStoreOnGet
          ? this.deps.shouldEnrichStoreOnGet()
          : true;
      return this.runRefresh(enrich);
    }
    if (await this.resolveImages()) {
      await this.saveCache().catch(() => undefined);
      await this.saveUser().catch(() => undefined);
    }
    return this.buildSnapshot();
  }

  async refresh(): Promise<WishlistSnapshot> {
    if (await this.deps.isDemo()) return demoWishlistSnapshot();
    await this.ensureLoaded();
    this.forceStoreEnrichNext = false;
    return this.runRefresh(this.deps.isStoreEnabled ? this.deps.isStoreEnabled() : true);
  }

  private async runRefresh(includeStore: boolean): Promise<WishlistSnapshot> {
    if (this.inflight) return this.inflight;
    this.inflight = this.doRefresh(includeStore).finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }

  private async doRefresh(includeStore: boolean): Promise<WishlistSnapshot> {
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

    const enriched = includeStore ? await this.enrichWithStore().catch(() => false) : false;
    if (((await this.resolveImages()) || enriched) && this.user) await this.saveUser().catch(() => undefined);
    await this.saveCache().catch(() => undefined);
    return this.buildSnapshot();
  }

  /** Enrichit les jeux suivis avec le meilleur prix toutes boutiques et les bundles actifs (IsThereAnyDeal, 1 lot). */
  private async enrichWithStore(): Promise<boolean> {
    const store = this.deps.store;
    if (!store) return false;
    const allItems = [...(this.cache?.steamItems ?? []), ...(this.user?.manualItems ?? [])];
    if (allItems.length === 0) return false;

    const steamIds = [...new Set(allItems.filter((it) => it.platform === 'steam' && /^\d+$/.test(it.platformId)).map((it) => it.platformId))];
    const [steamToItad, bundlesRes] = await Promise.all([
      steamIds.length > 0 ? store.idsForSteamApps(steamIds).catch(() => new Map<string, string>()) : Promise.resolve(new Map<string, string>()),
      store.bundles().catch((): StoreBundles => ({ status: 'error', bundles: [] })),
    ]);

    const itadIds = new Set<string>();
    for (const it of allItems) {
      const id = (it.platform === 'steam' ? steamToItad.get(it.platformId) : undefined) ?? it.itadId;
      if (id) itadIds.add(id);
    }
    const priceDetails = itadIds.size > 0
      ? await store
          .priceDetailsForIds([...itadIds])
          .catch(() => new Map<string, { offers: StoreOffer[]; historyLow: number | null; historyLowEstimated?: boolean; currency: string }>())
      : new Map<string, { offers: StoreOffer[]; historyLow: number | null; historyLowEstimated?: boolean; currency: string }>();

    // Index des bundles actifs par ID et par titre normalisé.
    const bundlesById = new Map<string, { id: string; title: string; shop: string; url: string }[]>();
    const bundlesByTitle = new Map<string, { id: string; title: string; shop: string; url: string }[]>();
    if (bundlesRes.status === 'ok') {
      for (const b of bundlesRes.bundles) {
        const ref = { id: b.id, title: b.title, shop: b.shop, url: b.url };
        for (const g of bundleGames(b)) {
          const listId = bundlesById.get(g.id);
          if (listId) listId.push(ref);
          else bundlesById.set(g.id, [ref]);
          const norm = normalizeStoreTitle(g.title);
          if (norm) {
            const listT = bundlesByTitle.get(norm);
            if (listT) listT.push(ref);
            else bundlesByTitle.set(norm, [ref]);
          }
        }
      }
    }

    let userChanged = false;
    const apply = (it: WishlistItem, isManual: boolean): WishlistItem => {
      const itadId = (it.platform === 'steam' ? steamToItad.get(it.platformId) : undefined) ?? it.itadId;
      const pd = itadId ? priceDetails.get(itadId) : undefined;
      let offers = pd?.offers?.filter((o) => isOfficialShop(o.shop));
      // Si le prix Steam exact en CAD est déjà connu, évite qu'une estimation USD → CAD Steam ne le remplace.
      if (offers && it.steamPrice) {
        const exactSteam: StoreOffer = {
          shopId: 61,
          shop: 'Steam',
          price: it.steamPrice.free ? 0 : it.steamPrice.final,
          regular: it.steamPrice.initial,
          cut: it.steamPrice.discount,
          currency: it.steamPrice.currency || 'CAD',
          url: it.steamUrl ?? `https://store.steampowered.com/app/${it.platformId}`,
        };
        const shouldReplaceSteam = (o: StoreOffer) =>
          o.shop.toLowerCase() === 'steam' && (Boolean(o.estimated) || o.currency !== exactSteam.currency);
        if (offers.some(shouldReplaceSteam)) {
          offers = offers.map((o) => (shouldReplaceSteam(o) ? exactSteam : o)).sort(compareOffers);
        }
      }
      const best = offers?.[0] ?? null;
      const others = offers ? offers.slice(1, 4) : undefined;
      const offerCount = offers ? offers.length : undefined;
      const historyLow =
        pd && pd.historyLow != null
          ? { price: pd.historyLow, currency: pd.currency, ...(pd.historyLowEstimated ? { estimated: true } : {}) }
          : undefined;
      const matchedBundles = new Map<string, { id: string; title: string; shop: string; url: string }>();
      if (itadId) for (const ref of bundlesById.get(itadId) ?? []) matchedBundles.set(ref.id, ref);
      const norm = normalizeStoreTitle(it.title);
      if (norm) for (const ref of bundlesByTitle.get(norm) ?? []) matchedBundles.set(ref.id, ref);
      const inBundles = [...matchedBundles.values()];

      const next: WishlistItem = { ...it };
      if (itadId) next.itadId = itadId;
      if (pd) {
        next.bestStoreOffer = best;
        if (others && others.length > 0) next.otherOffers = others;
        else delete next.otherOffers;
        if (offerCount != null) next.offerCount = offerCount;
        if (historyLow) next.historyLow = historyLow;
      }
      if (bundlesRes.status === 'ok') {
        if (inBundles.length > 0) next.inBundles = inBundles;
        else delete next.inBundles;
      }
      if (isManual && JSON.stringify(next) !== JSON.stringify(it)) userChanged = true;
      return next;
    };

    if (this.cache) this.cache = { ...this.cache, steamItems: this.cache.steamItems.map((it) => apply(it, false)) };
    if (this.user) this.user.manualItems = this.user.manualItems.map((it) => apply(it, true));
    return userChanged;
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
    if (ids.size === 0) return this.resolveOtherImages();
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
    return (await this.resolveOtherImages()) || changed;
  }

  /**
   * Jeux hors Steam (Epic, GOG, Ubisoft, EA…) sans image ou avec une petite vignette : vignette agrandie
   * quand c'est possible, sinon image du même jeu trouvée par la Boutique (Steam, catalogue Microsoft).
   * Une seule demande par jeu et par session.
   */
  private async resolveOtherImages(): Promise<boolean> {
    let changed = false;
    const upgrade = (it: WishlistItem): WishlistItem => {
      if (!it.image) return it;
      const up = upgradeStoreImage(it.image);
      if (up === it.image || !isAllowedImageUrl(up)) return it;
      changed = true;
      return { ...it, image: up };
    };
    if (this.user) this.user.manualItems = this.user.manualItems.map(upgrade);

    const store = this.deps.store;
    const storeEnabled = this.deps.isStoreEnabled ? this.deps.isStoreEnabled() : true;
    const mayCallStore = this.deps.shouldEnrichStoreOnGet ? this.deps.shouldEnrichStoreOnGet() : true;
    if (!store?.artFor || !storeEnabled || !mayCallStore || !this.user) return changed;
    const weak = this.user.manualItems.filter((it) => it.platform !== 'steam' && storeArtScore(it.image) < 3 && !this.imageTried.has(it.id));
    if (weak.length === 0) return changed;
    for (const it of weak) this.imageTried.add(it.id);
    const found = await store
      .artFor(weak.map((it) => ({ title: it.title, ...(it.image ? { image: it.image } : {}) })))
      .catch(() => new Map<string, string>());
    if (found.size === 0) return changed;
    this.user.manualItems = this.user.manualItems.map((it) => {
      const image = it.platform !== 'steam' ? found.get(it.title) : undefined;
      if (!image || image === it.image || !isAllowedImageUrl(image) || storeArtScore(image) <= storeArtScore(it.image)) return it;
      changed = true;
      return { ...it, image };
    });
    return changed;
  }

  async addItem(input: WishlistAddInput): Promise<WishlistSnapshot> {
    if (await this.deps.isDemo()) return demoWishlistSnapshot();
    await this.ensureLoaded();
    const title = typeof input.title === 'string' ? input.title.trim().slice(0, 200) : '';
    if (!title) return this.buildSnapshot();

    const platform: Platform = VALID_PLATFORMS.has(input.platform) ? input.platform : 'manual';
    const rawPlatformId = typeof input.platformId === 'string' ? input.platformId.trim() : '';
    const rawItadId = typeof input.itadId === 'string' ? input.itadId.trim().slice(0, 120) : '';
    const cleanPlatformId = (rawPlatformId || rawItadId || title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60)).slice(0, 120);
    const id = `${platform}:${cleanPlatformId}`;
    const item: WishlistItem = {
      id,
      title,
      platform,
      platformId: cleanPlatformId,
      manual: true,
      addedAt: this.now().toISOString(),
    };
    if (rawItadId) item.itadId = rawItadId;
    if (typeof input.image === 'string' && input.image.length <= 2048 && isAllowedImageUrl(input.image)) item.image = input.image;
    const { best, others } = sanitizeOfferSet(input.bestStoreOffer, input.otherOffers);
    if (best) item.bestStoreOffer = best;
    if (others.length > 0) item.otherOffers = others;
    if (typeof input.offerCount === 'number' && Number.isFinite(input.offerCount) && input.offerCount > 0) {
      item.offerCount = Math.min(200, Math.round(input.offerCount));
    }
    const hl = sanitizeHistoryLow(input.historyLow);
    if (hl) item.historyLow = hl;
    if (platform === 'steam' && /^\d+$/.test(cleanPlatformId)) {
      item.steamUrl = `https://store.steampowered.com/app/${cleanPlatformId}`;
      if (!item.image) item.image = steamArt(cleanPlatformId).header;
      const prices = await this.pricesFn([cleanPlatformId]).catch(() => new Map<string, Price | null>());
      if (prices.has(cleanPlatformId)) item.steamPrice = prices.get(cleanPlatformId);
    }
    if (typeof input.steamUrl === 'string' && input.steamUrl.startsWith('https://store.steampowered.com/') && isAllowedExternalLink(input.steamUrl)) {
      item.steamUrl = input.steamUrl;
    }
    if (typeof input.epicUrl === 'string' && input.epicUrl.startsWith('https://store.epicgames.com/') && isAllowedExternalLink(input.epicUrl)) {
      item.epicUrl = input.epicUrl;
    }
    if (typeof input.targetPrice === 'number' && Number.isFinite(input.targetPrice) && input.targetPrice > 0) {
      this.user!.targets[id] = { ...this.user!.targets[id], targetPrice: Math.round(input.targetPrice) };
    }

    this.user!.hiddenIds = this.user!.hiddenIds.filter((x) => x !== id);
    this.user!.manualItems = [...this.user!.manualItems.filter((x) => x.id !== id), item];
    this.imageTried.delete(cleanPlatformId);
    this.imageTried.delete(id);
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

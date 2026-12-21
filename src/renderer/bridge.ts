import { parseReleaseNotes } from '@shared/release-notes';
import { DEMO_GAMES, localizeDemoGame, demoActivity, demoDetails, demoDiscountedDlcs, demoSessions } from '@shared/demo';
import { demoFriendLinks, demoFriendProfile, demoFriendProfileExtras, demoFriends, demoFriendsForGame, demoFriendsOverview } from '@shared/demo-friends';
import { DEMO_XBOX_FRIENDS, DEMO_XBOX_STATUS, demoXboxProfile } from '@shared/demo-platforms';
import { cleanFriendLinks } from '@shared/friend-links';
import { demoWishlistItems } from '@shared/demo-wishlist';
import {
  DEMO_STORE_SHOPS,
  createDemoFreeState,
  demoStoreBundles,
  demoStoreDeals,
  demoStoreDetails,
  demoStoreFreeGames,
  demoStoreFriendDeals,
  demoStoreSearch,
} from '@shared/demo-store';
import { DEFAULT_WISHLIST_SETTINGS, countWishlistAlerts } from '@shared/wishlist';

const DEMO_SESSIONS = demoSessions();
const DEMO_ACTIVITY = demoActivity();
import { collectionInfos, renameInList } from '@shared/library';
import { storeStatusFromGames } from '@shared/platforms';
import { cleanLinks } from '@shared/links';
import { cleanJournal, cleanTodos } from '@shared/journal';
import { applySmartCollections, mergeSmartCollectionInfos, sanitizeSmartRules } from '@shared/smart-collections';
import type { AppUpdateState, ArtCandidate, ArtKind, ClientMetricsSample, CollectionStyles, CustomArt, DiagnosticCategory, DiagnosticRecordingState, DiagnosticReportSummary, DownloadMonitorState, FriendsSnapshot, Game, GameSaveInfo, LibrarySnapshot, LinkedFriend, SaveBackupEntry, SettingsView, SmartCollection, SteammmApi, SyncState, SystemPrefs, TelemetrySnapshot, UpdateState, WishlistItem, WishlistSettings, WishlistSnapshot, XboxStatus } from '@shared/types';
import { version } from '../../package.json';
import { hasExactCadPriceSource } from '@shared/store';
import { DEFAULT_LANGUAGE, getLanguage, isLanguage, t, type Language } from '@shared/i18n';
import { demoMessage, emitToast } from './toast';

/** QA seulement : `localStorage['steammm.demoAppUpdate'] = '1'` simule une version 0.9.9 disponible. */
export const DEMO_APP_UPDATE_KEY = 'steammm.demoAppUpdate';

/** Démo sans clé, comme l'appli : Steam, GOG, Ubisoft et Microsoft Store ont un vrai prix canadien ; Epic, EA, Blizzard non (« Voir le prix »). */
const demoNoExactPrice = (shop: string) => !hasExactCadPriceSource(shop);

/** Notes de la version de démonstration, au format de build/release-notes.md. */
const DEMO_NOTES_FR = `### Nouveautés
- **Boutique comparateur de prix** : compare les soldes dans les boutiques des lanceurs seulement (Steam, GOG, Epic, Ubisoft, EA…) et vois les rabais sur les jeux de tes amis.
- **Jeux gratuits et rappels** : repère les jeux gratuits de la semaine sur Epic, GOG et Steam avec le temps restant et un bouton « Me le rappeler » avant la fin.
- **Bundles Humble et Fanatical** : explore les bundles du moment avec un signal dès qu’un jeu de ta liste de souhaits est dedans.
- **Prix dans la recherche rapide** : tape un jeu dans Ctrl+K pour voir son meilleur prix en boutique avant même de cliquer.

### Améliorations
- **Liste de souhaits multi-boutiques** : suit le prix dans toutes les boutiques officielles et signale les bundles en cours.
- **Option pour masquer la Boutique** : cache l’onglet Boutique dans les Réglages si tu préfères garder seulement ta bibliothèque.

### Corrections
- **Badge « Plus bas historique »** : ajoute ta clé gratuite IsThereAnyDeal dans les Réglages pour l’activer dans l’appli installée.`;
const DEMO_NOTES_EN = `### New
- **Price-comparison Store**: compare PC deals across the launchers' own stores only (Steam, GOG, Epic, Ubisoft, EA…) and see deals on games your friends own.
- **Free games & reminders**: spot free games of the week on Epic, GOG and Steam with time left and a “Remind me” button before they expire.
- **Humble & Fanatical bundles**: browse active bundles with instant alerts when a game from your wishlist is inside.
- **Prices in quick search**: type a game in Ctrl+K to see its best store price before even clicking.

### Improved
- **Multi-store wishlist**: tracks prices across every official store and flags active bundles.
- **Hide Store option**: turn off the Store tab anytime in Settings if you only want your library.

### Fixed
- **Historical low badge**: add your free IsThereAnyDeal key in Settings to enable it in the installed app.`;

function demoAppUpdateWanted(): boolean {
  try {
    return globalThis.localStorage?.getItem(DEMO_APP_UPDATE_KEY) === '1';
  } catch {
    return false;
  }
}

/** Aperçu web : langue choisie (le réglage système n'existe pas hors Electron). */
export const DEMO_LANGUAGE_KEY = 'steammm.language';

function demoLanguage(): Language {
  try {
    const v = globalThis.localStorage?.getItem(DEMO_LANGUAGE_KEY);
    return isLanguage(v) ? v : DEFAULT_LANGUAGE;
  } catch {
    return DEFAULT_LANGUAGE;
  }
}

function demoPlatform(): string | null {
  try {
    if (typeof location !== 'undefined' && /[?&]platform=mac(?:&|$)/.test(location.search)) return 'darwin';
    return globalThis.localStorage?.getItem('steammm.demoPlatform') ?? null;
  } catch {
    return null;
  }
}

/** Implémentation en mémoire utilisée hors Electron (dev:web, tests). */
export function createDemoApi(): SteammmApi {
  const overrides = new Map<string, Pick<Game, 'favorite' | 'hidden' | 'collections' | 'status' | 'userRating' | 'userNote' | 'links' | 'journal' | 'todos' | 'paidPrice' | 'purchasedAt'>>();
  const listeners = new Set<(s: LibrarySnapshot) => void>();
  let collectionOrder: string[] = [];
  let collectionStyles: CollectionStyles = {};
  let smartCollections: SmartCollection[] = [];

  const demoUpdateOverrides = new Map<string, UpdateState | null>();
  const nowBase = Date.now();
  let demoDownloads: DownloadMonitorState = {
    mode: 'cef',
    cefMarkerPresent: true,
    allPaused: false,
    throttlingSuspended: false,
    activeGameId: DEMO_GAMES.find((g) => g.update?.status === 'downloading')?.id,
    networkBytesPerSecond: 42_500_000,
    peakNetworkBytesPerSecond: 58_400_000,
    diskBytesPerSecond: 64_200_000,
    sessionDownloadedBytes: 1_240_000_000,
    history: [18, 26, 34, 41, 48, 52, 44, 39, 46, 58, 49, 42].map((mb, i) => ({
      t: nowBase - (12 - i) * 1500,
      net: mb * 1_000_000,
      disk: Math.round((mb * 1.35 + (i % 3) * 4) * 1_000_000),
    })),
  };

  // N° 35 : images personnalisées (en mémoire).
  const customArt = new Map<string, CustomArt>();
  const withArt = (g: Game): Game => {
    const c = customArt.get(g.id);
    const kinds = c ? (Object.keys(c) as ArtKind[]) : [];
    const base = demoUpdateOverrides.has(g.id) ? { ...g, update: demoUpdateOverrides.get(g.id) ?? null } : g;
    return kinds.length ? { ...base, art: { ...base.art, ...c }, customArt: kinds } : base;
  };
  const demoGames = () => applySmartCollections(DEMO_GAMES.map((g) => withArt(localizeDemoGame({ ...g, ...overrides.get(g.id) }))), smartCollections);
  const snapshot = (): LibrarySnapshot => {
    const games = demoGames();
    return {
      games,
      collections: mergeSmartCollectionInfos(collectionInfos(games, collectionOrder, collectionStyles), smartCollections, collectionStyles),
      ...(smartCollections.length > 0 ? { smartCollections: [...smartCollections] } : {}),
      refreshedAt: new Date().toISOString(),
      refreshing: false,
      errors: [],
      steamRunning: true,
      demo: true,
      activity: DEMO_ACTIVITY,
      sessions: DEMO_SESSIONS,
      downloads: { ...demoDownloads, history: demoDownloads.history.map((s) => ({ ...s })) },
    };
  };
  const emit = () => {
    const s = snapshot();
    listeners.forEach((l) => l(s));
  };
  const current = (id: string) => {
    const g = DEMO_GAMES.find((x) => x.id === id);
    return overrides.get(id) ?? { favorite: g?.favorite ?? false, hidden: g?.hidden ?? false, collections: g?.collections ?? [] };
  };
  let state: SettingsView = {
    steam: { configured: true, personaName: t('Démo') },
    epic: { loggedIn: true, displayName: t('Démo') },
    igdb: { configured: false },
    steamgriddb: { configured: true },
    itad: { configured: false },
    demo: true,
  };
  const demoFreeState = createDemoFreeState();
  /** Xbox : « Se déconnecter » de l'aperçu dure jusqu'au rechargement de la page. */
  let xboxSignedOut = false;
  const xboxStatus = (): XboxStatus => (xboxSignedOut ? { state: 'signed-out', updatedAt: null, demo: true } : DEMO_XBOX_STATUS);
  let systemPrefs: SystemPrefs = { launchAtStartup: false, closeToTray: false, notifications: true, showFriends: true, showStore: true, discordRpc: false, autoPauseUpdates: true, autoSalonOnMoonlight: true, backupFolder: 'D:\\Backups\\ArcadeX', supported: true, language: demoLanguage() };
  let demoGameBarDisabled = false;
  // N° 75 : sauvegardes simulées en mémoire pour l'aperçu démo.
  const customSavePaths = new Map<string, string>();
  const demoBackups = new Map<string, SaveBackupEntry[]>([
    [
      'steam:367520',
      [
        {
          id: '2026-11-28_21-15-00',
          createdAt: new Date(Date.now() - 86_400_000).toISOString(),
          sizeBytes: 184_320,
          fileCount: 4,
          sourcePath: t('C:\\Users\\Démo\\AppData\\LocalLow\\Team Cherry\\Hollow Knight'),
        },
        {
          id: '2026-11-20_18-42-10',
          createdAt: new Date(Date.now() - 9 * 86_400_000).toISOString(),
          sizeBytes: 172_040,
          fileCount: 4,
          sourcePath: t('C:\\Users\\Démo\\AppData\\LocalLow\\Team Cherry\\Hollow Knight'),
        },
      ],
    ],
  ]);
  const demoSaveInfo = (id: string): GameSaveInfo => {
    const g = DEMO_GAMES.find((x) => x.id === id);
    const detectedPath =
      id === 'steam:367520'
        ? t('C:\\Users\\Démo\\AppData\\LocalLow\\Team Cherry\\Hollow Knight')
        : g?.installed && g.platform === 'steam'
          ? `C:\\Program Files (x86)\\Steam\\userdata\\123456\\${g.platformId}\\remote`
          : null;
    const customPath = customSavePaths.get(id) ?? null;
    const savePath = customPath ?? detectedPath;
    return {
      gameId: id,
      backupRoot: systemPrefs.backupFolder ?? null,
      savePath,
      detectedPath,
      customPath,
      sourceExists: Boolean(savePath),
      backups: [...(demoBackups.get(id) ?? [])],
    };
  };
  let wishlistItems: WishlistItem[] = demoWishlistItems();
  let wishlistSettings: WishlistSettings = { ...DEFAULT_WISHLIST_SETTINGS };
  let demoDiagState: DiagnosticRecordingState = { recording: false, startedAt: null, category: 'lag', sampleCount: 0 };
  let demoDiagSamples: ClientMetricsSample[] = [];
  let demoDiagReports: DiagnosticReportSummary[] = [];
  const wishlistSnapshot = (): WishlistSnapshot => ({
    items: [...wishlistItems],
    settings: { ...wishlistSettings },
    updatedAt: new Date().toISOString(),
    alertCount: countWishlistAlerts(wishlistItems, wishlistSettings),
  });
  // Amis Steam factices (mêmes données que le mode démo de l'appli).
  const friendsListeners = new Set<(s: FriendsSnapshot) => void>();
  // Fiches d'amis de l'aperçu : en mémoire, nettoyées comme dans l'appli.
  let friendLinks: LinkedFriend[] = demoFriendLinks();
  let syncState: SyncState = { status: 'off' };
  const syncListeners = new Set<(s: SyncState) => void>();
  const friendsSnapshot = (): FriendsSnapshot =>
    systemPrefs.showFriends === false
      ? { state: 'disabled', friends: [], updatedAt: null }
      : { state: 'ok', friends: demoFriends(), updatedAt: new Date().toISOString(), demo: true };
  // Mise à jour de l'appli : non prise en charge hors de l'appli installée, sauf simulation QA.
  let appUpdate: AppUpdateState | null = null;
  const appUpdateListeners = new Set<(s: AppUpdateState) => void>();
  const appUpdateState = (): AppUpdateState =>
    (appUpdate ??= demoAppUpdateWanted()
      ? {
          status: 'available',
          currentVersion: version,
          version: '0.9.9',
          notes: t('Version de démonstration : pastille de mise à jour, téléchargement simulé.'),
          notesDetail: parseReleaseNotes(getLanguage() === 'fr' ? DEMO_NOTES_FR : DEMO_NOTES_EN),
        }
      : { status: 'unsupported', currentVersion: version });
  const setAppUpdate = (next: AppUpdateState) => {
    appUpdate = next;
    appUpdateListeners.forEach((l) => l({ ...next }));
  };
  const simulateDownload = () =>
    new Promise<void>((resolve) => {
      let percent = 0;
      setAppUpdate({ ...appUpdateState(), status: 'downloading', percent });
      const timer = setInterval(() => {
        percent += 20;
        if (percent < 100) {
          setAppUpdate({ ...appUpdateState(), percent });
          return;
        }
        clearInterval(timer);
        setAppUpdate({ ...appUpdateState(), status: 'downloaded', percent: 100 });
        resolve();
      }, 400);
    });

  const simulated = async (name: string, id?: string) => {
    console.info(`[demo] ${name}`, id ?? '');
    emitToast(demoMessage());
  };

  return {
    getLibrary: async () => snapshot(),
    refresh: async () => snapshot(),
    getGameDetails: async (id) => {
      const d = demoDetails(id);
      return { ...d, game: withArt(localizeDemoGame({ ...d.game, ...overrides.get(id) })) };
    },
    getEpicFreeGames: async () => [
      {
        id: 'demo-free-1',
        title: 'Control Ultimate Edition',
        url: 'https://store.epicgames.com/fr/free-games',
        endsAt: new Date(Date.now() + 4 * 86_400_000).toISOString(),
      },
      {
        id: 'demo-free-2',
        title: 'A Short Hike',
        url: 'https://store.epicgames.com/fr/free-games',
        endsAt: new Date(Date.now() + 4 * 86_400_000).toISOString(),
      },
      {
        id: 'demo-free-3',
        title: 'Celeste',
        url: 'https://store.epicgames.com/fr/free-games',
        startsAt: new Date(Date.now() + 4 * 86_400_000).toISOString(),
        endsAt: new Date(Date.now() + 11 * 86_400_000).toISOString(),
        upcoming: true,
      },
      {
        id: 'demo-free-4',
        title: 'Outer Wilds',
        url: 'https://store.epicgames.com/fr/free-games',
        startsAt: new Date(Date.now() + 11 * 86_400_000).toISOString(),
        endsAt: new Date(Date.now() + 18 * 86_400_000).toISOString(),
        upcoming: true,
      },
    ],
    getDiscountedDlcs: async () => demoDiscountedDlcs(),
    getSteamSpecials: async () => [
      {
        id: '1245620',
        title: t('Mass Effect™ Édition Légendaire'),
        image: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1328670/header.jpg',
        price: { currency: 'CAD', initial: 7999, final: 1199, discount: 85 },
        url: 'https://store.steampowered.com/app/1328670',
      },
      {
        id: '292030',
        title: 'The Witcher 3: Wild Hunt',
        image: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/292030/header.jpg',
        price: { currency: 'CAD', initial: 5599, final: 1119, discount: 80 },
        url: 'https://store.steampowered.com/app/292030',
      },
      {
        id: '1174180',
        title: 'Titanfall® 2',
        image: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1237970/header.jpg',
        price: { currency: 'CAD', initial: 3999, final: 999, discount: 75 },
        url: 'https://store.steampowered.com/app/1237970',
      },
      {
        id: '814380',
        title: 'Sekiro™: Shadows Die Twice',
        image: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/814380/header.jpg',
        price: { currency: 'CAD', initial: 7999, final: 3999, discount: 50 },
        url: 'https://store.steampowered.com/app/814380',
      },
    ],
    getHistoricalLows: async (ids) => {
      const demoLows: Record<string, import('@shared/types').HistoricalLow> = {
        '1174180': { amount: 1979, currency: 'CAD', cut: 67, at: '2026-11-25T00:00:00Z', isCurrentLow: true },
        '1245620': { amount: 1199, currency: 'CAD', cut: 85, at: '2026-11-28T00:00:00Z', isCurrentLow: true },
        '292030': { amount: 1119, currency: 'CAD', cut: 80, at: '2026-11-28T00:00:00Z', isCurrentLow: true },
        '367520': { amount: 739, currency: 'CAD', cut: 50, at: '2025-12-20T00:00:00Z', isCurrentLow: false },
      };
      const out: Record<string, import('@shared/types').HistoricalLow> = {};
      for (const id of ids) if (demoLows[id]) out[id] = demoLows[id];
      return out;
    },
    getWishlist: async () => wishlistSnapshot(),
    refreshWishlist: async () => wishlistSnapshot(),
    addWishlistItem: async (input) => {
      const title = input.title.trim();
      if (title) {
        const pid = (input.platformId ?? '').trim() || (input.itadId ?? '').trim() || title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
        const id = `${input.platform}:${pid}`;
        const item: WishlistItem = {
          id,
          title,
          platform: input.platform,
          platformId: pid,
          ...(input.itadId ? { itadId: input.itadId } : {}),
          ...(input.image ? { image: input.image } : {}),
          ...(input.bestStoreOffer ? { bestStoreOffer: input.bestStoreOffer } : {}),
          ...(input.otherOffers?.length ? { otherOffers: input.otherOffers } : {}),
          ...(input.offerCount ? { offerCount: input.offerCount } : {}),
          ...(input.historyLow ? { historyLow: input.historyLow } : {}),
          steamPrice: input.platform === 'steam' ? { currency: 'CAD', initial: 3999, final: 3999, discount: 0 } : null,
          epicPrice: input.platform === 'epic' ? { currency: 'CAD', initial: 3999, final: 3999, discount: 0 } : null,
          ...(input.targetPrice ? { targetPrice: input.targetPrice } : {}),
          ...(input.steamUrl ? { steamUrl: input.steamUrl } : {}),
          ...(input.epicUrl ? { epicUrl: input.epicUrl } : {}),
          addedAt: new Date().toISOString(),
          manual: true,
        };
        wishlistItems = [...wishlistItems.filter((x) => x.id !== id), item];
      }
      return wishlistSnapshot();
    },
    removeWishlistItem: async (id) => {
      wishlistItems = wishlistItems.filter((x) => x.id !== id);
      return wishlistSnapshot();
    },
    updateWishlistTarget: async (id, targetPrice, targetDiscount) => {
      wishlistItems = wishlistItems.map((x) => {
        if (x.id !== id) return x;
        const next = { ...x };
        if (targetPrice === null) delete next.targetPrice;
        else if (targetPrice > 0) next.targetPrice = targetPrice;
        if (targetDiscount === null) delete next.targetDiscount;
        else if (typeof targetDiscount === 'number' && targetDiscount > 0) next.targetDiscount = targetDiscount;
        return next;
      });
      return wishlistSnapshot();
    },
    setWishlistSettings: async (patch) => {
      if (typeof patch.defaultDiscountThreshold === 'number') {
        wishlistSettings = { defaultDiscountThreshold: patch.defaultDiscountThreshold };
      }
      return wishlistSnapshot();
    },
    openExternalUrl: (url) => simulated('openExternalUrl', url),
    play: (id) => simulated('play', id),
    install: (id) => simulated('install', id),
    getInstallOptions: async (id) => {
      const g = snapshot().games.find((x) => x.id === id);
      const isSteam = g?.platform === 'steam';
      return {
        requiredBytes: g?.meta?.diskRequirement?.windows ?? 25e9,
        libraries: isSteam
          ? [
              { path: 'C:\\Program Files (x86)\\Steam', freeBytes: 48e9, totalBytes: 500e9, isSteamFolder: true },
              { path: 'D:\\SteamLibrary', freeBytes: 812e9, totalBytes: 2000e9, isSteamFolder: false },
              { path: t('E:\\Jeux'), freeBytes: 9e9, totalBytes: 250e9, isSteamFolder: false },
            ]
          : [],
        canInstallInApp: isSteam,
        steamRunning: true,
        gameRunning: false,
      };
    },
    installInApp: (id) => simulated('installInApp', id),
    update: (id) => simulated('update', id),
    uninstall: (id) => simulated('uninstall', id),
    startSteam: () => simulated('startSteam'),
    openSteamDownloads: () => simulated('openSteamDownloads'),
    openStorePage: (id) => simulated('openStorePage', id),
    // N° 74 : connecteurs simulés d'après les jeux de démonstration.
    getStoreStatus: async () => storeStatusFromGames(DEMO_GAMES),
    setStoreEnabled: async (platform) => {
      await simulated('setStoreEnabled', platform);
      return storeStatusFromGames(DEMO_GAMES);
    },
    chooseManualGame: async () => {
      await simulated('chooseManualGame');
      return null;
    },
    addManualGame: (input) => simulated('addManualGame', input.path),
    removeManualGame: (id) => simulated('removeManualGame', id),
    openFolder: (id) => simulated('openFolder', id),
    setFavorite: async (id, favorite) => {
      overrides.set(id, { ...current(id), favorite });
      emit();
    },
    setHidden: async (id, hidden) => {
      overrides.set(id, { ...current(id), hidden });
      emit();
    },
    setCollections: async (id, collections) => {
      overrides.set(id, { ...current(id), collections });
      emit();
    },
    setGameNote: async (id, patch) => {
      const next = { ...current(id) };
      if ('status' in patch) {
        if (patch.status) next.status = patch.status;
        else delete next.status;
      }
      if ('rating' in patch) {
        if (patch.rating && patch.rating >= 1 && patch.rating <= 5) next.userRating = Math.round(patch.rating);
        else delete next.userRating;
      }
      if ('note' in patch) {
        if (patch.note && patch.note.trim()) next.userNote = patch.note;
        else delete next.userNote;
      }
      overrides.set(id, next);
      emit();
    },
    setGamePurchase: async (id, purchase) => {
      const next = { ...current(id) };
      if (!purchase) {
        delete next.paidPrice;
        delete next.purchasedAt;
      } else {
        if (typeof purchase.paidPrice === 'number' && Number.isFinite(purchase.paidPrice) && purchase.paidPrice >= 0) {
          next.paidPrice = Math.round(purchase.paidPrice);
        } else {
          delete next.paidPrice;
        }
        if (typeof purchase.purchasedAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(purchase.purchasedAt)) {
          next.purchasedAt = purchase.purchasedAt;
        } else {
          delete next.purchasedAt;
        }
      }
      overrides.set(id, next);
      emit();
    },
    setGameLinks: async (id, links) => {
      const clean = cleanLinks(links);
      const next = { ...current(id) };
      if (clean.length) next.links = clean;
      else delete next.links;
      overrides.set(id, next);
      emit();
    },
    setGameJournal: async (id, entries) => {
      const clean = cleanJournal(entries);
      const next = { ...current(id) };
      if (clean.length) next.journal = clean;
      else delete next.journal;
      overrides.set(id, next);
      emit();
    },
    setGameTodos: async (id, todos) => {
      const clean = cleanTodos(todos);
      const next = { ...current(id) };
      if (clean.length) next.todos = clean;
      else delete next.todos;
      overrides.set(id, next);
      emit();
    },
    setCustomArt: async (id, kind, url) => {
      const { [kind]: _old, ...rest } = customArt.get(id) ?? {};
      const next: CustomArt = url ? { ...rest, [kind]: url } : rest;
      if (Object.keys(next).length) customArt.set(id, next);
      else customArt.delete(id);
      emit();
    },
    uploadCustomArt: async (id, kind, dataUrl) => {
      if (!/^data:image\/(png|jpe?g|webp|gif);base64,/.test(dataUrl)) throw new Error('bad-image');
      const { [kind]: _old, ...rest } = customArt.get(id) ?? {};
      customArt.set(id, { ...rest, [kind]: dataUrl });
      emit();
    },
    reportMissingArt: async () => undefined,
    // Démo : propose les images des autres jeux de la bibliothèque d'exemple (sans réseau).
    searchCustomArt: async (id, kind) => {
      if (!state.steamgriddb?.configured) return { candidates: [], error: 'no-key' };
      const candidates: ArtCandidate[] = DEMO_GAMES.filter((g) => g.id !== id)
        .map((g) => g.art[kind])
        .filter((u): u is string => Boolean(u))
        .slice(0, 12)
        .map((u) => ({ url: u, thumb: u }));
      return candidates.length ? { candidates } : { candidates: [], error: 'not-found' };
    },
    renameCollection: async (from, to) => {
      const name = to.trim();
      if (!name || name === from) return;
      for (const g of DEMO_GAMES) overrides.set(g.id, { ...current(g.id), collections: renameInList(current(g.id).collections, from, name) });
      collectionOrder = renameInList(collectionOrder, from, name);
      const { [from]: style, ...rest } = collectionStyles;
      collectionStyles = style && !rest[name] ? { ...rest, [name]: style } : rest;
      emit();
    },
    deleteCollection: async (name) => {
      for (const g of DEMO_GAMES) overrides.set(g.id, { ...current(g.id), collections: current(g.id).collections.filter((c) => c !== name) });
      collectionOrder = collectionOrder.filter((c) => c !== name);
      const { [name]: _gone, ...rest } = collectionStyles;
      collectionStyles = rest;
      emit();
    },
    editCollection: async (ids, name, add) => {
      const col = name.trim();
      if (!col) return;
      for (const id of ids) {
        const list = current(id).collections;
        const next = add ? (list.includes(col) ? list : [...list, col]) : list.filter((c) => c !== col);
        overrides.set(id, { ...current(id), collections: next });
      }
      emit();
    },
    setCollectionLayout: async (order, styles) => {
      collectionOrder = [...order];
      collectionStyles = { ...styles };
      emit();
    },
    saveSmartCollection: async (col) => {
      const id = col.id.trim() || `smart:${Date.now()}`;
      const name = col.name.trim();
      if (!name) throw new Error(t('Nom de collection requis'));
      const clean: SmartCollection = { id, name, rules: sanitizeSmartRules(col.rules) };
      const idx = smartCollections.findIndex((c) => c.id === id);
      smartCollections = idx >= 0 ? smartCollections.map((c, i) => (i === idx ? clean : c)) : [...smartCollections, clean];
      emit();
    },
    deleteSmartCollection: async (id) => {
      const removed = smartCollections.find((c) => c.id === id);
      if (!removed) return;
      smartCollections = smartCollections.filter((c) => c.id !== id);
      collectionOrder = collectionOrder.filter((n) => n !== removed.name);
      const { [removed.name]: _gone, ...rest } = collectionStyles;
      collectionStyles = rest;
      emit();
    },
    setFullScreen: async (on) => {
      try {
        if (on && !document.fullscreenElement && document.documentElement.requestFullscreen) {
          await document.documentElement.requestFullscreen();
          return true;
        }
        if (!on && document.fullscreenElement && document.exitFullscreen) {
          await document.exitFullscreen();
          return false;
        }
      } catch {
        // Ignoré si le navigateur refuse le plein écran hors geste utilisateur
      }
      return Boolean(document.fullscreenElement);
    },
    getSalonInfo: async () => ({
      sunshineInstalled: true,
      sunshinePath: 'C:\\Program Files\\Sunshine\\sunshine.exe',
      launchCommand: t('"C:\\Program Files\\ArcadeX\\ArcadeX.exe" --salon'),
      platform: 'win32',
    }),
    getGameBarStatus: async () => ({ supported: true, disabled: demoGameBarDisabled }),
    setGameBarDisabled: async (disabled) => {
      demoGameBarDisabled = disabled === true;
      return { supported: true, disabled: demoGameBarDisabled };
    },
    onEnterSalon: () => () => undefined,
    getTelemetry: async (): Promise<TelemetrySnapshot> => {
      const w = typeof window !== 'undefined' ? Math.round((window.screen?.width || window.innerWidth || 1920) * (window.devicePixelRatio || 1)) : 1920;
      const h = typeof window !== 'undefined' ? Math.round((window.screen?.height || window.innerHeight || 1080) * (window.devicePixelRatio || 1)) : 1080;
      return {
        ts: new Date().toISOString(),
        display: {
          width: w,
          height: h,
          scaleFactor: typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
          refreshRateHz: 60,
          fullScreen: typeof document !== 'undefined' && Boolean(document.fullscreenElement),
        },
        system: {
          cpuPercent: 18,
          ramUsedBytes: 11.4 * 1024 ** 3,
          ramTotalBytes: 32 * 1024 ** 3,
          ramPercent: 36,
          gpu: {
            name: t('NVIDIA GeForce RTX (démo)'),
            utilizationPercent: 24,
            temperatureC: 54,
            vramUsedMb: 2840,
            vramTotalMb: 12288,
          },
        },
        streaming: {
          sunshineInstalled: true,
          sunshineRunning: true,
          sunshineSessionActive: false,
          localLatencyMs: 0.6,
          networkType: 'ethernet',
        },
      };
    },
    getDiagnosticState: async () => ({ ...demoDiagState }),
    startDiagnosticRecording: async (category, clientSample) => {
      demoDiagState = {
        recording: true,
        startedAt: new Date().toISOString(),
        category,
        sampleCount: clientSample ? 1 : 0,
      };
      demoDiagSamples = clientSample ? [clientSample] : [];
      return { ...demoDiagState };
    },
    pushDiagnosticSample: async (sample) => {
      if (demoDiagState.recording) {
        demoDiagSamples.push(sample);
        demoDiagState = { ...demoDiagState, sampleCount: demoDiagSamples.length };
      }
    },
    stopDiagnosticRecording: async (note) => {
      const started = demoDiagState.startedAt ? Date.parse(demoDiagState.startedAt) : Date.now();
      const durationSec = Math.max(1, Math.round((Date.now() - started) / 1000));
      const cat = demoDiagState.category;
      const count = Math.max(1, demoDiagSamples.length);
      demoDiagState = { recording: false, startedAt: null, category: 'lag', sampleCount: 0 };
      const now = new Date().toISOString();
      const id = `diag-demo-${Date.now()}`;
      const summary: DiagnosticReportSummary = {
        id,
        fileName: `${id}.md`,
        createdAt: now,
        category: cat,
        ...(note?.trim() ? { note: note.trim() } : {}),
        durationSec,
        sampleCount: count,
        summaryText: `# Rapport de diagnostic ArcadeX — ${id}\n- Catégorie : ${cat}\n- Durée : ${durationSec} s (${count} relevés)${note?.trim() ? `\n- Note : ${note.trim()}` : ''}`,
      };
      demoDiagReports = [summary, ...demoDiagReports];
      return summary;
    },
    captureDiagnosticReport: async (input) => {
      const now = new Date().toISOString();
      const id = `diag-demo-${Date.now()}`;
      const summary: DiagnosticReportSummary = {
        id,
        fileName: `${id}.md`,
        createdAt: now,
        category: input.category,
        ...(input.note?.trim() ? { note: input.note.trim() } : {}),
        durationSec: 0,
        sampleCount: 1,
        summaryText: `# Rapport de diagnostic ArcadeX — ${id}\n- Catégorie : ${input.category}\n- Capture instantanée${input.note?.trim() ? `\n- Note : ${input.note.trim()}` : ''}`,
      };
      demoDiagReports = [summary, ...demoDiagReports];
      return summary;
    },
    listDiagnosticReports: async () => [...demoDiagReports],
    deleteDiagnosticReport: async (id) => {
      demoDiagReports = demoDiagReports.filter((r) => r.id !== id);
      return [...demoDiagReports];
    },
    openDiagnosticsFolder: () => simulated('openDiagnosticsFolder'),
    chooseBackupFolder: async () => {
      systemPrefs = { ...systemPrefs, backupFolder: '\\\\ServeurMaison\\Backups\\ArcadeX' };
      return { ...systemPrefs };
    },
    getGameSaves: async (id) => demoSaveInfo(id),
    chooseGameSavePath: async (id) => {
      const g = DEMO_GAMES.find((x) => x.id === id);
      customSavePaths.set(id, `C:\\Users\\Démo\\Documents\\My Games\\${g?.title ?? id}`);
      return demoSaveInfo(id);
    },
    clearGameSavePath: async (id) => {
      customSavePaths.delete(id);
      return demoSaveInfo(id);
    },
    backupGameSaves: async (id) => {
      const info = demoSaveInfo(id);
      if (!info.backupRoot) throw new Error(t('Choisis d’abord un dossier de sauvegarde global dans les Réglages.'));
      if (!info.savePath) throw new Error(t('Dossier de sauvegarde du jeu introuvable. Sélectionne-le manuellement.'));
      const now = new Date();
      const pad = (n: number) => String(n).padStart(2, '0');
      const bid = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
      const list = demoBackups.get(id) ?? [];
      demoBackups.set(id, [
        { id: bid, createdAt: now.toISOString(), sizeBytes: 196_608, fileCount: 5, sourcePath: info.savePath },
        ...list,
      ]);
      return demoSaveInfo(id);
    },
    restoreGameSaves: async (id, backupId, options) => {
      const info = demoSaveInfo(id);
      const target = info.backups.find((b) => b.id === backupId);
      if (!target) throw new Error(t('Sauvegarde introuvable.'));
      if (!info.savePath) throw new Error(t('Choisis d’abord le dossier de sauvegarde du jeu pour restaurer.'));
      if (target.incomplete && !options?.allowIncomplete) {
        throw new Error(t('Cette copie est incomplète (sauvegarde interrompue) : des fichiers peuvent manquer.'));
      }
      const now = new Date();
      const pad = (n: number) => String(n).padStart(2, '0');
      const bid = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}-safe`;
      const list = demoBackups.get(id) ?? [];
      demoBackups.set(id, [
        { id: bid, createdAt: now.toISOString(), sizeBytes: 184_320, fileCount: 4, sourcePath: info.savePath ?? undefined, note: t('Avant restauration') },
        ...list,
      ]);
      return demoSaveInfo(id);
    },
    deleteGameSaveBackup: async (id, backupId) => {
      const list = (demoBackups.get(id) ?? []).filter((b) => b.id !== backupId);
      demoBackups.set(id, list);
      return demoSaveInfo(id);
    },
    openGameSaveFolder: (id) => simulated('openGameSaveFolder', id),
    getSettings: async () => ({ ...state }),
    saveSteam: async ({ profile }) => {
      state = { ...state, steam: { configured: true, steamId: profile, personaName: profile || t('Démo') } };
      return { ...state };
    },
    epicLogin: async () => {
      state = { ...state, epic: { loggedIn: true, displayName: t('Démo') } };
      return { ...state };
    },
    epicLoginWithCode: async () => {
      state = { ...state, epic: { loggedIn: true, displayName: t('Démo') } };
      return { ...state };
    },
    epicLogout: async () => {
      state = { ...state, epic: { loggedIn: false } };
      return { ...state };
    },
    saveIgdb: async () => {
      state = { ...state, igdb: { configured: true } };
      return { ...state };
    },
    saveSteamGridDb: async (apiKey) => {
      state = { ...state, steamgriddb: { configured: apiKey.trim() !== '' } };
      return { ...state };
    },
    saveItadKey: async (apiKey) => {
      state = { ...state, itad: { configured: apiKey.trim() !== '' } };
      return { ...state };
    },
    storeSearch: async (query) => {
      const res = demoStoreSearch(query);
      if (state.itad?.configured) return res;
      return {
        status: 'ok',
        games: res.games.map((g) => ({
          ...g,
          best: g.best && demoNoExactPrice(g.best.shop) ? { ...g.best, estimated: true } : g.best,
          ...(g.historyLow != null ? { historyLowEstimated: true } : {}),
        })),
      };
    },
    storeDetails: async (id) => {
      const detail = demoStoreDetails(id);
      if (state.itad?.configured) return detail;
      return {
        ...detail,
        offers: detail.offers.map((o) => (demoNoExactPrice(o.shop) ? { ...o, estimated: true } : o)),
        ...(detail.historyLow ? { historyLow: { ...detail.historyLow, estimated: true } } : {}),
      };
    },
    storeShops: async () => [...DEMO_STORE_SHOPS],
    storeDeals: async (query) => {
      const page = demoStoreDeals(query);
      if (state.itad?.configured) return { ...page, source: 'itad' };
      return {
        ...page,
        status: 'ok',
        source: 'cheapshark',
        games: page.games.map((g) => ({
          ...g,
          best: g.best && demoNoExactPrice(g.best.shop) ? { ...g.best, estimated: true } : g.best,
          ...(g.historyLow != null ? { historyLowEstimated: true } : {}),
        })),
      };
    },
    storeFriendDeals: async () => {
      if (systemPrefs.showFriends === false) return { status: 'no-friends', games: [] };
      const res = demoStoreFriendDeals();
      if (state.itad?.configured) return res;
      return {
        status: 'ok',
        games: res.games.map((g) => ({
          ...g,
          best: g.best && demoNoExactPrice(g.best.shop) ? { ...g.best, estimated: true } : g.best,
          ...(g.historyLow != null ? { historyLowEstimated: true } : {}),
        })),
      };
    },
    storeFreeGames: async () => {
      const res = demoStoreFreeGames();
      if (state.itad?.configured) return res;
      return {
        status: 'ok',
        hasGamerPower: true,
        games: res.games.map((g) =>
          g.shop !== 'Epic Games Store' && typeof g.regular === 'number' && g.regular > 0
            ? { ...g, regularEstimated: true }
            : g,
        ),
      };
    },
    storeBundles: async () => demoStoreBundles(),
    getStoreFreeState: () => demoFreeState.get(),
    setStoreReminderLead: (lead) => demoFreeState.setLead(lead),
    toggleStoreReminder: (input) => demoFreeState.toggleReminder(input),
    markStoreFreeClaimed: (input) => demoFreeState.markClaimed(input),
    unmarkStoreFreeClaimed: (id) => demoFreeState.unmarkClaimed(id),
    setDemo: async (on) => {
      state = { ...state, demo: on };
      emit();
      return { ...state };
    },
    clearCache: async () => undefined,
    getSystemPrefs: async () => ({ ...systemPrefs }),
    setSystemPrefs: async (patch) => {
      systemPrefs = { ...systemPrefs, ...patch, supported: true };
      if (isLanguage(patch.language)) {
        try {
          globalThis.localStorage?.setItem(DEMO_LANGUAGE_KEY, patch.language);
        } catch {
          /* stockage indisponible */
        }
      }
      if (patch.showFriends !== undefined) {
        const s = friendsSnapshot();
        friendsListeners.forEach((l) => l(s));
      }
      return { ...systemPrefs };
    },
    getAppUpdate: async () => ({ ...appUpdateState() }),
    checkAppUpdate: async () => ({ ...appUpdateState() }),
    downloadAppUpdate: async () => {
      if (appUpdateState().status === 'available') await simulateDownload();
    },
    installAppUpdate: () => simulated('installAppUpdate'),
    onAppUpdate(cb) {
      appUpdateListeners.add(cb);
      return () => {
        appUpdateListeners.delete(cb);
      };
    },
    onNotice: () => () => undefined,
    getFriends: async () => friendsSnapshot(),
    refreshFriends: async () => friendsSnapshot(),
    getFriendsForGame: async (appId, withAchievements) =>
      systemPrefs.showFriends === false ? { status: 'unavailable', owners: [], privateCount: 0 } : demoFriendsForGame(appId, withAchievements),
    // Synchro : l'aperçu web n'a pas de dossier ; un dossier fictif montre les états.
    getSync: async () => ({ ...syncState }),
    chooseSyncFolder: async () => {
      syncState = { status: 'ok', folder: t('C:\\Users\\Démo\\OneDrive\\ArcadeX'), lastSyncAt: new Date().toISOString(), otherDevice: t('MacBook de démo') };
      syncListeners.forEach((l) => l({ ...syncState }));
      return { ...syncState };
    },
    syncNow: async () => {
      if (syncState.folder) syncState = { ...syncState, status: 'ok', lastSyncAt: new Date().toISOString() };
      syncListeners.forEach((l) => l({ ...syncState }));
      return { ...syncState };
    },
    stopSync: async () => {
      syncState = { status: 'off' };
      syncListeners.forEach((l) => l({ ...syncState }));
      return { ...syncState };
    },
    onSyncChanged(cb) {
      syncListeners.add(cb);
      return () => {
        syncListeners.delete(cb);
      };
    },
    getFriendsOverview: async () => (systemPrefs.showFriends === false ? { status: 'unavailable', friends: [], events: [] } : demoFriendsOverview()),
    getFriendProfile: async (steamId) => (systemPrefs.showFriends === false ? null : demoFriendProfile(steamId)),
    getFriendProfileExtras: async (steamId, myAppIds, part) => {
      const d = demoFriendProfileExtras(steamId, myAppIds);
      return part === 'genres' ? { genres: d.genres, achievements: {} } : { genres: {}, achievements: d.achievements };
    },
    getFriendLinks: async () => friendLinks,
    getXboxStatus: async () => xboxStatus(),
    xboxLogin: async () => {
      xboxSignedOut = false;
      return xboxStatus();
    },
    xboxLogout: async () => {
      xboxSignedOut = true;
      return xboxStatus();
    },
    getXboxFriends: async () =>
      xboxSignedOut ? { state: 'signed-out', friends: [], updatedAt: null, demo: true } : { state: 'ok', friends: DEMO_XBOX_FRIENDS, updatedAt: DEMO_XBOX_STATUS.updatedAt, demo: true },
    getXboxFriendProfile: async (xuid) => (xboxSignedOut ? null : demoXboxProfile(xuid)),
    setFriendLinks: async (list) => {
      friendLinks = cleanFriendLinks(list);
      return friendLinks;
    },
    onFriendsChanged(cb) {
      friendsListeners.add(cb);
      return () => {
        friendsListeners.delete(cb);
      };
    },
    cancelUpdate: async () => undefined,
    pauseUpdate: async (id) => {
      const g = demoGames().find((x) => x.id === id);
      if (g?.update) {
        demoUpdateOverrides.set(id, { ...g.update, status: 'paused', bytesPerSecond: undefined, diskBytesPerSecond: undefined });
        if (demoDownloads.activeGameId === id) {
          demoDownloads = { ...demoDownloads, activeGameId: undefined, networkBytesPerSecond: 0, diskBytesPerSecond: 0 };
        }
        emit();
      }
    },
    resumeUpdate: async (id) => {
      const g = demoGames().find((x) => x.id === id);
      if (g?.update) {
        demoUpdateOverrides.set(id, { ...g.update, status: 'downloading', phase: g.update.phase ?? 'downloading', bytesPerSecond: 42_500_000, diskBytesPerSecond: 64_200_000, error: undefined });
        demoDownloads = { ...demoDownloads, allPaused: false, activeGameId: id, networkBytesPerSecond: 42_500_000, diskBytesPerSecond: 64_200_000 };
        emit();
      }
    },
    prioritizeUpdate: async (id) => {
      const games = demoGames();
      for (const g of games) {
        if (g.id === id) {
          demoUpdateOverrides.set(id, { ...(g.update ?? { status: 'downloading' }), status: 'downloading', phase: 'downloading', queuePosition: 0, bytesPerSecond: 45_000_000, diskBytesPerSecond: 60_000_000 });
        } else if (g.update?.status === 'downloading') {
          demoUpdateOverrides.set(g.id, { ...g.update, status: 'queued', queuePosition: 1, bytesPerSecond: undefined, diskBytesPerSecond: undefined });
        }
      }
      demoDownloads = { ...demoDownloads, allPaused: false, activeGameId: id, networkBytesPerSecond: 45_000_000, diskBytesPerSecond: 60_000_000 };
      emit();
    },
    verifySteamFiles: (id) => simulated('verifySteamFiles', id),
    moveUpdateInQueue: async (id, direction) => {
      const g = demoGames().find((x) => x.id === id);
      if (g?.update) {
        const cur = g.update.queuePosition ?? 1;
        demoUpdateOverrides.set(id, { ...g.update, queuePosition: Math.max(0, cur + (direction === 'up' ? -1 : 1)) });
        emit();
      }
    },
    removeUpdateFromQueue: async (id) => {
      const g = demoGames().find((x) => x.id === id);
      if (g?.update) {
        demoUpdateOverrides.set(id, { status: 'available', bytesTotal: g.update.bytesTotal });
        if (demoDownloads.activeGameId === id) {
          demoDownloads = { ...demoDownloads, activeGameId: undefined, networkBytesPerSecond: 0, diskBytesPerSecond: 0 };
        }
        emit();
      }
    },
    pauseAllUpdates: async () => {
      for (const g of demoGames()) {
        if (g.update?.status === 'downloading' || g.update?.status === 'queued') {
          demoUpdateOverrides.set(g.id, { ...g.update, status: 'paused', bytesPerSecond: undefined, diskBytesPerSecond: undefined });
        }
      }
      demoDownloads = { ...demoDownloads, allPaused: true, activeGameId: undefined, networkBytesPerSecond: 0, diskBytesPerSecond: 0 };
      emit();
    },
    resumeAllUpdates: async () => {
      let picked: string | undefined;
      for (const g of demoGames()) {
        if (g.update?.status === 'paused') {
          if (!picked) {
            picked = g.id;
            demoUpdateOverrides.set(g.id, { ...g.update, status: 'downloading', phase: 'downloading', bytesPerSecond: 42_500_000, diskBytesPerSecond: 64_200_000 });
          } else {
            demoUpdateOverrides.set(g.id, { ...g.update, status: 'queued' });
          }
        }
      }
      demoDownloads = { ...demoDownloads, allPaused: false, activeGameId: picked, networkBytesPerSecond: picked ? 42_500_000 : 0, diskBytesPerSecond: picked ? 64_200_000 : 0 };
      emit();
    },
    setDownloadThrottling: async (suspended) => {
      demoDownloads = { ...demoDownloads, throttlingSuspended: suspended };
      emit();
    },
    setLaunchOnUpdateComplete: async (id) => {
      const g = demoGames().find((x) => x.id === id);
      if (g?.update) {
        demoUpdateOverrides.set(id, { ...g.update, launchOnComplete: !g.update.launchOnComplete });
        emit();
      }
    },
    clearFinishedUpdates: async () => {
      for (const g of demoGames()) {
        if (g.update?.finishedAt) {
          const { finishedAt: _f, ...rest } = g.update;
          demoUpdateOverrides.set(g.id, rest);
        }
      }
      emit();
    },
    setSteamDirectControl: async (enabled) => {
      demoDownloads = { ...demoDownloads, mode: enabled ? 'cef' : 'fallback', cefMarkerPresent: enabled };
      emit();
      return { cefMarkerPresent: enabled, connected: enabled };
    },
    onLibraryChanged(cb) {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    windowControl: (action) => console.info('[demo] windowControl', action),
    nativeWindowControls: () => false,
    // Aperçu web : `?platform=mac` (ou localStorage['steammm.demoPlatform'] = 'darwin') simule un Mac pour la QA.
    platform: () => (demoPlatform() === 'darwin' ? 'darwin' : 'web'),
    windowMaterialSupported: () => false,
    setWindowMaterial: () => undefined,
    setTitleBarSymbolColor: () => undefined,
    getWindowState: async () => ({ maximized: false, fullScreen: typeof document !== 'undefined' && Boolean(document.fullscreenElement) }),
    onWindowState: () => () => undefined,
    // Hors Electron : le zoom passe par la propriété CSS (appearance.ts) ; window.steammm est absent.
    setZoom: () => undefined,
  };
}

export const api: SteammmApi = window.steammm ?? createDemoApi();

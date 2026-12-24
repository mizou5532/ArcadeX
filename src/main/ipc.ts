import { BrowserWindow, dialog, ipcMain, nativeTheme, session, shell, type OpenDialogOptions } from 'electron';
import { isLanguage, setLanguage, t } from '@shared/i18n';
import type { AppUpdateState, ClientMetricsSample, DiagnosticCategory, DiagnosticRecordingState, DiagnosticReportInput, DiagnosticReportSummary, GameSaveInfo, SyncState, TelemetrySnapshot, FriendsOverview, FriendProfile, FriendProfileExtras, FriendsSnapshot, GameFriends, LaunchCommand, LibrarySnapshot, LinkedFriend, SmartCollection, SteammmApi, SystemPrefs, WishlistAddInput, WishlistSettings } from '@shared/types';
import { isArtKind } from './custom-art';
import { isMacCompatible } from '@shared/library';
import { hasExactCadPriceSource } from '@shared/store';
import { isStorePlatform } from '@shared/platforms';
import { EPIC_LOGIN_URL } from './epic/constants';
import { isAllowedExternalLink, isEpicLoginNavigation, isEpicRedirectUrl } from './navigation';
import { extractAuthCode } from './epic/auth';
import { getEpicFreeGames } from './epic/free-games';
import { getSteamSpecials } from './steam/specials';
import { detectSalonInfo, readGameBarGuideStatus, writeGameBarGuideDisabled } from './salon';
import { launchUrl, storeUrl, STEAM_DOWNLOADS_URL, STEAM_MAIN_URL, type LaunchAction } from './launcher';
import type { FriendProfileService } from './friend-profile-service';
import type { SyncService } from './sync-service';
import type { FriendsService } from './friends-service';
import type { LibraryService } from './library-service';
import type { SettingsService } from './settings-service';
import type { AppUpdateService } from './updater';
import type { WishlistService } from './wishlist-service';
import type { ItadLowService } from './itad';
import type { SaveBackupService } from './saves';
import type { DiagnosticsService } from './diagnostics';
import { applyWindowMaterial, sanitizeSymbolColor, usesNativeWindowControls } from './window-chrome';
import { storeLaunchCommand } from './stores/launch';
import { isAllowedManualPath, titleFromPath, type ManualGamesStore } from './stores/manual';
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
import type { StoreClaimInput, StoreDealsQuery, StoreReminderInput, StoreReminderLead } from '@shared/store';
import type { StoreService } from './store-service';
import type { ExchangeRateService } from './store-public';
import type { StoreRemindersStore } from './store-reminders';
import { isXboxLoginPage, redirectResult, XBOX_REDIRECT } from './xbox/auth';
import type { XboxService } from './xbox/service';

/** Démo sans clé : seulement Epic, EA, Blizzard sans vrai prix canadien (« Voir le prix »). */
const demoNoExactPrice = (shop: string) => !hasExactCadPriceSource(shop);

/** Boutique comparateur de prix et rappels des jeux gratuits. */
export interface StoreFeatureIpc {
  service?: StoreService;
  reminders?: StoreRemindersStore;
  fx?: ExchangeRateService;
}

/** N° 74 : connecteurs — exécution des commandes de lancement et jeux ajoutés à la main. */
export interface StoresIpc {
  /** Exécute une commande déjà vérifiée (adresse de lanceur, programme détaché, raccourci). */
  run(cmd: LaunchCommand): Promise<void>;
  manual: Pick<ManualGamesStore, 'add' | 'remove'>;
  platform: NodeJS.Platform;
}

const MANUAL_ID = /^manual:[0-9a-f]{12}$/;

type Handlers = { [K in keyof SteammmApi as ReturnType<SteammmApi[K]> extends Promise<unknown> ? K : never]: SteammmApi[K] };

const str = (v: unknown): string => {
  if (typeof v !== 'string') throw new Error('Argument invalide');
  return v;
};

const artKind = (v: unknown) => {
  if (!isArtKind(v)) throw new Error('Argument invalide');
  return v;
};

const DIAGNOSTIC_CATEGORIES: ReadonlySet<DiagnosticCategory> = new Set<DiagnosticCategory>([
  'lag',
  'controller',
  'display_audio',
  'launch',
  'network',
  'other',
]);

const diagnosticCategory = (v: unknown): DiagnosticCategory =>
  typeof v === 'string' && DIAGNOSTIC_CATEGORIES.has(v as DiagnosticCategory) ? (v as DiagnosticCategory) : 'other';

/**
 * Opens Epic's login page in a separate window and waits for the redirect page, whose body is
 * `{"redirectUrl":…,"authorizationCode":"…"}`. Closing the window first rejects.
 */
function captureEpicCode(parent: BrowserWindow | null): Promise<string> {
  return new Promise((resolve, reject) => {
    const win = new BrowserWindow({
      width: 560,
      height: 780,
      parent: parent ?? undefined,
      modal: parent !== null,
      autoHideMenuBar: true,
      title: t('Connexion à Epic Games'),
      backgroundColor: '#121212',
      webPreferences: { partition: 'epic-login', contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    let done = false;
    const check = async (): Promise<void> => {
      if (done || win.isDestroyed()) return;
      // #15 : le code n'est lu que sur la page de redirection d'Epic (hôte vérifié, pas seulement le chemin).
      if (!isEpicRedirectUrl(win.webContents.getURL())) return;
      try {
        const text: unknown = await win.webContents.executeJavaScript('document.body ? document.body.innerText : ""');
        const code = typeof text === 'string' ? extractAuthCode(text) : null;
        if (!code || done) return; // not logged in yet: Epic shows its form again
        done = true;
        resolve(code);
        win.close();
      } catch {
        /* page navigated away meanwhile */
      }
    };
    // #15 : la fenêtre ne quitte jamais le https (ni fichier local, ni lien vers une autre appli).
    const guard = (e: { url: string; preventDefault(): void }) => {
      if (!isEpicLoginNavigation(e.url)) e.preventDefault();
    };
    win.webContents.on('will-navigate', guard);
    win.webContents.on('will-redirect', guard);
    win.webContents.on('did-finish-load', () => void check());
    win.on('closed', () => {
      if (!done) reject(new Error(t('Connexion annulée')));
      done = true;
    });
    // Hors ligne, le chargement rejette : la fenêtre reste ouverte (page d'erreur du navigateur)
    // et la fermeture rejette proprement — jamais de rejet non géré.
    void win.loadURL(EPIC_LOGIN_URL).catch(() => undefined);
  });
}

/** Compte Xbox (spec 2026-12-07-connexion-xbox-riot) : ce que l'IPC utilise du service. */
export interface PlatformsIpc {
  xbox?: Pick<XboxService, 'ready' | 'status' | 'friends' | 'friendProfile'> & Partial<Pick<XboxService, 'loginUrl' | 'finishLogin' | 'logout'>>;
}

/** Session (cookies) de la fenêtre de connexion Microsoft, effacée par « Se déconnecter ». */
const XBOX_LOGIN_PARTITION = 'xbox-login';

/** xuid Xbox (chiffres) ou ami Xbox du mode démo. */
const isXuid = (v: unknown): v is string => typeof v === 'string' && /^(\d{1,20}|demo-x-[a-z]+)$/.test(v);

/**
 * Ouvre la connexion Microsoft dans une fenêtre à part et attend la redirection vers XBOX_REDIRECT
 * (interceptée : aucun serveur local). Fermer la fenêtre avant annule.
 */
function captureXboxCode(parent: BrowserWindow | null, url: string, state: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const win = new BrowserWindow({
      width: 520,
      height: 720,
      parent: parent ?? undefined,
      modal: parent !== null,
      autoHideMenuBar: true,
      title: t('Connexion à Xbox'),
      backgroundColor: '#121212',
      webPreferences: { partition: XBOX_LOGIN_PARTITION, contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    let done = false;
    const finish = (target: string): boolean => {
      const r = redirectResult(target, state);
      if (!r || done) return false;
      done = true;
      if ('code' in r) resolve(r.code);
      else reject(new Error(r.error === 'access_denied' ? t('Connexion annulée') : t('Connexion Xbox refusée. Réessaie.')));
      if (!win.isDestroyed()) win.close();
      return true;
    };
    // La page de retour est une vraie page de Microsoft : on ne bloque que la réponse finale (code ou erreur).
    win.webContents.session.webRequest.onBeforeRequest({ urls: [`${XBOX_REDIRECT}*`] }, (details, cb) => {
      const answer = redirectResult(details.url, state) !== null;
      cb({ cancel: answer });
      if (answer) finish(details.url);
    });
    // Seulement les pages de Microsoft et de Xbox : tout autre site est bloqué, et aucune fenêtre ne s'ouvre.
    const guard = (e: { preventDefault(): void }, target: string) => {
      if (finish(target) || !isXboxLoginPage(target)) e.preventDefault();
    };
    win.webContents.on('will-redirect', guard);
    win.webContents.on('will-navigate', guard);
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.on('closed', () => {
      if (!done) reject(new Error(t('Connexion annulée')));
      done = true;
    });
    if (!isXboxLoginPage(url)) {
      done = true;
      win.close();
      reject(new Error(t('Connexion Xbox refusée. Réessaie.')));
      return;
    }
    void win.loadURL(url).catch(() => undefined);
  });
}

/** Binds every SteammmApi method to the `steammm:<name>` channel. */
/** SteamID64 (17 chiffres) ou ami du mode démo. */
const isFriendId = (v: unknown): v is string => typeof v === 'string' && /^(\d{17}|demo-[a-z]+)$/.test(v);

export function registerIpc(
  service: LibraryService,
  settings: SettingsService,
  appUpdate: AppUpdateService,
  getWindow: () => BrowserWindow | null,
  system?: { get(): SystemPrefs; fresh(): SystemPrefs; update(patch: Partial<Omit<SystemPrefs, 'supported'>>): Promise<SystemPrefs> },
  friends?: FriendsService,
  profiles?: FriendProfileService,
  sync?: SyncService,
  onDiscordRpcChange?: () => void,
  wishlist?: WishlistService,
  itad?: ItadLowService,
  saves?: SaveBackupService,
  diagnostics?: DiagnosticsService,
  stores?: StoresIpc,
  platforms?: PlatformsIpc,
  storeFeature?: StoreFeatureIpc,
): void {
  const xbox = platforms?.xbox;
  const storeSvc = storeFeature?.service;
  const storeReminders = storeFeature?.reminders;
  const storeFx = storeFeature?.fx;
  const emptyFreeState = { lead: 'eve-19' as const, reminders: [], claimed: [] };
  const demoFree = createDemoFreeState();
  const notDemo = async (): Promise<void> => {
    // Demo games are not really owned: the renderer shows "Mode démo : action simulée".
    if ((await service.snapshot()).demo) throw new Error('demo');
  };

  const launch = async (id: string, action: LaunchAction): Promise<void> => {
    const game = await service.game(id);
    await notDemo();
    // Mac : un jeu Windows seulement ne peut ni s'installer ni se lancer (message côté rendu).
    if (process.platform === 'darwin' && (action === 'install' || action === 'play') && !game.installed && isMacCompatible(game) === false) throw new Error('windows-only');
    // Connecteurs : la commande du jeu (revérifiée) part au lanceur, au programme ou au raccourci.
    if (isStorePlatform(game.platform)) {
      const cmd = storeLaunchCommand(game, action);
      if (!stores) throw new Error('no-launch');
      return stores.run(cmd);
    }
    await shell.openExternal(launchUrl(game, action, { steamUpdate: system?.get().steamUpdateMode ?? 'direct' }));
  };

  /** Fichiers choisis dans la boîte « Ajouter un jeu… » : seuls eux peuvent devenir des jeux. */
  const chosenFiles = new Set<string>();
  // Première lecture des connecteurs, attendue une seule fois (voir getStoreStatus).
  let storesFirstLoad: Promise<unknown> | null = null;

  const emptyWishlist = { items: [], settings: { defaultDiscountThreshold: 50 }, updatedAt: null, alertCount: 0 };

  const handlers: Handlers = {
    getLibrary: () => service.snapshot(),
    refresh: () => service.refresh(),
    getGameDetails: (id) => service.details(str(id)),
    getEpicFreeGames: () => getEpicFreeGames(),
    getDiscountedDlcs: () => service.discountedDlcs(),
    getSteamSpecials: () => getSteamSpecials(),
    getHistoricalLows: (ids) =>
      itad && Array.isArray(ids) ? itad.getLows(ids.filter((x): x is string => typeof x === 'string')) : Promise.resolve({}),
    getWishlist: () => (wishlist ? wishlist.get() : Promise.resolve(emptyWishlist)),
    refreshWishlist: () => (wishlist ? wishlist.refresh() : Promise.resolve(emptyWishlist)),
    addWishlistItem: (input) => {
      if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Argument invalide');
      return wishlist ? wishlist.addItem(input as WishlistAddInput) : Promise.resolve(emptyWishlist);
    },
    removeWishlistItem: (id) => (wishlist ? wishlist.removeItem(str(id)) : Promise.resolve(emptyWishlist)),
    updateWishlistTarget: (id, targetPrice, targetDiscount) =>
      wishlist
        ? wishlist.updateTarget(
            str(id),
            targetPrice === null ? null : typeof targetPrice === 'number' ? targetPrice : null,
            targetDiscount === undefined ? undefined : targetDiscount === null ? null : typeof targetDiscount === 'number' ? targetDiscount : null,
          )
        : Promise.resolve(emptyWishlist),
    setWishlistSettings: (patch) => (wishlist ? wishlist.setSettings(patch as Partial<WishlistSettings>) : Promise.resolve(emptyWishlist)),
    openExternalUrl: async (raw) => {
      const u = str(raw);
      if (!isAllowedExternalLink(u)) throw new Error(t('Lien non autorisé'));
      await shell.openExternal(u);
    },
    play: async (id) => {
      const gid = str(id);
      // Lancement discret : Steam / le lanceur Epic ne passent pas au premier plan.
      if (service.playQuietly && (await service.playQuietly(gid))) {
        await service.markLaunched?.(gid);
        return;
      }
      await launch(gid, 'play');
      await service.markLaunched?.(gid);
    },
    install: async (id) => {
      const gid = str(id);
      await launch(gid, 'install');
      // Boîte de dialogue de Steam : Steam est réduit dès que le téléchargement commence.
      service.noteSteamDialogInstall?.(gid);
    },
    getInstallOptions: (id) => service.installOptions(str(id)),
    installInApp: async (id, libraryPath) => {
      const gid = str(id);
      const game = await service.game(gid);
      if (process.platform === 'darwin' && isMacCompatible(game) === false) throw new Error('windows-only');
      await service.installSteamInApp(gid, str(libraryPath));
    },
    update: async (id) => {
      const gid = str(id);
      const game = await service.game(gid);
      // N° 69 : jeux Epic mis à jour par Steammm (Legendary) si l'option est choisie ; la progression
      // arrive par les instantanés, l'appel rend la main tout de suite.
      // Un jeu du nouveau lanceur Epic (2026) n'a plus de fiche `.item` : Legendary ne peut pas le lier,
      // la mise à jour passe donc par le lanceur Epic lui-même.
      if (game.platform === 'epic' && !game.epic?.newLauncher && system?.get().epicUpdateMode === 'steammm' && service.canUpdateEpic) {
        void service.updateEpic(gid).catch((e: unknown) => {
          if (e instanceof Error && e.message === 'cancelled') return;
          send('steammm:toast', t('La mise à jour de {title} par ArcadeX a échoué. Réessaie, ou passe par le lanceur Epic (Réglages › Windows).', { title: game.title }));
        });
        return;
      }
      // Jeux Steam : file d'attente de Steammm (un jeu à la fois), Steam reste en arrière-plan et la
      // progression s'affiche dans le panneau. L'option « Ouvrir les téléchargements Steam » garde l'ancien comportement.
      if (game.platform === 'steam' && (system?.get().steamUpdateMode ?? 'direct') === 'direct') {
        if ((await service.snapshot()).demo) throw new Error('demo');
        const [result] = await service.updateSteam([gid]);
        return result;
      }
      await launch(gid, 'update');
    },
    cancelUpdate: async (id) => service.cancelEpicUpdate(str(id)),
    pauseUpdate: (id) => service.pauseUpdate(str(id)),
    resumeUpdate: (id) => service.resumeUpdate(str(id)),
    prioritizeUpdate: (id) => service.prioritizeUpdate(str(id)),
    verifySteamFiles: async (id) => {
      if ((await service.snapshot()).demo) throw new Error('demo');
      return service.verifySteamFiles(str(id));
    },
    moveUpdateInQueue: (id, direction) => {
      if (direction !== 'up' && direction !== 'down') throw new Error('Argument invalide');
      return service.moveUpdateInQueue(str(id), direction);
    },
    removeUpdateFromQueue: (id) => service.removeUpdateFromQueue(str(id)),
    pauseAllUpdates: () => service.pauseAllUpdates(),
    resumeAllUpdates: () => service.resumeAllUpdates(),
    setDownloadThrottling: (suspended) => service.setDownloadThrottling(suspended === true),
    setLaunchOnUpdateComplete: (id) => service.setLaunchOnUpdateComplete(str(id)),
    clearFinishedUpdates: () => service.clearFinishedUpdates(),
    setSteamDirectControl: (enabled, restartSteam) => service.setSteamDirectControl(enabled === true, restartSteam === true),
    uninstall: (id) => launch(str(id), 'uninstall'),
    startSteam: () => shell.openExternal(STEAM_MAIN_URL),
    openSteamDownloads: () => shell.openExternal(STEAM_DOWNLOADS_URL),
    openStorePage: async (id) => {
      const url = storeUrl(await service.game(str(id)));
      if (!url) throw new Error('no-store');
      await shell.openExternal(url);
    },
    getStoreStatus: async () => {
      // Avant la première lecture des connecteurs (démarrage), on attend l'actualisation qui les lit, une seule fois :
      // si elle échoue, l'état reste vide, et une actualisation par appel tournerait en boucle (chacune annonce un
      // changement de la bibliothèque, qui fait relire l'état par la carte des Réglages).
      if (!(await service.snapshot()).demo && service.storeStatus().length === 0) await (storesFirstLoad ??= service.refresh());
      return service.storeStatus();
    },
    setStoreEnabled: async (platform, enabled) => {
      if (!isStorePlatform(platform) || typeof enabled !== 'boolean') throw new Error('Argument invalide');
      await notDemo();
      if (!system) throw new Error(t('Non pris en charge'));
      await system.update({ stores: { [platform]: enabled } });
      await service.refreshAfterSettingsChange();
      return service.storeStatus();
    },
    chooseManualGame: async () => {
      await notDemo();
      if (!stores) return null;
      const win = getWindow();
      const opts: OpenDialogOptions = {
        title: t('Ajouter un jeu'),
        properties: ['openFile'],
        filters:
          stores.platform === 'darwin'
            ? [{ name: 'Applications', extensions: ['app'] }]
            : [{ name: t('Programmes et raccourcis'), extensions: ['exe', 'lnk', 'url'] }],
      };
      const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
      const file = r.canceled ? undefined : r.filePaths[0];
      if (!file) return null;
      if (!isAllowedManualPath(file, stores.platform)) throw new Error('manual-path-refused');
      chosenFiles.add(file);
      return { path: file, title: titleFromPath(file) };
    },
    addManualGame: async (input) => {
      if (typeof input !== 'object' || input === null) throw new Error('Argument invalide');
      const { title, path: file } = input as unknown as Record<string, unknown>;
      await notDemo();
      if (!stores) throw new Error(t('Non pris en charge'));
      // Seul un fichier choisi par l'utilisateur dans la boîte de dialogue (déjà vérifié) peut devenir un jeu.
      if (typeof file !== 'string' || !chosenFiles.has(file)) throw new Error('manual-path-refused');
      // Raccourci Windows : son programme sert au suivi du temps de jeu (jamais à le lancer).
      let target: string | undefined;
      if (stores.platform === 'win32' && /\.lnk$/i.test(file)) {
        try {
          target = shell.readShortcutLink(file).target || undefined;
        } catch {
          target = undefined;
        }
      }
      await stores.manual.add({ title: typeof title === 'string' ? title : '', path: file, ...(target ? { target } : {}) });
      await service.refreshAfterSettingsChange();
    },
    removeManualGame: async (id) => {
      const gid = str(id);
      if (!MANUAL_ID.test(gid)) throw new Error('Argument invalide');
      await notDemo();
      if (!stores) throw new Error(t('Non pris en charge'));
      await stores.manual.remove(gid);
      await service.refreshAfterSettingsChange();
    },
    openFolder: async (id) => {
      const game = await service.game(str(id));
      if (!game.installPath) throw new Error(t("Ce jeu n'est pas installé."));
      // Carte 22 : sur Mac, « ouvrir » une appli (.app) la lance ; on la montre plutôt dans le Finder.
      if ((stores?.platform ?? process.platform) === 'darwin' && /\.app\/?$/i.test(game.installPath)) {
        shell.showItemInFolder(game.installPath);
        return;
      }
      const err = await shell.openPath(game.installPath);
      if (err) throw new Error(err);
    },
    setFavorite: (id, favorite) => service.setFavorite(str(id), favorite === true),
    setHidden: (id, hidden) => service.setHidden(str(id), hidden === true),
    setCollections: (id, collections) => {
      if (!Array.isArray(collections)) throw new Error('Argument invalide');
      return service.setCollections(str(id), collections.map(str));
    },
    setGameNote: (id, patch) => {
      if (typeof patch !== 'object' || patch === null) throw new Error('Argument invalide');
      const p = patch as Record<string, unknown>;
      const clean: Record<string, unknown> = {};
      if ('status' in p) clean.status = typeof p.status === 'string' ? p.status : null;
      if ('rating' in p) clean.rating = typeof p.rating === 'number' ? p.rating : null;
      if ('note' in p) clean.note = typeof p.note === 'string' ? p.note : null;
      return service.setGameNote(str(id), clean);
    },
    setGamePurchase: (id, purchase) => {
      if (purchase === null) return service.setGamePurchase(str(id), null);
      if (typeof purchase !== 'object') throw new Error('Argument invalide');
      const p = purchase as unknown as Record<string, unknown>;
      return service.setGamePurchase(str(id), {
        paidPrice: typeof p.paidPrice === 'number' ? p.paidPrice : null,
        purchasedAt: typeof p.purchasedAt === 'string' ? p.purchasedAt : null,
      });
    },
    setGameLinks: (id, links) => service.setGameLinks(str(id), links),
    setGameJournal: (id, entries) => service.setGameJournal(str(id), entries),
    setGameTodos: (id, todos) => service.setGameTodos(str(id), todos),
    setCustomArt: (id, kind, url) => service.setCustomArt(str(id), artKind(kind), url === null ? null : str(url)),
    uploadCustomArt: (id, kind, dataUrl) => service.uploadCustomArt(str(id), artKind(kind), str(dataUrl)),
    searchCustomArt: (id, kind) => service.searchCustomArt(str(id), artKind(kind)),
    reportMissingArt: async (id, kind) => {
      if (kind !== 'cover' && kind !== 'hero') throw new Error('Argument invalide');
      void service.reportMissingArt(str(id), kind);
    },
    renameCollection: (from, to) => service.renameCollection(str(from), str(to)),
    deleteCollection: (name) => service.deleteCollection(str(name)),
    editCollection: (ids, name, add) => {
      if (!Array.isArray(ids)) throw new Error('Argument invalide');
      return service.editCollection(ids.map(str), str(name), add === true);
    },
    setCollectionLayout: (order, styles) => {
      if (!Array.isArray(order) || typeof styles !== 'object' || styles === null) throw new Error('Argument invalide');
      const clean: Record<string, { color?: string }> = {};
      for (const [name, st] of Object.entries(styles as Record<string, unknown>)) {
        const color = (st as { color?: unknown } | null)?.color;
        if (typeof color === 'string') clean[name] = { color };
      }
      return service.setCollectionLayout(order.map(str), clean);
    },
    saveSmartCollection: (col) => {
      if (typeof col !== 'object' || col === null) throw new Error('Argument invalide');
      const c = col as unknown as Record<string, unknown>;
      return service.saveSmartCollection({
        id: str(c.id),
        name: str(c.name),
        rules: (typeof c.rules === 'object' && c.rules !== null ? c.rules : {}) as SmartCollection['rules'],
      });
    },
    deleteSmartCollection: (id) => service.deleteSmartCollection(str(id)),
    setFullScreen: async (on) => {
      const win = getWindow();
      if (!win) return false;
      win.setFullScreen(on === true);
      return win.isFullScreen();
    },
    getSalonInfo: async () => detectSalonInfo(process.execPath),
    getGameBarStatus: async () => readGameBarGuideStatus(),
    setGameBarDisabled: async (disabled) => writeGameBarGuideDisabled(disabled === true),
    chooseBackupFolder: async () => {
      if (!system) return null;
      const win = getWindow();
      const opts = {
        title: t('Dossier de sauvegarde des parties (disque local, cloud ou serveur maison)'),
        properties: ['openDirectory', 'createDirectory'] as ('openDirectory' | 'createDirectory')[],
      };
      const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
      if (r.canceled || !r.filePaths[0]) return null;
      return system.update({ backupFolder: r.filePaths[0] });
    },
    getGameSaves: async (id): Promise<GameSaveInfo> => {
      const gid = str(id);
      if (!saves) return { gameId: gid, backupRoot: system?.get().backupFolder ?? null, savePath: null, detectedPath: null, customPath: null, sourceExists: false, backups: [] };
      const game = await service.game(gid);
      return saves.getGameSaveInfo(game);
    },
    chooseGameSavePath: async (id) => {
      if (!saves) return null;
      const gid = str(id);
      const game = await service.game(gid);
      const win = getWindow();
      const opts = {
        title: t('Dossier de sauvegarde de {title}', { title: game.title }),
        properties: ['openDirectory', 'createDirectory'] as ('openDirectory' | 'createDirectory')[],
      };
      const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
      if (r.canceled || !r.filePaths[0]) return null;
      // N° 12 : pas de racine de disque, dossier système, dossier personnel ni données d'ArcadeX.
      await saves.checkSaveFolder(r.filePaths[0]);
      await saves.setCustomSavePath(gid, r.filePaths[0]);
      return saves.getGameSaveInfo(game);
    },
    clearGameSavePath: async (id) => {
      const gid = str(id);
      const game = await service.game(gid);
      if (!saves) return { gameId: gid, backupRoot: system?.get().backupFolder ?? null, savePath: null, detectedPath: null, customPath: null, sourceExists: false, backups: [] };
      await saves.setCustomSavePath(gid, null);
      return saves.getGameSaveInfo(game);
    },
    backupGameSaves: async (id) => {
      if (!saves) throw new Error(t('Non pris en charge'));
      const game = await service.game(str(id));
      return saves.backup(game);
    },
    restoreGameSaves: async (id, backupId, options) => {
      if (!saves) throw new Error(t('Non pris en charge'));
      const game = await service.game(str(id));
      const allowIncomplete = Boolean(options && typeof options === 'object' && options.allowIncomplete === true);
      return saves.restore(game, str(backupId), { allowIncomplete });
    },
    deleteGameSaveBackup: async (id, backupId) => {
      if (!saves) throw new Error(t('Non pris en charge'));
      const game = await service.game(str(id));
      return saves.remove(game, str(backupId));
    },
    openGameSaveFolder: async (id) => {
      if (!saves) throw new Error(t('Non pris en charge'));
      const game = await service.game(str(id));
      const info = await saves.getGameSaveInfo(game);
      if (!info.savePath || !info.sourceExists) throw new Error(t('Dossier de sauvegarde introuvable.'));
      const err = await shell.openPath(info.savePath);
      if (err) throw new Error(err);
    },
    getSettings: () => settings.getSettings(),
    saveSteam: async (input) => {
      const view = await settings.saveSteam({ apiKey: str(input?.apiKey), profile: str(input?.profile) });
      void friends?.refresh(true);
      return view;
    },
    epicLogin: async () => settings.epicLoginWithCode(await captureEpicCode(getWindow())),
    epicLoginWithCode: (code) => settings.epicLoginWithCode(str(code)),
    epicLogout: () => settings.epicLogout(),
    saveIgdb: (input) => settings.saveIgdb({ clientId: str(input?.clientId), clientSecret: str(input?.clientSecret) }),
    saveSteamGridDb: (apiKey) => settings.saveSteamGridDb(str(apiKey)),
    saveItadKey: (apiKey) => settings.saveItadKey(str(apiKey)),
    storeSearch: async (query) => {
      const q = str(query);
      if ((await service.snapshot()).demo) {
        const res = demoStoreSearch(q);
        return {
          ...res,
          games: res.games.map((g) => ({
            ...g,
            best: g.best && demoNoExactPrice(g.best.shop) ? { ...g.best, estimated: true } : g.best,
            ...(g.historyLow != null ? { historyLowEstimated: true } : {}),
          })),
        };
      }
      return storeSvc ? storeSvc.search(q) : { status: 'no-key', games: [] };
    },
    storeDetails: async (id, opts) => {
      const quick = !!(opts && typeof opts === 'object' && (opts as { quick?: unknown }).quick === true);
      const gid = str(id).trim();
      if (!gid || gid.length > 120) {
        return { status: 'error', id: gid.slice(0, 120), title: '', screenshots: [], tags: [], developers: [], publishers: [], reviews: [], offers: [], bundles: [] };
      }
      if ((await service.snapshot()).demo) {
        const detail = demoStoreDetails(gid);
        return {
          ...detail,
          offers: detail.offers.map((o) => (demoNoExactPrice(o.shop) ? { ...o, estimated: true } : o)),
          ...(detail.historyLow ? { historyLow: { ...detail.historyLow, estimated: true } } : {}),
        };
      }
      return storeSvc
        ? storeSvc.details(gid, { quick })
        : { status: 'no-key', id: gid, title: '', screenshots: [], tags: [], developers: [], publishers: [], reviews: [], offers: [], bundles: [] };
    },
    storeShops: async () => {
      if ((await service.snapshot()).demo) return [...DEMO_STORE_SHOPS];
      return storeSvc ? storeSvc.shops() : [];
    },
    storeDeals: async (query) => {
      const raw = (query && typeof query === 'object' ? query : {}) as StoreDealsQuery;
      const clean: StoreDealsQuery = {};
      if (Array.isArray(raw.shops)) clean.shops = raw.shops.filter((n): n is number => typeof n === 'number' && Number.isInteger(n) && n > 0).slice(0, 60);
      if (typeof raw.minCut === 'number' && Number.isFinite(raw.minCut)) clean.minCut = raw.minCut;
      if (typeof raw.offset === 'number' && Number.isFinite(raw.offset) && raw.offset >= 0) clean.offset = Math.floor(raw.offset);
      if ((await service.snapshot()).demo) {
        const page = demoStoreDeals(clean);
        return {
          ...page,
          source: 'cheapshark',
          games: page.games.map((g) => ({
            ...g,
            best: g.best && demoNoExactPrice(g.best.shop) ? { ...g.best, estimated: true } : g.best,
            ...(g.historyLow != null ? { historyLowEstimated: true } : {}),
          })),
        };
      }
      return storeSvc ? storeSvc.deals(clean) : { status: 'no-key', games: [], nextOffset: null };
    },
    storeFriendDeals: async () => {
      if ((await service.snapshot()).demo) {
        const res = demoStoreFriendDeals();
        return {
          ...res,
          games: res.games.map((g) => ({
            ...g,
            best: g.best && demoNoExactPrice(g.best.shop) ? { ...g.best, estimated: true } : g.best,
            ...(g.historyLow != null ? { historyLowEstimated: true } : {}),
          })),
        };
      }
      return storeSvc ? storeSvc.friendDeals() : { status: 'no-friends', games: [] };
    },
    storeFreeGames: async () => {
      if ((await service.snapshot()).demo) {
        const res = demoStoreFreeGames();
        return {
          ...res,
          hasGamerPower: true,
          games: res.games.map((g) =>
            g.shop !== 'Epic Games Store' && typeof g.regular === 'number' && g.regular > 0
              ? { ...g, regularEstimated: true }
              : g,
          ),
        };
      }
      return storeSvc ? storeSvc.freeGames() : { status: 'no-key', games: [] };
    },
    storeBundles: async () => {
      if ((await service.snapshot()).demo) return demoStoreBundles();
      return storeSvc ? storeSvc.bundles() : { status: 'no-key', bundles: [] };
    },
    getStoreFreeState: async () => {
      if ((await service.snapshot()).demo) return demoFree.get();
      return storeReminders ? storeReminders.get() : emptyFreeState;
    },
    setStoreReminderLead: async (lead) => {
      const l = str(lead);
      if (l !== 'eve-19' && l !== '24h' && l !== '6h') throw new Error('Argument invalide');
      if ((await service.snapshot()).demo) return demoFree.setLead(l as StoreReminderLead);
      return storeReminders ? storeReminders.setLead(l as StoreReminderLead) : emptyFreeState;
    },
    toggleStoreReminder: async (input) => {
      if (!input || typeof input !== 'object') throw new Error('Argument invalide');
      const r = input as unknown as Record<string, unknown>;
      const clean: StoreReminderInput = {
        id: str(r.id),
        title: str(r.title),
        shop: str(r.shop),
        url: str(r.url),
        ...(typeof r.endsAt === 'string' || r.endsAt === null ? { endsAt: r.endsAt } : {}),
        ...(typeof r.startsAt === 'string' || r.startsAt === null ? { startsAt: r.startsAt } : {}),
        ...(r.upcoming === true ? { upcoming: true } : {}),
      };
      if ((await service.snapshot()).demo) return demoFree.toggleReminder(clean);
      return storeReminders ? storeReminders.toggleReminder(clean) : emptyFreeState;
    },
    markStoreFreeClaimed: async (input) => {
      if (!input || typeof input !== 'object') throw new Error('Argument invalide');
      const c = input as unknown as Record<string, unknown>;
      const clean: StoreClaimInput = {
        id: str(c.id),
        title: str(c.title),
        shop: str(c.shop),
        ...(typeof c.regular === 'number' && Number.isFinite(c.regular) ? { regular: c.regular } : {}),
        ...(typeof c.currency === 'string' ? { currency: c.currency } : {}),
      };
      if ((await service.snapshot()).demo) return demoFree.markClaimed(clean);
      return storeReminders ? storeReminders.markClaimed(clean) : emptyFreeState;
    },
    unmarkStoreFreeClaimed: async (id) => {
      const gid = str(id);
      if ((await service.snapshot()).demo) return demoFree.unmarkClaimed(gid);
      return storeReminders ? storeReminders.unmarkClaimed(gid) : emptyFreeState;
    },
    setDemo: async (on) => {
      const view = await settings.setDemo(on === true);
      void friends?.refresh(true);
      return view;
    },
    clearCache: async () => {
      await service.clearCache();
      await Promise.all([itad?.clearCache(), storeSvc?.clearCache(), wishlist?.clearCache(), storeFx?.clearCache()]);
    },
    getSystemPrefs: async () => ({
      // Affichage des Réglages : seul endroit qui redemande à Windows l'état du lancement au démarrage.
      ...(system?.fresh() ?? { launchAtStartup: false, closeToTray: false, notifications: false, supported: false }),
      epicUpdaterAvailable: service.canUpdateEpic,
    }),
    setSystemPrefs: async (patch) => {
      if (!system) throw new Error(t('Non pris en charge'));
      if (typeof patch !== 'object' || patch === null) throw new Error('Argument invalide');
      const p = patch as Record<string, unknown>;
      const clean: Partial<Omit<SystemPrefs, 'supported'>> = {};
      for (const k of ['launchAtStartup', 'closeToTray', 'notifications'] as const) if (typeof p[k] === 'boolean') clean[k] = p[k] as boolean;
      if (p.steamUpdateMode === 'direct' || p.steamUpdateMode === 'downloads') clean.steamUpdateMode = p.steamUpdateMode;
      if (p.epicUpdateMode === 'launcher' || p.epicUpdateMode === 'steammm') clean.epicUpdateMode = p.epicUpdateMode;
      if (typeof p.showFriends === 'boolean') clean.showFriends = p.showFriends;
      if (typeof p.showStore === 'boolean') clean.showStore = p.showStore;
      if (typeof p.discordRpc === 'boolean') clean.discordRpc = p.discordRpc;
      if (typeof p.autoPauseUpdates === 'boolean') clean.autoPauseUpdates = p.autoPauseUpdates;
      if (typeof p.autoSalonOnMoonlight === 'boolean') clean.autoSalonOnMoonlight = p.autoSalonOnMoonlight;
      if (p.backupFolder === null) clean.backupFolder = null;
      if (isLanguage(p.language)) clean.language = p.language;
      const before = system.get().language;
      const next = await system.update(clean);
      if (clean.language) setLanguage(clean.language);
      // Descriptions, genres, avis… sont refaits dans la nouvelle langue, en arrière-plan.
      if (clean.language && clean.language !== before) service.retryEnrichment?.();
      if (clean.showFriends !== undefined) void friends?.refresh(true);
      if (clean.discordRpc !== undefined) onDiscordRpcChange?.();
      if (clean.autoPauseUpdates !== undefined) service.syncAutoPauseUpdates();
      return next;
    },
    getAppUpdate: async () => appUpdate.state(),
    checkAppUpdate: () => appUpdate.check(),
    downloadAppUpdate: () => appUpdate.download(),
    installAppUpdate: () => appUpdate.install(),
    getWindowState: async () => ({
      maximized: getWindow()?.isMaximized() ?? false,
      fullScreen: getWindow()?.isFullScreen() ?? false,
    }),
    getFriends: async (): Promise<FriendsSnapshot> => friends?.snapshot() ?? { state: 'disabled', friends: [], updatedAt: null },
    refreshFriends: async (): Promise<FriendsSnapshot> => (friends ? friends.refresh() : { state: 'disabled', friends: [], updatedAt: null }),
    getSync: async (): Promise<SyncState> => sync?.snapshot() ?? { status: 'off' },
    chooseSyncFolder: async (): Promise<SyncState | null> => {
      if (!sync) return null;
      const win = getWindow();
      const opts = { title: t('Dossier de synchronisation (OneDrive, iCloud Drive, Dropbox…)'), properties: ['openDirectory', 'createDirectory'] as ('openDirectory' | 'createDirectory')[] };
      const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
      if (r.canceled || !r.filePaths[0]) return null;
      return sync.setFolder(r.filePaths[0]);
    },
    syncNow: async (): Promise<SyncState> => (sync ? sync.syncNow() : { status: 'off' }),
    stopSync: async (): Promise<SyncState> => (sync ? sync.setFolder(null) : { status: 'off' }),
    getFriendsOverview: async (): Promise<FriendsOverview> => friends?.overview() ?? { status: 'unavailable', friends: [], events: [] },
    getFriendProfile: async (steamId: unknown): Promise<FriendProfile | null> =>
      profiles && isFriendId(steamId) ? profiles.profile(steamId) : null,
    getFriendProfileExtras: async (steamId: unknown, myAppIds: unknown, part: unknown): Promise<FriendProfileExtras> =>
      profiles && isFriendId(steamId)
        ? profiles.profileExtras(steamId, Array.isArray(myAppIds) ? myAppIds.filter((x): x is string => typeof x === 'string' && /^\d+$/.test(x)).slice(0, 20_000) : [], part === 'genres' ? 'genres' : 'achievements')
        : { genres: {}, achievements: {} },
    getFriendLinks: async (): Promise<LinkedFriend[]> => service.friendLinks(),
    // La bibliothèque revérifie chaque fiche ; ici, seule une liste passe.
    setFriendLinks: async (list: unknown): Promise<LinkedFriend[]> => service.setFriendLinks(Array.isArray(list) ? list : []),
    getXboxStatus: async () => {
      if (!xbox) return { state: 'unavailable', updatedAt: null };
      await xbox.ready();
      return xbox.status();
    },
    xboxLogin: async () => {
      if (!xbox?.loginUrl || !xbox.finishLogin) return { state: 'unavailable', updatedAt: null };
      await xbox.ready();
      const login = xbox.loginUrl();
      if (!login) return xbox.status();
      const code = await captureXboxCode(getWindow(), login.url, login.state);
      return xbox.finishLogin(code, login.verifier);
    },
    xboxLogout: async () => {
      if (!xbox?.logout) return { state: 'unavailable', updatedAt: null };
      const status = await xbox.logout();
      // Sans ça, la fenêtre Microsoft resterait connectée : « Se connecter » reprendrait le même compte sans rien demander.
      await session.fromPartition(XBOX_LOGIN_PARTITION).clearStorageData().catch(() => undefined);
      return status;
    },
    getXboxFriends: async () => {
      if (!xbox) return { state: 'signed-out', friends: [], updatedAt: null };
      await xbox.ready();
      return xbox.friends();
    },
    getXboxFriendProfile: async (xuid: unknown) => (xbox && isXuid(xuid) ? xbox.friendProfile(xuid) : null),
    getFriendsForGame: async (appId: unknown, withAchievements: unknown): Promise<GameFriends> =>
      friends && typeof appId === 'string' && /^\d+$/.test(appId) ? friends.forGame(appId, withAchievements === true) : { status: 'unavailable', owners: [], privateCount: 0 },
    getTelemetry: async (): Promise<TelemetrySnapshot> => {
      if (diagnostics) return diagnostics.getTelemetry();
      return {
        ts: new Date().toISOString(),
        display: { width: 1920, height: 1080, scaleFactor: 1, refreshRateHz: null, fullScreen: false },
        system: { cpuPercent: null, ramUsedBytes: 0, ramTotalBytes: 0, ramPercent: 0 },
        streaming: { sunshineInstalled: false, sunshineRunning: false, sunshineSessionActive: false, localLatencyMs: null },
      };
    },
    getDiagnosticState: async (): Promise<DiagnosticRecordingState> =>
      diagnostics ? diagnostics.getState() : { recording: false, startedAt: null, category: 'lag', sampleCount: 0 },
    startDiagnosticRecording: async (category: unknown, clientSample?: unknown): Promise<DiagnosticRecordingState> => {
      const cat = diagnosticCategory(category);
      return diagnostics
        ? diagnostics.startRecording(cat, clientSample && typeof clientSample === 'object' ? (clientSample as ClientMetricsSample) : undefined)
        : { recording: false, startedAt: null, category: cat, sampleCount: 0 };
    },
    pushDiagnosticSample: async (sample: unknown): Promise<void> => {
      if (diagnostics && sample && typeof sample === 'object') {
        diagnostics.pushClientSample(sample as ClientMetricsSample);
      }
    },
    stopDiagnosticRecording: async (note?: unknown): Promise<DiagnosticReportSummary> => {
      if (!diagnostics) throw new Error('Service diagnostic indisponible');
      return diagnostics.stopRecording(typeof note === 'string' ? note : undefined);
    },
    captureDiagnosticReport: async (input: unknown): Promise<DiagnosticReportSummary> => {
      if (!diagnostics) throw new Error('Service diagnostic indisponible');
      const raw = (input && typeof input === 'object' ? input : {}) as Partial<DiagnosticReportInput>;
      return diagnostics.captureInstantReport({
        category: diagnosticCategory(raw.category),
        note: typeof raw.note === 'string' ? raw.note : undefined,
        clientSample: raw.clientSample,
        samples: Array.isArray(raw.samples) ? raw.samples : undefined,
      });
    },
    listDiagnosticReports: async (): Promise<DiagnosticReportSummary[]> =>
      diagnostics ? diagnostics.listReports() : [],
    deleteDiagnosticReport: async (id: unknown): Promise<DiagnosticReportSummary[]> =>
      diagnostics ? diagnostics.deleteReport(str(id)) : [],
    openDiagnosticsFolder: async (): Promise<void> => {
      if (!diagnostics) return;
      const dir = await diagnostics.diagnosticsDir();
      await shell.openPath(dir);
    },
  };

  for (const [name, fn] of Object.entries(handlers) as [string, (...args: unknown[]) => Promise<unknown>][]) {
    ipcMain.handle(`steammm:${name}`, (_e, ...args: unknown[]) => fn(...args));
  }

  ipcMain.on('steammm:windowControl', (e, action: unknown) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (!win) return;
    if (action === 'minimize') win.minimize();
    else if (action === 'maximize') {
      if (win.isMaximized()) win.unmaximize();
      else win.maximize();
    } else if (action === 'close') win.close();
  });

  ipcMain.on('steammm:titleBarSymbolColor', (e, color: unknown) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const symbolColor = sanitizeSymbolColor(color);
    // Couleur des symboles : boutons Windows seulement (les feux tricolores du Mac ont leurs couleurs).
    if (!win || !symbolColor || !usesNativeWindowControls(process.platform) || process.platform !== 'win32') return;
    try {
      win.setTitleBarOverlay({ color: '#00000000', symbolColor });
    } catch {
      /* fenêtre sans titleBarOverlay */
    }
  });

  ipcMain.on('steammm:windowMaterial', (e, material: unknown, dark: unknown) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    if (win) applyWindowMaterial(win, material, dark === true, nativeTheme);
  });

  const send = (channel: string, payload: unknown) => {
    const win = getWindow();
    if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
  };
  service.on('changed', (s: LibrarySnapshot) => send('steammm:libraryChanged', s));
  appUpdate.on('changed', (s: AppUpdateState) => send('steammm:appUpdate', s));
  friends?.on('changed', (s: FriendsSnapshot) => send('steammm:friendsChanged', s));
  sync?.on('changed', (s: SyncState) => send('steammm:syncChanged', s));
  sync?.on('notice', (m: string) => send('steammm:toast', m));
}

import { app, BrowserWindow, Menu, nativeImage, net, Notification, protocol, safeStorage, screen, shell, Tray } from 'electron';
import { autoUpdater } from 'electron-updater';
import { basename, dirname, join } from 'node:path';
import { access, mkdir, readdir, readFile, rename, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { constants as fsConstants } from 'node:fs';
import trayIconPath from '../../build/icon.png?asset';
import type { Game, LaunchCommand, LibrarySnapshot, SystemPrefs } from '@shared/types';
import { buildCsp, shouldApplyAppCsp } from '@shared/csp';
import { DEFAULT_LANGUAGE, getLanguage, onLanguageChange, setLanguage, t } from '@shared/i18n';
import { isStorePlatform } from '@shared/platforms';
import { CustomArtFiles } from './custom-art';
import { existsSync } from 'node:fs';
import { LegendaryUpdater } from './epic/legendary';
import { enrichGame } from './enrich';
import { loadEpicGames } from './epic/provider';
import { LocalScreenshotRegistry, readLocalEpicScreenshots } from './epic/screenshots';
import { IgdbClient } from './igdb/client';
import { ImageCache, manualRedirectFetch } from './image-cache';
import { registerIpc } from './ipc';
import { DiscordRpcService } from './discord-rpc';
import { WishlistService } from './wishlist-service';
import { ItadLowService } from './itad';
import { StoreService } from './store-service';
import { ExchangeRateService } from './store-public';
import { STORE_FEED_URL } from '@shared/store-feed';
import { StoreRemindersStore } from './store-reminders';
import { getEpicFreeGames } from './epic/free-games';
import { getSteamSpecials } from './steam/specials';
import { SaveBackupService } from './saves';
import { DiagnosticsService } from './diagnostics';
import { detectRunningSteamAppId, isSteamRunning, launchUrl, runningProcesses } from './launcher';
import { LibraryService } from './library-service';
import { decideNavigation, isExternalUrl } from './navigation';
import { SettingsService } from './settings-service';
import { findSteamPath, readLocalScreenshotFile } from './steam/local';
import { loadSteamGames } from './steam/provider';
import { Storage, writeFileAtomic } from './storage';
import { FriendsService } from './friends-service';
import { NICKNAMES_REFRESH_MS, SteamNicknameStore } from './steam-nicknames-store';
import { SyncService } from './sync-service';
import { hostname } from 'node:os';
import { FriendProfileService } from './friend-profile-service';
import { getBadges, getFriendList, getPlayerSummaries, getRecentlyPlayed, getSteamLevel, getStoreGenres } from './steam/friends-api';
import { getAchievements, getAppDetails, getOwnedGames, getPrices } from './steam/api';
import { AppUpdateService, packagedUpdater } from './updater';
import { MacSelfUpdater } from './mac-self-update';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { spawn, execFile } from 'node:child_process';
import { fetchJson } from './http';
import { finishedUpdates, HIDDEN_ARG, jumpListTasks, playArgFrom, recentPlayable, storeEnabled, SystemPrefsStore } from './system';
import { createStoreEnv } from './stores/env';
import { loadStoreGames } from './stores/index';
import { runLaunchCommand, storeLaunchCommand, type LaunchDeps } from './stores/launch';
import { ManualGamesStore, manualGameToGame } from './stores/manual';
import { XBOX_CLIENT_ID } from './xbox/client-id';
import { withXboxAccount } from './xbox/library';
import { XboxService } from './xbox/service';
import { detectSalonInfo, hasSalonArg } from './salon';
import { windowChromeOptions } from './window-chrome';
import { initialBounds, MIN_SIZE, WindowStateStore, type WindowState } from './window-state';
import { shouldPollNow } from './poll-throttle';

let mainWindow: BrowserWindow | null = null;
let cspInstalled = false;
/** N° 38 : vrai quand l'appli quitte (sinon « Fermer » peut seulement cacher la fenêtre). */
let quitting = false;
/** N° 38 : « Fermer » cache la fenêtre dans la zone de notification. */
let hideOnClose = (): boolean => false;
/** N° 38 : une seule instance ; un raccourci « Jouer à … » relancé passe par elle. */
const gotLock = app.requestSingleInstanceLock();
/** N° 10 : appelé quand la fenêtre reprend le focus (retour après une session de jeu). */
let onWindowFocus: (() => void) | null = null;

/** N° 9 : images servies depuis le cache disque (doit être déclaré avant `ready`). */
const IMAGE_SCHEME = 'steammm-img';
protocol.registerSchemesAsPrivileged([
  { scheme: IMAGE_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

function registerImageProtocol(
  getSteamPath: () => Promise<string | null>,
  customArt: CustomArtFiles,
  localShots: LocalScreenshotRegistry,
): void {
  const cache = new ImageCache({ dir: join(app.getPath('userData'), 'cache', 'images'), fetch: manualRedirectFetch((opts) => net.request(opts)) });
  void cache.prune();
  protocol.handle(IMAGE_SCHEME, async (request) => {
    const u = new URL(request.url);
    if (u.hostname === 'custom') {
      // N° 35 : image personnalisée choisie sur le PC.
      const file = await customArt.read(u.pathname.replace(/^\/+/, ''));
      if (!file) return new Response(null, { status: 404 });
      return new Response(new Uint8Array(file.body), {
        status: 200,
        headers: { 'content-type': file.contentType, 'access-control-allow-origin': '*', 'cache-control': 'no-cache' },
      });
    }
    if (u.hostname === 'localshot') {
      // N° 71 : capture locale Epic identifiée par jeton.
      const file = await localShots.read(u.pathname.replace(/^\/+/, ''));
      if (!file) return new Response(null, { status: 404 });
      return new Response(new Uint8Array(file.body), {
        status: 200,
        headers: { 'content-type': file.contentType, 'access-control-allow-origin': '*', 'cache-control': 'max-age=3600' },
      });
    }
    if (u.hostname === 'screenshot') {
      const sp = await getSteamPath().catch(() => null);
      if (!sp) return new Response(null, { status: 404 });
      const parts = u.pathname.replace(/^\/+/, '').split('/');
      if (parts.length !== 3) return new Response(null, { status: 400 });
      const [accountId, appId, rawName] = parts;
      let filename: string;
      try { filename = decodeURIComponent(rawName); } catch { return new Response(null, { status: 400 }); }
      const file = await readLocalScreenshotFile(sp, accountId, appId, filename);
      if (!file) return new Response(null, { status: 404 });
      return new Response(file.body, {
        status: 200,
        headers: { 'content-type': file.contentType, 'access-control-allow-origin': '*', 'cache-control': 'max-age=3600' },
      });
    }
    const target = u.searchParams.get('u') ?? '';
    const r = await cache.get(target);
    if (r.status !== 200 || !r.body) return new Response(null, { status: r.status });
    return new Response(r.body, {
      status: 200,
      headers: { 'content-type': r.contentType ?? 'application/octet-stream', 'access-control-allow-origin': '*', 'cache-control': 'max-age=31536000' },
    });
  });
}

function createWindow(store: WindowStateStore, saved: WindowState | null, startHidden = false, startInSalon = false): void {
  // N° 37 : reprend la taille, la position et l'état agrandi du dernier lancement.
  const start = initialBounds(saved, screen.getAllDisplays().map((d) => d.workArea));
  const win = new BrowserWindow({
    ...start.bounds,
    minWidth: MIN_SIZE.width,
    minHeight: MIN_SIZE.height,
    ...windowChromeOptions(process.platform),
    icon: trayIconPath,
    show: false,
    backgroundColor: '#07080c',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  mainWindow = win;
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null;
  });
  win.once('ready-to-show', () => {
    if (startHidden && !startInSalon) return; // lancé avec Windows : reste dans la zone de notification
    if (startInSalon) {
      win.show();
      win.setFullScreen(true);
      win.focus();
      return;
    }
    if (start.maximized) win.maximize();
    win.show();
  });
  const remember = () => {
    if (win.isDestroyed() || win.isMinimized() || win.isFullScreen()) return;
    store.saveSoon({ bounds: win.getNormalBounds(), maximized: win.isMaximized() });
  };
  win.on('resize', remember);
  win.on('move', remember);
  win.on('maximize', remember);
  win.on('unmaximize', remember);
  win.on('close', (e) => {
    remember();
    void store.flush();
    if (!quitting && hideOnClose()) {
      e.preventDefault();
      win.hide();
    }
  });
  win.on('focus', () => onWindowFocus?.());
  // N° 36 : icône « Agrandir » / « Restaurer » des boutons dessinés par l'appli (hors Windows).
  const sendState = () => {
    if (!win.isDestroyed()) win.webContents.send('steammm:windowState', { maximized: win.isMaximized() });
  };
  win.on('maximize', sendState);
  win.on('unmaximize', sendState);
  // External links open in the browser, never inside the app window (nor in a new one).
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isExternalUrl(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e) => {
    const decision = decideNavigation(win.webContents.getURL(), e.url);
    if (decision === 'allow') return;
    e.preventDefault();
    if (decision === 'external') void shell.openExternal(e.url);
  });
  if (startInSalon) {
    win.webContents.once('did-finish-load', () => {
      if (win.isDestroyed()) return;
      if (!win.isVisible()) win.show();
      if (!win.isFullScreen()) win.setFullScreen(true);
      win.focus();
    });
  }
  // P-3 : Content-Security-Policy sur la fenêtre principale (défense en profondeur ; ne touche pas Epic OAuth).
  const devUrl = process.env['ELECTRON_RENDERER_URL'];
  if (!cspInstalled) {
    cspInstalled = true;
    const cspHeader = buildCsp({ target: 'electron', isDev: Boolean(devUrl), includeFrameAncestors: true });
    win.webContents.session.webRequest.onHeadersReceived((details, callback) => {
      if (details.resourceType === 'mainFrame' && shouldApplyAppCsp(details.url, devUrl)) {
        callback({
          responseHeaders: {
            ...details.responseHeaders,
            'Content-Security-Policy': [cspHeader],
          },
        });
        return;
      }
      callback({ responseHeaders: details.responseHeaders });
    });
  }
  if (devUrl) {
    void win.loadURL(startInSalon ? `${devUrl}#/salon` : devUrl).catch(() => undefined);
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'), startInSalon ? { hash: '/salon' } : undefined).catch(() => undefined);
  }
}

/** The registry lookup spawns a process: remember the path once found. */
function cachedSteamPath(): () => Promise<string | null> {
  let found: string | null = null;
  return async () => (found ??= await findSteamPath());
}

/** Ramène la fenêtre au premier plan (icône, raccourci, seconde instance). */
function showMainWindow(): void {
  const win = mainWindow;
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  if (!win.isVisible()) win.show();
  win.focus();
}

/** Bascule directement la fenêtre en Mode salon plein écran (argument --salon ou session Moonlight). */
function enterSalonMode(): void {
  const win = mainWindow;
  if (!win || win.isDestroyed()) return;
  showMainWindow();
  win.setFullScreen(true);
  win.webContents.send('steammm:enterSalon');
  win.focus();
}

if (!gotLock) app.quit();
else app.whenReady().then(async () => {
  const windowStore = new WindowStateStore(app.getPath('userData'));
  const savedWindow = await windowStore.load();
  // Secrets are only ever stored encrypted (DPAPI on Windows, so this should not happen there).
  // Without OS encryption safeStorage throws: stored secrets read as empty (Steam / Epic / IGDB
  // look unconfigured, secrets.bin is left untouched) and saving them fails with an error shown
  // in the settings. There is deliberately no clear-text fallback.
  if (!safeStorage.isEncryptionAvailable()) {
    console.warn('[steammm] safeStorage: chiffrement indisponible, les identifiants ne peuvent pas être enregistrés.');
  }
  const storage = new Storage(app.getPath('userData'), {
    encrypt: (s) => safeStorage.encryptString(s),
    decrypt: (b) => safeStorage.decryptString(b),
  });
  const steamPath = cachedSteamPath();
  const customArt = new CustomArtFiles(join(app.getPath('userData'), 'custom-art'));
  // N° 69 : Legendary embarqué (appli installée sous Windows seulement).
  const legendaryExe = join(process.resourcesPath ?? '', 'legendary.exe');
  let tokenSource: (() => Promise<string | null>) | null = null;
  const epicUpdater = new LegendaryUpdater({
    exePath: app.isPackaged && process.platform === 'win32' && existsSync(legendaryExe) ? legendaryExe : null,
    configDir: join(app.getPath('userData'), 'legendary'),
    getAccessToken: () => (tokenSource ? tokenSource() : Promise.resolve(null)),
  });
  const localShots = new LocalScreenshotRegistry();
  let autoPausePref = () => true;
  // N° 74 : connecteurs (Xbox, Riot Games…) et jeux ajoutés à la main, relus à chaque actualisation
  // (registre lu une seule fois par actualisation) ; une plateforme coupée dans les Réglages n'est pas lue.
  const manualGames = new ManualGamesStore(app.getPath('userData'));
  let storePrefs: () => Pick<SystemPrefs, 'stores'> = () => ({});
  const fileExists = (p: string) => access(p).then(() => true, () => false);
  // Compte Xbox (spec 2026-12-07-connexion-xbox-riot) : caches dans cache/, effacés par « Vider le cache ».
  const cacheDir = join(app.getPath('userData'), 'cache');
  const readCacheFile = async (name: string): Promise<unknown> => JSON.parse(await readFile(join(cacheDir, name), 'utf8')) as unknown;
  const writeCacheFile = async (name: string, v: unknown): Promise<void> => {
    await mkdir(cacheDir, { recursive: true });
    await writeFile(join(cacheDir, `${name}.tmp`), JSON.stringify(v));
    await rename(join(cacheDir, `${name}.tmp`), join(cacheDir, name));
  };
  const xbox = new XboxService({
    clientId: XBOX_CLIENT_ID,
    readSecrets: () => storage.readSecrets(),
    writeSecrets: (s) => storage.writeSecrets(s),
    readCache: readCacheFile,
    writeCache: writeCacheFile,
    removeCache: async (prefix) => {
      const names = await readdir(cacheDir).catch(() => [] as string[]);
      await Promise.all(names.filter((n) => n.startsWith(prefix)).map((n) => rm(join(cacheDir, n), { force: true })));
    },
    isDemo: () => service.demoMode(),
    visible: () => !!mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && !mainWindow.isMinimized(),
    language: () => getLanguage(),
    onChange: () => service.refreshSoon(),
  });
  const loadStores = async () =>
    withXboxAccount(
      await loadStoreGames(createStoreEnv(), {
        enabled: (p) => storeEnabled(storePrefs(), p),
        manual: async () => Promise.all((await manualGames.list()).map(async (m) => manualGameToGame(m, await fileExists(m.path)))),
      }),
      await xbox.libraryData().catch(() => null),
    );
  const launchDeps: LaunchDeps = {
    openExternal: (url) => shell.openExternal(url),
    openPath: (p) => shell.openPath(p),
    spawn: (exe, args, opts) => spawn(exe, args, opts),
  };
  const runStoreCommand = (cmd: LaunchCommand) => runLaunchCommand(cmd, launchDeps);
  const service = new LibraryService({
    epicUpdater,
    customArtFiles: customArt,
    storage,
    loadSteam: loadSteamGames,
    loadEpic: loadEpicGames,
    enrich: enrichGame,
    igdbFactory: (creds) => new IgdbClient(creds),
    steamPath,
    readEpicScreenshots: (installPath, title) => readLocalEpicScreenshots(installPath, title, localShots),
    isSteamRunning: () => isSteamRunning(),
    runningSteamAppId: () => detectRunningSteamAppId(),
    runningProcesses: () => runningProcesses(),
    loadStores,
    autoPauseUpdates: () => autoPausePref(),
    forceDemo: process.env.STEAMMM_DEMO === '1',
  });
  tokenSource = () => service.freshEpicAccessToken();
  let clearItadCaches: (() => Promise<void>) | null = null;
  const settings = new SettingsService({
    storage,
    library: service,
    steamPath,
    legendaryLogout: () => epicUpdater.logout(),
    onItadKeyChange: () => clearItadCaches?.(),
  });
  // Self-update from GitHub Releases (public repo, no token): only the installed app has an
  // app-update.yml; in dev, autoUpdater is never even created.
  const appUpdate = new AppUpdateService({
    // Mac sans certificat Apple : mise à jour intégrée maison (.zip vérifié par SHA-256, remplacement, relance).
    updater:
      process.platform === 'darwin'
        ? app.isPackaged
          ? createMacSelfUpdater()
          : null
        : packagedUpdater(app.isPackaged, () => autoUpdater),
    currentVersion: app.getVersion(),
  });
  onWindowFocus = () => {
    void service.refreshIfStale(5 * 60_000);
    // A6 : une nouvelle version de Steammm publiée pendant que l'appli tourne apparaît au retour.
    void appUpdate.checkIfStale(30 * 60_000);
  };
  // N° 11 : les raccourcis sont gérés par l'interface ; le menu par défaut d'Electron (invisible dans
  // cette fenêtre sans cadre) ajouterait son propre zoom Ctrl+/- et Ctrl+R. Gardé en développement.
  // Mac : un menu d'application minimal est indispensable (Cmd C/V/X/A/Z dans les champs, Cmd Q/W/H).
  if (process.platform === 'darwin') {
    Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]));
  } else if (app.isPackaged) Menu.setApplicationMenu(null);
  registerImageProtocol(steamPath, customArt, localShots);
  // N° 38 : préférences système ; lancement au démarrage = élément de connexion de Windows.
  const loginArgs = [HIDDEN_ARG];
  const systemPrefs = new SystemPrefsStore(
    app.getPath('userData'),
    process.platform === 'win32' && app.isPackaged
      ? {
          get: () => app.getLoginItemSettings({ args: loginArgs }).openAtLogin,
          set: (on) => app.setLoginItemSettings({ openAtLogin: on, args: loginArgs }),
        }
      : process.platform === 'darwin' && app.isPackaged
        ? {
            // Mac : ouverture à la connexion (Réglages Système › Ouverture), sans argument.
            get: () => app.getLoginItemSettings().openAtLogin,
            set: (on) => app.setLoginItemSettings({ openAtLogin: on }),
          }
        : null,
  );
  const prefs = await systemPrefs.load();
  // Langue des menus, notifications et boîtes de dialogue du processus principal (absente = anglais).
  setLanguage(prefs.language ?? DEFAULT_LANGUAGE);
  storePrefs = () => systemPrefs.get();
  autoPausePref = () => systemPrefs.get().autoPauseUpdates !== false;
  hideOnClose = () => systemPrefs.get().closeToTray && tray !== null;
  // Amis Steam : présence (2 min, fenêtre visible), jeux des amis (24 h, cache disque), succès à la demande.
  const friendsCacheFile = join(app.getPath('userData'), 'cache', 'friends.json');
  const friendsHistoryFile = join(app.getPath('userData'), 'cache', 'friends-history.json');
  // Surnoms Steam (Contrôle direct) et noms donnés aux fiches d'amis Steam : nom affiché des amis.
  const nicknamesFile = join(app.getPath('userData'), 'cache', 'steam-nicknames.json');
  const nicknames = new SteamNicknameStore({
    read: () => service.readSteamNicknames(),
    readCache: async () => JSON.parse(await readFile(nicknamesFile, 'utf8')) as unknown,
    writeCache: async (v) => {
      await mkdir(dirname(nicknamesFile), { recursive: true });
      await writeFile(`${nicknamesFile}.tmp`, JSON.stringify(v));
      await rename(`${nicknamesFile}.tmp`, nicknamesFile);
    },
  });
  let steamCards: ReadonlyMap<string, string> = new Map();
  const friends = new FriendsService({
    names: () => ({ nicknames: nicknames.map(), cards: steamCards, found: nicknames.found() }),
    getSteam: async () => {
      const s = await storage.readSecrets();
      return s.steam ? { apiKey: s.steam.apiKey, steamId: s.steam.steamId } : null;
    },
    enabled: () => systemPrefs.get().showFriends !== false,
    isDemo: () => service.demoMode(),
    visible: () => !!mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && !mainWindow.isMinimized(),
    api: { getFriendList, getPlayerSummaries, getOwnedGames, getAchievements, getRecentlyPlayed },
    readCache: async () => JSON.parse(await readFile(friendsCacheFile, 'utf8')) as unknown,
    writeCache: async (v) => {
      await mkdir(dirname(friendsCacheFile), { recursive: true });
      await writeFile(`${friendsCacheFile}.tmp`, JSON.stringify(v));
      await rename(`${friendsCacheFile}.tmp`, friendsCacheFile);
    },
    readHistory: async () => JSON.parse(await readFile(friendsHistoryFile, 'utf8')) as unknown,
    writeHistory: async (v) => {
      await mkdir(dirname(friendsHistoryFile), { recursive: true });
      await writeFile(`${friendsHistoryFile}.tmp`, JSON.stringify(v));
      await rename(`${friendsHistoryFile}.tmp`, friendsHistoryFile);
    },
  });
  const genresFile = join(app.getPath('userData'), 'cache', 'store-genres.json');
  const profiles = new FriendProfileService({
    getSteam: async () => {
      const s = await storage.readSecrets();
      return s.steam ? { apiKey: s.steam.apiKey, steamId: s.steam.steamId } : null;
    },
    enabled: () => systemPrefs.get().showFriends !== false,
    isDemo: () => service.demoMode(),
    friends,
    api: { getPlayerSummaries, getSteamLevel, getBadges, getRecentlyPlayed, getOwnedGames, getFriendList, getStoreGenres: (appId) => getStoreGenres(appId) },
    readGenres: async () => JSON.parse(await readFile(genresFile, 'utf8')) as unknown,
    writeGenres: async (v) => {
      await mkdir(dirname(genresFile), { recursive: true });
      await writeFile(`${genresFile}.tmp`, JSON.stringify(v));
      await rename(`${genresFile}.tmp`, genresFile);
    },
  });
  const focusBeforeFriends = onWindowFocus;
  onWindowFocus = () => {
    focusBeforeFriends?.();
    void friends.refresh();
  };
  // Synchronisation PC ↔ Mac par un dossier cloud choisi dans les Réglages.
  const syncBaseFile = join(app.getPath('userData'), 'sync-base.json');
  // Écriture atomique (forcée sur le disque) ; dans un dossier cloud, OneDrive peut tenir le fichier ouvert
  // (EPERM / EBUSY) : writeFileAtomic réessaie, et supprime son fichier temporaire caché en cas d'échec.
  const writeAtomic = (file: string, text: string) => writeFileAtomic(file, text);
  const sync = new SyncService({
    getFolder: () => systemPrefs.get().syncFolder ?? null,
    setFolder: async (folder) => {
      await systemPrefs.update({ syncFolder: folder });
    },
    library: service,
    readFile: async (file) => {
      try {
        return await readFile(file, 'utf8');
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
        throw e;
      }
    },
    writeFile: writeAtomic,
    folderStatus: async (folder) => {
      try {
        return (await stat(folder)).isDirectory() ? 'ok' : 'missing';
      } catch (e) {
        const code = (e as NodeJS.ErrnoException).code;
        return code === 'EPERM' || code === 'EACCES' ? 'denied' : 'missing';
      }
    },
    readBase: async () => JSON.parse(await readFile(syncBaseFile, 'utf8')) as unknown,
    writeBase: (v) => writeAtomic(syncBaseFile, JSON.stringify(v)),
    device: hostname(),
  });
  sync.start();
  const focusBeforeSync = onWindowFocus;
  onWindowFocus = () => {
    focusBeforeSync?.();
    void sync.syncNow();
  };
  const discordRpc = new DiscordRpcService({
    enabled: () => systemPrefs.get().discordRpc === true,
  });
  const syncDiscordFromSnapshot = (s: LibrarySnapshot) => {
    if (s.demo || !s.activeSession) {
      void discordRpc.sync(null, null);
      return;
    }
    const activeGame = s.games.find((g) => g.id === s.activeSession!.gameId) ?? null;
    void discordRpc.sync(s.activeSession, activeGame);
  };
  const itadApiKey = async () => (await storage.readSecrets()).itad?.apiKey;
  const fx = new ExchangeRateService({
    cacheFile: join(app.getPath('userData'), 'cache', 'fx-usdcad.json'),
  });
  const itad = new ItadLowService({
    cacheFile: join(app.getPath('userData'), 'cache', 'itad-lows.json'),
    apiKey: itadApiKey,
    usdToCad: () => fx.getUsdToCad(),
  });
  const storeService = new StoreService({
    cacheFile: join(app.getPath('userData'), 'cache', 'store.json'),
    apiKey: itadApiKey,
    usdToCad: () => fx.getUsdToCad(),
    ownedTitles: async () => (await service.snapshot()).games.map((g) => g.title),
    ownedAppIds: async () => (await service.snapshot()).games.filter((g) => g.platform === 'steam').map((g) => g.platformId),
    friends: () => friends.ownedGamesIndex(),
    epicFree: () => getEpicFreeGames(),
    steamSpecials: () => getSteamSpecials(),
    // La fiche ouverte passe devant l'enrichissement de la bibliothèque (sinon jusqu'à 15 s d'attente).
    // Un petit lot de prix (une fiche) est urgent ; les gros lots (pages de soldes) restent dans la file.
    steamPrices: (ids) => getPrices(ids, undefined, undefined, { urgent: ids.length <= 10 }),
    steamDetails: (appId) => getAppDetails(appId, undefined, { urgent: true }),
    // Relais du serveur maison (STEAMMM_FEED_URL pour essayer un autre relais ; « off » pour s'en passer).
    feedUrl: process.env.STEAMMM_FEED_URL === 'off' ? '' : process.env.STEAMMM_FEED_URL || STORE_FEED_URL,
  });
  const storeReminders = new StoreRemindersStore(app.getPath('userData'));
  const wishlist = new WishlistService({
    dir: app.getPath('userData'),
    getSteamId: async () => (await storage.readSecrets()).steam?.steamId ?? null,
    isDemo: () => service.demoMode(),
    store: storeService,
    isStoreEnabled: () => systemPrefs.get().showStore !== false,
    shouldEnrichStoreOnGet: () => systemPrefs.get().showStore !== false && storeService.hasActivity,
  });
  clearItadCaches = async () => {
    await Promise.all([itad.clearCache(), storeService.clearCache(), wishlist.clearCache()]);
  };
  const saves = new SaveBackupService({
    userDataDir: app.getPath('userData'),
    getBackupRoot: () => systemPrefs.get().backupFolder ?? null,
    steamPath,
    steamId: async () => (await storage.readSecrets()).steam?.steamId,
  });
  const diagnostics = new DiagnosticsService({
    platformLines: () => xbox.diagnostics(),
    userDataDir: app.getPath('userData'),
    appVersion: app.getVersion(),
    execPath: process.execPath,
    getDisplayInfo: () => {
      const win = mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
      const disp = win ? screen.getDisplayMatching(win.getBounds()) : screen.getPrimaryDisplay();
      const scaleFactor = disp.scaleFactor || 1;
      const width = Math.round(disp.bounds.width * scaleFactor);
      const height = Math.round(disp.bounds.height * scaleFactor);
      const hz = typeof disp.displayFrequency === 'number' && disp.displayFrequency > 0 ? disp.displayFrequency : null;
      return {
        width,
        height,
        scaleFactor,
        refreshRateHz: hz,
        fullScreen: win ? win.isFullScreen() : false,
      };
    },
    getActiveGameTitle: async () => {
      const snap = await service.snapshot();
      if (!snap.activeSession) return undefined;
      return snap.games.find((g) => g.id === snap.activeSession!.gameId)?.title;
    },
  });
  registerIpc(
    service,
    settings,
    appUpdate,
    () => mainWindow,
    systemPrefs,
    friends,
    profiles,
    sync,
    () => {
      void service.snapshot().then(syncDiscordFromSnapshot);
    },
    wishlist,
    itad,
    saves,
    diagnostics,
    { run: runStoreCommand, manual: manualGames, platform: process.platform },
    { xbox },
    { service: storeService, reminders: storeReminders, fx },
  );
  const salonEnv = detectSalonInfo(process.execPath);
  const initialMoonlightActive =
    salonEnv.sunshineInstalled && prefs.autoSalonOnMoonlight !== false
      ? await diagnostics.isSunshineSessionActive().catch(() => false)
      : false;
  const startInSalon = hasSalonArg(process.argv) || initialMoonlightActive;
  const startHidden = process.argv.includes(HIDDEN_ARG) && prefs.closeToTray && !startInSalon;
  createWindow(windowStore, savedWindow, startHidden, startInSalon);

  // N° 38 : « Jouer à … » depuis la barre des tâches ou l'icône de notification.
  const play = async (id: string): Promise<void> => {
    try {
      const game = await service.game(id);
      if ((await service.snapshot()).demo) return;
      if (isStorePlatform(game.platform)) await runStoreCommand(storeLaunchCommand(game, 'play'));
      else await shell.openExternal(launchUrl(game, 'play'));
      await service.markLaunched?.(id);
    } catch {
      showMainWindow();
    }
  };
  app.on('second-instance', (_e, argv) => {
    const id = playArgFrom(argv);
    if (id) {
      void play(id);
    } else if (hasSalonArg(argv)) {
      enterSalonMode();
    } else {
      showMainWindow();
    }
  });
  const firstPlay = playArgFrom(process.argv);
  if (firstPlay) void service.snapshot().then(() => play(firstPlay));

  // Icône dans la zone de notification (menu : ouvrir, jeux récents, quitter).
  let tray: Tray | null = null;
  try {
    tray = new Tray(nativeImage.createFromPath(trayIconPath).resize({ width: 16, height: 16 }));
    tray.setToolTip('ArcadeX');
    tray.on('click', showMainWindow);
  } catch {
    tray = null;
  }
  const extraArgs = app.isPackaged ? [] : [app.getAppPath()];
  let systemKey = '';
  let menuGames: Game[] = [];
  const updateSystemMenus = (games: Game[]) => {
    menuGames = games;
    const recent = recentPlayable(games);
    const key = getLanguage() + '\n' + recent.map((g) => `${g.id}|${g.title}`).join('\n');
    if (key === systemKey) return;
    systemKey = key;
    if (tray) {
      tray.setContextMenu(
        Menu.buildFromTemplate([
          { label: t('Ouvrir ArcadeX'), click: showMainWindow },
          { label: t('Mode salon (plein écran)'), click: enterSalonMode },
          { type: 'separator' },
          ...(recent.length ? recent.map((g) => ({ label: t('Jouer à {title}', { title: g.title }).slice(0, 60), click: () => void play(g.id) })) : [{ label: t('Aucun jeu récent'), enabled: false }]),
          { type: 'separator' },
          { label: t('Quitter'), click: () => app.quit() },
        ]),
      );
    }
    // Mac : jeux récents dans le menu de l'icône du Dock (clic droit).
    if (process.platform === 'darwin' && app.dock) {
      try {
        app.dock.setMenu(
          Menu.buildFromTemplate(
            recent.length ? recent.map((g) => ({ label: t('Jouer à {title}', { title: g.title }).slice(0, 60), click: () => void play(g.id) })) : [{ label: t('Aucun jeu récent'), enabled: false }],
          ),
        );
      } catch {
        /* menu du Dock indisponible */
      }
    }
    if (process.platform === 'win32') {
      try {
        app.setUserTasks(jumpListTasks(games, process.execPath, extraArgs));
      } catch {
        /* liste de raccourcis indisponible */
      }
    }
  };
  // Menus de la zone de notification, du Dock et liste de raccourcis : refaits dans la nouvelle langue.
  onLanguageChange(() => updateSystemMenus(menuGames));
  // Notification Windows quand la mise à jour d'un jeu se termine + retour au Mode salon après un jeu.
  let lastGames: Game[] | null = null;
  let wasInGame = false;
  service.on('changed', (s: LibrarySnapshot) => {
    const inGame = Boolean(s.activeSession);
    if (wasInGame && !inGame && mainWindow && !mainWindow.isDestroyed() && mainWindow.webContents.getURL().includes('#/salon')) {
      showMainWindow();
      mainWindow.setFullScreen(true);
    }
    wasInGame = inGame;

    updateSystemMenus(s.demo ? [] : s.games);
    syncDiscordFromSnapshot(s);
    if (s.demo) {
      lastGames = null;
      return;
    }
    if (lastGames && systemPrefs.get().notifications && Notification.isSupported()) {
      for (const g of finishedUpdates(lastGames, s.games).slice(0, 3)) {
        const n = new Notification({ title: t('Mise à jour terminée'), body: t('{title} est prêt à jouer.', { title: g.title }) });
        n.on('click', showMainWindow);
        n.show();
      }
    }
    lastGames = s.games;
  });

  // Bascule automatique en Mode salon plein écran dès qu'une session Moonlight démarre.
  let wasSunshineSessionActive = initialMoonlightActive;
  let sunshinePollBusy = false;
  const sunshineWatcher = salonEnv.sunshineInstalled
    ? setInterval(() => {
        if (sunshinePollBusy || systemPrefs.get().autoSalonOnMoonlight === false) return;
        sunshinePollBusy = true;
        void diagnostics
          .isSunshineSessionActive()
          .then((active) => {
            if (active && !wasSunshineSessionActive) {
              diagnostics.recordEvent('salon', t('Session Moonlight détectée → bascule automatique en Mode salon'));
              enterSalonMode();
            }
            wasSunshineSessionActive = active;
          })
          .catch(() => undefined)
          .finally(() => {
            sunshinePollBusy = false;
          });
      }, 3_000)
    : null;
  sunshineWatcher?.unref?.();

  void service.snapshot().then((s) => {
    updateSystemMenus(s.demo ? [] : s.games);
    syncDiscordFromSnapshot(s);
    if (!s.demo) lastGames = s.games;
    return service.refresh();
  });
  void service.startWatching();
  void service.pollSteamRunning();
  void service.pollRunningGame();
  const windowVisible = () => Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && !mainWindow.isMinimized());
  let lastProcessPollAt = Date.now();
  let lastDownloadsPollAt = Date.now();
  let lastSteamTickAt = Date.now();
  // m-4 : allonge la cadence quand la fenêtre est cachée et qu'aucun jeu ni mise à jour n'est actif.
  setInterval(() => {
    const now = Date.now();
    if (!shouldPollNow({ now, lastAt: lastProcessPollAt, windowVisible: windowVisible(), activeWork: wasInGame, visibleIntervalMs: 10_000, hiddenIntervalMs: 30_000 })) return;
    lastProcessPollAt = now;
    void service.pollSteamRunning();
    void service.pollRunningGame();
  }, 10_000);
  setInterval(() => {
    const now = Date.now();
    if (!shouldPollNow({ now, lastAt: lastDownloadsPollAt, windowVisible: windowVisible(), activeWork: service.steamUpdatesPending, visibleIntervalMs: 5_000, hiddenIntervalMs: 20_000 })) return;
    lastDownloadsPollAt = now;
    void service.pollDownloads();
  }, 5_000);
  // Noms des amis : fiches (à chaque changement de la bibliothèque, synchro comprise) et surnoms Steam
  // (dernier relevé au démarrage, puis relus au plus une fois par heure, et seulement si le contrôle
  // direct est déjà connecté : cette lecture n'ouvre jamais de connexion ni de fenêtre Steam).
  const cardsKey = (m: ReadonlyMap<string, string>) => JSON.stringify([...m]);
  const refreshCards = async () => {
    const links = await service.friendLinks().catch(() => []);
    const next = new Map<string, string>();
    for (const p of links) {
      const steam = p.accounts.find((a) => a.platform === 'steam');
      if (steam) next.set(steam.id, p.name);
    }
    if (cardsKey(next) === cardsKey(steamCards)) return;
    steamCards = next;
    friends.renamed();
  };
  service.on('changed', () => void refreshCards());
  const refreshNicknames = async () => {
    if (await nicknames.refresh()) friends.renamed();
  };
  void nicknames.load().then(refreshCards).then(() => friends.tick());
  setTimeout(() => void refreshNicknames(), 20_000);
  setInterval(() => void refreshNicknames(), NICKNAMES_REFRESH_MS);
  setInterval(() => void friends.tick(), 30_000);
  setInterval(() => {
    const now = Date.now();
    if (!shouldPollNow({ now, lastAt: lastSteamTickAt, windowVisible: windowVisible(), activeWork: service.steamUpdatesPending, visibleIntervalMs: 1_500, hiddenIntervalMs: 6_000 })) return;
    lastSteamTickAt = now;
    void service.tickSteamUpdates();
  }, 1_500);
  setInterval(() => void xbox.tick(), 30_000);
  // Rappels de jeux gratuits : vérification locale (zéro réseau) toutes les 15 min.
  const checkFreeReminders = async () => {
    if (!systemPrefs.get().notifications || !Notification.isSupported()) return;
    const due = await storeReminders.dueReminders(Date.now(), 3).catch(() => []);
    for (const r of due) {
      const title = r.upcoming ? t('Jeu gratuit disponible') : t('Dernier rappel : jeu gratuit');
      const body = r.upcoming
        ? t('{title} est maintenant gratuit sur {shop}.', { title: r.title, shop: r.shop })
        : t('{title} reste gratuit sur {shop} encore un moment : pense à le récupérer.', { title: r.title, shop: r.shop });
      const n = new Notification({ title, body });
      n.on('click', () => {
        showMainWindow();
        if (mainWindow && !mainWindow.isDestroyed()) {
          const cur = mainWindow.webContents.getURL();
          const base = cur.split('#')[0];
          if (base) void mainWindow.loadURL(`${base}#/store?tab=free`).catch(() => undefined);
        }
      });
      n.show();
    }
  };
  const reminderBoot = setTimeout(() => void checkFreeReminders(), 30_000);
  // Boutique prête d'avance : la 1re page des Soldes se prépare 45 s après le démarrage (cache disque ensuite).
  const storeWarm = setTimeout(() => {
    if (systemPrefs.get().showStore !== false) void storeService.warmDeals();
  }, 45_000);
  storeWarm.unref?.();
  reminderBoot.unref?.();
  const reminderInterval = setInterval(() => void checkFreeReminders(), 15 * 60_000);
  reminderInterval.unref?.();
  const stopUpdateChecks = appUpdate.schedule(10_000, 60 * 60_000);
  app.on('before-quit', () => {
    quitting = true;
    if (sunshineWatcher) clearInterval(sunshineWatcher);
    clearTimeout(reminderBoot);
    clearInterval(reminderInterval);
    void storeService.flush();
    service.dispose();
    stopUpdateChecks();
    discordRpc.disconnect();
    diagnostics.dispose();
  });

  app.on('activate', () => {
    // Mac : clic sur l'icône du Dock. Fenêtre fermée → on la recrée ; cachée → on la montre.
    if (BrowserWindow.getAllWindows().length === 0) void windowStore.load().then((st) => createWindow(windowStore, st));
    else showMainWindow();
  });
});

/** Mac : branchement réel de la mise à jour intégrée (src/main/mac-self-update.ts). */
function createMacSelfUpdater(): MacSelfUpdater {
  const run = (cmd: string, args: string[]) =>
    new Promise<string>((resolve, reject) => execFile(cmd, args, (err, stdout) => (err ? reject(err) : resolve(String(stdout)))));
  return new MacSelfUpdater({
    currentVersion: app.getVersion(),
    arch: process.arch,
    exePath: process.execPath,
    pid: process.pid,
    tempDir: app.getPath('temp'),
    fetchJson: (url) => fetchJson(url, { headers: { Accept: 'application/vnd.github+json' } }),
    fetchText: async (url) => {
      const r = await net.fetch(url);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.text();
    },
    download: async (url, file, onProgress) => {
      const r = await net.fetch(url);
      if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`);
      const total = Number(r.headers.get('content-length')) || 0;
      const out = createWriteStream(file);
      let done = 0;
      const reader = r.body.getReader();
      try {
        for (;;) {
          const { done: end, value } = await reader.read();
          if (end) break;
          done += value.length;
          if (!out.write(value)) await new Promise((res) => out.once('drain', res));
          if (total) onProgress(done / total);
        }
      } finally {
        await new Promise<void>((res, rej) => out.end((err?: Error | null) => (err ? rej(err) : res())));
      }
    },
    sha256: (file) =>
      new Promise((resolve, reject) => {
        const h = createHash('sha256');
        createReadStream(file).on('data', (d) => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
      }),
    unzip: async (zip, dir) => {
      await run('/usr/bin/ditto', ['-x', '-k', zip, dir]);
    },
    bundleVersion: (bundle) =>
      run('/usr/bin/plutil', ['-extract', 'CFBundleShortVersionString', 'raw', '-o', '-', join(bundle, 'Contents', 'Info.plist')]).then((v) => v.trim(), () => null),
    canWrite: (dir) => access(dir, fsConstants.W_OK).then(() => true, () => false),
    mkdirClean: async (dir) => {
      await rm(dir, { recursive: true, force: true });
      await mkdir(dir, { recursive: true });
    },
    writeScript: async (file, text) => {
      await writeFile(file, text, { mode: 0o755 });
    },
    runDetached: (file) => {
      spawn('/bin/bash', [file], { detached: true, stdio: 'ignore' }).unref();
    },
    quit: () => app.quit(),
  });
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

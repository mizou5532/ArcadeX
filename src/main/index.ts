import { app, BrowserWindow, Menu, net, protocol, safeStorage, screen, shell } from 'electron';
import { autoUpdater } from 'electron-updater';
import { join } from 'node:path';
import { CustomArtFiles } from './custom-art';
import { enrichGame } from './enrich';
import { loadEpicGames } from './epic/provider';
import { IgdbClient } from './igdb/client';
import { ImageCache } from './image-cache';
import { registerIpc } from './ipc';
import { detectRunningSteamAppId, isSteamRunning } from './launcher';
import { LibraryService } from './library-service';
import { decideNavigation, isExternalUrl } from './navigation';
import { SettingsService } from './settings-service';
import { findSteamPath, readLocalScreenshotFile } from './steam/local';
import { loadSteamGames } from './steam/provider';
import { Storage } from './storage';
import { AppUpdateService, packagedUpdater } from './updater';
import { windowChromeOptions } from './window-chrome';
import { initialBounds, MIN_SIZE, WindowStateStore, type WindowState } from './window-state';

let mainWindow: BrowserWindow | null = null;
/** N° 10 : appelé quand la fenêtre reprend le focus (retour après une session de jeu). */
let onWindowFocus: (() => void) | null = null;

/** N° 9 : images servies depuis le cache disque (doit être déclaré avant `ready`). */
const IMAGE_SCHEME = 'steammm-img';
protocol.registerSchemesAsPrivileged([
  { scheme: IMAGE_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

function registerImageProtocol(getSteamPath: () => Promise<string | null>, customArt: CustomArtFiles): void {
  const cache = new ImageCache({ dir: join(app.getPath('userData'), 'cache', 'images'), fetch: (url) => net.fetch(url) });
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

function createWindow(store: WindowStateStore, saved: WindowState | null): void {
  // N° 37 : reprend la taille, la position et l'état agrandi du dernier lancement.
  const start = initialBounds(saved, screen.getAllDisplays().map((d) => d.workArea));
  const win = new BrowserWindow({
    ...start.bounds,
    minWidth: MIN_SIZE.width,
    minHeight: MIN_SIZE.height,
    ...windowChromeOptions(process.platform),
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
  win.on('close', () => {
    remember();
    void store.flush();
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
  if (process.env['ELECTRON_RENDERER_URL']) {
    void win.loadURL(process.env['ELECTRON_RENDERER_URL']);
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'));
  }
}

/** The registry lookup spawns a process: remember the path once found. */
function cachedSteamPath(): () => Promise<string | null> {
  let found: string | null = null;
  return async () => (found ??= await findSteamPath());
}

app.whenReady().then(async () => {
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
  const service = new LibraryService({
    customArtFiles: customArt,
    storage,
    loadSteam: loadSteamGames,
    loadEpic: loadEpicGames,
    enrich: enrichGame,
    igdbFactory: (creds) => new IgdbClient(creds),
    steamPath,
    isSteamRunning: () => isSteamRunning(),
    runningSteamAppId: () => detectRunningSteamAppId(),
    forceDemo: process.env.STEAMMM_DEMO === '1',
  });
  const settings = new SettingsService({ storage, library: service, steamPath });
  // Self-update from GitHub Releases (public repo, no token): only the installed app has an
  // app-update.yml; in dev, autoUpdater is never even created.
  const appUpdate = new AppUpdateService({
    updater: packagedUpdater(app.isPackaged, () => autoUpdater),
    currentVersion: app.getVersion(),
  });
  onWindowFocus = () => void service.refreshIfStale(5 * 60_000);
  // N° 11 : les raccourcis sont gérés par l'interface ; le menu par défaut d'Electron (invisible dans
  // cette fenêtre sans cadre) ajouterait son propre zoom Ctrl+/- et Ctrl+R. Gardé en développement.
  if (app.isPackaged) Menu.setApplicationMenu(null);
  registerImageProtocol(steamPath, customArt);
  registerIpc(service, settings, appUpdate, () => mainWindow);
  createWindow(windowStore, savedWindow);

  void service.snapshot().then(() => service.refresh());
  void service.startWatching();
  void service.pollSteamRunning();
  void service.pollRunningGame();
  setInterval(() => {
    void service.pollSteamRunning();
    void service.pollRunningGame();
  }, 10_000);
  setInterval(() => void service.pollDownloads(), 5_000);
  const stopUpdateChecks = appUpdate.schedule(10_000, 6 * 60 * 60_000);
  app.on('before-quit', () => {
    service.stopWatching();
    stopUpdateChecks();
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) void windowStore.load().then((st) => createWindow(windowStore, st));
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

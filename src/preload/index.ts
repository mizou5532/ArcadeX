import { contextBridge, ipcRenderer, webFrame, type IpcRendererEvent } from 'electron';
import type { AppUpdateState, FriendsSnapshot, LibrarySnapshot, SteammmApi, SyncState } from '@shared/types';
import { supportsBackgroundMaterial } from '@shared/window';

type Invokable = { [K in keyof SteammmApi]: ReturnType<SteammmApi[K]> extends Promise<unknown> ? K : never }[keyof SteammmApi];

// ipcRenderer.invoke wraps errors as "Error invoking remote method 'x': Error: bad-key"; keep "bad-key".
const REMOTE_PREFIX = /^Error invoking remote method '[^']*': (?:[A-Za-z]*Error: )?/;

function invoke<K extends Invokable>(name: K): SteammmApi[K] {
  return ((...args: unknown[]) =>
    ipcRenderer.invoke(`steammm:${name}`, ...args).catch((e: unknown) => {
      const message = e instanceof Error ? e.message : String(e);
      throw new Error(message.replace(REMOTE_PREFIX, ''));
    })) as SteammmApi[K];
}

const api: SteammmApi = {
  getLibrary: invoke('getLibrary'),
  refresh: invoke('refresh'),
  getGameDetails: invoke('getGameDetails'),
  getEpicFreeGames: invoke('getEpicFreeGames'),
  getDiscountedDlcs: invoke('getDiscountedDlcs'),
  getSteamSpecials: invoke('getSteamSpecials'),
  getHistoricalLows: invoke('getHistoricalLows'),
  getWishlist: invoke('getWishlist'),
  refreshWishlist: invoke('refreshWishlist'),
  addWishlistItem: invoke('addWishlistItem'),
  removeWishlistItem: invoke('removeWishlistItem'),
  updateWishlistTarget: invoke('updateWishlistTarget'),
  setWishlistSettings: invoke('setWishlistSettings'),
  openExternalUrl: invoke('openExternalUrl'),
  play: invoke('play'),
  install: invoke('install'),
  getInstallOptions: invoke('getInstallOptions'),
  installInApp: invoke('installInApp'),
  update: invoke('update'),
  uninstall: invoke('uninstall'),
  startSteam: invoke('startSteam'),
  openSteamDownloads: invoke('openSteamDownloads'),
  openStorePage: invoke('openStorePage'),
  getStoreStatus: invoke('getStoreStatus'),
  setStoreEnabled: invoke('setStoreEnabled'),
  chooseManualGame: invoke('chooseManualGame'),
  addManualGame: invoke('addManualGame'),
  removeManualGame: invoke('removeManualGame'),
  openFolder: invoke('openFolder'),
  setFavorite: invoke('setFavorite'),
  setHidden: invoke('setHidden'),
  setCollections: invoke('setCollections'),
  setGameNote: invoke('setGameNote'),
  setGamePurchase: invoke('setGamePurchase'),
  setGameLinks: invoke('setGameLinks'),
  setGameJournal: invoke('setGameJournal'),
  setGameTodos: invoke('setGameTodos'),
  setCustomArt: invoke('setCustomArt'),
  uploadCustomArt: invoke('uploadCustomArt'),
  searchCustomArt: invoke('searchCustomArt'),
  reportMissingArt: invoke('reportMissingArt'),
  renameCollection: invoke('renameCollection'),
  deleteCollection: invoke('deleteCollection'),
  editCollection: invoke('editCollection'),
  setCollectionLayout: invoke('setCollectionLayout'),
  saveSmartCollection: invoke('saveSmartCollection'),
  deleteSmartCollection: invoke('deleteSmartCollection'),
  setFullScreen: invoke('setFullScreen'),
  getSalonInfo: invoke('getSalonInfo'),
  getGameBarStatus: invoke('getGameBarStatus'),
  setGameBarDisabled: invoke('setGameBarDisabled'),
  onEnterSalon(cb) {
    const listener = () => cb();
    ipcRenderer.on('steammm:enterSalon', listener);
    return () => {
      ipcRenderer.removeListener('steammm:enterSalon', listener);
    };
  },
  getTelemetry: invoke('getTelemetry'),
  getDiagnosticState: invoke('getDiagnosticState'),
  startDiagnosticRecording: invoke('startDiagnosticRecording'),
  pushDiagnosticSample: invoke('pushDiagnosticSample'),
  stopDiagnosticRecording: invoke('stopDiagnosticRecording'),
  captureDiagnosticReport: invoke('captureDiagnosticReport'),
  listDiagnosticReports: invoke('listDiagnosticReports'),
  deleteDiagnosticReport: invoke('deleteDiagnosticReport'),
  openDiagnosticsFolder: invoke('openDiagnosticsFolder'),
  chooseBackupFolder: invoke('chooseBackupFolder'),
  getGameSaves: invoke('getGameSaves'),
  chooseGameSavePath: invoke('chooseGameSavePath'),
  clearGameSavePath: invoke('clearGameSavePath'),
  backupGameSaves: invoke('backupGameSaves'),
  restoreGameSaves: invoke('restoreGameSaves'),
  deleteGameSaveBackup: invoke('deleteGameSaveBackup'),
  openGameSaveFolder: invoke('openGameSaveFolder'),
  getSettings: invoke('getSettings'),
  saveSteam: invoke('saveSteam'),
  epicLogin: invoke('epicLogin'),
  epicLoginWithCode: invoke('epicLoginWithCode'),
  epicLogout: invoke('epicLogout'),
  saveIgdb: invoke('saveIgdb'),
  saveSteamGridDb: invoke('saveSteamGridDb'),
  saveItadKey: invoke('saveItadKey'),
  storeSearch: invoke('storeSearch'),
  storeDetails: invoke('storeDetails'),
  storeShops: invoke('storeShops'),
  storeDeals: invoke('storeDeals'),
  storeFriendDeals: invoke('storeFriendDeals'),
  storeFreeGames: invoke('storeFreeGames'),
  storeBundles: invoke('storeBundles'),
  getStoreFreeState: invoke('getStoreFreeState'),
  setStoreReminderLead: invoke('setStoreReminderLead'),
  toggleStoreReminder: invoke('toggleStoreReminder'),
  markStoreFreeClaimed: invoke('markStoreFreeClaimed'),
  unmarkStoreFreeClaimed: invoke('unmarkStoreFreeClaimed'),
  setDemo: invoke('setDemo'),
  clearCache: invoke('clearCache'),
  getSystemPrefs: invoke('getSystemPrefs'),
  setSystemPrefs: invoke('setSystemPrefs'),
  getAppUpdate: invoke('getAppUpdate'),
  checkAppUpdate: invoke('checkAppUpdate'),
  downloadAppUpdate: invoke('downloadAppUpdate'),
  installAppUpdate: invoke('installAppUpdate'),
  onAppUpdate(cb) {
    const listener = (_e: IpcRendererEvent, s: AppUpdateState) => cb(s);
    ipcRenderer.on('steammm:appUpdate', listener);
    return () => {
      ipcRenderer.removeListener('steammm:appUpdate', listener);
    };
  },
  onNotice(cb) {
    const listener = (_e: IpcRendererEvent, m: unknown) => {
      if (typeof m === 'string') cb(m);
    };
    ipcRenderer.on('steammm:toast', listener);
    return () => {
      ipcRenderer.removeListener('steammm:toast', listener);
    };
  },
  cancelUpdate: invoke('cancelUpdate'),
  pauseUpdate: invoke('pauseUpdate'),
  resumeUpdate: invoke('resumeUpdate'),
  prioritizeUpdate: invoke('prioritizeUpdate'),
  verifySteamFiles: invoke('verifySteamFiles'),
  moveUpdateInQueue: invoke('moveUpdateInQueue'),
  removeUpdateFromQueue: invoke('removeUpdateFromQueue'),
  pauseAllUpdates: invoke('pauseAllUpdates'),
  resumeAllUpdates: invoke('resumeAllUpdates'),
  setDownloadThrottling: invoke('setDownloadThrottling'),
  setLaunchOnUpdateComplete: invoke('setLaunchOnUpdateComplete'),
  clearFinishedUpdates: invoke('clearFinishedUpdates'),
  setSteamDirectControl: invoke('setSteamDirectControl'),
  onLibraryChanged(cb) {
    const listener = (_e: IpcRendererEvent, s: LibrarySnapshot) => cb(s);
    ipcRenderer.on('steammm:libraryChanged', listener);
    return () => {
      ipcRenderer.removeListener('steammm:libraryChanged', listener);
    };
  },
  getFriends: invoke('getFriends'),
  refreshFriends: invoke('refreshFriends'),
  getFriendsForGame: invoke('getFriendsForGame'),
  getFriendProfile: invoke('getFriendProfile'),
  getFriendsOverview: invoke('getFriendsOverview'),
  getSync: invoke('getSync'),
  chooseSyncFolder: invoke('chooseSyncFolder'),
  syncNow: invoke('syncNow'),
  stopSync: invoke('stopSync'),
  onSyncChanged(cb) {
    const listener = (_e: IpcRendererEvent, s: SyncState) => cb(s);
    ipcRenderer.on('steammm:syncChanged', listener);
    return () => {
      ipcRenderer.removeListener('steammm:syncChanged', listener);
    };
  },
  getFriendProfileExtras: invoke('getFriendProfileExtras'),
  getFriendLinks: invoke('getFriendLinks'),
  setFriendLinks: invoke('setFriendLinks'),
  getXboxStatus: invoke('getXboxStatus'),
  xboxLogin: invoke('xboxLogin'),
  xboxLogout: invoke('xboxLogout'),
  getXboxFriends: invoke('getXboxFriends'),
  getXboxFriendProfile: invoke('getXboxFriendProfile'),
  onFriendsChanged(cb) {
    const listener = (_e: IpcRendererEvent, s: FriendsSnapshot) => cb(s);
    ipcRenderer.on('steammm:friendsChanged', listener);
    return () => {
      ipcRenderer.removeListener('steammm:friendsChanged', listener);
    };
  },
  getWindowState: invoke('getWindowState'),
  onWindowState(cb) {
    const listener = (_e: IpcRendererEvent, s: { maximized: boolean }) => cb(s);
    ipcRenderer.on('steammm:windowState', listener);
    return () => {
      ipcRenderer.removeListener('steammm:windowState', listener);
    };
  },
  nativeWindowControls: () => process.platform === 'win32' || process.platform === 'darwin',
  platform: () => (process.platform === 'win32' || process.platform === 'darwin' ? process.platform : 'linux'),
  windowMaterialSupported: () => supportsBackgroundMaterial(process.platform, process.getSystemVersion?.() ?? ''),
  setWindowMaterial(material, dark) {
    ipcRenderer.send('steammm:windowMaterial', material, dark === true);
  },
  setTitleBarSymbolColor(color) {
    ipcRenderer.send('steammm:titleBarSymbolColor', color);
  },
  windowControl(action) {
    ipcRenderer.send('steammm:windowControl', action);
  },
  setZoom(factor) {
    if (typeof factor === 'number' && factor >= 0.5 && factor <= 2) webFrame.setZoomFactor(factor);
  },
};

contextBridge.exposeInMainWorld('steammm', api);

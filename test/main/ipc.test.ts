import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Game, LaunchCommand, LibrarySnapshot, StoreStatus, SystemPrefs } from '@shared/types';

const electron = vi.hoisted(() => ({
  handlers: new Map<string, (e: unknown, ...args: unknown[]) => Promise<unknown>>(),
  openExternal: vi.fn(async () => undefined),
  showOpenDialog: vi.fn(async (): Promise<{ canceled: boolean; filePaths: string[] }> => ({ canceled: true, filePaths: [] })),
  readShortcutLink: vi.fn((): { target: string } => ({ target: '' })),
  openPath: vi.fn(async (_p: string) => ''),
  showItemInFolder: vi.fn((_p: string) => undefined),
  clearStorageData: vi.fn(async () => undefined),
  fromPartition: vi.fn(),
}));

/** Fausse fenêtre de connexion Epic : on la fait « naviguer » à la main (#15). */
const loginWindow = vi.hoisted(() => {
  type Fn = (...a: unknown[]) => void;
  const state = { last: null as null | FakeWin };
  class FakeWin {
    static fromWebContents = () => null;
    url = '';
    body = '';
    closed = false;
    private readonly own = new Map<string, Fn[]>();
    private readonly wc = new Map<string, Fn[]>();
    webContents = {
      getURL: () => this.url,
      on: (ev: string, fn: Fn) => void this.wc.set(ev, [...(this.wc.get(ev) ?? []), fn]),
      executeJavaScript: async () => this.body,
    };
    constructor() { state.last = this; }
    on(ev: string, fn: Fn) { this.own.set(ev, [...(this.own.get(ev) ?? []), fn]); }
    isDestroyed() { return this.closed; }
    close() { if (this.closed) return; this.closed = true; for (const f of this.own.get('closed') ?? []) f(); }
    async loadURL(u: string) { this.url = u; }
    /** Navigation demandée : renvoie true si la fenêtre l'a bloquée. */
    navigate(url: string, event = 'will-navigate') {
      let prevented = false;
      const e = { url, preventDefault: () => { prevented = true; } };
      for (const f of this.wc.get(event) ?? []) f(e, url);
      return prevented;
    }
    async finishLoad(url: string, body: string) {
      this.url = url;
      this.body = body;
      for (const f of this.wc.get('did-finish-load') ?? []) f();
      await new Promise((r) => setTimeout(r, 0));
    }
  }
  return { FakeWin, state };
});

vi.mock('electron', () => ({
  BrowserWindow: loginWindow.FakeWin,
  ipcMain: {
    handle: (channel: string, fn: (e: unknown, ...args: unknown[]) => Promise<unknown>) => electron.handlers.set(channel, fn),
    on: () => undefined,
  },
  dialog: { showOpenDialog: electron.showOpenDialog },
  shell: { openExternal: electron.openExternal, openPath: electron.openPath, showItemInFolder: electron.showItemInFolder, readShortcutLink: electron.readShortcutLink },
  session: { fromPartition: electron.fromPartition },
}));

const { registerIpc } = await import('../../src/main/ipc');
const { AppUpdateService } = await import('../../src/main/updater');
type Service = Parameters<typeof registerIpc>[0];
type Settings = Parameters<typeof registerIpc>[1];

const steamGame: Game = {
  id: 'steam:367520', platform: 'steam', platformId: '367520', title: 'Hollow Knight', installed: true,
  playtimeMinutes: null, lastPlayed: null, achievements: null, art: {}, meta: null, collections: [], favorite: false, update: null,
};

function fakeService(demo: boolean): Service {
  const snap: LibrarySnapshot = { games: [steamGame], refreshedAt: null, refreshing: false, errors: [], steamRunning: true, demo };
  return { game: async () => steamGame, snapshot: async () => snap, on: () => undefined } as unknown as Service;
}

const noUpdates = () => new AppUpdateService({ updater: null, currentVersion: '0.2.0' });

const call = (name: string, ...args: unknown[]) => electron.handlers.get(`steammm:${name}`)!({}, ...args);

beforeEach(() => {
  electron.handlers.clear();
  electron.openExternal.mockClear();
  electron.showOpenDialog.mockReset();
  electron.readShortcutLink.mockReset();
});

describe('registerIpc — play / install / update', () => {
  it('hands the action to the launcher outside demo mode', async () => {
    registerIpc(fakeService(false), {} as Settings, noUpdates(), () => null);
    await call('play', 'steam:367520');
    await call('install', 'steam:367520');
    expect(electron.openExternal).toHaveBeenNthCalledWith(1, 'steam://rungameid/367520');
    expect(electron.openExternal).toHaveBeenNthCalledWith(2, 'steam://install/367520');
  });

  it("rejects with Error('demo') in demo mode instead of silently doing nothing", async () => {
    registerIpc(fakeService(true), {} as Settings, noUpdates(), () => null);
    for (const action of ['play', 'install', 'update']) {
      await expect(call(action, 'steam:367520')).rejects.toThrow(/^demo$/);
    }
    expect(electron.openExternal).not.toHaveBeenCalled();
  });
});

describe('registerIpc — app self-update', () => {
  it('delegates to the update service and forwards its changes to the window', async () => {
    const appUpdate = noUpdates();
    const check = vi.spyOn(appUpdate, 'check');
    const download = vi.spyOn(appUpdate, 'download');
    const install = vi.spyOn(appUpdate, 'install');
    const send = vi.fn();
    const win = { isDestroyed: () => false, webContents: { send } };
    registerIpc(fakeService(false), {} as Settings, appUpdate, () => win as never);

    expect(await call('getAppUpdate')).toEqual({ status: 'unsupported', currentVersion: '0.2.0' });
    expect(await call('checkAppUpdate')).toEqual({ status: 'unsupported', currentVersion: '0.2.0' });
    await call('downloadAppUpdate');
    await call('installAppUpdate');
    expect(check).toHaveBeenCalled();
    expect(download).toHaveBeenCalled();
    expect(install).toHaveBeenCalled();

    appUpdate.emit('changed', { status: 'checking', currentVersion: '0.2.0' });
    expect(send).toHaveBeenCalledWith('steammm:appUpdate', { status: 'checking', currentVersion: '0.2.0' });
  });
});

// ---- Connecteurs (n° 74) --------------------------------------------------------------------

const base = { installed: true, playtimeMinutes: null, lastPlayed: null, achievements: null, art: {}, meta: null, collections: [], favorite: false, update: null };
const RIOT_CLIENT = 'C:\\Riot Games\\Riot Client\\RiotClientServices.exe';
const valorant: Game = {
  ...base, id: 'riot:valorant', platform: 'riot', platformId: 'valorant', title: 'VALORANT',
  launch: { play: { exe: RIOT_CLIENT, args: ['--launch-product=valorant', '--launch-patchline=live'] }, processNames: ['VALORANT-Win64-Shipping'] },
};
const valhalla: Game = {
  ...base, id: 'ubisoft:13504', platform: 'ubisoft', platformId: '13504', title: "Assassin's Creed Valhalla",
  launch: { play: { url: 'uplay://launch/13504/0' }, install: { url: 'uplay://install/13504' }, uninstall: { url: 'uplay://uninstall/13504' } },
};
const forza: Game = {
  ...base, id: 'xbox:Microsoft.624F8B84B80', platform: 'xbox', platformId: 'Microsoft.624F8B84B80', title: 'Forza Horizon 5',
  launch: { play: { exe: 'C:\\Windows\\explorer.exe', args: ['shell:AppsFolder\\Microsoft.624F8B84B80_8wekyb3d8bbwe!ForzaHorizon5'] }, store: 'https://www.xbox.com/fr-CA/games/store/-/9NKX70BBCDRN' },
};
const apex: Game = { ...base, id: 'ea:apex', platform: 'ea', platformId: 'apex', title: 'Apex Legends', installed: false, launch: { play: { exe: 'C:\\Games\\Apex\\r5apex.exe' } } };
const tampered: Game = { ...base, id: 'gog:1', platform: 'gog', platformId: '1', title: 'Modifié', launch: { play: { url: 'javascript:alert(1)' } as LaunchCommand, store: 'javascript:alert(1)' } };
const STATUS: StoreStatus[] = [{ platform: 'xbox', enabled: false, detected: true, games: 0 }];

function storeService(demo = false, games: Game[] = [steamGame, valorant, valhalla, forza, apex, tampered]) {
  const snap: LibrarySnapshot = { games, refreshedAt: null, refreshing: false, errors: [], steamRunning: true, demo };
  let statuses: StoreStatus[] = [];
  const service = {
    game: async (id: string) => {
      const g = games.find((x) => x.id === id);
      if (!g) throw new Error(`Jeu introuvable : ${id}`);
      return g;
    },
    snapshot: async () => snap,
    on: () => undefined,
    markLaunched: vi.fn(async () => undefined),
    storeStatus: vi.fn(() => statuses),
    refresh: vi.fn(async () => {
      statuses = STATUS;
      return snap;
    }),
    refreshAfterSettingsChange: vi.fn(async () => {
      statuses = STATUS;
      return snap;
    }),
  };
  return service;
}

function registerStores(service: ReturnType<typeof storeService>, platform: NodeJS.Platform = 'win32') {
  const run = vi.fn(async (_cmd: LaunchCommand) => undefined);
  const manual = { add: vi.fn(async (input: { title: string; path: string; target?: string }) => ({ id: 'manual:0123456789ab', addedAt: '', ...input })), remove: vi.fn(async () => true) };
  let prefs: SystemPrefs = { launchAtStartup: false, closeToTray: false, notifications: true, supported: true };
  const system = {
    get: () => prefs,
    fresh: vi.fn(() => prefs),
    update: vi.fn(async (patch: Partial<Omit<SystemPrefs, 'supported'>>) => {
      prefs = { ...prefs, ...patch, stores: { ...prefs.stores, ...patch.stores } };
      return prefs;
    }),
  };
  registerIpc(service as unknown as Service, {} as Settings, noUpdates(), () => null, system, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, { run, manual, platform });
  return { run, manual, system };
}

describe('registerIpc — jeux des connecteurs', () => {
  it('lance un jeu par sa propre commande, jamais par une adresse Steam / Epic', async () => {
    const service = storeService();
    const { run } = registerStores(service);
    await call('play', 'riot:valorant');
    expect(run).toHaveBeenCalledWith(valorant.launch!.play);
    expect(electron.openExternal).not.toHaveBeenCalled();
    expect(service.markLaunched).toHaveBeenCalledWith('riot:valorant');
  });

  it('installe et désinstalle par les commandes du connecteur', async () => {
    const { run } = registerStores(storeService());
    await call('install', 'ubisoft:13504');
    expect(run).toHaveBeenLastCalledWith({ url: 'uplay://install/13504' });
    await call('uninstall', 'ubisoft:13504');
    expect(run).toHaveBeenLastCalledWith({ url: 'uplay://uninstall/13504' });
  });

  it("rejette avec Error('no-launch') sans moyen d'exécuter les commandes des connecteurs", async () => {
    registerIpc(storeService() as unknown as Service, {} as Settings, noUpdates(), () => null);
    await expect(call('play', 'riot:valorant')).rejects.toThrow(/^no-launch$/);
    expect(electron.openExternal).not.toHaveBeenCalled();
  });

  it("rejette avec Error('no-launch') quand le connecteur ne donne pas la commande", async () => {
    const { run } = registerStores(storeService());
    await expect(call('install', 'ea:apex')).rejects.toThrow(/^no-launch$/);
    await expect(call('update', 'riot:valorant')).rejects.toThrow(/^no-launch$/);
    expect(run).not.toHaveBeenCalled();
  });

  it('refuse une commande modifiée dans le cache (javascript:) sans rien exécuter', async () => {
    const { run } = registerStores(storeService());
    await expect(call('play', 'gog:1')).rejects.toThrow(/^launch-refused$/);
    expect(run).not.toHaveBeenCalled();
    expect(electron.openExternal).not.toHaveBeenCalled();
  });

  it('ouvre la page boutique Xbox, et refuse une page absente ou douteuse', async () => {
    registerStores(storeService());
    await call('openStorePage', 'xbox:Microsoft.624F8B84B80');
    expect(electron.openExternal).toHaveBeenCalledWith('https://www.xbox.com/fr-CA/games/store/-/9NKX70BBCDRN');
    await expect(call('openStorePage', 'riot:valorant')).rejects.toThrow(/^no-store$/);
    await expect(call('openStorePage', 'gog:1')).rejects.toThrow(/^no-store$/);
    expect(electron.openExternal).toHaveBeenCalledTimes(1);
  });

  it("enregistre la préférence d'un connecteur, actualise et rend l'état des plateformes", async () => {
    const service = storeService();
    const { system } = registerStores(service);
    expect(await call('setStoreEnabled', 'xbox', false)).toEqual(STATUS);
    expect(system.update).toHaveBeenCalledWith({ stores: { xbox: false } });
    expect(service.refreshAfterSettingsChange).toHaveBeenCalledTimes(1);
    await expect(call('setStoreEnabled', 'steam', false)).rejects.toThrow('Argument invalide');
    await expect(call('setStoreEnabled', 'gog', 'non')).rejects.toThrow('Argument invalide');
    expect(system.update).toHaveBeenCalledTimes(1);
  });

  it("attend la première lecture des connecteurs avant de rendre leur état", async () => {
    const service = storeService();
    registerStores(service);
    expect(await call('getStoreStatus')).toEqual(STATUS);
    expect(service.refresh).toHaveBeenCalledTimes(1);
    expect(await call('getStoreStatus')).toEqual(STATUS);
    expect(service.refresh).toHaveBeenCalledTimes(1);
  });

  it("n'attend qu'une fois la première lecture, même quand elle échoue", async () => {
    // Lecture en échec : l'état reste vide. La carte des Réglages relit l'état à chaque changement de la bibliothèque,
    // et chaque actualisation en annonce un : relancer une actualisation à chaque appel tournerait en boucle.
    const service = storeService();
    service.refresh.mockImplementation(() => service.snapshot());
    registerStores(service);
    expect(await call('getStoreStatus')).toEqual([]);
    expect(await call('getStoreStatus')).toEqual([]);
    expect(await call('getStoreStatus')).toEqual([]);
    expect(service.refresh).toHaveBeenCalledTimes(1);
  });

  it('fait attendre la première lecture à chaque appel qui arrive pendant elle', async () => {
    const service = storeService();
    let finish: () => void = () => undefined;
    const done = new Promise<void>((resolve) => (finish = resolve));
    service.refresh.mockImplementation(async () => {
      await done;
      service.storeStatus.mockReturnValue(STATUS);
      return service.snapshot();
    });
    registerStores(service);
    const first = call('getStoreStatus');
    const second = call('getStoreStatus');
    await new Promise((resolve) => setTimeout(resolve, 0));
    finish();
    expect(await first).toEqual(STATUS);
    expect(await second).toEqual(STATUS);
    expect(service.refresh).toHaveBeenCalledTimes(1);
  });

  it('ajoute un jeu choisi dans la boîte de dialogue, avec la cible de son raccourci', async () => {
    const service = storeService();
    const { manual } = registerStores(service);
    electron.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: ['C:\\Users\\Moi\\Desktop\\Celeste.lnk'] });
    electron.readShortcutLink.mockReturnValueOnce({ target: 'D:\\Jeux\\Celeste\\Celeste.exe' });
    expect(await call('chooseManualGame')).toEqual({ path: 'C:\\Users\\Moi\\Desktop\\Celeste.lnk', title: 'Celeste' });
    await call('addManualGame', { title: 'Celeste', path: 'C:\\Users\\Moi\\Desktop\\Celeste.lnk' });
    expect(manual.add).toHaveBeenCalledWith({ title: 'Celeste', path: 'C:\\Users\\Moi\\Desktop\\Celeste.lnk', target: 'D:\\Jeux\\Celeste\\Celeste.exe' });
    expect(service.refreshAfterSettingsChange).toHaveBeenCalledTimes(1);
    electron.showOpenDialog.mockResolvedValueOnce({ canceled: true, filePaths: [] });
    expect(await call('chooseManualGame')).toBeNull();
  });

  it('refuse un chemin relatif, un script, ou un fichier qui ne vient pas de la boîte de dialogue', async () => {
    const { manual } = registerStores(storeService());
    await expect(call('addManualGame', { title: 'Hades', path: 'Hades.exe' })).rejects.toThrow(/^manual-path-refused$/);
    await expect(call('addManualGame', { title: 'Hades', path: 'C:\\Games\\Hades\\Hades.exe' })).rejects.toThrow(/^manual-path-refused$/);
    electron.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: ['C:\\Games\\start.bat'] });
    await expect(call('chooseManualGame')).rejects.toThrow(/^manual-path-refused$/);
    await expect(call('addManualGame', { title: 'x', path: 'C:\\Games\\start.bat' })).rejects.toThrow(/^manual-path-refused$/);
    await expect(call('addManualGame', null)).rejects.toThrow('Argument invalide');
    expect(manual.add).not.toHaveBeenCalled();
  });

  it('retire un jeu ajouté à la main, et seulement un jeu ajouté à la main', async () => {
    const service = storeService();
    const { manual } = registerStores(service);
    await call('removeManualGame', 'manual:0123456789ab');
    expect(manual.remove).toHaveBeenCalledWith('manual:0123456789ab');
    expect(service.refreshAfterSettingsChange).toHaveBeenCalledTimes(1);
    await expect(call('removeManualGame', 'riot:valorant')).rejects.toThrow('Argument invalide');
    expect(manual.remove).toHaveBeenCalledTimes(1);
  });

  it("rejette avec Error('demo') en mode démo, sans rien changer", async () => {
    const service = storeService(true);
    const { run, manual, system } = registerStores(service);
    await expect(call('play', 'riot:valorant')).rejects.toThrow(/^demo$/);
    await expect(call('setStoreEnabled', 'xbox', false)).rejects.toThrow(/^demo$/);
    await expect(call('chooseManualGame')).rejects.toThrow(/^demo$/);
    await expect(call('addManualGame', { title: 'Hades', path: 'C:\\Games\\Hades\\Hades.exe' })).rejects.toThrow(/^demo$/);
    await expect(call('removeManualGame', 'manual:0123456789ab')).rejects.toThrow(/^demo$/);
    expect(run).not.toHaveBeenCalled();
    expect(manual.add).not.toHaveBeenCalled();
    expect(manual.remove).not.toHaveBeenCalled();
    expect(system.update).not.toHaveBeenCalled();
    expect(electron.showOpenDialog).not.toHaveBeenCalled();
    await call('getStoreStatus');
    expect(service.refresh).not.toHaveBeenCalled();
  });
});

describe('registerIpc — fiches d’amis', () => {
  it('reads them from the library and hands it only a list to clean', async () => {
    const card = { id: 'ami:0123456789ab', name: 'Karim', accounts: [{ platform: 'riot', id: 'Karim#EUW' }], createdAt: '2026-12-01T10:00:00.000Z' };
    const setFriendLinks = vi.fn(async (raw: unknown) => (Array.isArray(raw) ? raw : []));
    const service = { ...(fakeService(false) as object), friendLinks: async () => [card], setFriendLinks } as unknown as Service;
    registerIpc(service, {} as Settings, noUpdates(), () => null);
    expect(await call('getFriendLinks')).toEqual([card]);
    await call('setFriendLinks', 'pas une liste');
    expect(setFriendLinks).toHaveBeenLastCalledWith([]);
    expect(await call('setFriendLinks', [card])).toEqual([card]);
    expect(setFriendLinks).toHaveBeenLastCalledWith([card]);
  });
});

describe('registerIpc — langue', () => {
  it('change de langue : les infos des jeux sont refaites dans la nouvelle langue, une seule fois', async () => {
    const { setLanguage } = await import('@shared/i18n');
    let prefs: SystemPrefs = { launchAtStartup: false, closeToTray: false, notifications: true, supported: true, language: 'fr' };
    const system = { get: () => prefs, fresh: () => prefs, update: vi.fn(async (p: Partial<SystemPrefs>) => (prefs = { ...prefs, ...p })) };
    const retryEnrichment = vi.fn();
    const service = { ...fakeService(false), retryEnrichment } as unknown as Service;
    registerIpc(service, {} as Settings, noUpdates(), () => null, system);
    try {
      await call('setSystemPrefs', { language: 'en' });
      expect(retryEnrichment).toHaveBeenCalledTimes(1);
      await call('setSystemPrefs', { language: 'en' });
      await call('setSystemPrefs', { notifications: false });
      expect(retryEnrichment).toHaveBeenCalledTimes(1);
    } finally {
      setLanguage('fr');
    }
  });
});

describe('registerIpc — réglages système (fuite de handles)', () => {
  it('redemande le lancement au démarrage à Windows seulement quand les Réglages le demandent', async () => {
    const { system } = registerStores(storeService());
    await call('play', 'riot:valorant');
    await call('setSystemPrefs', { notifications: false });
    expect(system.fresh).not.toHaveBeenCalled();
    expect(await call('getSystemPrefs')).toMatchObject({ notifications: false, supported: true });
    expect(system.fresh).toHaveBeenCalledTimes(1);
  });
});

describe('registerIpc — validation catégorie diagnostic (m-7)', () => {
  it('ramène toute catégorie inconnue à « other » au lieu de la transtyper telle quelle', async () => {
    registerIpc(fakeService(false) as unknown as Service, {} as Settings, noUpdates(), () => null);
    expect(await call('startDiagnosticRecording', 'lag')).toMatchObject({ category: 'lag' });
    expect(await call('startDiagnosticRecording', 'malicious-category')).toMatchObject({ category: 'other' });
    expect(await call('startDiagnosticRecording', 123)).toMatchObject({ category: 'other' });
  });
});

describe('connexion Epic dans sa fenêtre (#15)', () => {
  it("ignore un code présenté par un autre site et ne quitte pas le https", async () => {
    const epicLoginWithCode = vi.fn(async (_code: string) => ({}));
    registerIpc(fakeService(false), { epicLoginWithCode } as unknown as Settings, noUpdates(), () => null);
    const pending = call('epicLogin');
    const win = loginWindow.state.last!;
    expect(win.navigate('http://www.epicgames.com/id/login')).toBe(true);
    expect(win.navigate('file:///C:/Windows/', 'will-redirect')).toBe(true);
    expect(win.navigate('https://www.epicgames.com/id/login')).toBe(false);
    const fake = '{"redirectUrl":"x","authorizationCode":"0123456789abcdef0123456789abcdef"}';
    await win.finishLoad('https://evil.example/id/api/redirect', fake);
    await win.finishLoad('https://epicgames.com.evil.example/id/api/redirect', fake);
    expect(epicLoginWithCode).not.toHaveBeenCalled();
    expect(win.closed).toBe(false);
    await win.finishLoad('https://www.epicgames.com/id/api/redirect?clientId=x', fake);
    await pending;
    expect(epicLoginWithCode).toHaveBeenCalledWith('0123456789abcdef0123456789abcdef');
    expect(win.closed).toBe(true);
  });
});

describe('openExternalUrl', () => {
  it("n'ouvre que les liens autorisés, vérifiés par l'hôte exact", async () => {
    registerIpc(fakeService(false), {} as Settings, noUpdates(), () => null);
    await call('openExternalUrl', 'https://store.steampowered.com/app/367520');
    expect(electron.openExternal).toHaveBeenCalledWith('https://store.steampowered.com/app/367520');
    for (const u of ['https://localhost:47990@evil.example/', 'https://github.com/LizardByte/Sunshine.evil/', 'https://a:b@steamcommunity.com/']) {
      await expect(call('openExternalUrl', u)).rejects.toThrow();
    }
    expect(electron.openExternal).toHaveBeenCalledTimes(1);
  });
});

describe('« Ouvrir le dossier » (carte 22)', () => {
  const manualGame = (installPath: string): Game => ({ ...steamGame, id: 'manual:0123456789ab', platform: 'manual' as Game['platform'], platformId: '0123456789ab', title: 'Celeste', installPath });
  const register = (game: Game, platform: NodeJS.Platform) => {
    const snap: LibrarySnapshot = { games: [game], refreshedAt: null, refreshing: false, errors: [], steamRunning: true, demo: false };
    const service = { game: async () => game, snapshot: async () => snap, on: () => undefined } as unknown as Service;
    const stores = { run: vi.fn(async () => undefined), manual: { add: vi.fn(), remove: vi.fn() }, platform } as unknown as Parameters<typeof registerIpc>[13];
    registerIpc(service, {} as Settings, noUpdates(), () => null, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, stores);
  };
  beforeEach(() => {
    electron.openPath.mockClear();
    electron.showItemInFolder.mockClear();
  });

  it("sur Mac, montre l'appli (.app) dans le Finder au lieu de la lancer", async () => {
    register(manualGame('/Applications/Celeste.app'), 'darwin');
    await call('openFolder', 'manual:0123456789ab');
    expect(electron.showItemInFolder).toHaveBeenCalledWith('/Applications/Celeste.app');
    expect(electron.openPath).not.toHaveBeenCalled();
  });

  it('sur Mac, un vrai dossier de jeu s’ouvre toujours normalement', async () => {
    register(manualGame('/Users/moi/Jeux/Celeste'), 'darwin');
    await call('openFolder', 'manual:0123456789ab');
    expect(electron.openPath).toHaveBeenCalledWith('/Users/moi/Jeux/Celeste');
    expect(electron.showItemInFolder).not.toHaveBeenCalled();
  });

  it('sous Windows, rien ne change : le dossier s’ouvre', async () => {
    register(manualGame('D:\\Jeux\\Celeste'), 'win32');
    await call('openFolder', 'manual:0123456789ab');
    expect(electron.openPath).toHaveBeenCalledWith('D:\\Jeux\\Celeste');
    expect(electron.showItemInFolder).not.toHaveBeenCalled();
  });
});

describe('registerIpc — Xbox', () => {
  it('profil d’un ami Xbox : identifiant vérifié avant le service', async () => {
    const friendProfile = vi.fn(async () => null);
    const xbox = { ready: async () => undefined, status: () => ({ state: 'ok', updatedAt: null }), friends: () => ({ state: 'ok', friends: [], updatedAt: null }), friendProfile };
    const args = Array<undefined>(10).fill(undefined) as [];
    registerIpc(fakeService(false), {} as Settings, noUpdates(), () => null, ...args, { xbox } as never);
    expect(await call('getXboxFriendProfile', 'abc')).toBeNull();
    expect(await call('getXboxFriendProfile', '1)/x')).toBeNull();
    expect(friendProfile).not.toHaveBeenCalled();
    await call('getXboxFriendProfile', '2533274811111111');
    await call('getXboxFriendProfile', 'demo-x-sarah');
    expect(friendProfile.mock.calls.map((c) => (c as unknown[])[0])).toEqual(['2533274811111111', 'demo-x-sarah']);
    expect(await call('getXboxStatus')).toEqual({ state: 'ok', updatedAt: null });
  });
  it('« Se déconnecter » efface aussi la session Microsoft de la fenêtre de connexion', async () => {
    electron.fromPartition.mockReturnValue({ clearStorageData: electron.clearStorageData });
    const logout = vi.fn(async () => ({ state: 'signed-out', updatedAt: null }));
    const xbox = { ready: async () => undefined, status: () => ({ state: 'ok', updatedAt: null }), friends: () => ({ state: 'ok', friends: [], updatedAt: null }), friendProfile: async () => null, logout };
    const args = Array<undefined>(10).fill(undefined) as [];
    registerIpc(fakeService(false), {} as Settings, noUpdates(), () => null, ...args, { xbox } as never);
    expect(await call('xboxLogout')).toEqual({ state: 'signed-out', updatedAt: null });
    expect(logout).toHaveBeenCalledTimes(1);
    expect(electron.fromPartition).toHaveBeenCalledWith('xbox-login');
    expect(electron.clearStorageData).toHaveBeenCalledTimes(1);
  });
  it('sans service Xbox : indisponible', async () => {
    registerIpc(fakeService(false), {} as Settings, noUpdates(), () => null);
    expect(await call('getXboxStatus')).toEqual({ state: 'unavailable', updatedAt: null });
    expect(await call('getXboxFriends')).toEqual({ state: 'signed-out', friends: [], updatedAt: null });
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Game, LibrarySnapshot } from '@shared/types';

const electron = vi.hoisted(() => ({
  handlers: new Map<string, (e: unknown, ...args: unknown[]) => Promise<unknown>>(),
  openExternal: vi.fn(async () => undefined),
}));

vi.mock('electron', () => ({
  BrowserWindow: { fromWebContents: () => null },
  ipcMain: {
    handle: (channel: string, fn: (e: unknown, ...args: unknown[]) => Promise<unknown>) => electron.handlers.set(channel, fn),
    on: () => undefined,
  },
  shell: { openExternal: electron.openExternal, openPath: async () => '' },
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

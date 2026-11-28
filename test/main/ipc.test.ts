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

const call = (name: string, ...args: unknown[]) => electron.handlers.get(`steammm:${name}`)!({}, ...args);

beforeEach(() => {
  electron.handlers.clear();
  electron.openExternal.mockClear();
});

describe('registerIpc — play / install / update', () => {
  it('hands the action to the launcher outside demo mode', async () => {
    registerIpc(fakeService(false), {} as Settings, () => null);
    await call('play', 'steam:367520');
    await call('install', 'steam:367520');
    expect(electron.openExternal).toHaveBeenNthCalledWith(1, 'steam://rungameid/367520');
    expect(electron.openExternal).toHaveBeenNthCalledWith(2, 'steam://install/367520');
  });

  it("rejects with Error('demo') in demo mode instead of silently doing nothing", async () => {
    registerIpc(fakeService(true), {} as Settings, () => null);
    for (const action of ['play', 'install', 'update']) {
      await expect(call(action, 'steam:367520')).rejects.toThrow(/^demo$/);
    }
    expect(electron.openExternal).not.toHaveBeenCalled();
  });
});

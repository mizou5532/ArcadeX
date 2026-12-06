import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { LinkedFriend } from '@shared/types';
import { demoFriendLinks } from '@shared/demo-friends';
import type { IgdbClient } from '../../src/main/igdb/client';
import { Storage } from '../../src/main/storage';
import { LibraryService, type LibraryDeps } from '../../src/main/library-service';

const NOW = new Date('2026-12-06T12:00:00.000Z');
const crypto = { encrypt: (s: string) => Buffer.from(s, 'utf8'), decrypt: (b: Buffer) => b.toString('utf8') };
const KARIM: LinkedFriend = { id: 'ami:0123456789ab', name: 'Karim', accounts: [{ platform: 'riot', id: 'Karim#EUW' }], createdAt: '2026-12-01T10:00:00.000Z' };
const BROKEN = { id: 'ami:ffffffffffff', name: 'Sans compte', accounts: [{ platform: 'riot', id: 'pas de tag' }], createdAt: 'hier' };

let dir: string;
let services: LibraryService[] = [];
beforeEach(async () => { dir = await mkdtemp(path.join(os.tmpdir(), 'steammm-amis-')); });
afterEach(async () => {
  for (const s of services) { s.stopWatching(); await s.idle(); }
  services = [];
  await rm(dir, { recursive: true, force: true });
});

function setup(over: Partial<LibraryDeps> = {}) {
  const storage = new Storage(dir, crypto);
  const deps = {
    storage,
    loadSteam: async () => ({ games: [], errors: [] }),
    loadEpic: async () => ({ games: [], errors: [], session: null }),
    enrich: async (g) => g,
    igdbFactory: () => ({ findGame: async () => null }) as unknown as IgdbClient,
    steamPath: async () => null,
    isSteamRunning: async () => false,
    steamAchievements: async () => null,
    steamPrices: async () => new Map(),
    steamDlc: async () => [],
    now: () => NOW,
    ...over,
  } satisfies LibraryDeps;
  const service = new LibraryService(deps);
  services.push(service);
  return { storage, service };
}

describe('fiches d’amis — rangement', () => {
  it('reads them cleaned from disk and leaves out an empty or broken list', async () => {
    const { storage } = setup();
    await writeFile(path.join(dir, 'user-data.json'), JSON.stringify({ favorites: [], friendLinks: [KARIM, BROKEN, 'x'] }));
    expect((await storage.readUserData()).friendLinks).toEqual([KARIM]);
    await writeFile(path.join(dir, 'user-data.json'), JSON.stringify({ favorites: [], friendLinks: 'pas une liste' }));
    expect('friendLinks' in (await storage.readUserData())).toBe(false);
  });
});

describe('fiches d’amis — bibliothèque', () => {
  it('saves the cleaned list, announces the change and asks for a sync', async () => {
    const { storage, service } = setup();
    const events: string[] = [];
    service.on('changed', () => events.push('changed'));
    service.on('userDataChanged', () => events.push('sync'));
    expect(await service.friendLinks()).toEqual([]);
    expect(await service.setFriendLinks([KARIM, BROKEN])).toEqual([KARIM]);
    expect(await service.friendLinks()).toEqual([KARIM]);
    await service.idle();
    expect((await storage.readUserData()).friendLinks).toEqual([KARIM]);
    expect(events).toEqual(['sync', 'changed']);
  });

  it('drops the key when the list becomes empty, and treats a non-list as empty', async () => {
    const { storage, service } = setup();
    await service.setFriendLinks([KARIM]);
    expect(await service.setFriendLinks('pas une liste')).toEqual([]);
    await service.idle();
    expect('friendLinks' in (await storage.readUserData())).toBe(false);
    expect('friendLinks' in JSON.parse(await readFile(path.join(dir, 'user-data.json'), 'utf8'))).toBe(false);
  });

  it('keeps demo cards in memory, starting from the demo ones, and writes nothing', async () => {
    const { storage, service } = setup({ forceDemo: true });
    expect(await service.friendLinks()).toEqual(demoFriendLinks());
    expect(await service.setFriendLinks([KARIM])).toEqual([KARIM]);
    expect(await service.friendLinks()).toEqual([KARIM]);
    await service.idle();
    expect('friendLinks' in (await storage.readUserData())).toBe(false);
  });
});

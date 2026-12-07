import { describe, expect, it, vi } from 'vitest';
import { SteamNicknameStore } from '../../src/main/steam-nicknames-store';

const ID = '76561198000000001';
const ID2 = '76561198000000002';

function setup(read: () => Promise<Map<string, string> | null>, cache: unknown = null) {
  let disk = cache;
  const writeCache = vi.fn(async (v: unknown) => {
    disk = JSON.parse(JSON.stringify(v));
  });
  const store = new SteamNicknameStore({ read, readCache: async () => disk, writeCache, now: () => Date.parse('2026-12-07T10:00:00Z') });
  return { store, writeCache, disk: () => disk };
}

describe('SteamNicknameStore', () => {
  it('relit le dernier relevé sans Contrôle direct', async () => {
    const { store } = setup(async () => null, { v: 1, at: '2026-12-06T10:00:00.000Z', list: [[ID, 'Kiki'], ['bad', 'X']] });
    await store.load();
    expect(store.map()).toEqual(new Map([[ID, 'Kiki']]));
    expect(store.found()).toBe(1);
  });

  it('ignore un cache abîmé', async () => {
    const { store } = setup(async () => null, { v: 2, list: 'oops' });
    await store.load();
    expect(store.map().size).toBe(0);
    expect(store.found()).toBeNull();
  });

  it('enregistre un nouveau relevé et dit s’il a changé', async () => {
    let next: Map<string, string> | null = new Map([[ID, 'Kiki']]);
    const { store, writeCache, disk } = setup(async () => next);
    await store.load();
    expect(await store.refresh()).toBe(true);
    expect(disk()).toEqual({ v: 1, at: '2026-12-07T10:00:00.000Z', list: [[ID, 'Kiki']] });
    expect(await store.refresh()).toBe(false);
    expect(writeCache).toHaveBeenCalledTimes(1);
    next = new Map([[ID, 'Kiki'], [ID2, 'Momo']]);
    expect(await store.refresh()).toBe(true);
    expect(store.found()).toBe(2);
  });

  it('garde les derniers surnoms quand Steam ne répond pas', async () => {
    let next: Map<string, string> | null = new Map([[ID, 'Kiki']]);
    const { store, writeCache } = setup(async () => next);
    await store.refresh();
    next = null;
    expect(await store.refresh()).toBe(false);
    expect(store.map().get(ID)).toBe('Kiki');
    expect(writeCache).toHaveBeenCalledTimes(1);
  });

  it('survit à une lecture qui échoue', async () => {
    const { store } = setup(async () => {
      throw new Error('cef');
    });
    await store.load();
    expect(await store.refresh()).toBe(false);
  });
});

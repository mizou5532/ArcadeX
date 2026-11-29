import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { flattenUserData, mergeHistory, mergeItems, parseSyncFile, unflattenUserData } from '../../src/main/sync-merge';
import { SYNC_FILE, SyncService, type SyncDeps } from '../../src/main/sync-service';
import type { PlaytimeHistory, UserData } from '../../src/main/storage';

const ud = (over: Partial<UserData> = {}): UserData => ({ favorites: [], hidden: [], collections: {}, demo: false, collectionOrder: [], collectionStyles: {}, ...over });
const hist = (over: Partial<PlaytimeHistory> = {}): PlaytimeHistory => ({ lastSeen: {}, epicLastPlayed: {}, days: {}, ...over });

describe('données perso : éclatement', () => {
  it('round-trips and keeps local-only data', () => {
    const u = ud({
      favorites: ['steam:1'], hidden: ['epic:x'], collections: { 'steam:1': ['À finir'] }, collectionOrder: ['À finir'], collectionStyles: { 'À finir': { color: 'cyan' } },
      notes: { 'steam:1': { status: 'playing', rating: 4 } }, links: { 'steam:1': [{ title: 'Wiki', url: 'https://w' }] },
      customArt: { 'steam:1': { cover: 'https://img/c.jpg', hero: 'steammm-img://custom/h.png' } }, autoArt: { 'steam:2': { cover: 'https://a' } }, demo: true,
    });
    const items = flattenUserData(u);
    expect(items['art:steam:1']).toEqual({ cover: 'https://img/c.jpg' });
    expect(Object.keys(items).some((k) => k.startsWith('demo') || k.includes('auto'))).toBe(false);
    const back = unflattenUserData(items, u);
    expect(back).toEqual(u);
  });
});

describe('fusion à trois branches', () => {
  it('keeps the side that changed, propagates deletions, newest wins a real conflict', () => {
    const base = { 'fav:a': true, 'fav:b': true, 'note:a': { rating: 3 } };
    const local = { 'fav:a': true, 'note:a': { rating: 4 }, 'fav:c': true }; // b retiré ici, note changée, c ajouté
    const remote = { 'fav:a': true, 'fav:b': true, 'note:a': { rating: 5 }, 'fav:d': true }; // note changée, d ajouté
    expect(mergeItems(base, local, remote, true)).toEqual({ 'fav:a': true, 'note:a': { rating: 4 }, 'fav:c': true, 'fav:d': true });
    expect(mergeItems(base, local, remote, false)['note:a']).toEqual({ rating: 5 });
  });
  it('unions both sides on the first sync (no base)', () => {
    expect(mergeItems({}, { 'fav:a': true }, { 'fav:b': true }, true)).toEqual({ 'fav:a': true, 'fav:b': true });
  });
});

describe('historique', () => {
  it('takes the maximum, never the sum, and merges sessions without duplicates', () => {
    const l = hist({
      lastSeen: { a: 100 }, days: { '2026-11-28': { minutes: 60, games: ['a'] } }, perGame: { a: { '2026-11-28': 60 } },
      sessions: { a: [{ start: '2026-11-28T10:00:00Z', minutes: 60 }] }, firstSeen: { a: '2026-01-01' }, liveCounted: { a: 5 },
      epicLastPlayed: { 'epic:x': '2026-11-01T00:00:00Z' },
    });
    const r = hist({
      lastSeen: { a: 120, b: 10 }, days: { '2026-11-28': { minutes: 60, games: ['a'] }, '2026-11-29': { minutes: 30, games: ['b'] } }, perGame: { a: { '2026-11-28': 60 } },
      sessions: { a: [{ start: '2026-11-28T10:00:00Z', minutes: 60 }, { start: '2026-11-29T10:00:00Z', minutes: 20 }] }, firstSeen: { a: '2025-12-01' },
      epicLastPlayed: { 'epic:x': '2026-11-20T00:00:00Z' },
    });
    const m = mergeHistory(l, r);
    expect(m.lastSeen).toEqual({ a: 120, b: 10 });
    expect(m.days['2026-11-28'].minutes).toBe(60);
    expect(m.perGame!.a['2026-11-28']).toBe(60);
    expect(m.sessions!.a).toHaveLength(2);
    expect(m.firstSeen!.a).toBe('2025-12-01');
    expect(m.epicLastPlayed['epic:x']).toBe('2026-11-20T00:00:00Z');
    expect(m.liveCounted).toEqual({ a: 5 });
  });
});

describe('fichier de synchro', () => {
  it('rejects unreadable files and flags future versions', () => {
    expect(parseSyncFile({ v: 2 })).toBe('future');
    expect(parseSyncFile({ nope: 1 })).toBeNull();
    expect(parseSyncFile({ v: 1, updatedAt: 'x', items: {}, history: {} })).toMatchObject({ v: 1, history: { lastSeen: {}, days: {} } });
  });
});

function setup(opts: { folder?: string | null; remote?: string | null; local?: UserData; history?: PlaytimeHistory; exists?: boolean; demo?: boolean } = {}) {
  let folder = opts.folder === undefined ? '/cloud' : opts.folder;
  const files = new Map<string, string>();
  if (opts.remote !== undefined && opts.remote !== null && folder) files.set(path.join(folder, SYNC_FILE), opts.remote);
  let base: unknown = null;
  let localData = { userData: opts.local ?? ud(), history: opts.history ?? hist() };
  const listeners: (() => void)[] = [];
  const library = {
    syncData: vi.fn(async () => localData),
    applySyncData: vi.fn(async (u: UserData, h: PlaytimeHistory) => {
      localData = { userData: u, history: h };
    }),
    demoMode: vi.fn(async () => opts.demo === true),
    on: (_e: 'userDataChanged', cb: () => void) => listeners.push(cb),
  };
  let t = Date.parse('2026-11-29T12:00:00.000Z');
  const deps: SyncDeps = {
    getFolder: () => folder,
    setFolder: async (f) => {
      folder = f;
    },
    library,
    readFile: async (f) => files.get(f) ?? null,
    writeFile: vi.fn(async (f: string, text: string) => {
      files.set(f, text);
    }),
    folderExists: async () => opts.exists !== false,
    readBase: async () => base,
    writeBase: async (v) => {
      base = JSON.parse(JSON.stringify(v));
    },
    device: 'PC-de-test',
    now: () => t,
  };
  const service = new SyncService(deps);
  return { service, deps, library, files, file: () => files.get(path.join('/cloud', SYNC_FILE)), local: () => localData, edit: (u: UserData) => {
    localData = { ...localData, userData: u };
    t += 1000;
    listeners.forEach((l) => l());
  }, advance: (ms: number) => (t += ms) };
}

describe('SyncService', () => {
  it('creates the file on the first sync', async () => {
    const s = setup({ local: ud({ favorites: ['steam:1'] }) });
    const st = await s.service.syncNow();
    expect(st).toMatchObject({ status: 'ok', folder: '/cloud' });
    expect(JSON.parse(s.file()!)).toMatchObject({ v: 1, device: 'PC-de-test', items: { 'fav:steam:1': true } });
    s.service.stop();
  });

  it('merges the other computer’s changes into this one and writes back the union', async () => {
    const remote = JSON.stringify({ v: 1, updatedAt: '2026-11-29T11:00:00.000Z', device: 'MacBook', items: { 'fav:steam:2': true }, history: { lastSeen: {}, epicLastPlayed: {}, days: {} } });
    const s = setup({ remote, local: ud({ favorites: ['steam:1'] }) });
    const st = await s.service.syncNow();
    expect(st.otherDevice).toBe('MacBook');
    expect(s.library.applySyncData).toHaveBeenCalled();
    expect(s.local().userData.favorites.sort()).toEqual(['steam:1', 'steam:2']);
    expect(Object.keys(JSON.parse(s.file()!).items).sort()).toEqual(['fav:steam:1', 'fav:steam:2']);
    s.service.stop();
  });

  it('propagates a removal made on this computer after a sync', async () => {
    const s = setup({ local: ud({ favorites: ['steam:1', 'steam:2'] }) });
    await s.service.syncNow();
    s.edit(ud({ favorites: ['steam:1'] }));
    await s.service.syncNow();
    expect(Object.keys(JSON.parse(s.file()!).items)).toEqual(['fav:steam:1']);
    s.service.stop();
  });

  it('never overwrites an unreadable or newer-version file', async () => {
    const bad = setup({ remote: '{oops' });
    expect((await bad.service.syncNow()).status).toBe('error');
    expect(bad.deps.writeFile).not.toHaveBeenCalled();
    const future = setup({ remote: JSON.stringify({ v: 2 }) });
    expect((await future.service.syncNow()).error).toMatch(/plus récente/);
    expect(future.deps.writeFile).not.toHaveBeenCalled();
    bad.service.stop();
    future.service.stop();
  });

  it('reports a missing folder, does nothing when off or in demo mode', async () => {
    expect((await setup({ exists: false }).service.syncNow()).error).toMatch(/introuvable/);
    expect((await setup({ folder: null }).service.syncNow()).status).toBe('off');
    const demo = setup({ demo: true });
    await demo.service.syncNow();
    expect(demo.deps.writeFile).not.toHaveBeenCalled();
  });

  it('does not rewrite the file when nothing changed', async () => {
    const s = setup({ local: ud({ favorites: ['steam:1'] }) });
    await s.service.syncNow();
    s.advance(60_000);
    await s.service.syncNow();
    expect(s.deps.writeFile).toHaveBeenCalledTimes(1);
    s.service.stop();
  });
});

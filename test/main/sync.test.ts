import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { ancestorsAfter, descendsFrom, flattenUserData, MAX_ANCESTORS, mergeHistory, mergeItems, parseSyncFile, remoteItemsFor, remoteTimeOf, unflattenUserData, type SyncFile } from '../../src/main/sync-merge';
import type { FriendAccount, LinkedFriend } from '@shared/types';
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

const card = (id: string, name: string, accounts: FriendAccount[], createdAt: string): LinkedFriend => ({ id, name, accounts, createdAt });
const KARIM = card('ami:00000000000b', 'Karim', [{ platform: 'riot', id: 'Karim#EUW' }], '2026-12-01T10:00:00.000Z');
const EMPTY_HISTORY = { lastSeen: {}, epicLastPlayed: {}, days: {} };

describe('données perso : fiches d’amis', () => {
  it('round-trips each card as a friend:<id> item, cleaned on the way back', () => {
    const items = flattenUserData(ud({ friendLinks: [KARIM] }));
    expect(items).toEqual({ 'friend:ami:00000000000b': KARIM });
    expect(unflattenUserData(items, ud())).toEqual(ud({ friendLinks: [KARIM] }));
    expect(unflattenUserData({ ...items, 'friend:ami:000000000bad': { id: 'ami:000000000bad', name: '', accounts: [] } }, ud()).friendLinks).toEqual([KARIM]);
    expect('friendLinks' in unflattenUserData({ 'fav:steam:1': true }, ud({ friendLinks: [KARIM] }))).toBe(false);
  });

  it('settles an account claimed on both computers the same way everywhere: the older card keeps it', () => {
    const young = card('ami:00000000000a', 'K.', [{ platform: 'riot', id: 'karim#euw' }, { platform: 'epic', id: 'kk' }], '2026-12-02T10:00:00.000Z');
    const one = unflattenUserData({ [`friend:${young.id}`]: young, [`friend:${KARIM.id}`]: KARIM }, ud()).friendLinks;
    const two = unflattenUserData({ [`friend:${KARIM.id}`]: KARIM, [`friend:${young.id}`]: young }, ud()).friendLinks;
    expect(one).toEqual([KARIM, { ...young, accounts: [{ platform: 'epic', id: 'kk' }] }]);
    expect(two).toEqual(one);
  });

  it('ignores what a file from an older version says about friend cards (it cannot keep them)', () => {
    const base = { [`friend:${KARIM.id}`]: KARIM, 'fav:steam:1': true };
    const old = parseSyncFile({ v: 1, updatedAt: 'x', items: { 'fav:steam:2': true }, history: EMPTY_HISTORY }) as SyncFile;
    expect(remoteItemsFor(old, base)).toEqual({ 'fav:steam:2': true, [`friend:${KARIM.id}`]: KARIM });
    const recent = parseSyncFile({ v: 1, updatedAt: 'x', items: { 'fav:steam:2': true }, history: EMPTY_HISTORY, kinds: ['friend', 3] }) as SyncFile;
    expect(recent.kinds).toEqual(['friend']);
    expect(remoteItemsFor(recent, base)).toEqual({ 'fav:steam:2': true });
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

function setup(opts: { folder?: string | null; remote?: string | null; local?: UserData; history?: PlaytimeHistory; exists?: boolean; demo?: boolean; damaged?: boolean; files?: Map<string, string>; device?: string } = {}) {
  let folder = opts.folder === undefined ? '/cloud' : opts.folder;
  const files = opts.files ?? new Map<string, string>();
  if (opts.remote !== undefined && opts.remote !== null && folder) files.set(path.join(folder, SYNC_FILE), opts.remote);
  let base: unknown = null;
  let localData = { userData: opts.local ?? ud(), history: opts.history ?? hist() };
  const listeners: (() => void)[] = [];
  const library = {
    syncData: vi.fn(async () => (opts.damaged ? { ...localData, damaged: true } : localData)),
    applySyncData: vi.fn(async (u: UserData, h: PlaytimeHistory) => {
      localData = { userData: u, history: h };
      return true;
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
    folderStatus: async () => (opts.exists === false ? 'missing' : 'ok'),
    readBase: async () => base,
    writeBase: async (v) => {
      base = JSON.parse(JSON.stringify(v));
    },
    device: opts.device ?? 'PC-de-test',
    now: () => t,
  };
  const service = new SyncService(deps);
  const notices: string[] = [];
  service.on('notice', (m: string) => notices.push(m));
  return { service, deps, library, files, notices, base: () => base as Record<string, unknown> | null, setRemote: (text: string) => files.set(path.join('/cloud', SYNC_FILE), text), file: () => files.get(path.join('/cloud', SYNC_FILE)), local: () => localData, edit: (u: UserData) => {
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

  it('never deletes data when both computers wrote before the cloud exchanged files (crossed writes)', async () => {
    // Le PC synchronise (base = sa version), puis le Mac écrit sans avoir vu le fichier du PC : le cloud garde celui du Mac.
    const s = setup({ local: ud({ favorites: ['steam:pc1', 'steam:pc2'] }) });
    await s.service.syncNow();
    s.setRemote(JSON.stringify({ v: 1, updatedAt: '2026-11-29T12:00:30.000Z', device: 'MacBook', rev: 'mac-1', parent: null, items: { 'fav:steam:mac': true }, history: { lastSeen: {}, epicLastPlayed: {}, days: {} } }));
    s.advance(60_000);
    await s.service.syncNow();
    expect(s.local().userData.favorites.sort()).toEqual(['steam:mac', 'steam:pc1', 'steam:pc2']);
    expect(Object.keys(JSON.parse(s.file()!).items).sort()).toEqual(['fav:steam:mac', 'fav:steam:pc1', 'fav:steam:pc2']);
    s.service.stop();
  });

  it('still propagates a deletion made on the other computer from our own version', async () => {
    const s = setup({ local: ud({ favorites: ['steam:1', 'steam:2'] }) });
    await s.service.syncNow();
    const mine = JSON.parse(s.file()!) as { rev: string };
    s.setRemote(JSON.stringify({ v: 1, updatedAt: '2026-11-29T12:00:30.000Z', device: 'MacBook', rev: 'mac-2', parent: mine.rev, items: { 'fav:steam:1': true }, history: { lastSeen: {}, epicLastPlayed: {}, days: {} } }));
    s.advance(60_000);
    await s.service.syncNow();
    expect(s.local().userData.favorites).toEqual(['steam:1']);
    s.service.stop();
  });

  it('does not rewrite anything when only the key order differs', async () => {
    const history = { days: { b: { minutes: 1, games: ['x'] }, a: { minutes: 2, games: ['y'] } }, epicLastPlayed: {}, lastSeen: { z: 1, y: 2 } };
    const remote = JSON.stringify({ v: 1, updatedAt: '2026-11-29T11:00:00.000Z', device: 'MacBook', rev: 'r1', items: { 'fav:b': true, 'fav:a': true }, history });
    const s = setup({ remote, local: ud({ favorites: ['a', 'b'] }), history: hist({ lastSeen: { y: 2, z: 1 }, days: { a: { minutes: 2, games: ['y'] }, b: { minutes: 1, games: ['x'] } } }) });
    await s.service.syncNow();
    expect(s.library.applySyncData).not.toHaveBeenCalled();
    expect(s.deps.writeFile).not.toHaveBeenCalled();
    s.service.stop();
  });

  it('retries instead of overwriting an edit made during the sync', async () => {
    const remote = JSON.stringify({ v: 1, updatedAt: '2026-11-29T11:00:00.000Z', device: 'MacBook', rev: 'r1', items: { 'fav:steam:2': true }, history: { lastSeen: {}, epicLastPlayed: {}, days: {} } });
    const s = setup({ remote, local: ud({ favorites: ['steam:1'] }) });
    s.library.applySyncData.mockResolvedValueOnce(false);
    await s.service.syncNow();
    expect(s.library.applySyncData).toHaveBeenCalledTimes(2);
    s.service.stop();
  });

  it('never loses friend cards to the other computer running an older version', async () => {
    const s = setup({ local: ud({ friendLinks: [KARIM] }) });
    await s.service.syncNow();
    const mine = JSON.parse(s.file()!) as { rev: string; kinds: string[] };
    expect(mine.kinds).toEqual(['friend']);
    // Le Mac (ancienne version) a réécrit le fichier sans les fiches, qu'il ne connaît pas.
    s.setRemote(JSON.stringify({ v: 1, updatedAt: '2026-11-29T12:00:30.000Z', device: 'MacBook', rev: 'mac-2', parent: mine.rev, items: { 'fav:steam:9': true }, history: EMPTY_HISTORY }));
    s.advance(60_000);
    await s.service.syncNow();
    expect(s.local().userData.friendLinks).toEqual([KARIM]);
    expect(s.local().userData.favorites).toEqual(['steam:9']);
    expect(JSON.parse(s.file()!).items[`friend:${KARIM.id}`]).toEqual(KARIM);
    s.service.stop();
  });

  it('still applies a friend card removed on a computer that knows them', async () => {
    const s = setup({ local: ud({ friendLinks: [KARIM] }) });
    await s.service.syncNow();
    const mine = JSON.parse(s.file()!) as { rev: string };
    s.setRemote(JSON.stringify({ v: 1, updatedAt: '2026-11-29T12:00:30.000Z', device: 'MacBook', rev: 'mac-2', parent: mine.rev, kinds: ['friend'], items: {}, history: EMPTY_HISTORY }));
    s.advance(60_000);
    await s.service.syncNow();
    expect(s.local().userData.friendLinks).toBeUndefined();
    s.service.stop();
  });

  it('reports a refused folder permission', async () => {
    const s = setup();
    s.deps.folderStatus = async () => 'denied';
    expect((await s.service.syncNow()).error).toMatch(/accès/);
  });
});

describe('historique : total du jour', () => {
  it('adds games played on each computer the same day', () => {
    const m = mergeHistory(
      hist({ days: { d: { minutes: 60, games: ['a'] } }, perGame: { a: { d: 60 } } }),
      hist({ days: { d: { minutes: 30, games: ['b'] } }, perGame: { b: { d: 30 } } }),
    );
    expect(m.days.d).toEqual({ minutes: 90, games: ['a', 'b'] });
  });

});

const many = (n: number, prefix = 'steam:') => Array.from({ length: n }, (_, i) => `${prefix}${i + 1}`);
const fileFavorites = (text: string) => Object.keys((JSON.parse(text) as { items: Record<string, unknown> }).items).filter((k) => k.startsWith('fav:')).sort();

describe('données perso abîmées (n° 1 de l’audit)', () => {
  it('never empties the other computer when the local file was lost: everything comes back from the sync file', async () => {
    const remote = JSON.stringify({ v: 1, updatedAt: '2026-11-29T11:00:00.000Z', device: 'MacBook', rev: 'r1', items: { 'fav:steam:1': true, 'fav:steam:2': true }, history: EMPTY_HISTORY });
    const s = setup({ remote, local: ud(), damaged: true });
    const st = await s.service.syncNow();
    expect(st.status).toBe('ok');
    expect(st.warning).toMatch(/abîmées/);
    expect(s.notices).toHaveLength(1);
    expect(s.local().userData.favorites.sort()).toEqual(['steam:1', 'steam:2']);
    expect(fileFavorites(s.file()!)).toEqual(['fav:steam:1', 'fav:steam:2']);
    expect(s.deps.writeFile).not.toHaveBeenCalled();
    s.service.stop();
  });

  it('even with an older base: a damaged local side is never read as “everything deleted”', async () => {
    const s = setup({ local: ud({ favorites: ['steam:1', 'steam:2'] }) });
    await s.service.syncNow();
    const mine = JSON.parse(s.file()!) as { rev: string };
    // Relance : fichier local illisible, données vides ; le fichier de synchro est toujours le nôtre.
    const again = setup({ remote: s.file()!, local: ud(), damaged: true });
    await again.deps.writeBase({ folder: '/cloud', items: { 'fav:steam:1': true, 'fav:steam:2': true }, localModifiedAt: 0, rev: mine.rev });
    await again.service.syncNow();
    expect(again.local().userData.favorites.sort()).toEqual(['steam:1', 'steam:2']);
    expect(again.deps.writeFile).not.toHaveBeenCalled();
    s.service.stop();
    again.service.stop();
  });

  it('pauses (no file written) when the local data is damaged and there is no sync file to recover from, then recovers once it shows up', async () => {
    const s = setup({ local: ud(), damaged: true });
    const st = await s.service.syncNow();
    expect(st.status).toBe('error');
    expect(st.error).toMatch(/abîmées/);
    expect(s.notices).toEqual([st.error]);
    expect(s.deps.writeFile).not.toHaveBeenCalled();
    expect(s.base()).toMatchObject({ recover: true });
    s.setRemote(JSON.stringify({ v: 1, updatedAt: '2026-11-29T11:00:00.000Z', device: 'MacBook', rev: 'r1', items: { 'fav:steam:7': true }, history: EMPTY_HISTORY }));
    expect((await s.service.syncNow()).status).toBe('ok');
    expect(s.local().userData.favorites).toEqual(['steam:7']);
    expect(s.base()!.recover).toBeUndefined();
    s.service.stop();
  });

  it('does not propagate a mass deletion vs the last synced version (local side), and says so', async () => {
    const s = setup({ local: ud({ favorites: many(25) }) });
    await s.service.syncNow();
    s.edit(ud({ favorites: ['steam:1'] }));
    const st = await s.service.syncNow();
    expect(st.warning).toMatch(/par prudence/);
    expect(fileFavorites(s.file()!)).toHaveLength(25);
    expect(s.local().userData.favorites).toHaveLength(25);
    s.service.stop();
  });

  it('does not apply a mass deletion coming from the other computer either', async () => {
    const s = setup({ local: ud({ favorites: many(25) }) });
    await s.service.syncNow();
    const mine = JSON.parse(s.file()!) as { rev: string };
    s.setRemote(JSON.stringify({ v: 1, updatedAt: '2026-11-29T12:00:30.000Z', device: 'MacBook', rev: 'mac-2', parent: mine.rev, kinds: ['friend'], items: {}, history: EMPTY_HISTORY }));
    s.advance(60_000);
    await s.service.syncNow();
    expect(s.local().userData.favorites).toHaveLength(25);
    expect(fileFavorites(s.file()!)).toHaveLength(25);
    s.service.stop();
  });

  it('still propagates ordinary deletions (a few items, or a small library)', async () => {
    const s = setup({ local: ud({ favorites: many(25) }) });
    await s.service.syncNow();
    s.edit(ud({ favorites: many(20) }));
    const st = await s.service.syncNow();
    expect(st.warning).toBeUndefined();
    expect(fileFavorites(s.file()!)).toHaveLength(20);
    s.service.stop();
  });
});

describe('enregistrement local raté (n° 3 de l’audit)', () => {
  it('does not advance the sync base when the local save failed, so an item added on the other computer is never lost', async () => {
    const s = setup({ local: ud({ favorites: ['steam:1'] }) });
    await s.service.syncNow();
    const mine = JSON.parse(s.file()!) as { rev: string };
    const baseBefore = JSON.stringify(s.base());
    // Le Mac ajoute steam:2 ; ici, l'enregistrement local échoue (fichier bloqué).
    s.setRemote(JSON.stringify({ v: 1, updatedAt: '2026-11-29T12:00:30.000Z', device: 'MacBook', rev: 'mac-2', parent: mine.rev, kinds: ['friend'], items: { 'fav:steam:1': true, 'fav:steam:2': true }, history: EMPTY_HISTORY }));
    s.advance(60_000);
    s.library.applySyncData.mockRejectedValueOnce(Object.assign(new Error('EPERM'), { code: 'EPERM' }));
    const st = await s.service.syncNow();
    expect(st.status).toBe('error');
    expect(st.error).toMatch(/enregistrer/);
    expect(s.notices).toEqual([st.error]);
    expect(JSON.stringify(s.base())).toBe(baseBefore);
    // « Relance » : le disque n'a toujours pas steam:2 ; la synchro suivante le reprend au lieu de le supprimer.
    expect(s.local().userData.favorites).toEqual(['steam:1']);
    await s.service.syncNow();
    expect(s.local().userData.favorites.sort()).toEqual(['steam:1', 'steam:2']);
    expect(fileFavorites(s.file()!)).toEqual(['fav:steam:1', 'fav:steam:2']);
    s.service.stop();
  });

  it('waits (nothing written) while personal data in memory could not be saved to disk', async () => {
    const s = setup({ local: ud({ favorites: ['steam:1'] }) });
    s.library.syncData.mockImplementationOnce(async () => ({ ...s.local(), unsaved: true }));
    const st = await s.service.syncNow();
    expect(st.status).toBe('error');
    expect(s.deps.writeFile).not.toHaveBeenCalled();
    expect(s.base()).toBeNull();
    expect((await s.service.syncNow()).status).toBe('ok');
    s.service.stop();
  });
});

describe('suppressions qui reviennent (n° 2 de l’audit)', () => {
  it('keeps a favorite deleted on A deleted on B too, even when A synced twice while B was off', async () => {
    const files = new Map<string, string>();
    const a = setup({ files, device: 'A', local: ud({ favorites: ['steam:x', 'steam:y'] }) });
    await a.service.syncNow();
    const b = setup({ files, device: 'B', local: ud({ favorites: ['steam:x', 'steam:y'] }) });
    await b.service.syncNow();
    b.service.stop(); // B éteint
    a.edit(ud({ favorites: ['steam:y'] })); // A supprime X…
    await a.service.syncNow();
    a.edit(ud({ favorites: ['steam:y', 'steam:z'] })); // …puis synchronise une 2e fois
    await a.service.syncNow();
    expect((JSON.parse(a.file()!) as { ancestors: string[] }).ancestors.length).toBeGreaterThanOrEqual(2);
    await b.service.syncNow(); // B redémarre
    expect(b.local().userData.favorites.sort()).toEqual(['steam:y', 'steam:z']);
    expect(fileFavorites(b.file()!)).toEqual(['fav:steam:y', 'fav:steam:z']);
    await a.service.syncNow();
    expect(a.local().userData.favorites.sort()).toEqual(['steam:y', 'steam:z']);
    a.service.stop();
  });

  it('keeps the list of earlier versions short and reads old files without it', () => {
    const f = parseSyncFile({ v: 1, updatedAt: 'x', items: {}, history: EMPTY_HISTORY, rev: 'r3', parent: 'r2', ancestors: ['r2', 'r1', 7] }) as SyncFile;
    expect(f.ancestors).toEqual(['r2', 'r1']);
    expect(descendsFrom(f, 'r1')).toBe(true);
    expect(descendsFrom(f, 'autre')).toBe(false);
    expect(ancestorsAfter(f)).toEqual(['r3', 'r2', 'r1']);
    const old = parseSyncFile({ v: 1, updatedAt: 'x', items: {}, history: EMPTY_HISTORY, rev: 'r3', parent: 'r2' }) as SyncFile;
    expect(descendsFrom(old, 'r2')).toBe(true);
    expect(ancestorsAfter(old)).toEqual(['r3', 'r2']);
    const long = { ...f, ancestors: Array.from({ length: 400 }, (_, i) => `r${i}`) };
    expect(ancestorsAfter(long)).toHaveLength(MAX_ANCESTORS);
  });
});

describe('conflits : heure par élément (n° 13 de l’audit)', () => {
  const at = (iso: string) => Date.parse(iso);
  const note = (rating: number) => ({ 'steam:1': { rating } });

  it('decides a conflict with the time of that item, not the time the whole file was written', async () => {
    const s = setup({ local: ud({ notes: note(1) }) });
    await s.service.syncNow(); // 12:00:00
    const mine = JSON.parse(s.file()!) as { rev: string };
    s.edit(ud({ notes: note(3) })); // ici, à 12:00:01 (synchro pas encore faite : dossier hors ligne…)
    // Le Mac a changé la même note à 12:00:00,5, puis autre chose à 17:00 : son fichier est daté de 17:00.
    s.setRemote(JSON.stringify({
      v: 1, updatedAt: '2026-11-29T17:00:00.000Z', device: 'MacBook', rev: 'mac-2', parent: mine.rev, kinds: ['friend'],
      items: { 'note:steam:1': { rating: 2 }, 'fav:steam:9': true }, history: EMPTY_HISTORY,
      times: { 'note:steam:1': at('2026-11-29T12:00:00.500Z'), 'fav:steam:9': at('2026-11-29T17:00:00.000Z') },
    }));
    s.advance(5.5 * 3600_000);
    await s.service.syncNow();
    expect(s.local().userData.notes).toEqual(note(3));
    expect(s.local().userData.favorites).toEqual(['steam:9']);
    const out = JSON.parse(s.file()!) as { items: Record<string, unknown>; times: Record<string, number> };
    expect(out.items['note:steam:1']).toEqual({ rating: 3 });
    expect(out.times['note:steam:1']).toBe(at('2026-11-29T12:00:01.000Z'));
    expect(out.times['fav:steam:9']).toBe(at('2026-11-29T17:00:00.000Z'));
    s.service.stop();
  });

  it('a computer whose clock runs days ahead no longer wins with older data', async () => {
    const s = setup({ local: ud({ notes: note(1) }) });
    await s.service.syncNow(); // 12:00:00 ici
    const mine = JSON.parse(s.file()!) as { rev: string };
    s.advance(10 * 60_000);
    s.edit(ud({ notes: note(3) })); // modifié ici à 12:10:01, la dernière modification réelle
    // Le Mac (horloge en avance de 3 jours) a modifié la note à 12:05 et écrit son fichier à 12:06, heures réelles.
    const ahead = 3 * 24 * 3600_000;
    s.setRemote(JSON.stringify({
      v: 1, updatedAt: new Date(at('2026-11-29T12:06:00.000Z') + ahead).toISOString(), device: 'MacBook', rev: 'mac-2', parent: mine.rev, kinds: ['friend'],
      items: { 'note:steam:1': { rating: 2 } }, history: EMPTY_HISTORY, times: { 'note:steam:1': at('2026-11-29T12:05:00.000Z') + ahead },
    }));
    await s.service.syncNow();
    expect(s.local().userData.notes).toEqual(note(3));
    expect((JSON.parse(s.file()!) as { items: Record<string, unknown> }).items['note:steam:1']).toEqual({ rating: 3 });
    s.service.stop();
  });

  it('never trusts an item time later than the file itself', () => {
    const f = parseSyncFile({ v: 1, updatedAt: '2026-11-29T12:00:00.000Z', items: {}, history: EMPTY_HISTORY, times: { a: at('2030-01-01T00:00:00.000Z'), b: 'x', c: at('2026-11-29T11:00:00.000Z') } }) as SyncFile;
    expect(f.times).toEqual({ a: at('2030-01-01T00:00:00.000Z'), c: at('2026-11-29T11:00:00.000Z') });
    const time = remoteTimeOf(f, at('2026-11-29T13:00:00.000Z'));
    expect(time('a')).toBe(at('2026-11-29T12:00:00.000Z'));
    expect(time('c')).toBe(at('2026-11-29T11:00:00.000Z'));
    expect(time('sans-heure')).toBe(at('2026-11-29T12:00:00.000Z')); // ancien fichier : heure d'écriture
  });

  it('still merges old files without per-item times (newest file wins a real conflict, as before)', async () => {
    const s = setup({ local: ud({ notes: note(1) }) });
    await s.service.syncNow();
    const mine = JSON.parse(s.file()!) as { rev: string };
    s.edit(ud({ notes: note(3) })); // 12:00:01
    s.setRemote(JSON.stringify({ v: 1, updatedAt: '2026-11-29T12:00:30.000Z', device: 'MacBook', rev: 'mac-2', parent: mine.rev, items: { 'note:steam:1': { rating: 2 } }, history: EMPTY_HISTORY }));
    s.advance(60_000);
    await s.service.syncNow();
    expect(s.local().userData.notes).toEqual(note(2));
    s.service.stop();
  });
});

describe('fichier de synchro revérifié (n° 16 de l’audit)', () => {
  it('never lets a "__proto__" key through (no prototype change, nothing crashes)', () => {
    const f = parseSyncFile(JSON.parse('{"v":1,"updatedAt":"x","items":{"__proto__":{"polluted":true},"fav:steam:1":true},"history":{},"times":{"__proto__":5}}')) as SyncFile;
    expect(Object.keys(f.items)).toEqual(['fav:steam:1']);
    expect(Object.getPrototypeOf(f.items)).toBe(Object.prototype);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('cleans what comes from the file with the same rules as local data, and a rejected item never erases anything here', async () => {
    const art = { cover: 'https://img/c.jpg' };
    const s = setup({ local: ud({ customArt: { 'steam:3': art }, collections: { 'steam:1': ['À finir'] }, collectionOrder: ['À finir'] }) });
    await s.service.syncNow();
    const mine = JSON.parse(s.file()!) as { rev: string };
    // Fichier abîmé ou trafiqué : clés dangereuses, mauvais types, texte démesuré, historique incohérent.
    s.setRemote(`{"v":1,"updatedAt":"2026-11-29T12:00:30.000Z","device":"MacBook","rev":"mac-2","parent":${JSON.stringify(mine.rev)},"kinds":["friend"],
      "items":{"col:__proto__":["x"],"colStyle:__proto__":{"color":"red"},"col:steam:1":"pas-une-liste","colOrder":"oops","art:steam:3":{"cover":12},
        "note:steam:2":{"rating":"cinq","note":${JSON.stringify('x'.repeat(50_000))},"status":"playing"},"smartCol:s":{"id":"s","name":5},"fav:steam:4":true,"fav:${'y'.repeat(400)}":true},
      "history":{"lastSeen":{"a":"beaucoup"},"days":{"2026-11-29":{"minutes":"x"}},"sessions":{"a":[{"start":3,"minutes":5}]},"perGame":{"a":"x"}}}`);
    s.advance(60_000);
    const st = await s.service.syncNow();
    expect(st.status).toBe('ok');
    const u = s.local().userData;
    expect(Object.getPrototypeOf(u.collections)).toBe(Object.prototype);
    expect(Object.getPrototypeOf(u.collectionStyles)).toBe(Object.prototype);
    expect(Object.keys(u.collections)).toEqual(['steam:1']);
    expect(u.collections['steam:1']).toEqual(['À finir']);
    expect(u.collectionOrder).toEqual(['À finir']);
    expect(u.customArt).toEqual({ 'steam:3': art }); // l'image perso n'est ni remplacée ni effacée
    expect(u.favorites).toEqual(['steam:4']);
    expect(u.notes!['steam:2'].status).toBe('playing');
    expect(u.notes!['steam:2'].rating).toBeUndefined();
    expect(u.notes!['steam:2'].note!.length).toBeLessThanOrEqual(20_000);
    expect(u.smartCollections).toBeUndefined();
    expect(s.local().history.lastSeen).toEqual({});
    expect(s.local().history.days).toEqual({});
    const out = JSON.parse(s.file()!) as { items: Record<string, unknown> };
    expect(Object.keys(out.items).some((k) => k.includes('__proto__') || k.length > 300)).toBe(false);
    expect(out.items['art:steam:3']).toEqual(art);
    s.service.stop();
  });
});

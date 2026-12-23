import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Game } from '@shared/types';
import { finishedUpdates, jumpListTasks, playArgFrom, recentPlayable, storeEnabled, SystemPrefsStore } from '../../src/main/system';

function game(id: string, p: Partial<Game> = {}): Game {
  const [platform, platformId] = id.split(':') as [Game['platform'], string];
  return { id, platform, platformId, title: `Jeu ${platformId}`, installed: true, playtimeMinutes: 10, lastPlayed: null, achievements: null, art: {}, meta: null, collections: [], favorite: false, update: null, ...p };
}

let dir: string;
beforeEach(async () => { dir = await mkdtemp(path.join(os.tmpdir(), 'steammm-sys-')); });
afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

describe('intégration système (n° 38)', () => {
  it('reads a game id from the command line, ignoring anything else', () => {
    expect(playArgFrom(['steammm.exe', '--play=steam:367520'])).toBe('steam:367520');
    expect(playArgFrom(['x', '--play=epic:Fortnite'])).toBe('epic:Fortnite');
    expect(playArgFrom(['x', '--play=steam:1 & calc'])).toBeNull();
    expect(playArgFrom(['x', '--play=file:///c'])).toBeNull();
    expect(playArgFrom(['x'])).toBeNull();
  });

  it('accepts a game id from every platform, still refusing unknown ones', () => {
    expect(playArgFrom(['x', '--play=riot:valorant'])).toBe('riot:valorant');
    expect(playArgFrom(['x', '--play=xbox:Microsoft.624F8B84B80'])).toBe('xbox:Microsoft.624F8B84B80');
    expect(playArgFrom(['x', '--play=amazon:amzn1.adg.product.6c3a8a6e-1b2c'])).toBe('amazon:amzn1.adg.product.6c3a8a6e-1b2c');
    expect(playArgFrom(['x', '--play=manual:0a1b2c3d4e5f'])).toBe('manual:0a1b2c3d4e5f');
    expect(playArgFrom(['x', '--play=evil:x'])).toBeNull();
    expect(playArgFrom(['x', '--play=riot:valorant & calc'])).toBeNull();
  });

  it('lists the five installed games played most recently, hidden ones excluded', () => {
    const games = [
      game('steam:1', { lastPlayed: '2026-11-01T10:00:00Z' }),
      game('steam:2', { lastPlayed: '2026-11-20T10:00:00Z' }),
      game('steam:3', { lastPlayed: '2026-11-25T10:00:00Z', installed: false }),
      game('steam:4', { lastPlayed: '2026-11-26T10:00:00Z', hidden: true }),
      game('epic:A', { lastPlayed: '2026-11-27T10:00:00Z' }),
      game('steam:5'),
    ];
    expect(recentPlayable(games).map((g) => g.id)).toEqual(['epic:A', 'steam:2', 'steam:1']);
    const tasks = jumpListTasks(games, 'C:\\Steammm\\Steammm.exe', ['C:\\app']);
    expect(tasks[0]).toMatchObject({ program: 'C:\\Steammm\\Steammm.exe', arguments: '"C:\\app" --play=epic:A', title: 'Jeu A' });
  });

  it('notices updates that just finished', () => {
    const before = [game('steam:1', { update: { status: 'downloading' } }), game('steam:2', { update: { status: 'available' } }), game('steam:3')];
    const after = [game('steam:1', { update: { status: 'up-to-date' } }), game('steam:2', { update: { status: 'available' } }), game('steam:3')];
    expect(finishedUpdates(before, after).map((g) => g.id)).toEqual(['steam:1']);
  });

  it('stores tray and notification choices, and asks Windows for the login item', async () => {
    let login = false;
    const store = new SystemPrefsStore(dir, { get: () => login, set: (on) => { login = on; } });
    expect(await store.load()).toEqual({ launchAtStartup: false, closeToTray: false, notifications: true, steamUpdateMode: 'direct', epicUpdateMode: 'steammm', showFriends: true, showStore: true, discordRpc: false, autoPauseUpdates: true, autoSalonOnMoonlight: true, language: 'en', supported: true });
    expect(await store.update({ closeToTray: true, launchAtStartup: true, notifications: false, showStore: false })).toEqual({ launchAtStartup: true, closeToTray: true, notifications: false, steamUpdateMode: 'direct', epicUpdateMode: 'steammm', showFriends: true, showStore: false, discordRpc: false, autoPauseUpdates: true, autoSalonOnMoonlight: true, language: 'en', supported: true });
    expect(await new SystemPrefsStore(dir, null).load()).toEqual({ launchAtStartup: false, closeToTray: true, notifications: false, steamUpdateMode: 'direct', epicUpdateMode: 'steammm', showFriends: true, showStore: false, discordRpc: false, autoPauseUpdates: true, autoSalonOnMoonlight: true, language: 'en', supported: false });
  });

  // Electron ouvre la clé de registre « StartupApproved\\Run » à chaque getLoginItemSettings() et ne la referme
  // jamais quand l'appli démarre avec Windows : lu toutes les 3 s, le réglage avait accumulé 85 000 handles en 2 jours.
  it('does not ask Windows for the login item each time a preference is read (fuite de handles)', async () => {
    let reads = 0;
    let login = true;
    const store = new SystemPrefsStore(dir, { get: () => { reads += 1; return login; }, set: (on) => { login = on; } });
    expect((await store.load()).launchAtStartup).toBe(true);
    expect(reads).toBe(1);
    for (let i = 0; i < 500; i++) expect(store.get().launchAtStartup).toBe(true);
    await store.update({ closeToTray: true });
    expect(reads).toBe(1);
    expect((await store.update({ launchAtStartup: false })).launchAtStartup).toBe(false);
    expect(store.get().launchAtStartup).toBe(false);
    expect(reads).toBe(2);
  });

  it('sees a login item turned off in Windows itself when the settings are shown', async () => {
    let login = true;
    const store = new SystemPrefsStore(dir, { get: () => login, set: (on) => { login = on; } });
    await store.load();
    login = false; // coupé dans le Gestionnaire des tâches
    expect(store.fresh().launchAtStartup).toBe(false);
    expect(store.get().launchAtStartup).toBe(false);
  });

  it('treats an unreadable login item as off', async () => {
    const store = new SystemPrefsStore(dir, { get: () => { throw new Error('registre'); }, set: () => undefined });
    expect((await store.load()).launchAtStartup).toBe(false);
    expect(store.fresh()).toMatchObject({ launchAtStartup: false, supported: true });
  });

  it('starts in English when no language was ever chosen, and remembers the choice (langue)', async () => {
    const store = new SystemPrefsStore(dir, null);
    expect((await store.load()).language).toBe('en');
    expect((await store.update({ language: 'fr' })).language).toBe('fr');
    expect((await new SystemPrefsStore(dir, null).load()).language).toBe('fr');
    expect((await store.update({ language: 'de' as never })).language).toBe('fr');
    await writeFile(path.join(dir, 'system-prefs.json'), JSON.stringify({ language: 'klingon', notifications: false }));
    expect((await new SystemPrefsStore(dir, null).load()).language).toBe('en');
  });

  it('shows Steam friends by default and remembers turning them off', async () => {
    const store = new SystemPrefsStore(dir, null);
    expect((await store.load()).showFriends).toBe(true);
    expect((await store.update({ showFriends: false })).showFriends).toBe(false);
    expect((await new SystemPrefsStore(dir, null).load()).showFriends).toBe(false);
  });

  it('keeps Discord Rich Presence disabled by default and persists enabling it (n° 76)', async () => {
    const store = new SystemPrefsStore(dir, null);
    expect((await store.load()).discordRpc).toBe(false);
    expect((await store.update({ discordRpc: true })).discordRpc).toBe(true);
    expect((await new SystemPrefsStore(dir, null).load()).discordRpc).toBe(true);
  });

  it('enables autoPauseUpdates by default and persists turning it off (n° 89)', async () => {
    const store = new SystemPrefsStore(dir, null);
    expect((await store.load()).autoPauseUpdates).toBe(true);
    expect((await store.update({ autoPauseUpdates: false })).autoPauseUpdates).toBe(false);
    expect((await new SystemPrefsStore(dir, null).load()).autoPauseUpdates).toBe(false);
  });

  it('remembers which other platforms are turned off, ignoring unknown ones (connecteurs)', async () => {
    const store = new SystemPrefsStore(dir, null);
    expect((await store.load()).stores).toBeUndefined();
    const raw = { xbox: false, riot: true, steam: false, evil: false, gog: 'non' };
    expect((await store.update({ stores: raw as never })).stores).toEqual({ xbox: false, riot: true });
    expect((await new SystemPrefsStore(dir, null).load()).stores).toEqual({ xbox: false, riot: true });
    expect((await store.update({ stores: { gog: false } })).stores).toEqual({ xbox: false, riot: true, gog: false });
  });

  it('treats every other platform as enabled unless turned off', () => {
    expect(storeEnabled({}, 'xbox')).toBe(true);
    expect(storeEnabled({ stores: { xbox: false, riot: true } }, 'xbox')).toBe(false);
    expect(storeEnabled({ stores: { xbox: false } }, 'riot')).toBe(true);
  });

  it('drops a damaged stores value from the prefs file', async () => {
    await writeFile(path.join(dir, 'system-prefs.json'), JSON.stringify({ stores: { ubisoft: false, toString: false, ea: 1 }, notifications: false }));
    const prefs = await new SystemPrefsStore(dir, null).load();
    expect(prefs.stores).toEqual({ ubisoft: false });
    expect(prefs.notifications).toBe(false);
    await writeFile(path.join(dir, 'system-prefs.json'), JSON.stringify({ stores: 'tout' }));
    expect((await new SystemPrefsStore(dir, null).load()).stores).toBeUndefined();
  });

  it('enables autoSalonOnMoonlight by default and persists turning it off', async () => {
    const store = new SystemPrefsStore(dir, null);
    expect((await store.load()).autoSalonOnMoonlight).toBe(true);
    expect((await store.update({ autoSalonOnMoonlight: false })).autoSalonOnMoonlight).toBe(false);
    expect((await new SystemPrefsStore(dir, null).load()).autoSalonOnMoonlight).toBe(false);
  });
});

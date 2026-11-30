import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Game } from '@shared/types';
import { finishedUpdates, jumpListTasks, playArgFrom, recentPlayable, SystemPrefsStore } from '../../src/main/system';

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
    expect(await store.load()).toEqual({ launchAtStartup: false, closeToTray: false, notifications: true, steamUpdateMode: 'direct', epicUpdateMode: 'steammm', showFriends: true, discordRpc: false, autoPauseUpdates: true, autoSalonOnMoonlight: true, supported: true });
    expect(await store.update({ closeToTray: true, launchAtStartup: true, notifications: false })).toEqual({ launchAtStartup: true, closeToTray: true, notifications: false, steamUpdateMode: 'direct', epicUpdateMode: 'steammm', showFriends: true, discordRpc: false, autoPauseUpdates: true, autoSalonOnMoonlight: true, supported: true });
    expect(await new SystemPrefsStore(dir, null).load()).toEqual({ launchAtStartup: false, closeToTray: true, notifications: false, steamUpdateMode: 'direct', epicUpdateMode: 'steammm', showFriends: true, discordRpc: false, autoPauseUpdates: true, autoSalonOnMoonlight: true, supported: false });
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

  it('enables autoSalonOnMoonlight by default and persists turning it off', async () => {
    const store = new SystemPrefsStore(dir, null);
    expect((await store.load()).autoSalonOnMoonlight).toBe(true);
    expect((await store.update({ autoSalonOnMoonlight: false })).autoSalonOnMoonlight).toBe(false);
    expect((await new SystemPrefsStore(dir, null).load()).autoSalonOnMoonlight).toBe(false);
  });
});

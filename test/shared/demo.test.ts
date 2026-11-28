import { describe, expect, it } from 'vitest';
import { DEMO_GAMES, demoDetails } from '@shared/demo';
import { hasUpdate, searchGames } from '@shared/library';

describe('DEMO_GAMES', () => {
  it('has unique ids matching platform:platformId', () => {
    const ids = DEMO_GAMES.map((g) => g.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const g of DEMO_GAMES) expect(g.id).toBe(`${g.platform}:${g.platformId}`);
    expect(DEMO_GAMES.length).toBeGreaterThanOrEqual(28);
  });

  it('has exactly 3 pending updates: available, downloading at 40 %, paused', () => {
    const pending = DEMO_GAMES.filter(hasUpdate);
    expect(pending.map((g) => g.update!.status).sort()).toEqual(['available', 'downloading', 'paused']);
    const dl = pending.find((g) => g.update!.status === 'downloading')!;
    expect(dl.update!.bytesDone! / dl.update!.bytesTotal!).toBeCloseTo(0.4);
    for (const g of pending) expect(g.installed).toBe(true);
  });

  it('mixes installed, not installed, Steam and Epic games', () => {
    expect(DEMO_GAMES.some((g) => !g.installed)).toBe(true);
    const epic = DEMO_GAMES.filter((g) => g.platform === 'epic');
    expect(epic.length).toBeGreaterThanOrEqual(6);
    for (const g of epic) {
      expect(g.epic).toEqual({ namespace: expect.any(String), catalogItemId: expect.any(String), appName: g.platformId });
      expect(g.art.cover).toMatch(/^https:\/\/cdn\.cloudflare\.steamstatic\.com\//);
      expect(g.achievements).toBeNull();
    }
    for (const g of DEMO_GAMES.filter((x) => !x.installed)) expect(g.update).toBeNull();
  });

  it('features Silksong as the most recently played game with 16/52 achievements', () => {
    const recent = [...DEMO_GAMES].filter((g) => g.lastPlayed).sort((a, b) => Date.parse(b.lastPlayed!) - Date.parse(a.lastPlayed!))[0];
    expect(recent.id).toBe('steam:1030300');
    expect(recent.title).toBe('Hollow Knight: Silksong');
    expect(recent.playtimeMinutes).toBe(2406);
    expect(recent.lastPlayed!.startsWith('2026-11-28')).toBe(true);
    expect(recent.achievements).toMatchObject({ unlocked: 16, total: 52 });
  });

  it('lists Hollow Knight first when searching "hollow"', () => {
    expect(searchGames(DEMO_GAMES, 'hollow')[0].id).toBe('steam:367520');
  });

  it('varies genres, critic scores and playtimes', () => {
    const genres = new Set(DEMO_GAMES.flatMap((g) => [...(g.meta?.genres ?? []), ...(g.meta?.tags ?? [])]));
    for (const k of ['Roguelite', 'Metroidvania', 'Coopération', 'Stratégie', 'RPG', 'Action', 'Indépendant', 'Aventure']) expect(genres).toContain(k);
    expect(DEMO_GAMES.some((g) => g.meta?.criticScore == null)).toBe(true);
    expect(DEMO_GAMES.some((g) => g.playtimeMinutes === 0 && g.lastPlayed === null)).toBe(true);
    expect(DEMO_GAMES.some((g) => g.playtimeMinutes === null)).toBe(true);
    for (const g of DEMO_GAMES) expect(g.meta!.screenshots.length).toBeGreaterThan(0);
  });
});

describe('demoDetails', () => {
  it('returns achievements and 3 news items for a Steam game', () => {
    const d = demoDetails('steam:1030300');
    expect(d.game.id).toBe('steam:1030300');
    expect(d.achievements).toHaveLength(52);
    expect(d.achievements!.filter((a) => a.unlocked)).toHaveLength(16);
    expect(d.news).toHaveLength(3);
    expect(d.news!.some((n) => n.kind === 'patch')).toBe(true);
    const recentIds = d.game.achievements!.recent.map((a) => a.id);
    expect(recentIds.length).toBeGreaterThan(0);
    for (const id of recentIds) expect(d.achievements!.find((a) => a.id === id)?.unlocked).toBe(true);
  });

  it('returns null achievements and news for an Epic game', () => {
    const epic = DEMO_GAMES.find((g) => g.platform === 'epic')!;
    expect(demoDetails(epic.id)).toEqual({ game: epic, achievements: null, news: null });
  });

  it('throws for an unknown id', () => {
    expect(() => demoDetails('steam:0')).toThrow();
  });
});

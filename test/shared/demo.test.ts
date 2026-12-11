import { describe, expect, it } from 'vitest';
import { DEMO_GAMES, demoDetails } from '@shared/demo';
import { hasUpdate, searchGames } from '@shared/library';
import { isStorePlatform, STORE_PLATFORMS, storeUrl } from '@shared/platforms';
import { validateLaunchCommand } from '../../src/main/stores/launch';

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
    // Les jeux absents de Steam (Riot) n'ont aucune image : comme dans l'appli, ils montrent la jaquette de repli.
    for (const g of DEMO_GAMES.filter((x) => x.art.cover)) expect(g.meta!.screenshots.length).toBeGreaterThan(0);
  });
});

describe('DEMO_GAMES › autres plateformes', () => {
  it('montre au moins un jeu de chaque plateforme lue sur le PC', () => {
    for (const p of STORE_PLATFORMS) expect(DEMO_GAMES.filter((g) => g.platform === p).length, p).toBeGreaterThan(0);
    const titles = DEMO_GAMES.map((g) => g.title);
    for (const t of ['VALORANT', 'League of Legends', 'Forza Horizon 5', 'Overwatch 2', "Assassin's Creed Valhalla", 'The Witcher 3: Wild Hunt', 'Apex Legends']) {
      expect(titles).toContain(t);
    }
  });

  it('les décrit comme leurs connecteurs : ni mise à jour, ni succès, ni taille, et des commandes valides', () => {
    // Jeux lus sur le PC par un connecteur (les jeux du compte Xbox seulement, eux, ont leur propre test).
    const store = DEMO_GAMES.filter((g) => isStorePlatform(g.platform) && !g.id.startsWith('xbox:t'));
    expect(store.length).toBeGreaterThanOrEqual(10);
    for (const g of store) {
      expect(g.update, g.id).toBeNull();
      expect(g.achievements, g.id).toBeNull();
      expect(g.sizeOnDisk, g.id).toBeUndefined();
      expect(g.install, g.id).toBeUndefined();
      expect(g.epic, g.id).toBeUndefined();
      expect(g.installed, g.id).toBe(g.installPath !== undefined);
      // Chemins Windows tels que les lit le connecteur : un seul « \ » entre deux dossiers.
      for (const p of [g.installPath, ...Object.values(g.launch ?? {}).flatMap((c) => (typeof c === 'object' && c && !Array.isArray(c) ? Object.values(c).flat() : []))]) {
        if (typeof p === 'string') expect(p, g.id).not.toMatch(/\\\\/);
      }
      expect(g.launch?.play, g.id).toBeDefined();
      for (const action of ['play', 'install', 'uninstall'] as const) {
        const cmd = g.launch?.[action];
        if (cmd) expect(validateLaunchCommand(cmd), `${g.id} ${action}`).toEqual(cmd);
      }
    }
    expect(store.some((g) => !g.installed)).toBe(true);
    expect(DEMO_GAMES.find((g) => g.id === 'riot:valorant')?.launch?.processNames).toEqual(['VALORANT-Win64-Shipping']);
    expect(storeUrl(DEMO_GAMES.find((g) => g.platform === 'xbox')!)).toMatch(/^https:\/\/www\.xbox\.com\//);
    expect(DEMO_GAMES.filter((g) => g.platform === 'manual').map((g) => g.id)).toEqual([expect.stringMatching(/^manual:[0-9a-f]{12}$/)]);
  });

  it('montre les jeux du compte Xbox comme la connexion Xbox : pas installés, succès du compte, lien d’installation hors console', () => {
    const account = DEMO_GAMES.filter((g) => g.id.startsWith('xbox:t'));
    expect(account).toHaveLength(7);
    for (const g of account) {
      expect(g.installed, g.id).toBe(false);
      expect(g.update, g.id).toBeNull();
      expect(g.xbox?.titleId, g.id).toBe(g.platformId.slice(1));
      expect(g.achievements?.total, g.id).toBeGreaterThan(0);
      expect(g.launch?.play, g.id).toBeUndefined();
      if (g.xbox?.consoleOnly) expect(g.launch?.install, g.id).toBeUndefined();
      else expect(g.launch?.install, g.id).toEqual({ url: expect.stringMatching(/^msxbox:\/\/game\/\?productId=9[A-Z0-9]{11}$/) });
    }
  });

  it('laisse sans image les jeux absents de Steam et garde le temps suivi par ArcadeX', () => {
    const valorant = DEMO_GAMES.find((g) => g.id === 'riot:valorant')!;
    expect(valorant.art).toEqual({});
    expect(valorant.meta!.screenshots).toEqual([]);
    expect(valorant.playtimeMinutes).toBeGreaterThan(0);
    expect(demoDetails(valorant.id).history?.sessions.length).toBeGreaterThan(0);
    expect(DEMO_GAMES.find((g) => g.platform === 'xbox')!.art.cover).toContain('/1551360/');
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

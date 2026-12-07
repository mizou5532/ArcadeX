import { describe, expect, it } from 'vitest';
import { DEMO_GAMES } from '../../src/shared/demo';
import { demoFriendLinks } from '../../src/shared/demo-friends';
import {
  DEMO_RIOT_FRIENDS, DEMO_RIOT_STATUS, DEMO_XBOX_FRIENDS, DEMO_XBOX_STATUS, demoValorant, demoXboxGames, demoXboxProfile,
} from '../../src/shared/demo-platforms';
import { personOfRiot, personOfXbox } from '../../src/shared/friend-links';

describe('données d’exemple Xbox et Riot', () => {
  it('shows eight Xbox account games, two of them played on console only', () => {
    const games = demoXboxGames();
    expect(games).toHaveLength(8);
    expect(games.every((g) => g.platform === 'xbox' && g.xbox?.titleId)).toBe(true);
    expect(games.filter((g) => g.xbox?.consoleOnly)).toHaveLength(2);
    expect(games.filter((g) => g.xbox?.consoleOnly).every((g) => !g.installed)).toBe(true);
    const forza = games.find((g) => g.id === 'xbox:Microsoft.624F8B84B80');
    expect(forza?.xbox?.gamerscore).toBeDefined();
    expect(new Set(games.map((g) => g.id)).size).toBe(8);
  });

  it('puts every Xbox account game in the demo library', () => {
    const ids = new Set(DEMO_GAMES.map((g) => g.id));
    for (const g of demoXboxGames()) expect(ids.has(g.id)).toBe(true);
    expect(DEMO_GAMES.find((g) => g.id === 'xbox:Microsoft.624F8B84B80')?.xbox).toBeDefined();
  });

  it('has four Xbox friends, one with private games, Sarah linked to her card', () => {
    expect(DEMO_XBOX_STATUS).toMatchObject({ state: 'ok', demo: true });
    expect(DEMO_XBOX_FRIENDS).toHaveLength(4);
    expect(DEMO_XBOX_FRIENDS.filter((f) => f.totals === 'private')).toHaveLength(1);
    for (const f of DEMO_XBOX_FRIENDS) expect(f.xuid).toMatch(/^demo-x-[a-z]+$/);
    const links = demoFriendLinks();
    const sarah = DEMO_XBOX_FRIENDS.find((f) => f.gamertag === 'SarahPlays')!;
    expect(personOfXbox(links, sarah)?.name).toBe('Sarah');
  });

  it('gives each Xbox friend a profile, and none for an unknown one', () => {
    for (const f of DEMO_XBOX_FRIENDS) {
      const p = demoXboxProfile(f.xuid);
      expect(p?.friend.xuid).toBe(f.xuid);
      if (f.totals === 'private') expect(p?.games).toBe('private');
      else expect(Array.isArray(p?.games) && p.games.length > 0).toBe(true);
    }
    expect(demoXboxProfile('demo-x-inconnu')).toBeNull();
  });

  it('has four Riot friends with varied ranks, one in game, Karim and Mehdi linked', () => {
    expect(DEMO_RIOT_STATUS).toMatchObject({ state: 'ok', demo: true });
    expect(DEMO_RIOT_FRIENDS).toHaveLength(4);
    const tiers = new Set(DEMO_RIOT_FRIENDS.map((f) => f.valorant?.tier).filter((t) => t !== undefined));
    expect(tiers.size).toBeGreaterThanOrEqual(3);
    expect(DEMO_RIOT_FRIENDS.filter((f) => f.valorant?.state === 'ingame')).toHaveLength(1);
    const links = demoFriendLinks();
    const names = DEMO_RIOT_FRIENDS.map((f) => personOfRiot(links, f.riotId)?.name).filter(Boolean);
    expect(names).toEqual(expect.arrayContaining(['Karim', 'Mehdi']));
  });

  it('gives thirty Valorant matches over the last 45 days, newest first, every time the same', () => {
    const now = new Date('2026-12-07T12:00:00Z');
    const v = demoValorant(now);
    expect(v.demo).toBe(true);
    expect(v.matches).toHaveLength(30);
    const times = v.matches.map((m) => Date.parse(m.startedAt));
    expect([...times].sort((a, b) => b - a)).toEqual(times);
    for (const t of times) {
      expect(t).toBeLessThanOrEqual(now.getTime());
      expect(t).toBeGreaterThanOrEqual(now.getTime() - 45 * 86_400_000);
    }
    expect(new Set(v.matches.map((m) => m.id)).size).toBe(30);
    expect(v.tier).not.toBeNull();
    expect(demoValorant(now)).toEqual(v);
  });
});

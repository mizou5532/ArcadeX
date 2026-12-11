import { describe, expect, it } from 'vitest';
import { DEMO_GAMES } from '../../src/shared/demo';
import { demoFriendLinks } from '../../src/shared/demo-friends';
import { DEMO_XBOX_FRIENDS, DEMO_XBOX_STATUS, demoXboxGames, demoXboxProfile } from '../../src/shared/demo-platforms';
import { personOfXbox } from '../../src/shared/friend-links';

describe('données d’exemple Xbox', () => {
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

});

import { describe, expect, it } from 'vitest';
import { loadSteamGames } from '../../../src/main/steam/provider';
import { isSteamTool } from '../../../src/main/steam/tools';

describe('outils Steam masqués', () => {
  it('reconnaît les outils par identifiant ou par nom, pas les vrais jeux', () => {
    expect(isSteamTool('228980')).toBe(true);
    expect(isSteamTool('250820', 'SteamVR')).toBe(true);
    expect(isSteamTool('999', 'Proton 9.0')).toBe(true);
    expect(isSteamTool('999', 'Steam Linux Runtime 3.0 (sniper)')).toBe(true);
    expect(isSteamTool('546560', 'Half-Life: Alyx')).toBe(false);
    expect(isSteamTool('431960', 'Wallpaper Engine')).toBe(false);
    expect(isSteamTool('1', 'Protonaut')).toBe(false);
  });

  it("ne les met pas dans la bibliothèque Steam", async () => {
    const { games } = await loadSteamGames(null, null, { storeAssets: async () => new Map() });
    expect(games).toEqual([]);
  });
});

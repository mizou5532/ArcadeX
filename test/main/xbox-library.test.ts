import { describe, expect, it } from 'vitest';
import { STORE_PLATFORMS } from '@shared/platforms';
import type { Game } from '@shared/types';
import type { XboxTitle } from '../../src/main/xbox/api';
import { withXboxAccount, xboxAccountGames } from '../../src/main/xbox/library';
import { storeGame } from '../../src/main/stores/game';
import type { StoreLoadResult } from '../../src/main/stores/index';

const title = (o: Partial<XboxTitle>): XboxTitle => ({ titleId: '1', name: 'Jeu', pfn: null, productId: null, devices: [], lastPlayed: null, achievements: null, gamerscore: null, ...o });
const forzaLocal = storeGame('xbox', 'Microsoft.624F8B84B80', 'Forza Horizon 5', {
  installPath: 'D:\\XboxGames\\Forza Horizon 5\\Content',
  launch: { play: { exe: 'C:\\Windows\\explorer.exe', args: ['shell:AppsFolder\\Microsoft.624F8B84B80_8wekyb3d8bbwe!ForzaHorizon5'] } },
});
const forzaTitle = title({
  titleId: '2030093255', name: 'Forza Horizon 5', pfn: 'Microsoft.624F8B84B80_8wekyb3d8bbwe', productId: '9NKX70BBCDRN', devices: ['PC', 'XboxSeries'],
  image: 'https://img/fh5.png', lastPlayed: '2026-12-01T20:15:00.000Z', achievements: { unlocked: 42, total: 160 }, gamerscore: { current: 610, total: 2000 },
});
const halo = title({ titleId: '1144039928', name: 'Halo MCC', devices: ['XboxOne', 'XboxSeries'], image: 'https://img/mcc.png', lastPlayed: '2026-10-03T18:00:00.000Z' });
const steamish = title({ titleId: '1700000001', name: 'Some Steam Game', devices: ['PC'] });
const pcOnly = title({ titleId: '1800000002', name: 'Pas installé', pfn: 'Studio.Game_abcdefghjkmnp', productId: '9ABCDEF12345', devices: ['PC'] });

describe('jeux du compte Xbox', () => {
  it('fusionne avec le jeu installé (PFN), ajoute les jeux console, exclut les jeux sans PFN ni console', () => {
    const other = storeGame('xbox', 'Other.Game', 'Autre');
    const games = xboxAccountGames([forzaTitle, halo, steamish, pcOnly], new Map([['2030093255', 1250], ['1144039928', 300]]), [forzaLocal, other]);
    const byId = new Map(games.map((g) => [g.id, g]));
    expect([...byId.keys()].sort()).toEqual(['xbox:Microsoft.624F8B84B80', 'xbox:Other.Game', 'xbox:t1144039928', 'xbox:t1800000002']);
    expect(byId.get('xbox:Microsoft.624F8B84B80')).toMatchObject({
      installed: true, installPath: forzaLocal.installPath, playtimeMinutes: 1250, lastPlayed: '2026-12-01T20:15:00.000Z',
      achievements: { unlocked: 42, total: 160, recent: [] }, xbox: { titleId: '2030093255', gamerscore: { current: 610, total: 2000 } },
      art: { cover: 'https://img/fh5.png' }, launch: forzaLocal.launch,
    });
    const h = byId.get('xbox:t1144039928')!;
    expect(h).toMatchObject({ installed: false, playtimeMinutes: 300, title: 'Halo MCC', xbox: { titleId: '1144039928', consoleOnly: true } });
    expect(h.launch?.play).toBeUndefined();
    expect(h.launch?.install).toBeUndefined();
    const p = byId.get('xbox:t1800000002')!;
    expect(p).toMatchObject({ installed: false, playtimeMinutes: null, launch: { install: { url: 'msxbox://game/?productId=9ABCDEF12345' } } });
    expect(p.xbox?.consoleOnly).toBeFalsy();
    expect(byId.get('xbox:Other.Game')).toEqual(other);
  });
  it('dernière partie : la plus récente des deux', () => {
    const local: Game = { ...forzaLocal, lastPlayed: '2026-12-05T10:00:00.000Z', art: { cover: 'mine.png' } };
    const [g] = xboxAccountGames([forzaTitle], new Map(), [local]);
    expect(g.lastPlayed).toBe('2026-12-05T10:00:00.000Z');
    expect(g.playtimeMinutes).toBeNull();
    expect(g.art.cover).toBe('mine.png');
  });
  it('remplace les jeux Xbox du résultat des connecteurs', () => {
    const res: StoreLoadResult = {
      games: [forzaLocal, storeGame('riot', 'valorant', 'VALORANT')],
      errors: [],
      status: STORE_PLATFORMS.map((platform) => ({ platform, enabled: true, detected: true, games: platform === 'xbox' || platform === 'riot' ? 1 : 0 })),
    };
    const out = withXboxAccount(res, { titles: [forzaTitle, halo], minutes: new Map() });
    expect(out.xboxAccount).toBe(true);
    expect(out.games.map((g) => g.id).sort()).toEqual(['riot:valorant', 'xbox:Microsoft.624F8B84B80', 'xbox:t1144039928']);
    expect(out.status.find((s) => s.platform === 'xbox')?.games).toBe(2);
    expect(withXboxAccount(res, null)).toEqual({ ...res, xboxAccount: false });
    const off = { ...res, status: res.status.map((s) => (s.platform === 'xbox' ? { ...s, enabled: false } : s)) };
    expect(withXboxAccount(off, { titles: [halo], minutes: new Map() }).games).toEqual(off.games);
  });
});

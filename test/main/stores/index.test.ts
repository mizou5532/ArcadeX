import { describe, expect, it, vi } from 'vitest';
import { STORE_PLATFORMS } from '@shared/platforms';
import type { StorePlatform } from '@shared/types';
import { storeGame } from '../../../src/main/stores/game';
import { loadStoreGames } from '../../../src/main/stores/index';
import { fakeEnv } from './fake-env';

const RIOT = 'C:\\ProgramData\\Riot Games';
const CLIENT = 'C:/Riot Games/Riot Client/RiotClientServices.exe';

/** Un PC avec VALORANT installé et un product.db de Battle.net tronqué. */
function pc() {
  return fakeEnv({
    files: {
      [`${RIOT}\\RiotClientInstalls.json`]: JSON.stringify({ rc_default: CLIENT }),
      [`${RIOT}\\Metadata\\valorant.live\\valorant.live.product_settings.yaml`]: 'product_install_full_path: "C:/Riot Games/VALORANT/live"\n',
      'C:\\Riot Games\\VALORANT\\live\\VALORANT.exe': 'x',
      'C:\\ProgramData\\Battle.net\\Agent\\product.db': Buffer.from([0x0a, 0x20, 0x0a]),
    },
  });
}

const hades = storeGame('manual', '0123456789ab', 'Hades');
const all = () => true;

describe('chargement groupé des connecteurs', () => {
  it('rend les jeux de chaque plateforme et l’état de chacune', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const res = await loadStoreGames(pc(), { enabled: all, manual: async () => [hades] });
    expect(res.games.map((g) => g.id)).toEqual(['riot:valorant', 'manual:0123456789ab']);
    expect(res.status.map((s) => s.platform)).toEqual([...STORE_PLATFORMS]);
    expect(res.status.find((s) => s.platform === 'riot')).toEqual({ platform: 'riot', enabled: true, detected: true, games: 1 });
    expect(res.status.find((s) => s.platform === 'ubisoft')).toEqual({ platform: 'ubisoft', enabled: true, detected: false, games: 0 });
    expect(res.status.find((s) => s.platform === 'manual')).toEqual({ platform: 'manual', enabled: true, detected: true, games: 1 });
    warn.mockRestore();
  });

  it('isole un connecteur en échec : les autres se chargent quand même', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const res = await loadStoreGames(pc(), {
      enabled: all,
      manual: async () => [],
      detectors: { xbox: async () => Promise.reject(new Error('boom')) },
    });
    expect(res.games.map((g) => g.id)).toEqual(['riot:valorant']);
    expect(res.errors).toEqual([
      { source: 'xbox', code: 'unknown', message: 'Impossible de lire les jeux Xbox.' },
      { source: 'battlenet', code: 'unknown', message: 'Impossible de lire les jeux Battle.net.' },
    ]);
    expect(res.status.find((s) => s.platform === 'xbox')).toEqual({ platform: 'xbox', enabled: true, detected: true, games: 0, error: 'Impossible de lire les jeux Xbox.' });
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('ne lit pas une plateforme désactivée', async () => {
    const riot = vi.fn(async () => ({ games: [storeGame('riot', 'valorant', 'VALORANT')], detected: true }));
    const disabled = new Set<StorePlatform>(['riot', 'manual', 'battlenet']);
    const manual = vi.fn(async () => [hades]);
    const res = await loadStoreGames(pc(), { enabled: (p) => !disabled.has(p), manual, detectors: { riot } });
    expect(riot).not.toHaveBeenCalled();
    expect(manual).not.toHaveBeenCalled();
    expect(res.games).toEqual([]);
    expect(res.errors).toEqual([]);
    expect(res.status.find((s) => s.platform === 'riot')).toEqual({ platform: 'riot', enabled: false, detected: false, games: 0 });
  });

  it('signale une liste de jeux manuels illisible et le message d’un connecteur', async () => {
    const res = await loadStoreGames(fakeEnv(), {
      enabled: (p) => p === 'manual' || p === 'gog',
      manual: async () => Promise.reject(new Error('disque')),
      detectors: { gog: async () => ({ games: [], detected: true, error: 'GOG Galaxy est en cours de mise à jour.' }) },
    });
    expect(res.errors).toEqual([
      { source: 'gog', code: 'unknown', message: 'GOG Galaxy est en cours de mise à jour.' },
      { source: 'manual', code: 'unknown', message: 'Impossible de lire les jeux ajoutés à la main.' },
    ]);
    expect(res.status.find((s) => s.platform === 'gog')).toEqual({ platform: 'gog', enabled: true, detected: true, games: 0, error: 'GOG Galaxy est en cours de mise à jour.' });
  });
});

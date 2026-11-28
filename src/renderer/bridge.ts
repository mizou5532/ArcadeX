import { DEMO_GAMES, demoDetails } from '@shared/demo';
import type { Game, LibrarySnapshot, SettingsView, SteammmApi } from '@shared/types';
import { emitToast } from './toast';

const DEMO_MESSAGE = 'Mode démo : action simulée';

/** Implémentation en mémoire utilisée hors Electron (dev:web, tests). */
export function createDemoApi(): SteammmApi {
  const overrides = new Map<string, Pick<Game, 'favorite' | 'collections'>>();
  const listeners = new Set<(s: LibrarySnapshot) => void>();

  const snapshot = (): LibrarySnapshot => ({
    games: DEMO_GAMES.map((g) => ({ ...g, ...overrides.get(g.id) })),
    refreshedAt: new Date().toISOString(),
    refreshing: false,
    errors: [],
    steamRunning: true,
    demo: true,
  });
  const emit = () => {
    const s = snapshot();
    listeners.forEach((l) => l(s));
  };
  const current = (id: string) => {
    const g = DEMO_GAMES.find((x) => x.id === id);
    return overrides.get(id) ?? { favorite: g?.favorite ?? false, collections: g?.collections ?? [] };
  };
  let state: SettingsView = {
    steam: { configured: true, personaName: 'Démo' },
    epic: { loggedIn: true, displayName: 'Démo' },
    igdb: { configured: false },
    demo: true,
  };
  const simulated = async (name: string, id?: string) => {
    console.info(`[demo] ${name}`, id ?? '');
    emitToast(DEMO_MESSAGE);
  };

  return {
    getLibrary: async () => snapshot(),
    refresh: async () => snapshot(),
    getGameDetails: async (id) => {
      const d = demoDetails(id);
      return { ...d, game: { ...d.game, ...overrides.get(id) } };
    },
    play: (id) => simulated('play', id),
    install: (id) => simulated('install', id),
    update: (id) => simulated('update', id),
    startSteam: () => simulated('startSteam'),
    openSteamDownloads: () => simulated('openSteamDownloads'),
    openStorePage: (id) => simulated('openStorePage', id),
    openFolder: (id) => simulated('openFolder', id),
    setFavorite: async (id, favorite) => {
      overrides.set(id, { ...current(id), favorite });
      emit();
    },
    setCollections: async (id, collections) => {
      overrides.set(id, { ...current(id), collections });
      emit();
    },
    getSettings: async () => ({ ...state }),
    saveSteam: async ({ profile }) => {
      state = { ...state, steam: { configured: true, steamId: profile, personaName: profile || 'Démo' } };
      return { ...state };
    },
    epicLogin: async () => {
      state = { ...state, epic: { loggedIn: true, displayName: 'Démo' } };
      return { ...state };
    },
    epicLoginWithCode: async () => {
      state = { ...state, epic: { loggedIn: true, displayName: 'Démo' } };
      return { ...state };
    },
    epicLogout: async () => {
      state = { ...state, epic: { loggedIn: false } };
      return { ...state };
    },
    saveIgdb: async () => {
      state = { ...state, igdb: { configured: true } };
      return { ...state };
    },
    setDemo: async (on) => {
      state = { ...state, demo: on };
      emit();
      return { ...state };
    },
    clearCache: async () => undefined,
    onLibraryChanged(cb) {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    windowControl: (action) => console.info('[demo] windowControl', action),
  };
}

export const api: SteammmApi = window.steammm ?? createDemoApi();

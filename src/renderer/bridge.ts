import { DEMO_GAMES, demoDetails } from '@shared/demo';
import { collectionInfos, renameInList } from '@shared/library';
import type { AppUpdateState, CollectionStyles, Game, LibrarySnapshot, SettingsView, SteammmApi } from '@shared/types';
import { version } from '../../package.json';
import { DEMO_MESSAGE, emitToast } from './toast';

/** QA seulement : `localStorage['steammm.demoAppUpdate'] = '1'` simule une version 0.9.9 disponible. */
export const DEMO_APP_UPDATE_KEY = 'steammm.demoAppUpdate';

function demoAppUpdateWanted(): boolean {
  try {
    return globalThis.localStorage?.getItem(DEMO_APP_UPDATE_KEY) === '1';
  } catch {
    return false;
  }
}

/** Implémentation en mémoire utilisée hors Electron (dev:web, tests). */
export function createDemoApi(): SteammmApi {
  const overrides = new Map<string, Pick<Game, 'favorite' | 'hidden' | 'collections' | 'status' | 'userRating' | 'userNote'>>();
  const listeners = new Set<(s: LibrarySnapshot) => void>();
  let collectionOrder: string[] = [];
  let collectionStyles: CollectionStyles = {};

  const demoGames = () => DEMO_GAMES.map((g) => ({ ...g, ...overrides.get(g.id) }));
  const snapshot = (): LibrarySnapshot => ({
    games: demoGames(),
    collections: collectionInfos(demoGames(), collectionOrder, collectionStyles),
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
    return overrides.get(id) ?? { favorite: g?.favorite ?? false, hidden: g?.hidden ?? false, collections: g?.collections ?? [] };
  };
  let state: SettingsView = {
    steam: { configured: true, personaName: 'Démo' },
    epic: { loggedIn: true, displayName: 'Démo' },
    igdb: { configured: false },
    demo: true,
  };
  // Mise à jour de l'appli : non prise en charge hors de l'appli installée, sauf simulation QA.
  let appUpdate: AppUpdateState | null = null;
  const appUpdateListeners = new Set<(s: AppUpdateState) => void>();
  const appUpdateState = (): AppUpdateState =>
    (appUpdate ??= demoAppUpdateWanted()
      ? {
          status: 'available',
          currentVersion: version,
          version: '0.9.9',
          notes: 'Version de démonstration : pastille de mise à jour, téléchargement simulé.',
        }
      : { status: 'unsupported', currentVersion: version });
  const setAppUpdate = (next: AppUpdateState) => {
    appUpdate = next;
    appUpdateListeners.forEach((l) => l({ ...next }));
  };
  const simulateDownload = () =>
    new Promise<void>((resolve) => {
      let percent = 0;
      setAppUpdate({ ...appUpdateState(), status: 'downloading', percent });
      const timer = setInterval(() => {
        percent += 20;
        if (percent < 100) {
          setAppUpdate({ ...appUpdateState(), percent });
          return;
        }
        clearInterval(timer);
        setAppUpdate({ ...appUpdateState(), status: 'downloaded', percent: 100 });
        resolve();
      }, 400);
    });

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
    getEpicFreeGames: async () => [
      {
        id: 'demo-free-1',
        title: 'Control Ultimate Edition',
        url: 'https://store.epicgames.com/fr/free-games',
        endsAt: new Date(Date.now() + 4 * 86_400_000).toISOString(),
      },
      {
        id: 'demo-free-2',
        title: 'A Short Hike',
        url: 'https://store.epicgames.com/fr/free-games',
        endsAt: new Date(Date.now() + 4 * 86_400_000).toISOString(),
      },
    ],
    openExternalUrl: (url) => simulated('openExternalUrl', url),
    play: (id) => simulated('play', id),
    install: (id) => simulated('install', id),
    update: (id) => simulated('update', id),
    uninstall: (id) => simulated('uninstall', id),
    startSteam: () => simulated('startSteam'),
    openSteamDownloads: () => simulated('openSteamDownloads'),
    openStorePage: (id) => simulated('openStorePage', id),
    openFolder: (id) => simulated('openFolder', id),
    setFavorite: async (id, favorite) => {
      overrides.set(id, { ...current(id), favorite });
      emit();
    },
    setHidden: async (id, hidden) => {
      overrides.set(id, { ...current(id), hidden });
      emit();
    },
    setCollections: async (id, collections) => {
      overrides.set(id, { ...current(id), collections });
      emit();
    },
    setGameNote: async (id, patch) => {
      const next = { ...current(id) };
      if ('status' in patch) {
        if (patch.status) next.status = patch.status;
        else delete next.status;
      }
      if ('rating' in patch) {
        if (patch.rating && patch.rating >= 1 && patch.rating <= 5) next.userRating = Math.round(patch.rating);
        else delete next.userRating;
      }
      if ('note' in patch) {
        if (patch.note && patch.note.trim()) next.userNote = patch.note;
        else delete next.userNote;
      }
      overrides.set(id, next);
      emit();
    },
    renameCollection: async (from, to) => {
      const name = to.trim();
      if (!name || name === from) return;
      for (const g of DEMO_GAMES) overrides.set(g.id, { ...current(g.id), collections: renameInList(current(g.id).collections, from, name) });
      collectionOrder = renameInList(collectionOrder, from, name);
      const { [from]: style, ...rest } = collectionStyles;
      collectionStyles = style && !rest[name] ? { ...rest, [name]: style } : rest;
      emit();
    },
    deleteCollection: async (name) => {
      for (const g of DEMO_GAMES) overrides.set(g.id, { ...current(g.id), collections: current(g.id).collections.filter((c) => c !== name) });
      collectionOrder = collectionOrder.filter((c) => c !== name);
      const { [name]: _gone, ...rest } = collectionStyles;
      collectionStyles = rest;
      emit();
    },
    editCollection: async (ids, name, add) => {
      const col = name.trim();
      if (!col) return;
      for (const id of ids) {
        const list = current(id).collections;
        const next = add ? (list.includes(col) ? list : [...list, col]) : list.filter((c) => c !== col);
        overrides.set(id, { ...current(id), collections: next });
      }
      emit();
    },
    setCollectionLayout: async (order, styles) => {
      collectionOrder = [...order];
      collectionStyles = { ...styles };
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
    getAppUpdate: async () => ({ ...appUpdateState() }),
    checkAppUpdate: async () => ({ ...appUpdateState() }),
    downloadAppUpdate: async () => {
      if (appUpdateState().status === 'available') await simulateDownload();
    },
    installAppUpdate: () => simulated('installAppUpdate'),
    onAppUpdate(cb) {
      appUpdateListeners.add(cb);
      return () => {
        appUpdateListeners.delete(cb);
      };
    },
    onLibraryChanged(cb) {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    windowControl: (action) => console.info('[demo] windowControl', action),
    // Hors Electron : le zoom passe par la propriété CSS (appearance.ts) ; window.steammm est absent.
    setZoom: () => undefined,
  };
}

export const api: SteammmApi = window.steammm ?? createDemoApi();

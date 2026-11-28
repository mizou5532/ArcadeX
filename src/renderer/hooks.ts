import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { GameDetails, LibrarySnapshot } from '@shared/types';
import { api } from './bridge';
import { actionErrorMessage, emitToast } from './toast';

export function useLibrary(): { data?: LibrarySnapshot; isLoading: boolean } {
  const { data, isLoading } = useQuery({ queryKey: ['library'], queryFn: () => api.getLibrary() });
  return { data, isLoading };
}

/**
 * Seul abonnement aux changements de la bibliothèque (monté une fois, dans Shell) : remplace
 * l'instantané et met à jour le jeu des fiches en cache (installation, métadonnées, favori…),
 * sans les recharger : succès et actus en cache sont gardés, aucun appel réseau.
 */
export function useLibrarySync(): void {
  const client = useQueryClient();
  useEffect(
    () =>
      api.onLibraryChanged((s) => {
        client.setQueryData(['library'], s);
        const byId = new Map(s.games.map((g) => [g.id, g]));
        for (const [key, details] of client.getQueriesData<GameDetails>({ queryKey: ['game'] })) {
          const game = byId.get(String(key[1]));
          if (details && game) client.setQueryData<GameDetails>(key, { ...details, game });
        }
      }),
    [client],
  );
}

export function useGameDetails(id: string) {
  return useQuery({ queryKey: ['game', id], queryFn: () => api.getGameDetails(id), enabled: !!id });
}

export function useSettings() {
  return useQuery({ queryKey: ['settings'], queryFn: () => api.getSettings() });
}

export function useToast(): (msg: string) => void {
  return emitToast;
}

export function useAction() {
  const run = (fn: (id: string) => Promise<void>) => (id: string) =>
    fn(id).catch((e: unknown) => emitToast(actionErrorMessage(e)));
  return {
    play: run((id) => api.play(id)),
    install: run((id) => api.install(id)),
    update: run((id) => api.update(id)),
  };
}

/** Chemin de la fiche d'un jeu ; l'id (ex. steam:367520) est encodé. */
export const gamePath = (id: string) => `/game/${encodeURIComponent(id)}`;

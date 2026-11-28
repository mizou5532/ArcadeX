import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { LibrarySnapshot } from '@shared/types';
import { api } from './bridge';
import { emitToast } from './toast';

export function useLibrary(): { data?: LibrarySnapshot; isLoading: boolean } {
  const client = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ['library'], queryFn: () => api.getLibrary() });
  useEffect(() => api.onLibraryChanged((s) => client.setQueryData(['library'], s)), [client]);
  return { data, isLoading };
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
    fn(id).catch((e: unknown) => emitToast(e instanceof Error ? e.message : String(e)));
  return {
    play: run((id) => api.play(id)),
    install: run((id) => api.install(id)),
    update: run((id) => api.update(id)),
  };
}

/** Chemin de la fiche d'un jeu ; l'id (ex. steam:367520) est encodé. */
export const gamePath = (id: string) => `/game/${encodeURIComponent(id)}`;

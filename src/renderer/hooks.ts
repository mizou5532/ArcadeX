import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { AppUpdateState, FriendProfile, FriendProfileExtras, FriendsOverview, FriendsSnapshot, GameDetails, GameFriends, LibrarySnapshot } from '@shared/types';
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

/** État de la mise à jour de Steammm, tenu à jour par les événements du processus principal. */
/** Amis Steam : présence poussée par le processus principal (`steammm:friendsChanged`). */
export function useFriends() {
  const client = useQueryClient();
  useEffect(
    () =>
      api.onFriendsChanged((s) => {
        const prev = client.getQueryData<FriendsSnapshot>(['friends']);
        client.setQueryData<FriendsSnapshot>(['friends'], s);
        // Présence ou jeux des amis changés : la section « Tes amis » d'une fiche ouverte se relit.
        void client.invalidateQueries({ queryKey: ['gameFriends'] });
        void client.invalidateQueries({ queryKey: ['friendsOverview'] });
        // Amis coupés, mode démo ou compte Steam changé : un profil ouvert ne garde pas l'ancien état.
        if (!prev || prev.state !== s.state || !!prev.demo !== !!s.demo) {
          void client.invalidateQueries({ queryKey: ['friendProfile'] });
          void client.invalidateQueries({ queryKey: ['friendProfileExtras'] });
        }
      }),
    [client],
  );
  return useQuery({ queryKey: ['friends'], queryFn: () => api.getFriends() });
}

/** Tous les amis (jeux, 2 semaines) et fil d'activité : page « Tes amis », Accueil, Bibliothèque. */
export function useFriendsOverview() {
  return useQuery<FriendsOverview>({ queryKey: ['friendsOverview'], queryFn: () => api.getFriendsOverview(), staleTime: 60_000 });
}

/** Profil d'un ami (identité, jeux, amis en commun) ; null = introuvable. */
export function useFriendProfile(steamId: string) {
  return useQuery<FriendProfile | null>({ queryKey: ['friendProfile', steamId], queryFn: () => api.getFriendProfile(steamId), staleTime: 60_000 });
}

/**
 * Succès puis genres des jeux les plus joués d'un ami (demandés une fois le profil chargé ; `version`
 * change quand ses jeux changent, pour relancer). Les succès n'attendent pas la boutique (genres).
 */
export function useFriendProfileExtras(steamId: string, myAppIds: string[] | null, version: number) {
  const opts = (part: 'achievements' | 'genres') => ({
    queryKey: ['friendProfileExtras', steamId, part, version],
    queryFn: () => api.getFriendProfileExtras(steamId, myAppIds ?? [], part),
    enabled: myAppIds !== null,
    staleTime: 10 * 60_000,
  });
  const ach = useQuery<FriendProfileExtras>(opts('achievements'));
  const genres = useQuery<FriendProfileExtras>(opts('genres'));
  const data: FriendProfileExtras | null =
    ach.data || genres.data ? { achievements: ach.data?.achievements ?? {}, genres: genres.data?.genres ?? {} } : null;
  return { data, achievementsLoading: myAppIds !== null && ach.isLoading, genresLoading: myAppIds !== null && genres.isLoading };
}

/** Amis qui ont un jeu Steam ; deux requêtes : tout de suite sans succès, puis avec. */
export function useGameFriends(appId: string | null, withAchievements: boolean) {
  return useQuery<GameFriends>({
    queryKey: ['gameFriends', appId, withAchievements],
    queryFn: () => api.getFriendsForGame(appId!, withAchievements),
    enabled: appId !== null,
    staleTime: 60_000,
  });
}

export function useAppUpdate() {
  const client = useQueryClient();
  useEffect(() => api.onAppUpdate((s) => client.setQueryData<AppUpdateState>(['appUpdate'], s)), [client]);
  return useQuery({ queryKey: ['appUpdate'], queryFn: () => api.getAppUpdate() });
}

/**
 * Une nouvelle version est connue (disponible, nouvelle recherche en cours, téléchargement,
 * prête ou en échec) : on montre la pastille.
 */
export function appUpdatePending(s: AppUpdateState | undefined): boolean {
  if (!s) return false;
  if (s.status === 'available' || s.status === 'downloading' || s.status === 'downloaded') return true;
  return (s.status === 'checking' || s.status === 'error') && !!s.version;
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
export const friendPath = (steamId: string) => `/friend/${encodeURIComponent(steamId)}`;

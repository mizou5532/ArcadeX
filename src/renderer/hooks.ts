import { useCallback, useEffect, useRef } from 'react';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { openInstallDialog } from './install-dialog';
import type { AppUpdateState, FriendProfile, FriendProfileExtras, FriendsOverview, FriendsSnapshot, GameDetails, GameFriends, HistoricalLow, LibrarySnapshot, LinkedFriend, XboxFriendProfile, XboxFriendsSnapshot, XboxStatus } from '@shared/types';
import { api } from './bridge';
import { actionErrorMessage, emitToast } from './toast';
import { beginUpdateRequest, endUpdateRequest } from './update-requests';
import { t } from '@shared/i18n';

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
        // Jeux ajoutés, retirés ou trouvés : les compteurs de « Autres plateformes » (Réglages) sont relus.
        void client.invalidateQueries({ queryKey: ['stores'] });
        // Fiches d'amis changées ici ou arrivées par la synchro PC ↔ Mac : relues.
        void client.invalidateQueries({ queryKey: ['friend-links'] });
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

/** État de chaque plateforme lue sur le PC (Réglages › Autres plateformes). */
export function useStoreStatus() {
  return useQuery({ queryKey: ['stores'], queryFn: () => api.getStoreStatus() });
}

/** État de la mise à jour de Steammm, tenu à jour par les événements du processus principal. */
/** Amis Steam : présence poussée par le processus principal (`steammm:friendsChanged`). */
export function useFriends() {
  const client = useQueryClient();
  useEffect(() => api.onFriendsChanged((s) => client.setQueryData<FriendsSnapshot>(['friends'], s)), [client]);
  return useQuery({ queryKey: ['friends'], queryFn: () => api.getFriends() });
}

const friendIdsKey = (s: FriendsSnapshot) => s.friends.map((f) => f.steamId).sort().join(',');

/**
 * Monté une seule fois (Shell) : relit ce qui dépend des amis quand c'est utile. La présence seule
 * (toutes les 2 min) ne relit que la section « Tes amis » d'une fiche ; l'aperçu (jeux de tous les amis)
 * n'est relu que si les jeux, la liste ou l'état changent.
 */
export function useFriendsSync(): void {
  const client = useQueryClient();
  const last = useRef<FriendsSnapshot | null>(null);
  useEffect(
    () =>
      api.onFriendsChanged((s) => {
        const prev = last.current;
        last.current = s;
        void client.invalidateQueries({ queryKey: ['gameFriends'] });
        const stateChanged = !prev || prev.state !== s.state || !!prev.demo !== !!s.demo;
        if (stateChanged || prev.gamesAt !== s.gamesAt || friendIdsKey(prev) !== friendIdsKey(s)) {
          void client.invalidateQueries({ queryKey: ['friendsOverview'] });
        }
        // Amis coupés, mode démo ou compte Steam changé : un profil ouvert ne garde pas l'ancien état.
        if (stateChanged) {
          void client.invalidateQueries({ queryKey: ['friendProfile'] });
          void client.invalidateQueries({ queryKey: ['friendProfileExtras'] });
        }
      }),
    [client],
  );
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
/** Amis multi-plateformes : fiches (une par personne, avec ses comptes). */
/** Compte Xbox (spec 2026-12-07-connexion-xbox-riot). */
export function useXboxStatus() {
  return useQuery<XboxStatus>({ queryKey: ['xbox-status'], queryFn: () => api.getXboxStatus() });
}
export function useXboxFriends() {
  return useQuery<XboxFriendsSnapshot>({ queryKey: ['xbox-friends'], queryFn: () => api.getXboxFriends(), refetchInterval: 60_000 });
}
export function useXboxFriendProfile(xuid: string) {
  return useQuery<XboxFriendProfile | null>({ queryKey: ['xbox-profile', xuid], queryFn: () => api.getXboxFriendProfile(xuid), enabled: !!xuid });
}
/** Après une connexion ou une déconnexion Xbox : état, amis, profils et bibliothèque relus. */
function xboxChanged(client: QueryClient, status: XboxStatus): void {
  client.setQueryData(['xbox-status'], status);
  void client.invalidateQueries({ predicate: (q) => typeof q.queryKey[0] === 'string' && q.queryKey[0].startsWith('xbox-') && q.queryKey[0] !== 'xbox-status' });
  void client.invalidateQueries({ queryKey: ['library'] });
}
export function useXboxLogin() {
  const client = useQueryClient();
  return useMutation({ mutationFn: () => api.xboxLogin(), onSuccess: (s) => xboxChanged(client, s), onError: (e) => emitToast(actionErrorMessage(e)) });
}
export function useXboxLogout() {
  const client = useQueryClient();
  return useMutation({ mutationFn: () => api.xboxLogout(), onSuccess: (s) => xboxChanged(client, s), onError: (e) => emitToast(actionErrorMessage(e)) });
}

export function useFriendLinks() {
  return useQuery<LinkedFriend[]>({ queryKey: ['friend-links'], queryFn: () => api.getFriendLinks() });
}

/** File des enregistrements de fiches d'amis (une seule pour l'appli) : un changement à la fois. */
let friendLinksWrites: Promise<unknown> = Promise.resolve();

/**
 * Change les fiches d'amis : `update` reçoit la liste la plus récente, relue au moment d'enregistrer, après le
 * changement précédent (même encore en cours d'enregistrement) et ceux arrivés par la synchro — jamais celle
 * affichée au moment du clic : deux actions rapprochées ne s'annulent pas. La liste gardée (nettoyée) remplace
 * aussitôt celle affichée.
 */
export function useSetFriendLinks(): (update: (links: LinkedFriend[]) => LinkedFriend[]) => Promise<LinkedFriend[]> {
  const client = useQueryClient();
  return useCallback(
    (update: (links: LinkedFriend[]) => LinkedFriend[]) => {
      const run = friendLinksWrites.then(async () => {
        const saved = await api.setFriendLinks(update(await api.getFriendLinks()));
        client.setQueryData(['friend-links'], saved);
        return saved;
      });
      friendLinksWrites = run.catch(() => undefined);
      return run;
    },
    [client],
  );
}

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
  const run = (fn: (id: string) => Promise<unknown>) => (id: string) =>
    fn(id).catch((e: unknown) => emitToast(actionErrorMessage(e)));
  return {
    play: run((id) => api.play(id)),
    // Fenêtre « Installer » de l'appli (taille, dossier, licence) au lieu de celle du lanceur.
    install: (id: string) => openInstallDialog(id),
    update: run(async (id) => {
      // Double clic : une seule demande à la fois par jeu.
      if (!beginUpdateRequest(id)) return;
      try {
        const res = await api.update(id);
        if (!res) return;
        if (res.status.startsWith('refused') || res.status === 'needs-verify') {
          emitToast(res.error ?? t("Steam n'a pas démarré la mise à jour"));
        } else if (res.status === 'cef-lost') {
          emitToast(t('Contrôle direct perdu : bascule vers le suivi standard'));
        }
      } finally {
        endUpdateRequest(id);
      }
    }),
  };
}

export function useWishlist() {
  return useQuery({
    queryKey: ['wishlist'],
    queryFn: () => api.getWishlist(),
    staleTime: 60 * 60_000,
    retry: false,
  });
}

/** N° 86 : requête groupée des plus bas prix historiques (IsThereAnyDeal) pour les AppID Steam affichés. */
export function useHistoricalLows(steamAppIds: readonly string[]) {
  const sorted = [...new Set(steamAppIds.filter((id) => /^\d+$/.test(id)))].sort();
  const key = sorted.join(',');
  return useQuery({
    queryKey: ['historical-lows', key],
    queryFn: (): Promise<Record<string, HistoricalLow>> =>
      sorted.length > 0 ? api.getHistoricalLows(sorted) : Promise.resolve({}),
    enabled: sorted.length > 0,
    staleTime: 6 * 60 * 60_000,
    retry: false,
  });
}

/** Chemin de la fiche d'un jeu ; l'id (ex. steam:367520) est encodé. */
export const gamePath = (id: string) => `/game/${encodeURIComponent(id)}`;
export const friendPath = (steamId: string) => `/friend/${encodeURIComponent(steamId)}`;
/** Fiche d'un ami multi-plateformes (`ami:<12 hex>`). */
export const personPath = (id: string) => `/ami/${encodeURIComponent(id)}`;
/** Fiche d'un jeu de la boutique comparateur de prix. */
export const storeGamePath = (id: string) => `/store/game/${encodeURIComponent(id)}`;

/** Pages de la section Amis : la page Amis, le profil Steam d'un ami, la fiche d'un ami. */
export const isFriendsPath = (pathname: string): boolean => pathname.startsWith('/friend') || pathname.startsWith('/ami/');
/** Pages de la section Boutique : la boutique et ses fiches de jeu. */
export const isStorePath = (pathname: string): boolean => pathname === '/store' || pathname.startsWith('/store/');

/** Préférences système partagées (affichage de la Boutique, notifications, etc.). */
export function useSystemPrefs() {
  return useQuery({ queryKey: ['system-prefs'], queryFn: () => api.getSystemPrefs(), staleTime: 5 * 60_000 });
}

/** Entrée « Boutique » de la navigation (activée par défaut ; masquable dans les Réglages). */
export function useStoreNavOn(): boolean {
  const { data } = useSystemPrefs();
  return data?.showStore !== false;
}

/** Liste des boutiques officielles suivies (chargée seulement quand la Boutique s'ouvre). */
export function useStoreShops(enabled: boolean) {
  return useQuery({
    queryKey: ['store-shops'],
    queryFn: () => api.storeShops(),
    enabled,
    staleTime: 24 * 60 * 60_000,
    gcTime: 24 * 60 * 60_000,
    retry: false,
  });
}

/** Soldes sur les jeux que des amis Steam possèdent déjà. */
export function useStoreFriendDeals(enabled: boolean) {
  return useQuery({
    queryKey: ['store-friend-deals'],
    queryFn: () => api.storeFriendDeals(),
    enabled,
    staleTime: 60 * 60_000,
    gcTime: 24 * 60 * 60_000,
    retry: false,
  });
}

/** Jeux gratuits de la semaine (Epic, GOG, Steam et autres). */
export function useStoreFreeGames(enabled: boolean) {
  return useQuery({
    queryKey: ['store-free-games'],
    queryFn: () => api.storeFreeGames(),
    enabled,
    staleTime: 30 * 60_000,
    gcTime: 24 * 60 * 60_000,
    retry: false,
  });
}

/** État des rappels et jeux gratuits déjà récupérés. */
export function useStoreFreeState(enabled: boolean) {
  return useQuery({
    queryKey: ['store-free-state'],
    queryFn: () => api.getStoreFreeState(),
    enabled,
    staleTime: 5 * 60_000,
    retry: false,
  });
}

/** Bundles actifs (Humble, Fanatical…). */
export function useStoreBundles(enabled: boolean) {
  return useQuery({
    queryKey: ['store-bundles'],
    queryFn: () => api.storeBundles(),
    enabled,
    staleTime: 60 * 60_000,
    gcTime: 24 * 60 * 60_000,
    retry: false,
  });
}

const storeGameQuery = (id: string) => ({
  queryKey: ['store-game', id] as const,
  queryFn: async () => {
    const detail = await api.storeDetails(id);
    // Une panne passagère n'est pas gardée 30 min comme une vraie fiche : la prochaine ouverture redemande.
    if (detail.status === 'error') throw new Error('store-error');
    return detail;
  },
  staleTime: 30 * 60_000,
  gcTime: 24 * 60 * 60_000,
  retry: false as const,
});

/**
 * Fiche d'un jeu de la boutique. La fiche express (prix Steam seulement) s'affiche dès qu'elle arrive ; la
 * fiche complète (toutes les boutiques) la remplace ensuite. `partial` reste vrai tant que la complète manque.
 */
export function useStoreGameDetail(id: string) {
  const full = useQuery({ ...storeGameQuery(id), enabled: !!id });
  const quick = useQuery({
    queryKey: ['store-game-quick', id] as const,
    queryFn: async () => {
      const detail = await api.storeDetails(id, { quick: true });
      if (detail.status === 'error') throw new Error('store-error');
      return detail;
    },
    // Inutile si la fiche complète est déjà là (préparée au survol ou déjà ouverte).
    enabled: !!id && !full.data,
    staleTime: 5 * 60_000,
    retry: false,
  });
  const quickUsable = quick.data && quick.data.status === 'ok' && !!quick.data.title;
  const data = full.data ?? (quickUsable ? quick.data : undefined);
  return {
    data,
    isLoading: !data && (full.isFetching || quick.isFetching),
    // Les autres boutiques sont encore cherchées (si la fiche complète échoue, on garde la fiche express).
    partial: !full.data && !!data && full.isFetching,
    refetch: full.refetch,
  };
}

/**
 * Prépare la fiche d'un jeu quand la souris s'arrête sur sa carte (150 ms) ou au focus clavier : elle s'ouvre
 * déjà chargée au clic. Balayer une rangée à la souris ne lance rien (le délai est annulé en sortant).
 */
/** Ce que la carte cliquée sait déjà du jeu : la fiche l'affiche tout de suite pendant qu'elle se charge. */
export interface StoreGamePreview {
  title: string;
  appId?: string;
  image?: string;
}

const storePreviewKey = (id: string) => ['store-preview', id] as const;

/** Aperçu laissé par la carte cliquée (titre, image), ou `undefined`. */
export function useStoreGamePreview(id: string): StoreGamePreview | undefined {
  const queryClient = useQueryClient();
  return queryClient.getQueryData<StoreGamePreview>(storePreviewKey(id));
}

export function usePrefetchStoreGame(): (
  id: string,
  preview?: StoreGamePreview,
) => {
  onMouseEnter: () => void;
  onMouseLeave: () => void;
  onFocus: () => void;
  onBlur: () => void;
  onPointerDown: () => void;
} {
  const queryClient = useQueryClient();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  return useCallback(
    (id: string, preview?: StoreGamePreview) => {
      const remember = () => {
        if (preview?.title) queryClient.setQueryData(storePreviewKey(id), { title: preview.title, appId: preview.appId, image: preview.image });
      };
      const start = () => {
        remember();
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => void queryClient.prefetchQuery(storeGameQuery(id)), 150);
      };
      const cancel = () => {
        if (timer.current) clearTimeout(timer.current);
        timer.current = null;
      };
      return { onMouseEnter: start, onMouseLeave: cancel, onFocus: start, onBlur: cancel, onPointerDown: remember };
    },
    [queryClient],
  );
}

/**
 * Entrée « Amis » de la navigation : la page sert aussi aux amis des autres plateformes, même sans Steam
 * configuré ; elle se cache seulement quand les amis Steam sont désactivés et qu'aucune fiche d'ami n'existe.
 */
export function useFriendsNavOn(): boolean {
  const { data: snap } = useFriends();
  const { data: links } = useFriendLinks();
  return !!snap && (snap.state !== 'disabled' || (links?.length ?? 0) > 0);
}

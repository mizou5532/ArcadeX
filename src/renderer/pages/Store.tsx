import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  BellRing,
  Check,
  Clock,
  ExternalLink,
  EyeOff,
  Flame,
  Gift,
  Heart,
  Package,
  Sparkles,
  Tag,
  TrendingDown,
  Undo2,
  Users,
  Wand2,
} from 'lucide-react';
import {
  bundleGames,
  bundleWishlistMatches,
  dedupeEditions,
  isAtHistoryLow,
  normalizeStoreTitle,
  type StoreFreeGame,
  type StoreFreeGames,
  type StoreGameSummary,
  type StoreReminderLead,
} from '@shared/store';
import { bestWishlistStorePrice } from '@shared/wishlist';
import { dealScore, favoriteGenres, isBigTitle, matchesGenres } from '@shared/store-rank';
import type { WishlistItem } from '@shared/types';
import { plural, t } from '@shared/i18n';
import { api } from '../bridge';
import { FriendAvatar } from '../components/FriendsButton';
import {
  ShopBadge,
  StoreArt,
  StoreErrorBox,
  StoreGridSkeleton,
  StoreNoKeyBanner,
  formatShortDateTime,
  formatShortDay,
  formatStoreCents,
  formatStoreRegular,
  formatTimeLeft,
} from '../components/StoreShared';
import { WishlistContent } from '../components/WishlistContent';
import {
  storeGamePath,
  usePrefetchStoreGame,
  useFriendsOverview,
  useLibrary,
  useStoreBundles,
  useStoreFreeGames,
  useStoreFreeState,
  useStoreFriendDeals,
  useStoreShops,
  useWishlist,
} from '../hooks';
import { actionErrorMessage, emitToast } from '../toast';
import { clearHiddenStoreGames, hideStoreGame, isStoreGameHidden, useHiddenStoreGames } from '../store-hidden';

type StoreTab = 'deals' | 'free' | 'bundles' | 'wishlist';
type DealsSort = 'top' | 'cut' | 'price';

const VALID_TABS = new Set<StoreTab>(['deals', 'free', 'bundles', 'wishlist']);
const MIN_CUTS = [0, 25, 50, 75] as const;

function parseTab(raw: string | null): StoreTab {
  return raw && VALID_TABS.has(raw as StoreTab) ? (raw as StoreTab) : 'deals';
}

const openShopLink = (url: string) => {
  void api.openExternalUrl(url).catch((e) => emitToast(actionErrorMessage(e)));
};

export default function Store() {
  const [params, setParams] = useSearchParams();
  const tab = parseTab(params.get('tab'));
  const setTab = (next: StoreTab) => {
    setParams(next === 'deals' ? {} : { tab: next }, { replace: true });
    document.querySelector('main')?.scrollTo({ top: 0 });
  };

  // Données chargées seulement une fois la Boutique ouverte (jamais au lancement de l'appli).
  const { data: library } = useLibrary();
  const { data: wishlistSnap } = useWishlist();
  const { data: freeGamesRes, isLoading: freeLoading, refetch: refetchFree } = useStoreFreeGames(true);
  const { data: freeState } = useStoreFreeState(tab === 'free');
  const { data: friendsOverview } = useFriendsOverview();

  const ownedTitles = useMemo(
    () => new Set((library?.games ?? []).map((g) => normalizeStoreTitle(g.title)).filter(Boolean)),
    [library?.games],
  );

  const friendsById = useMemo(
    () => new Map((friendsOverview?.friends ?? []).map((f) => [f.presence.steamId, f.presence])),
    [friendsOverview?.friends],
  );

  const activeFreeCount = useMemo(
    () => (freeGamesRes?.games ?? []).filter((g) => !g.upcoming).length,
    [freeGamesRes?.games],
  );
  const wishlistAlerts = wishlistSnap?.alertCount ?? 0;

  const tabs: { id: StoreTab; label: string; icon: typeof Tag; badge?: number }[] = [
    { id: 'deals', label: t('Soldes'), icon: Tag },
    { id: 'free', label: t('Gratuits'), icon: Gift, ...(activeFreeCount > 0 ? { badge: activeFreeCount } : {}) },
    { id: 'bundles', label: t('Bundles'), icon: Package },
    { id: 'wishlist', label: t('Liste de souhaits'), icon: Heart, ...(wishlistAlerts > 0 ? { badge: wishlistAlerts } : {}) },
  ];

  return (
    <div className="mx-auto flex max-w-[1320px] flex-col gap-6 px-5 py-7 pb-20 sm:px-8 lg:px-10">
      <nav aria-label={t('Sections de la boutique')} className="flex flex-wrap items-center gap-2">
        {tabs.map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => setTab(item.id)}
              className={`inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold transition-colors ${
                active
                  ? 'border-text bg-text text-on-light'
                  : 'border-fg/12 bg-surface text-soft hover:border-fg/25 hover:text-text'
              }`}
            >
              <Icon size={16} aria-hidden />
              <span>{item.label}</span>
              {item.badge != null && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[11px] font-bold tabular-nums ${
                    active ? 'bg-accent text-on-accent' : 'bg-accent/20 text-accent-ink'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {tab === 'deals' && <DealsTab ownedTitles={ownedTitles} friendsById={friendsById} />}
      {tab === 'free' && (
        <FreeGamesTab
          data={freeGamesRes}
          isLoading={freeLoading}
          freeState={freeState}
          ownedTitles={ownedTitles}
          onRetry={() => void refetchFree()}
        />
      )}
      {tab === 'bundles' && <BundlesTab ownedTitles={ownedTitles} />}
      {tab === 'wishlist' && <WishlistContent embedded onOpenBundles={() => setTab('bundles')} />}
    </div>
  );
}

// ---- Onglet Soldes ---------------------------------------------------------------------------

function DealsTab({
  ownedTitles,
  friendsById,
}: {
  ownedTitles: ReadonlySet<string>;
  friendsById: ReadonlyMap<string, { steamId: string; name: string; avatarUrl?: string }>;
}) {
  const [selectedShops, setSelectedShops] = useState<number[]>([]);
  const [minCut, setMinCut] = useState<number>(0);
  const [lowOnly, setLowOnly] = useState(false);
  const [sort, setSort] = useState<DealsSort>('top');
  const [showAllShops, setShowAllShops] = useState(false);
  const [showAllFriends, setShowAllFriends] = useState(false);
  const [extraRow, setExtraRow] = useState<'forYou' | 'big' | null>(null);
  const prefetchGame = usePrefetchStoreGame();
  const loadMoreRef = useRef<HTMLDivElement>(null);

  const { data: shops = [] } = useStoreShops(true);
  const { data: friendDealsRes } = useStoreFriendDeals(true);

  const shopsKey = selectedShops.slice().sort((a, b) => a - b).join(',');
  const dealsQuery = useInfiniteQuery({
    queryKey: ['store-deals', shopsKey, minCut],
    queryFn: ({ pageParam }) =>
      api.storeDeals({
        ...(selectedShops.length ? { shops: selectedShops } : {}),
        ...(minCut > 0 ? { minCut } : {}),
        offset: pageParam,
      }),
    initialPageParam: 0,
    getNextPageParam: (last) => last.nextOffset ?? undefined,
    staleTime: 30 * 60_000,
    // Gardées 24 h en mémoire : revenir à la Boutique ne recharge rien.
    gcTime: 24 * 60 * 60_000,
    retry: false,
  });
  const hidden = useHiddenStoreGames();
  const { data: library } = useLibrary();
  const { data: wishlistSnap } = useWishlist();
  const genres = useMemo(
    () => favoriteGenres((library?.games ?? []).map((g) => ({ genres: g.meta?.genres ?? [], playtime: g.playtimeMinutes ?? 0 }))),
    [library?.games],
  );

  const { hasNextPage, isFetchingNextPage, fetchNextPage } = dealsQuery;
  useEffect(() => {
    const el = loadMoreRef.current;
    if (!el || !hasNextPage || isFetchingNextPage || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) void fetchNextPage();
      },
      { rootMargin: '240px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  const status = dealsQuery.data?.pages[0]?.status;
  const source = dealsQuery.data?.pages[0]?.source;
  const allGames = useMemo(() => {
    // Chaque page est triée à part puis ajoutée à la suite : les cartes déjà vues ne changent pas de place
    // quand « Afficher plus de soldes » charge la suite. Une seule carte par jeu (toutes éditions).
    const seen = new Set<string>();
    const editions = new Map<string, number>();
    const out: StoreGameSummary[] = [];
    const byCut = (a: StoreGameSummary, b: StoreGameSummary) =>
      (b.best?.cut ?? 0) - (a.best?.cut ?? 0) || (a.best?.price ?? 0) - (b.best?.price ?? 0);
    const byPrice = (a: StoreGameSummary, b: StoreGameSummary) => (a.best?.price ?? Infinity) - (b.best?.price ?? Infinity);
    const byTop = (a: StoreGameSummary, b: StoreGameSummary) => dealScore(b) - dealScore(a);
    for (const page of dealsQuery.data?.pages ?? []) {
      const fresh = page.games.filter((g) => {
        if (seen.has(g.id) || ownedTitles.has(normalizeStoreTitle(g.title)) || isStoreGameHidden(hidden, g.title)) return false;
        seen.add(g.id);
        return !lowOnly || (g.best ? isAtHistoryLow(g.best.price, g.historyLow) : false);
      });
      out.push(...dedupeEditions(fresh, editions).sort(sort === 'price' ? byPrice : sort === 'cut' ? byCut : byTop));
    }
    return out;
  }, [dealsQuery.data, ownedTitles, lowOnly, sort, hidden]);

  const friendDeals = useMemo(
    () => (friendDealsRes?.games ?? []).filter((g) => !ownedTitles.has(normalizeStoreTitle(g.title)) && !isStoreGameHidden(hidden, g.title)),
    [friendDealsRes?.games, ownedTitles, hidden],
  );

  // Rangées du haut (choix du 20 déc.) : ta liste de souhaits en solde, tes amis, « Pour toi », les gros titres.
  // Elles suivent les filtres de boutique et de rabais ; hors du tri par défaut, la grille seule reste.
  const wishlistDeals = useMemo(
    () => (wishlistSnap?.items ?? []).map(wishlistToDeal).filter((g): g is RowGame => g !== null && !isStoreGameHidden(hidden, g.title) && !ownedTitles.has(normalizeStoreTitle(g.title)))
        .slice(0, 12),
    [wishlistSnap?.items, hidden, ownedTitles],
  );
  const pool = useMemo(() => {
    const firstPage = dealsQuery.data?.pages[0]?.games ?? [];
    return firstPage.filter((g) => !ownedTitles.has(normalizeStoreTitle(g.title)) && !isStoreGameHidden(hidden, g.title));
  }, [dealsQuery.data?.pages, ownedTitles, hidden]);
  const bigTitles = useMemo(
    () =>
      pool
        .filter(isBigTitle)
        .sort((a, b) => (b.reviews?.count ?? 0) - (a.reviews?.count ?? 0))
        .slice(0, 10),
    [pool],
  );
  const forYou = useMemo(() => {
    const big = new Set(bigTitles.map((g) => g.id));
    return pool
      .filter((g) => !big.has(g.id) && matchesGenres(g, genres))
      .sort((a, b) => dealScore(b) - dealScore(a))
      .slice(0, 10);
  }, [pool, genres, bigTitles]);
  const showRows = sort === 'top' && !lowOnly;
  const onHide = (g: { title: string }) => {
    hideStoreGame(g.title);
    emitToast(t('{title} ne sera plus montré dans la Boutique', { title: g.title }));
  };

  const toggleShop = (id: number) => {
    setSelectedShops((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const resetFilters = () => {
    setSelectedShops([]);
    setMinCut(0);
    setLowOnly(false);
  };

  const visibleShops = showAllShops ? shops : shops.slice(0, 8);
  const hasFilters = selectedShops.length > 0 || minCut > 0 || lowOnly;
  const hasEstimated =
    allGames.some((g) => g.best?.estimated) ||
    friendDeals.some((g) => g.best?.estimated);
  const showCheapSharkCredit = source === 'cheapshark';

  return (
    <div className="flex flex-col gap-7">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="m-0 font-display text-3xl font-extrabold tracking-tight text-text [text-wrap:balance]">
            {t('Soldes')}
          </h1>
          <p className="m-0 text-sm text-subtle">
            {t('Les meilleurs rabais sur PC, boutiques officielles seulement · tes jeux déjà possédés sont cachés')}
          </p>
        </div>
        <div className="flex items-center gap-2" role="group" aria-label={t('Trier les soldes')}>
          <button
            type="button"
            aria-pressed={sort === 'top'}
            onClick={() => setSort('top')}
            className={`h-9 cursor-pointer rounded-full border px-3.5 text-xs font-semibold transition-colors ${
              sort === 'top' ? 'border-accent bg-accent/15 text-text' : 'border-fg/12 bg-surface text-soft hover:border-fg/25'
            }`}
          >
            {t('Meilleurs choix')}
          </button>
          <button
            type="button"
            aria-pressed={sort === 'cut'}
            onClick={() => setSort('cut')}
            className={`h-9 cursor-pointer rounded-full border px-3.5 text-xs font-semibold transition-colors ${
              sort === 'cut' ? 'border-accent bg-accent/15 text-text' : 'border-fg/12 bg-surface text-soft hover:border-fg/25'
            }`}
          >
            {t('Plus gros rabais')}
          </button>
          <button
            type="button"
            aria-pressed={sort === 'price'}
            onClick={() => setSort('price')}
            className={`h-9 cursor-pointer rounded-full border px-3.5 text-xs font-semibold transition-colors ${
              sort === 'price' ? 'border-accent bg-accent/15 text-text' : 'border-fg/12 bg-surface text-soft hover:border-fg/25'
            }`}
          >
            {t('Moins cher d’abord')}
          </button>
        </div>
      </header>

      {status === 'no-key' && <StoreNoKeyBanner />}

      {showRows && wishlistDeals.length > 0 && (
        <DealRow
          icon={Heart}
          title={t('Ta liste de souhaits en solde')}
          subtitle={t('Les jeux que tu suis, en rabais en ce moment')}
          games={wishlistDeals}
        />
      )}

      {/* En solde, et tes amis l'ont */}
      {friendDeals.length > 0 && (
        <section aria-label={t('En solde, et tes amis l’ont')} className="flex flex-col gap-3.5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-col gap-0.5">
              <h2 className="m-0 inline-flex items-center gap-2 font-display text-xl font-extrabold text-text">
                <Users size={20} className="text-accent-ink" aria-hidden />
                {t('En solde, et tes amis l’ont')}
              </h2>
              <p className="m-0 text-xs text-subtle">{t('Pour jouer ensemble sans payer le gros prix')}</p>
            </div>
            {friendDeals.length > 6 && (
              <button
                type="button"
                aria-expanded={showAllFriends}
                onClick={() => setShowAllFriends((v) => !v)}
                className="ghost h-9 cursor-pointer rounded-full border border-fg/12 px-3.5 text-xs font-semibold text-text"
              >
                {showAllFriends ? t('Voir moins') : t('Voir les {n}', { n: friendDeals.length })}
              </button>
            )}
          </div>
          <ul
            className={
              showAllFriends
                ? 'm-0 grid list-none grid-cols-1 gap-4 p-0 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4'
                : 'm-0 grid list-none auto-cols-[minmax(220px,260px)] grid-flow-col gap-4 overflow-x-auto p-0 pb-1.5 [scroll-snap-type:x_mandatory]'
            }
          >
            {(showAllFriends ? friendDeals : friendDeals.slice(0, 8)).map((g) => (
              <li key={g.id} className="snap-start">
                <Link
                  to={storeGamePath(g.id)}
                  onMouseEnter={() => prefetchGame(g.id)}
                  onFocus={() => prefetchGame(g.id)}
                  className="group flex h-full flex-col overflow-hidden rounded-[20px] border border-fg/[.07] bg-surface transition-transform duration-150 hover:-translate-y-0.5 hover:border-fg/20"
                >
                  <StoreArt src={g.image} title={g.title} className="aspect-[460/215] w-full" />
                  <div className="flex flex-1 flex-col gap-2 p-3.5">
                    <span className="truncate text-sm font-bold text-text group-hover:underline">{g.title}</span>
                    {g.best && (
                      <div className="flex flex-wrap items-center gap-2 tabular-nums">
                        {g.best.cut > 0 && (
                          <span className="rounded-md bg-accent px-1.5 py-0.5 text-xs font-extrabold text-on-accent">
                            −{g.best.cut} %
                          </span>
                        )}
                        <span className="text-base font-extrabold text-text">
                          {formatStoreCents(g.best.price, g.best.currency, g.best.estimated)}
                        </span>
                        {g.best.cut > 0 && (
                          <span className="text-xs text-muted line-through">
                            {formatStoreRegular(g.best)}
                          </span>
                        )}
                      </div>
                    )}
                    <div className="mt-auto flex items-center gap-2 pt-1">
                      <span className="flex -space-x-1.5">
                        {g.friendIds.slice(0, 4).map((fid) => {
                          const p = friendsById.get(fid);
                          return (
                            <span key={fid} className="rounded-full ring-2 ring-surface">
                              <FriendAvatar name={p?.name ?? '?'} url={p?.avatarUrl} size={22} />
                            </span>
                          );
                        })}
                      </span>
                      <span className="truncate text-xs font-medium text-subtle">
                        {plural(g.friendIds.length, '{n} ami l’a', '{n} amis l’ont')}
                      </span>
                    </div>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* « Pour toi » et « Gros titres » : derrière un bouton (choix du 21 déc.), pour aller vite à la liste. */}
      {showRows && (forYou.length > 0 || bigTitles.length > 0) && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('Plus d’idées')}>
            <span className="mr-1 text-xs font-semibold text-subtle">{t('Plus d’idées :')}</span>
            {forYou.length > 0 && (
              <button
                type="button"
                aria-expanded={extraRow === 'forYou'}
                onClick={() => setExtraRow((v) => (v === 'forYou' ? null : 'forYou'))}
                className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-colors ${
                  extraRow === 'forYou' ? 'border-accent bg-accent/15 text-text' : 'border-fg/12 bg-surface text-soft hover:border-fg/25'
                }`}
              >
                <Wand2 size={13} aria-hidden />
                {t('Pour toi')}
              </button>
            )}
            {bigTitles.length > 0 && (
              <button
                type="button"
                aria-expanded={extraRow === 'big'}
                onClick={() => setExtraRow((v) => (v === 'big' ? null : 'big'))}
                className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-colors ${
                  extraRow === 'big' ? 'border-accent bg-accent/15 text-text' : 'border-fg/12 bg-surface text-soft hover:border-fg/25'
                }`}
              >
                <Flame size={13} aria-hidden />
                {t('Les gros titres en solde')}
              </button>
            )}
          </div>
          {extraRow === 'forYou' && forYou.length > 0 && (
            <DealRow
              icon={Wand2}
              title={t('Pour toi')}
              subtitle={t('Selon les genres auxquels tu joues le plus')}
              games={forYou}
              onHide={onHide}
            />
          )}
          {extraRow === 'big' && bigTitles.length > 0 && (
            <DealRow
              icon={Flame}
              title={t('Les gros titres en solde')}
              subtitle={t('Des jeux très connus et bien notés')}
              games={bigTitles}
              onHide={onHide}
            />
          )}
        </div>
      )}

      {/* Filtres */}
      <div className="flex flex-col gap-3 rounded-[20px] border border-fg/[.06] bg-surface p-4">
        {shops.length > 0 && (
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('Filtrer par boutique')}>
            <button
              type="button"
              aria-pressed={selectedShops.length === 0}
              onClick={() => setSelectedShops([])}
              className={`h-9 cursor-pointer rounded-full border px-3.5 text-xs font-semibold transition-colors ${
                selectedShops.length === 0
                  ? 'border-accent bg-accent/15 text-text'
                  : 'border-fg/12 bg-bg text-soft hover:border-fg/25'
              }`}
            >
              {t('Toutes les boutiques')}
            </button>
            {visibleShops.map((shop) => {
              const on = selectedShops.includes(shop.id);
              return (
                <button
                  key={shop.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleShop(shop.id)}
                  className={`h-9 cursor-pointer rounded-full border px-3.5 text-xs font-semibold transition-colors ${
                    on
                      ? 'border-accent bg-accent/15 text-text'
                      : 'border-fg/12 bg-bg text-soft hover:border-fg/25'
                  }`}
                >
                  {shop.title}
                </button>
              );
            })}
            {shops.length > 8 && (
              <button
                type="button"
                onClick={() => setShowAllShops((v) => !v)}
                className="cursor-pointer px-2 text-xs font-semibold text-accent-ink hover:underline"
              >
                {showAllShops ? t('Moins de boutiques') : t('+{n} autres', { n: shops.length - 8 })}
              </button>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('Filtres de rabais')}>
          {MIN_CUTS.map((pct) => {
            const on = minCut === pct;
            return (
              <button
                key={pct}
                type="button"
                aria-pressed={on}
                onClick={() => setMinCut(pct)}
                className={`h-9 cursor-pointer rounded-full border px-3.5 text-xs font-semibold transition-colors ${
                  on
                    ? 'border-accent bg-accent/15 text-text'
                    : 'border-fg/12 bg-bg text-soft hover:border-fg/25'
                }`}
              >
                {pct === 0 ? t('Tous les rabais') : t('−{pct} % et plus', { pct })}
              </button>
            );
          })}
          <button
            type="button"
            aria-pressed={lowOnly}
            onClick={() => setLowOnly((v) => !v)}
            className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-colors ${
              lowOnly
                ? 'border-recent/50 bg-recent/15 text-recent'
                : 'border-fg/12 bg-bg text-soft hover:border-fg/25'
            }`}
          >
            <TrendingDown size={13} aria-hidden />
            {t('Plus bas seulement')}
          </button>
          {hasFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="ml-auto cursor-pointer text-xs font-semibold text-accent-ink hover:underline"
            >
              {t('Retirer les filtres')}
            </button>
          )}
        </div>
      </div>

      {/* Grille Vitrine des soldes */}
      {dealsQuery.isLoading ? (
        <StoreGridSkeleton count={8} />
      ) : status === 'error' && allGames.length === 0 ? (
        <StoreErrorBox
          message={t('Prix indisponibles pour l’instant. Le service de prix ne répond pas.')}
          onRetry={() => void dealsQuery.refetch()}
        />
      ) : allGames.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-[22px] border border-dashed border-fg/18 p-10 text-center">
          <Tag size={28} className="text-subtle" aria-hidden />
          <p className="m-0 text-base font-bold text-text">{t('Aucun rabais avec ces filtres')}</p>
          <p className="m-0 text-sm text-subtle">{t('Essaie un rabais moins élevé ou ajoute d’autres boutiques.')}</p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {dealsQuery.hasNextPage && (
              <button
                type="button"
                disabled={dealsQuery.isFetchingNextPage}
                onClick={() => void dealsQuery.fetchNextPage()}
                className="ghost h-10 cursor-pointer rounded-full border border-fg/15 bg-surface px-4 text-sm font-semibold text-text disabled:opacity-60"
              >
                {dealsQuery.isFetchingNextPage ? t('Chargement…') : t('Afficher plus de soldes')}
              </button>
            )}
            {hasFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="ghost h-10 cursor-pointer rounded-full border border-fg/15 px-4 text-sm font-semibold text-text"
              >
                {t('Retirer les filtres')}
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {allGames.map((g) => {
              const best = g.best;
              const atLow = best ? isAtHistoryLow(best.price, g.historyLow) : false;
              const friendCount = g.friendIds?.length ?? 0;
              return (
                <div key={g.id} className="group relative flex">
                <Link
                  to={storeGamePath(g.id)}
                  onMouseEnter={() => prefetchGame(g.id)}
                  onFocus={() => prefetchGame(g.id)}
                  className="flex w-full flex-col overflow-hidden rounded-[20px] border border-fg/[.07] bg-surface transition-transform duration-150 hover:-translate-y-0.5 hover:border-fg/20"
                >
                  <StoreArt src={g.image} title={g.title} className="aspect-[460/215] w-full" />
                  <div className="flex flex-1 flex-col gap-2 p-3.5">
                    <h3 className="m-0 truncate pr-1 text-[15px] font-bold text-text group-hover:underline">{g.title}</h3>
                    {best && (
                      <div className="flex flex-wrap items-center gap-2 tabular-nums">
                        {best.cut > 0 && (
                          <span className="rounded-md bg-accent px-1.5 py-0.5 text-xs font-extrabold text-on-accent">
                            −{best.cut} %
                          </span>
                        )}
                        <span className="text-base font-extrabold text-text">
                          {formatStoreCents(best.price, best.currency, best.estimated)}
                        </span>
                        {best.cut > 0 && (
                          <span className="text-xs text-muted line-through">
                            {formatStoreRegular(best)}
                          </span>
                        )}
                      </div>
                    )}
                    <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-1">
                      {best && <ShopBadge shop={best.shop} />}
                      {atLow && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-recent/15 px-2 py-0.5 text-[11px] font-bold text-recent">
                          <TrendingDown size={11} aria-hidden />
                          {t('Plus bas')}
                        </span>
                      )}
                    </div>
                    {friendCount > 0 && (
                      <span className="text-xs text-subtle">
                        {plural(friendCount, '{n} ami l’a', '{n} amis l’ont')}
                      </span>
                    )}
                  </div>
                </Link>
                <HideButton title={g.title} onHide={() => onHide(g)} />
                </div>
              );
            })}
          </div>

          <div ref={loadMoreRef} className="flex justify-center pt-2">
            {dealsQuery.hasNextPage && (
              <button
                type="button"
                disabled={dealsQuery.isFetchingNextPage}
                onClick={() => void dealsQuery.fetchNextPage()}
                className="ghost h-10 cursor-pointer rounded-full border border-fg/15 bg-surface px-5 text-sm font-semibold text-text disabled:opacity-60"
              >
                {dealsQuery.isFetchingNextPage ? t('Chargement…') : t('Afficher plus de soldes')}
              </button>
            )}
          </div>
        </>
      )}

      {hidden.size > 0 && (
        <p className="m-0 text-center text-xs text-subtle">
          {plural(hidden.size, '{n} jeu masqué', '{n} jeux masqués')} ·{' '}
          <button type="button" onClick={() => clearHiddenStoreGames()} className="cursor-pointer font-semibold text-text underline">
            {t('Tout réafficher')}
          </button>
        </p>
      )}
      {(hasEstimated || showCheapSharkCredit) && (
        <p className="m-0 flex flex-wrap items-center justify-center gap-x-1.5 gap-y-1 text-center text-xs text-subtle">
          {hasEstimated && <span>{t('« Voir le prix » : cette boutique ne publie pas son prix canadien, ouvre-la pour le voir.')}</span>}

          {hasEstimated && showCheapSharkCredit && <span aria-hidden>·</span>}
          {showCheapSharkCredit && (
            <span>
              {t('Prix multi-boutiques fournis par')}{' '}
              <a
                href="https://www.cheapshark.com/"
                target="_blank"
                rel="noreferrer"
                onClick={(e) => {
                  e.preventDefault();
                  openShopLink('https://www.cheapshark.com/');
                }}
                className="font-semibold text-soft underline decoration-fg/30 underline-offset-2 hover:text-text"
              >
                CheapShark
              </a>
            </span>
          )}
        </p>
      )}
    </div>
  );
}

// ---- Onglet Gratuits -------------------------------------------------------------------------

const LEAD_OPTIONS: { id: StoreReminderLead; label: () => string }[] = [
  { id: 'eve-19', label: () => t('La veille, 19:00') },
  { id: '24h', label: () => t('24 h avant') },
  { id: '6h', label: () => t('6 h avant') },
];

function FreeGamesTab({
  data,
  isLoading,
  freeState,
  ownedTitles,
  onRetry,
}: {
  data?: StoreFreeGames;
  isLoading: boolean;
  freeState?: { lead: StoreReminderLead; reminders: { id: string; notifyAt: string }[]; claimed: { id: string; regular?: number | null; currency?: string }[] };
  ownedTitles: ReadonlySet<string>;
  onRetry: () => void;
}) {
  const queryClient = useQueryClient();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const games = data?.games ?? [];
  const active = useMemo(() => games.filter((g) => !g.upcoming), [games]);
  const upcoming = useMemo(() => games.filter((g) => g.upcoming), [games]);

  const reminderById = useMemo(
    () => new Map((freeState?.reminders ?? []).map((r) => [r.id, r])),
    [freeState?.reminders],
  );
  const claimedIds = useMemo(() => new Set((freeState?.claimed ?? []).map((c) => c.id)), [freeState?.claimed]);

  const lead = freeState?.lead ?? 'eve-19';
  const claimedCount = freeState?.claimed.length ?? 0;
  const claimedValue = useMemo(
    () =>
      (freeState?.claimed ?? []).reduce(
        (sum, c) =>
          sum + ((!c.currency || c.currency === 'CAD') && typeof c.regular === 'number' && c.regular > 0 ? c.regular : 0),
        0,
      ),
    [freeState?.claimed],
  );

  const changeLead = async (next: StoreReminderLead) => {
    try {
      const updated = await api.setStoreReminderLead(next);
      queryClient.setQueryData(['store-free-state'], updated);
      toastSaved(t('Heure des rappels mise à jour'));
    } catch (e) {
      emitToast(actionErrorMessage(e));
    }
  };

  const toastSaved = (msg: string) => emitToast(msg);

  const toggleReminder = async (g: StoreFreeGame) => {
    setBusyId(g.id);
    try {
      const wasSet = reminderById.has(g.id);
      const updated = await api.toggleStoreReminder({
        id: g.id,
        title: g.title,
        shop: g.shop,
        url: g.url,
        endsAt: g.endsAt ?? null,
        startsAt: g.startsAt ?? null,
        upcoming: g.upcoming,
      });
      queryClient.setQueryData(['store-free-state'], updated);
      const isNowSet = updated.reminders.some((r) => r.id === g.id);
      if (wasSet && !isNowSet) toastSaved(t('Rappel retiré'));
      else if (!wasSet && isNowSet) toastSaved(t('Rappel programmé pour {title}', { title: g.title }));
    } catch (e) {
      emitToast(actionErrorMessage(e));
    } finally {
      setBusyId(null);
    }
  };

  const claimGame = async (g: StoreFreeGame) => {
    try {
      await api.openExternalUrl(g.url);
    } catch (e) {
      emitToast(actionErrorMessage(e));
      return;
    }
    try {
      const updated = await api.markStoreFreeClaimed({
        id: g.id,
        title: g.title,
        shop: g.shop,
        regular: g.regular ?? null,
        currency: g.currency ?? 'CAD',
      });
      queryClient.setQueryData(['store-free-state'], updated);
    } catch {
      /* le lien externe est déjà ouvert */
    }
  };

  const undoClaim = async (id: string) => {
    try {
      const updated = await api.unmarkStoreFreeClaimed(id);
      queryClient.setQueryData(['store-free-state'], updated);
    } catch (e) {
      emitToast(actionErrorMessage(e));
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="m-0 font-display text-3xl font-extrabold tracking-tight text-text [text-wrap:balance]">
            {t('Jeux gratuits')}
          </h1>
          <p className="m-0 text-sm text-subtle">
            {t('À récupérer cette semaine sur Epic, GOG et Steam · on te rappelle avant la fin')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('Moment des rappels')}>
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-subtle">
            <Bell size={14} className="text-accent-ink" aria-hidden />
            {t('Rappels :')}
          </span>
          {LEAD_OPTIONS.map((opt) => {
            const on = lead === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={on}
                onClick={() => void changeLead(opt.id)}
                className={`h-9 cursor-pointer rounded-full border px-3 text-xs font-semibold transition-colors ${
                  on ? 'border-accent bg-accent/15 text-text' : 'border-fg/12 bg-surface text-soft hover:border-fg/25'
                }`}
              >
                {opt.label()}
              </button>
            );
          })}
        </div>
      </header>

      {data?.status === 'no-key' && (
        <StoreNoKeyBanner
          detail={t('Sans clé IsThereAnyDeal, seuls les jeux gratuits Epic sont affichés. Ajoute ta clé gratuite dans les Réglages pour voir aussi GOG et Steam.')}
        />
      )}

      {isLoading ? (
        <StoreGridSkeleton count={3} />
      ) : data?.status === 'error' && games.length === 0 ? (
        <StoreErrorBox
          message={t('Impossible de charger les jeux gratuits pour l’instant.')}
          onRetry={onRetry}
        />
      ) : active.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-[22px] border border-dashed border-fg/18 p-10 text-center">
          <Gift size={28} className="text-subtle" aria-hidden />
          <p className="m-0 text-base font-bold text-text">{t('Aucun jeu gratuit en ce moment')}</p>
          <p className="m-0 text-sm text-subtle">{t('Epic annonce le prochain jeudi à 11:00.')}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {active.map((g) => {
            const owned = Boolean(g.owned) || ownedTitles.has(normalizeStoreTitle(g.title));
            const claimed = claimedIds.has(g.id);
            const reminder = reminderById.get(g.id);
            const left = formatTimeLeft(g.endsAt, nowMs);
            const endLabel = g.endsApprox
              ? (() => {
                  const day = formatShortDay(g.endsAt);
                  return day ? t('vers le {date}', { date: day }) : null;
                })()
              : formatShortDateTime(g.endsAt);
            const isTry = g.kind === 'try';
            const friendCount = g.friendIds?.length ?? 0;

            return (
              <article
                key={g.id}
                className="flex flex-col overflow-hidden rounded-[22px] border border-fg/[.07] bg-surface"
              >
                <StoreArt src={g.image} title={g.title} className="aspect-[460/215] w-full" />
                <div className="flex flex-1 flex-col gap-3 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <ShopBadge shop={g.shop} />
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                        isTry ? 'bg-fg/10 text-soft' : 'bg-recent/15 text-recent'
                      }`}
                    >
                      {isTry ? t('À essayer gratuitement') : t('À garder pour toujours')}
                    </span>
                  </div>

                  <div className="flex flex-col gap-1">
                    <h2 className="m-0 font-display text-lg font-extrabold leading-snug text-text">{g.title}</h2>
                    <div className="flex flex-wrap items-baseline gap-2 tabular-nums">
                      <span className="font-display text-lg font-extrabold text-recent">{t('Gratuit')}</span>
                      {typeof g.regular === 'number' && g.regular > 0 && (
                        <span className="text-xs text-muted line-through">
                          {formatStoreCents(g.regular, g.currency ?? 'CAD', g.regularEstimated)}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-subtle">
                    {left && (
                      <span className="inline-flex items-center gap-1 font-medium text-soft">
                        <Clock size={12} aria-hidden />
                        {g.endsApprox
                          ? t('Se termine dans environ {left}', { left })
                          : isTry
                            ? t('Finit dans {left}', { left })
                            : t('Se termine dans {left}', { left })}
                      </span>
                    )}
                    {endLabel && <span>· {endLabel}</span>}
                    {friendCount > 0 && <span>· {plural(friendCount, '{n} ami l’a', '{n} amis l’ont')}</span>}
                  </div>

                  <div className="mt-auto flex flex-wrap items-center gap-2 pt-2">
                    {owned ? (
                      <span className="inline-flex h-10 items-center gap-1.5 rounded-full bg-recent/15 px-3.5 text-xs font-bold text-recent">
                        <Check size={14} aria-hidden />
                        {t('Déjà dans ta bibliothèque')}
                      </span>
                    ) : claimed ? (
                      <>
                        <span className="inline-flex h-10 items-center gap-1.5 rounded-full bg-recent/15 px-3.5 text-xs font-bold text-recent">
                          <Check size={14} aria-hidden />
                          {t('Récupéré')}
                        </span>
                        <button
                          type="button"
                          onClick={() => void undoClaim(g.id)}
                          className="ghost inline-flex h-9 cursor-pointer items-center gap-1 rounded-full border border-fg/12 px-3 text-xs font-semibold text-subtle hover:text-text"
                        >
                          <Undo2 size={12} aria-hidden />
                          {t('Annuler')}
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => void claimGame(g)}
                          className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-full bg-accent px-4 text-xs font-bold text-on-accent"
                        >
                          <span>{t('Récupérer sur {shop}', { shop: g.shop })}</span>
                          <ExternalLink size={12} aria-hidden />
                        </button>
                        {g.endsAt && (
                          <button
                            type="button"
                            disabled={busyId === g.id}
                            aria-pressed={Boolean(reminder)}
                            onClick={() => void toggleReminder(g)}
                            className={`inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-colors disabled:opacity-60 ${
                              reminder
                                ? 'border-accent bg-accent/15 text-text'
                                : 'border-fg/15 bg-bg text-soft hover:border-fg/30 hover:text-text'
                            }`}
                          >
                            {reminder ? <BellRing size={13} aria-hidden /> : <Bell size={13} aria-hidden />}
                            {reminder ? t('Rappel activé') : t('Me le rappeler')}
                          </button>
                        )}
                      </>
                    )}
                  </div>
                  {reminder && !owned && !claimed && (
                    <span className="text-[11px] text-subtle">
                      {t('Rappel prévu : {date}', { date: formatShortDateTime(reminder.notifyAt) ?? '—' })}
                    </span>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Bientôt gratuit sur Epic (jeu mystère / prochaine semaine) */}
      {upcoming.length > 0 && (
        <section aria-label={t('Bientôt gratuit')} className="flex flex-col gap-3">
          <h2 className="m-0 font-display text-xl font-extrabold text-text">{t('Bientôt gratuit')}</h2>
          <div className="flex flex-col gap-3">
            {upcoming.map((g) => {
              const reminder = reminderById.get(g.id);
              const startLabel = formatShortDateTime(g.startsAt);
              return (
                <div
                  key={g.id}
                  className="flex flex-wrap items-center gap-4 rounded-[20px] border border-fg/[.07] bg-surface p-4"
                >
                  {g.image ? (
                    <StoreArt src={g.image} title={g.title} className="h-[58px] w-[124px] shrink-0 rounded-xl" />
                  ) : (
                    <div
                      aria-hidden
                      className="flex h-[58px] w-[124px] shrink-0 items-center justify-center rounded-xl bg-surface-2 font-display text-2xl font-extrabold text-subtle"
                    >
                      ?
                    </div>
                  )}
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="text-sm font-bold text-text">{g.title}</span>
                    <span className="text-xs text-subtle">
                      {startLabel ? t('Disponible le {date} · {shop}', { date: startLabel, shop: g.shop }) : g.shop}
                    </span>
                  </div>
                  {g.startsAt && (
                    <button
                      type="button"
                      disabled={busyId === g.id}
                      aria-pressed={Boolean(reminder)}
                      onClick={() => void toggleReminder(g)}
                      className={`inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-full border px-4 text-xs font-semibold transition-colors disabled:opacity-60 ${
                        reminder
                          ? 'border-accent bg-accent/15 text-text'
                          : 'border-fg/15 bg-bg text-soft hover:border-fg/30 hover:text-text'
                      }`}
                    >
                      {reminder ? <BellRing size={13} aria-hidden /> : <Bell size={13} aria-hidden />}
                      {reminder ? t('Alerte activée') : t('M’avertir')}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Petit bilan des jeux gratuits récupérés */}
      {claimedCount > 0 && (
        <p className="m-0 flex items-center gap-2 text-sm text-subtle">
          <Sparkles size={15} className="shrink-0 text-accent-ink" aria-hidden />
          <span>
            {claimedValue > 0
              ? t('Tu as récupéré {count}, pour une valeur estimée de {value}.', {
                  count: plural(claimedCount, '{n} jeu gratuit', '{n} jeux gratuits'),
                  value: formatStoreCents(claimedValue, 'CAD'),
                })
              : t('Tu as récupéré {count}.', {
                  count: plural(claimedCount, '{n} jeu gratuit', '{n} jeux gratuits'),
                })}
          </span>
        </p>
      )}

      {data?.hasGamerPower && (
        <p className="m-0 text-xs text-subtle">
          {t('Jeux gratuits PC complétés par')}{' '}
          <a
            href="https://www.gamerpower.com/"
            target="_blank"
            rel="noreferrer"
            onClick={(e) => {
              e.preventDefault();
              openShopLink('https://www.gamerpower.com/');
            }}
            className="font-semibold text-soft underline decoration-fg/30 underline-offset-2 hover:text-text"
          >
            GamerPower
          </a>
        </p>
      )}
    </div>
  );
}

// ---- Onglet Bundles --------------------------------------------------------------------------

function BundlesTab({ ownedTitles }: { ownedTitles: ReadonlySet<string> }) {
  const { data, isLoading, refetch } = useStoreBundles(true);
  const { data: wishlistSnap } = useWishlist();
  const [shopFilter, setShopFilter] = useState<string>('all');
  const [nowMs] = useState(() => Date.now());

  const wishlistItems = wishlistSnap?.items ?? [];
  const bundles = data?.bundles ?? [];
  const shops = useMemo(() => [...new Set(bundles.map((b) => b.shop))].sort(), [bundles]);

  const visible = useMemo(() => {
    const filtered = shopFilter === 'all' ? bundles : bundles.filter((b) => b.shop === shopFilter);
    // Met en premier les bundles qui contiennent un jeu de ta liste de souhaits.
    return [...filtered].sort((a, b) => {
      const aw = bundleWishlistMatches(a, wishlistItems).length;
      const bw = bundleWishlistMatches(b, wishlistItems).length;
      return bw - aw;
    });
  }, [bundles, shopFilter, wishlistItems]);

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="m-0 font-display text-3xl font-extrabold tracking-tight text-text [text-wrap:balance]">
            {t('Bundles')}
          </h1>
          <p className="m-0 text-sm text-subtle">
            {t('Plusieurs jeux pour un petit prix (Humble, Fanatical…) · on te signale ceux qui contiennent un jeu de ta liste')}
          </p>
        </div>

        {shops.length > 1 && (
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('Filtrer les bundles par boutique')}>
            <button
              type="button"
              aria-pressed={shopFilter === 'all'}
              onClick={() => setShopFilter('all')}
              className={`h-9 cursor-pointer rounded-full border px-3.5 text-xs font-semibold transition-colors ${
                shopFilter === 'all' ? 'border-accent bg-accent/15 text-text' : 'border-fg/12 bg-surface text-soft hover:border-fg/25'
              }`}
            >
              {t('Tous')}
            </button>
            {shops.map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={shopFilter === s}
                onClick={() => setShopFilter(s)}
                className={`h-9 cursor-pointer rounded-full border px-3.5 text-xs font-semibold transition-colors ${
                  shopFilter === s ? 'border-accent bg-accent/15 text-text' : 'border-fg/12 bg-surface text-soft hover:border-fg/25'
                }`}
              >
                {s}
              </button>
            ))}
          </div>
        )}
      </header>

      {data?.status === 'no-key' ? (
        <StoreNoKeyBanner
          detail={t('Les bundles Humble et Fanatical demandent ta clé gratuite IsThereAnyDeal dans les Réglages.')}
        />
      ) : isLoading ? (
        <StoreGridSkeleton count={4} />
      ) : data?.status === 'error' ? (
        <StoreErrorBox
          message={t('Impossible de charger les bundles pour l’instant.')}
          onRetry={() => void refetch()}
        />
      ) : visible.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-[22px] border border-dashed border-fg/18 p-10 text-center">
          <Package size={28} className="text-subtle" aria-hidden />
          <p className="m-0 text-base font-bold text-text">{t('Aucun bundle en cours')}</p>
          <p className="m-0 text-sm text-subtle">{t('Les nouveaux bundles arrivent souvent le mardi.')}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {visible.map((b) => {
            const games = bundleGames(b);
            const wishHits = bundleWishlistMatches(b, wishlistItems);
            const wishNorms = new Set(wishHits.map((w) => normalizeStoreTitle(w.title)));
            const ownedCount = games.filter((g) => ownedTitles.has(normalizeStoreTitle(g.title))).length;
            const left = formatTimeLeft(b.expiry, nowMs);
            const pricedTiers = b.tiers.filter(
              (tier): tier is typeof tier & { price: number } =>
                typeof tier.price === 'number' && Number.isFinite(tier.price),
            );
            const firstTier = pricedTiers[0];
            const lastTier = pricedTiers[pricedTiers.length - 1];
            const multiTier = pricedTiers.length > 1 && lastTier && firstTier && lastTier.price > firstTier.price;

            return (
              <article
                key={b.id}
                className={`flex flex-col gap-4 rounded-[22px] border bg-surface p-5 ${
                  wishHits.length > 0 ? 'border-accent/60' : 'border-fg/[.07]'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-subtle">
                      <ShopBadge shop={b.shop} />
                      {left && <span>· {t('Finit dans {left}', { left })}</span>}
                    </div>
                    <h2 className="m-0 font-display text-xl font-extrabold leading-snug text-text">{b.title}</h2>
                  </div>
                  {firstTier ? (
                    <div className="text-right tabular-nums">
                      <div className="font-display text-xl font-extrabold text-text">
                        {multiTier
                          ? t('dès {price}', { price: formatStoreCents(firstTier.price, firstTier.currency) })
                          : formatStoreCents(firstTier.price, firstTier.currency)}
                      </div>
                      {multiTier && lastTier && (
                        <div className="text-xs text-subtle">
                          {t('jusqu’à {price}', { price: formatStoreCents(lastTier.price, lastTier.currency) })}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="text-right text-sm font-bold text-subtle">{t('Prix au choix')}</div>
                  )}
                </div>

                {wishHits.length > 0 && (
                  <div className="flex items-start gap-2.5 rounded-[14px] bg-accent/12 px-3.5 py-2.5 text-sm text-text">
                    <Heart size={15} className="mt-0.5 shrink-0 text-accent-ink" aria-hidden />
                    <span>
                      {wishHits.length === 1 ? (
                        <>
                          <strong>{wishHits[0].title}</strong> {t('est dans ta liste de souhaits.')}
                          {(() => {
                            const solo = bestWishlistStorePrice(wishHits[0]);
                            return solo && !solo.price.estimated
                              ? ` ${t('Seul, il coûte {price} au mieux.', { price: formatStoreCents(solo.price.final, solo.price.currency, solo.price.estimated) })}`
                              : '';
                          })()}
                        </>
                      ) : (
                        t('{n} jeux de ta liste de souhaits sont dans ce bundle : {titles}.', {
                          n: wishHits.length,
                          titles: wishHits.map((w) => w.title).join(', '),
                        })
                      )}
                    </span>
                  </div>
                )}

                <ul className="m-0 grid list-none grid-cols-2 gap-2 p-0 sm:grid-cols-3">
                  {games.slice(0, 9).map((g) => {
                    const norm = normalizeStoreTitle(g.title);
                    const owned = ownedTitles.has(norm);
                    const wished = wishNorms.has(norm);
                    return (
                      <li
                        key={g.id}
                        className={`flex items-center justify-between gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold ${
                          wished
                            ? 'border-accent/45 bg-accent/10 text-text'
                            : owned
                              ? 'border-fg/[.06] bg-surface-2/60 text-subtle'
                              : 'border-fg/[.07] bg-surface-2 text-text'
                        }`}
                      >
                        <span className="truncate" title={g.title}>
                          {g.title}
                        </span>
                        {owned && (
                          <span className="shrink-0 rounded-full bg-recent/15 px-1.5 py-0.5 text-[10px] font-bold text-recent">
                            {t('À toi')}
                          </span>
                        )}
                        {!owned && wished && (
                          <Heart size={12} className="shrink-0 text-accent-ink" aria-label={t('Dans ta liste de souhaits')} />
                        )}
                      </li>
                    );
                  })}
                </ul>
                {games.length > 9 && (
                  <span className="text-xs text-subtle">
                    {t('+{n} autres jeux dans ce bundle', { n: games.length - 9 })}
                  </span>
                )}

                <div className="mt-auto flex flex-wrap items-center justify-between gap-3 pt-1">
                  <span className="text-xs text-subtle">
                    {plural(b.gameCount, '{n} jeu', '{n} jeux')}
                    {ownedCount > 0 ? ` · ${t('tu en as déjà {n}', { n: ownedCount })}` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => openShopLink(b.url)}
                    className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-full bg-accent px-4 text-xs font-bold text-on-accent"
                  >
                    <span>{t('Voir sur {shop}', { shop: b.shop })}</span>
                    <ExternalLink size={12} aria-hidden />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Une carte d'une rangée du haut (solde de la boutique ou jeu de ta liste de souhaits). */
type RowGame = Pick<StoreGameSummary, 'id' | 'title' | 'image' | 'best'> & { to: string | null };

/** Jeu de ta liste de souhaits en rabais, pour la rangée du haut (null s'il n'est pas en solde). */
function wishlistToDeal(item: WishlistItem): RowGame | null {
  const best = bestWishlistStorePrice(item);
  if (!best || best.price.discount <= 0 || best.price.final <= 0) return null;
  const to = item.itadId
    ? storeGamePath(item.itadId)
    : item.platform === 'steam' && /^\d+$/.test(item.platformId)
      ? storeGamePath(`steam:${item.platformId}`)
      : null;
  return {
    id: `wish:${item.id}`,
    title: item.title,
    image: item.image ?? (item.platform === 'steam' && /^\d+$/.test(item.platformId) ? `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${item.platformId}/header.jpg` : undefined),
    to,
    best: {
      shopId: 0,
      shop: best.shop,
      price: best.price.final,
      regular: best.price.initial,
      cut: best.price.discount,
      currency: best.price.currency,
      url: best.url ?? '',
      ...(best.price.estimated ? { estimated: true } : {}),
    },
  };
}

/** Bouton « Ne plus me montrer » d'une carte (hors du lien, pour rester un vrai bouton). */
function HideButton({ title, onHide }: { title: string; onHide: () => void }) {
  return (
    <button
      type="button"
      onClick={onHide}
      title={t('Ne plus me montrer')}
      aria-label={t('Ne plus me montrer {title}', { title })}
      className="absolute right-2 top-2 inline-flex size-8 cursor-pointer items-center justify-center rounded-full border border-fg/15 bg-surface/85 text-text opacity-0 shadow backdrop-blur transition-opacity focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
    >
      <EyeOff size={15} aria-hidden />
    </button>
  );
}

/** Rangée défilante du haut des Soldes. */
function DealRow({
  icon: Icon,
  title,
  subtitle,
  games,
  onHide,
}: {
  icon: typeof Tag;
  title: string;
  subtitle: string;
  games: readonly (RowGame | StoreGameSummary)[];
  onHide?: (g: { title: string }) => void;
}) {
  const prefetchGame = usePrefetchStoreGame();
  return (
    <section aria-label={title} className="flex flex-col gap-3.5">
      <div className="flex flex-col gap-0.5">
        <h2 className="m-0 inline-flex items-center gap-2 font-display text-xl font-extrabold text-text">
          <Icon size={20} className="text-accent-ink" aria-hidden />
          {title}
        </h2>
        <p className="m-0 text-xs text-subtle">{subtitle}</p>
      </div>
      <ul className="m-0 grid list-none auto-cols-[minmax(220px,260px)] grid-flow-col gap-4 overflow-x-auto p-0 pb-1.5 [scroll-snap-type:x_mandatory]">
        {games.map((g) => {
          const to = 'to' in g ? g.to : storeGamePath(g.id);
          const body = (
            <>
              <StoreArt src={g.image} title={g.title} className="aspect-[460/215] w-full" />
              <div className="flex flex-1 flex-col gap-2 p-3.5">
                <span className="truncate text-sm font-bold text-text group-hover:underline">{g.title}</span>
                {g.best && (
                  <div className="flex flex-wrap items-center gap-2 tabular-nums">
                    {g.best.cut > 0 && (
                      <span className="rounded-md bg-accent px-1.5 py-0.5 text-xs font-extrabold text-on-accent">−{g.best.cut} %</span>
                    )}
                    <span className="text-base font-extrabold text-text">{formatStoreCents(g.best.price, g.best.currency, g.best.estimated)}</span>
                    {g.best.cut > 0 && <span className="text-xs text-muted line-through">{formatStoreRegular(g.best)}</span>}
                  </div>
                )}
                {g.best && (
                  <div className="mt-auto pt-1">
                    <ShopBadge shop={g.best.shop} />
                  </div>
                )}
              </div>
            </>
          );
          const cardClass =
            'flex h-full w-full flex-col overflow-hidden rounded-[20px] border border-fg/[.07] bg-surface transition-transform duration-150 hover:-translate-y-0.5 hover:border-fg/20';
          return (
            <li key={g.id} className="group relative flex snap-start">
              {to ? (
                <Link
                  to={to}
                  className={cardClass}
                  onMouseEnter={'to' in g ? undefined : () => prefetchGame(g.id)}
                  onFocus={'to' in g ? undefined : () => prefetchGame(g.id)}
                >
                  {body}
                </Link>
              ) : (
                <div className={cardClass}>{body}</div>
              )}
              {onHide && <HideButton title={g.title} onHide={() => onHide(g)} />}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

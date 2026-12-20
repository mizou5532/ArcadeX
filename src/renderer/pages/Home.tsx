import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { motion } from 'framer-motion';
import { Calendar, ChevronLeft, ChevronRight, Dices, ExternalLink, Flame, Gift, History, Sparkles, Tag, TrendingDown } from 'lucide-react';
import { formatPlaytime, formatUpcomingFreeDate, isRecentlyPlayed } from '@shared/format';
import { groupDuplicateGames } from '@shared/game-groups';
import { almostFinished, bestUnplayed, hasUpdate, longTimeNoPlay, sortGames } from '@shared/library';
import { buildMemories } from '@shared/memories';
import { formatPrice } from '@shared/money';
import { buildRecommendations } from '@shared/recommendations';
import { formatSteamSaleHeadline, formatSteamSaleRange, getSteamSaleStatus } from '@shared/steam-sales';
import { bestWishlistOffer, discountedWishlistItems, maxWishlistDiscount } from '@shared/wishlist';
import type { Game } from '@shared/types';
import { api } from '../bridge';
import { gamePath, useAction, useFriendsOverview, useHistoricalLows, useLibrary, useSettings, useStoreNavOn, useWishlist } from '../hooks';
import { FriendActivityList } from '../components/FriendActivity';
import { actionErrorMessage, emitToast } from '../toast';
import { ArtImage, CoverArt, titleGradient } from '../components/ArtImage';
import { formatCoverMeta, primaryGameAction, type GameAction } from '../components/GameCover';
import { GameMenu } from '../components/GameMenu';
import { PLATFORM_NAME, PlatformIcon } from '../components/PlatformBadge';
import { platformColor as colorOf } from '@shared/platforms';
import { Hero } from '../components/Hero';
import { RandomGameModal } from '../components/RandomGameModal';
import { rarityOf, useAppearance, useReducedMotionPref } from '../appearance';
import { useGameGrouping } from '../game-grouping';
import { dateFormat, getLanguage, plural, t } from '@shared/i18n';

/** Au-delà, « Tout voir » ouvre la bibliothèque triée par note (n° 6). */
const TOP_UNPLAYED_LIMIT = 15;

const UPDATE_LABEL: Record<string, string> = {
  get available() { return t('Mise à jour'); },
  get queued() { return t('En file'); },
  get downloading() { return t('Téléchargement'); },
  get paused() { return t('En pause'); },
};

function LandscapeCard({
  game,
  index,
  reduced,
  onOpen,
}: {
  game: Game;
  index: number;
  reduced: boolean | null;
  onOpen: (g: Game) => void;
}) {
  const recent = isRecentlyPlayed(game.lastPlayed);
  const meta = formatCoverMeta(game);
  const updateStatus = hasUpdate(game) ? UPDATE_LABEL[game.update!.status] : null;
  const platformColor = colorOf(game.platform);

  return (
    <motion.div
      initial={reduced ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduced ? 0 : 0.22, delay: reduced ? 0 : Math.min(index, 10) * 0.04 }}
      className="w-[300px] shrink-0"
    >
      <Link
        to={gamePath(game.id)}
        data-nav-default
        data-focus-card
        onClick={(e) => {
          e.preventDefault();
          onOpen(game);
        }}
        className="group flex flex-col gap-3 rounded-[18px] outline-none transition-transform duration-200 hover:-translate-y-1"
      >
        <div data-rarity={rarityOf(game.playtimeMinutes)} className="cover-frame relative aspect-[460/215] overflow-hidden rounded-[18px] bg-surface transition-[box-shadow,transform] duration-200 group-hover:shadow-[0_18px_40px_rgba(0,0,0,.55)]">
          <ArtImage
            srcs={[game.art.header, game.art.hero, game.art.cover]}
            alt={game.title}
            fallback={
              <div
                style={{ background: titleGradient(game.title) }}
                className="flex h-full w-full items-end p-4"
              >
                <span className="truncate font-display text-base font-extrabold text-on-art">{game.title}</span>
              </div>
            }
            className="block h-full w-full object-cover"
          />
          <span
            title={PLATFORM_NAME[game.platform]}
            className="absolute left-2.5 top-2.5 flex h-6 w-6 items-center justify-center rounded-full bg-bg/75 backdrop-blur-sm"
            style={{ color: platformColor }}
          >
            <PlatformIcon platform={game.platform} size={13} />
            <span className="sr-only">{PLATFORM_NAME[game.platform]}</span>
          </span>
          {updateStatus && (
            <span className="absolute right-2.5 top-2.5 rounded-full bg-accent px-2.5 py-[3px] text-[11px] font-bold text-on-accent">
              {updateStatus}
            </span>
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-1 px-1">
          <span className="truncate text-[15px] font-semibold text-text">{game.title}</span>
          <span className="flex items-center gap-1.5 truncate text-[13px] text-subtle">
            {recent && <span className="h-[7px] w-[7px] shrink-0 rounded-full bg-recent" aria-hidden />}
            <span className="truncate">{meta}</span>
          </span>
        </div>
      </Link>
    </motion.div>
  );
}

/**
 * Thème Terminal rétro : une rangée devient un tableau en texte (titre, temps, plateforme, état),
 * comme la maquette docs/design/themes/Terminal.dc.html. Entrée sur une ligne ouvre la fiche.
 */
function TerminalSection({
  title,
  right,
  games,
  onOpen,
  onAction,
}: {
  title: string;
  right?: ReactNode;
  games: Game[];
  onOpen: (g: Game) => void;
  onAction: (action: GameAction, g: Game) => void;
}) {
  return (
    <section aria-label={title} className="flex flex-col gap-4 px-14 pt-10">
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="row-title m-0 font-display text-[28px] text-text">{title}</h2>
        {right}
      </div>
      <table className="w-full border-collapse text-[15px]">
        <thead>
          <tr className="border-b border-dashed border-fg/50 text-left text-subtle">
            <th scope="col" className="px-3 py-2 font-normal">{t('TITRE')}</th>
            <th scope="col" className="w-[140px] px-3 py-2 font-normal">{t('TEMPS')}</th>
            <th scope="col" className="w-[120px] px-3 py-2 font-normal">{t('PLATEF.')}</th>
            <th scope="col" className="w-[150px] px-3 py-2 font-normal">{t('ÉTAT')}</th>
            <th scope="col" className="w-[150px] px-3 py-2 font-normal"><span className="sr-only">{t('Action')}</span></th>
          </tr>
        </thead>
        <tbody>
          {games.map((g) => {
            const { action, label } = primaryGameAction(g);
            const state = hasUpdate(g) ? UPDATE_LABEL[g.update!.status].toLowerCase() : g.installed ? t('installé') : '—';
            return (
              <tr key={g.id} className="group cursor-pointer hover:bg-fg hover:text-on-accent" onClick={() => onOpen(g)}>
                <td className="px-3 py-1.5">
                  <Link
                    to={gamePath(g.id)}
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      onOpen(g);
                    }}
                    className="flex items-center gap-3"
                  >
                    <span className="cover-frame relative h-[26px] w-[18px] shrink-0 overflow-hidden">
                      <CoverArt game={g} compact />
                    </span>
                    <span className="truncate">{g.title}</span>
                  </Link>
                </td>
                <td className="px-3 py-1.5 tabular-nums">{formatPlaytime(g.playtimeMinutes)}</td>
                <td className="px-3 py-1.5 lowercase">{PLATFORM_NAME[g.platform]}</td>
                <td className="px-3 py-1.5">{state}</td>
                <td className="px-3 py-1.5 text-right">
                  <button
                    type="button"
                    aria-label={`${label} ${g.title}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onAction(action, g);
                    }}
                    className="cursor-pointer border border-current bg-transparent px-2.5 py-0.5 text-[13px] text-inherit"
                  >
                    [{label.toLowerCase()}]
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

/** N° 16 : rangée horizontale avec flèches au survol, fondu aux bords et défilement à la molette. */
function RowSection({ title, right, children }: { title: string; right?: ReactNode; children: ReactNode }) {
  const reduced = useReducedMotionPref();
  const trackRef = useRef<HTMLDivElement>(null);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);

  const update = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    setCanLeft(el.scrollLeft > 4);
    setCanRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    update();
    el.addEventListener('scroll', update, { passive: true });

    // La molette verticale fait toujours défiler la page (haut/bas) ; seul Maj + molette décale la rangée.
    const onWheel = (e: WheelEvent) => {
      if (!e.shiftKey) return;
      const delta = e.deltaY !== 0 ? e.deltaY : e.deltaX;
      if (delta === 0) return;
      const max = el.scrollWidth - el.clientWidth;
      if (max <= 4) return;
      const goingRight = delta > 0 && el.scrollLeft < max - 1;
      const goingLeft = delta < 0 && el.scrollLeft > 1;
      if (!goingRight && !goingLeft) return;
      e.preventDefault();
      el.scrollLeft = Math.max(0, Math.min(max, el.scrollLeft + delta));
      update();
    };
    el.addEventListener('wheel', onWheel, { passive: false });

    let ro: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(update);
      ro.observe(el);
    }
    return () => {
      el.removeEventListener('scroll', update);
      el.removeEventListener('wheel', onWheel);
      ro?.disconnect();
    };
  }, [update, children]);

  const scrollBy = (dir: -1 | 1) => {
    const el = trackRef.current;
    if (!el) return;
    el.scrollBy({
      left: dir * Math.max(320, Math.round(el.clientWidth * 0.75)),
      behavior: reduced ? 'auto' : 'smooth',
    });
  };

  const arrowCls =
    'glass ghost absolute top-[40%] z-10 flex h-11 w-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-fg/15 bg-popover/90 text-text opacity-0 shadow-[0_10px_28px_rgba(0,0,0,.5)] transition-opacity duration-200 group-hover/row:opacity-100 focus-visible:opacity-100';

  return (
    <section aria-label={title} className="flex flex-col gap-[18px] px-14 pt-10">
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="row-title m-0 font-display text-[28px] font-extrabold tracking-[-0.01em] text-text">{title}</h2>
        {right}
      </div>
      <div className="group/row relative">
        <div
          ref={trackRef}
          data-testid="row-track"
          className="-mx-4 flex gap-5 overflow-x-auto px-4 pt-3 pb-5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {children}
        </div>
        {canLeft && (
          <div
            data-testid="row-fade-left"
            aria-hidden
            className="pointer-events-none absolute inset-y-0 -left-4 w-16"
            style={{ background: 'linear-gradient(90deg, var(--page-bg) 0%, transparent 100%)' }}
          />
        )}
        {canRight && (
          <div
            data-testid="row-fade-right"
            aria-hidden
            className="pointer-events-none absolute inset-y-0 -right-4 w-20"
            style={{ background: 'linear-gradient(270deg, var(--page-bg) 0%, transparent 100%)' }}
          />
        )}
        {canLeft && (
          <button
            type="button"
            aria-label={t('Faire défiler « {title} » vers la gauche', { title })}
            onClick={() => scrollBy(-1)}
            className={`${arrowCls} left-2`}
          >
            <ChevronLeft size={20} aria-hidden />
          </button>
        )}
        {canRight && (
          <button
            type="button"
            aria-label={t('Faire défiler « {title} » vers la droite', { title })}
            onClick={() => scrollBy(1)}
            className={`${arrowCls} right-2`}
          >
            <ChevronRight size={20} aria-hidden />
          </button>
        )}
      </div>
    </section>
  );
}

export default function Home() {
  const navigate = useNavigate();
  const reduced = useReducedMotionPref();
  const terminal = useAppearance().theme === 'terminal';
  const { data: library, isLoading } = useLibrary();
  const { data: settings } = useSettings();
  const { data: friendsOverview } = useFriendsOverview();
  const { data: wishlistSnap } = useWishlist();
  const wishlistDeals = useMemo(() => discountedWishlistItems(wishlistSnap?.items ?? []), [wishlistSnap?.items]);
  const actions = useAction();
  const [menu, setMenu] = useState<{ game: Game; position: { x: number; y: number } } | null>(null);
  const [randomOpen, setRandomOpen] = useState(false);
  const { data: freeEpicGames = [] } = useQuery({
    queryKey: ['epic-free-games'],
    queryFn: () => api.getEpicFreeGames(),
    staleTime: 60 * 60_000,
    retry: false,
  });
  const { data: discountedDlcs = [] } = useQuery({
    queryKey: ['discounted-dlcs'],
    queryFn: () => api.getDiscountedDlcs(),
    staleTime: 60 * 60_000,
    retry: false,
  });
  const { data: steamSpecials = [] } = useQuery({
    queryKey: ['steam-specials'],
    queryFn: () => api.getSteamSpecials(),
    staleTime: 60 * 60_000,
    retry: false,
  });
  const [specialsMinDiscount, setSpecialsMinDiscount] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('steammm.specials.minDiscount'));
      return [50, 75, 80].includes(saved) ? saved : 50;
    } catch {
      return 50;
    }
  });
  const filteredSpecials = useMemo(
    () => steamSpecials.filter((d) => d.price.discount >= specialsMinDiscount),
    [steamSpecials, specialsMinDiscount],
  );
  const storeOn = useStoreNavOn();
  const homeDealAppIds = useMemo(() => {
    if (!storeOn) return [];
    const ids: string[] = [];
    for (const item of wishlistDeals) if (item.platform === 'steam' && item.platformId) ids.push(item.platformId);
    for (const deal of filteredSpecials.slice(0, 12)) if (deal.id) ids.push(deal.id);
    return ids;
  }, [storeOn, wishlistDeals, filteredSpecials]);
  const { data: historicalLows = {} } = useHistoricalLows(homeDealAppIds);
  const chooseSpecialsMin = (pct: number) => {
    setSpecialsMinDiscount(pct);
    try {
      localStorage.setItem('steammm.specials.minDiscount', String(pct));
    } catch {
      // ignoré
    }
  };

  const grouping = useGameGrouping();
  const rawGames = useMemo(() => (library?.games ?? []).filter((g) => !g.hidden), [library?.games]);
  const games = useMemo(() => groupDuplicateGames(rawGames, grouping).games, [rawGames, grouping]);
  const memories = useMemo(
    () => buildMemories(games, library?.activity ?? [], library?.sessions ?? []),
    [games, library?.activity, library?.sessions],
  );
  const recommendations = useMemo(
    () => buildRecommendations(games, friendsOverview),
    [games, friendsOverview],
  );
  const userCollections = useMemo(() => {
    const set = new Set<string>();
    for (const g of games) for (const c of g.collections) set.add(c);
    return [...set].sort((a, b) => a.localeCompare(b, 'fr'));
  }, [games]);

  const [heroIndex, setHeroIndex] = useState(0);
  const [heroPaused, setHeroPaused] = useState(false);

  const { heroPool, resume, playing, updates, almostDone, dusty, favorites, favoritesTotal, topUnplayed, topUnplayedTotal, installed } = useMemo(() => {
    const byRecent = sortGames(games, 'recent');
    const pool = byRecent.slice(0, 4);
    const primaryHero = pool[0] ?? null;
    const resumeList = byRecent
      .filter((g) => g.id !== primaryHero?.id && g.lastPlayed !== null)
      .slice(0, 8);
    const playingList = byRecent.filter((g) => g.status === 'playing');
    const updatesList = games.filter(hasUpdate);
    const almostList = almostFinished(games, 10);
    const dustyList = longTimeNoPlay(games, new Date(), 60, 10);
    const favAll = byRecent.filter((g) => g.favorite);
    const favList = favAll.slice(0, 12);
    const unplayed = bestUnplayed(games, TOP_UNPLAYED_LIMIT);
    const installedList = byRecent.filter((g) => g.installed).slice(0, 12);
    return {
      heroPool: pool,
      resume: resumeList,
      playing: playingList,
      updates: updatesList,
      almostDone: almostList,
      dusty: dustyList,
      favorites: favList,
      favoritesTotal: favAll.length,
      topUnplayed: unplayed.list,
      topUnplayedTotal: unplayed.total,
      installed: installedList,
    };
  }, [games]);

  const hero = heroPool.length > 0 ? heroPool[heroIndex % heroPool.length] : null;

  useEffect(() => {
    if (reduced || heroPaused || heroPool.length <= 1) return;
    const id = window.setInterval(() => setHeroIndex((i) => (i + 1) % heroPool.length), 12_000);
    return () => window.clearInterval(id);
  }, [reduced, heroPaused, heroPool.length]);

  const handleAction = (action: GameAction, game: Game) => {
    void actions[action](game.id);
  };

  const openGame = (game: Game) => navigate(gamePath(game.id));
  const openMenu = (e: MouseEvent, game: Game) => setMenu({ game, position: { x: e.clientX, y: e.clientY } });
  const activeMenuGame = menu ? games.find((g) => g.id === menu.game.id) ?? menu.game : null;

  if (isLoading && !library) {
    return <div className="h-[660px] animate-pulse bg-surface/40" />;
  }

  const unconfigured =
    games.length === 0 && !settings?.demo && !settings?.steam.configured && !settings?.epic.loggedIn;

  if (!hero) {
    return (
      <div className="flex min-h-[70vh] items-center justify-center px-6 pt-28">
        <div className="flex max-w-lg flex-col items-center gap-5 rounded-[22px] border border-border bg-surface p-10 text-center">
          <h1 className="m-0 font-display text-3xl font-extrabold">
            {unconfigured ? t('Connecte Steam ou essaie le mode démo') : t('Ta bibliothèque est vide')}
          </h1>
          <p className="m-0 text-sm leading-relaxed text-subtle">
            {t('Configure ton compte Steam ou Epic dans les réglages, ou active le mode démo pour explorer ArcadeX immédiatement.')}
          </p>
          <Link
            to="/settings"
            className="inline-flex h-12 items-center rounded-full bg-accent px-6 text-sm font-bold text-on-accent transition-transform hover:scale-[1.03]"
          >
            {t('Ouvrir les réglages')}
          </Link>
        </div>
      </div>
    );
  }

  const heroSwitcher =
    heroPool.length > 1 ? (
      <div className="flex justify-end px-8">
        <div className="inline-flex items-center gap-1 rounded-full border border-fg/12 bg-surface/65 p-1 text-xs font-semibold text-text backdrop-blur-md">
          <button
            type="button"
            aria-label={t('Jeu précédent à la une')}
            onClick={() => setHeroIndex((i) => (i - 1 + heroPool.length) % heroPool.length)}
            className="ghost flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-text"
          >
            <ChevronLeft size={14} aria-hidden />
          </button>
          <span className="px-1.5 tabular-nums text-subtle">
            {(heroIndex % heroPool.length) + 1} / {heroPool.length}
          </span>
          <button
            type="button"
            aria-label={t('Jeu suivant à la une')}
            onClick={() => setHeroIndex((i) => (i + 1) % heroPool.length)}
            className="ghost flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-text"
          >
            <ChevronRight size={14} aria-hidden />
          </button>
        </div>
      </div>
    ) : undefined;

  const resumeRight = (
    <div className="flex items-center gap-4">
      <button
        type="button"
        onClick={() => setRandomOpen(true)}
        className="ghost inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-fg/10 bg-surface px-3.5 py-1.5 text-xs font-semibold text-text transition-colors hover:border-accent/50"
      >
        <Dices size={14} aria-hidden />
        {t('Au hasard')}
      </button>
      <Link to="/library" className="text-[15px] font-semibold text-soft hover:text-fg">
        {t('Tous les {length} jeux →', { length: games.length })}
      </Link>
    </div>
  );
  const playingRight = <span className="text-sm text-subtle">{plural(playing.length, '{n} jeu', '{n} jeux')}</span>;

  return (
    <div className="pb-16">
      <div onMouseEnter={() => setHeroPaused(true)} onMouseLeave={() => setHeroPaused(false)}>
        <Hero
          game={hero}
          variant="home"
          onAction={handleAction}
          onOpenDetail={openGame}
          onOpenMenu={openMenu}
          topBanner={heroSwitcher}
        />
      </div>

      {resume.length > 0 && (terminal ? (
        <TerminalSection title={t('Reprendre')} right={resumeRight} games={resume} onOpen={openGame} onAction={handleAction} />
      ) : (
        <RowSection title={t('Reprendre')} right={resumeRight}>
          {resume.map((g, i) => (
            <LandscapeCard key={g.id} game={g} index={i} reduced={reduced} onOpen={openGame} />
          ))}
        </RowSection>
      ))}

      {friendsOverview?.status === 'ok' && friendsOverview.events.length > 0 && (
        <section aria-label={t('Activité de tes amis')} className="flex flex-col gap-4 px-14 pt-10">
          <div className="flex items-end justify-between gap-4">
            <h2 className="m-0 font-display text-[26px] font-extrabold">{t('Activité de tes amis')}</h2>
            <Link to="/friends" className="text-sm font-semibold text-subtle hover:text-text">
              {t('Tout voir →')}
            </Link>
          </div>
          <FriendActivityList overview={friendsOverview} games={library?.games ?? []} limit={6} compact />
        </section>
      )}

      {playing.length > 0 && (terminal ? (
        <TerminalSection title={t('En cours')} right={playingRight} games={playing} onOpen={openGame} onAction={handleAction} />
      ) : (
        <RowSection title={t('En cours')} right={playingRight}>
          {playing.map((g, i) => (
            <LandscapeCard key={g.id} game={g} index={i} reduced={reduced} onOpen={openGame} />
          ))}
        </RowSection>
      ))}

      {updates.length > 0 && (
        <RowSection
          title={t('Mises à jour disponibles')}
          right={<span className="text-sm text-subtle">{t('{length} en attente', { length: updates.length })}</span>}
        >
          {updates.map((g, i) => (
            <LandscapeCard key={g.id} game={g} index={i} reduced={reduced} onOpen={openGame} />
          ))}
        </RowSection>
      )}

      {topUnplayed.length > 0 && (
        <RowSection
          title={t('Mieux notés, jamais lancés')}
          right={
            topUnplayedTotal > topUnplayed.length ? (
              <Link
                to="/library"
                state={{ sort: 'critic' }}
                className="text-[15px] font-semibold text-soft hover:text-fg"
              >
                {t('Tout voir ({topUnplayedTotal}) →', { topUnplayedTotal })}
              </Link>
            ) : (
              <span className="text-sm text-subtle">{t('Note de la critique ≥ 80')}</span>
            )
          }
        >
          {topUnplayed.map((g, i) => (
            <motion.div
              key={g.id}
              initial={reduced ? false : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: reduced ? 0 : 0.22, delay: reduced ? 0 : Math.min(i, 10) * 0.04 }}
              className="w-[196px] shrink-0"
            >
              <Link
                to={gamePath(g.id)}
                data-focus-card
                className="group flex flex-col gap-2.5 rounded-[16px] outline-none transition-transform duration-200 hover:-translate-y-1"
              >
                <div data-rarity={rarityOf(g.playtimeMinutes)} className="cover-frame relative aspect-[2/3] overflow-hidden rounded-[16px] bg-surface transition-[box-shadow,transform] duration-200 group-hover:shadow-[0_18px_40px_rgba(0,0,0,.55)]">
                  <CoverArt game={g} className="saturate-75" />
                  {g.meta?.criticScore != null && (
                    <span className="absolute right-2.5 top-2.5 flex h-[34px] min-w-[34px] items-center justify-center rounded-[10px] bg-accent px-1.5 font-display text-[15px] font-extrabold text-on-accent">
                      {g.meta.criticScore}
                    </span>
                  )}
                </div>
                <span className="truncate px-0.5 text-sm font-semibold text-text">{g.title}</span>
              </Link>
            </motion.div>
          ))}
        </RowSection>
      )}

      {recommendations.items.length > 0 && (
        <RowSection
          title={recommendations.headline}
          right={
            <span className="inline-flex items-center gap-1.5 text-sm text-subtle">
              <Sparkles size={14} aria-hidden />
              {t('Suggestions personnalisées')}
            </span>
          }
        >
          {recommendations.items.map((rec) => {
            const srcs = rec.game ? [rec.game.art.header, rec.game.art.hero, rec.game.art.cover] : [rec.image];
            const cardBody = (
              <>
                <div className="cover-frame relative aspect-[460/215] w-full overflow-hidden rounded-[18px] bg-surface transition-[box-shadow,transform] duration-200 group-hover:shadow-[0_18px_40px_rgba(0,0,0,.55)]">
                  <ArtImage
                    srcs={srcs}
                    alt={rec.title}
                    fallback={
                      <div
                        style={{ background: titleGradient(rec.title) }}
                        className="flex h-full w-full items-end p-4"
                      >
                        <span className="truncate font-display text-base font-extrabold text-on-art">
                          {rec.title}
                        </span>
                      </div>
                    }
                    className="block h-full w-full object-cover"
                  />
                  <span className="absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-full bg-bg/80 px-2.5 py-[3px] text-[11px] font-semibold text-text backdrop-blur-sm">
                    {rec.kind === 'library' ? t('Dans ta bibliothèque') : t('Boutique Steam')}
                  </span>
                </div>
                <div className="flex min-w-0 flex-col gap-1 px-1">
                  <span className="truncate text-[15px] font-semibold text-text">{rec.title}</span>
                  <span className="truncate text-[13px] text-subtle">{rec.reason}</span>
                </div>
              </>
            );
            if (rec.game) {
              const targetGame = rec.game;
              return (
                <Link
                  key={rec.id}
                  to={gamePath(targetGame.id)}
                  data-nav-default
                  data-focus-card
                  onClick={(e) => {
                    e.preventDefault();
                    openGame(targetGame);
                  }}
                  className="group flex w-[300px] shrink-0 flex-col gap-3 rounded-[18px] text-left outline-none transition-transform duration-200 hover:-translate-y-1"
                >
                  {cardBody}
                </Link>
              );
            }
            return (
              <button
                key={rec.id}
                type="button"
                data-nav-default
                data-focus-card
                onClick={() => {
                  if (rec.url) void api.openExternalUrl(rec.url).catch((e) => emitToast(actionErrorMessage(e)));
                }}
                className="group flex w-[300px] shrink-0 cursor-pointer flex-col gap-3 rounded-[18px] text-left outline-none transition-transform duration-200 hover:-translate-y-1"
              >
                {cardBody}
              </button>
            );
          })}
        </RowSection>
      )}

      {memories.length > 0 && (
        <RowSection
          title={t('Souvenirs')}
          right={
            <Link to="/stats" className="text-sm font-semibold text-soft hover:text-fg">
              {t('Voir les stats →')}
            </Link>
          }
        >
          {memories.map((m) => {
            const target = m.game ? gamePath(m.game.id) : '/stats';
            return (
              <Link
                key={m.id}
                to={target}
                data-nav-default
                className="group relative flex w-[320px] shrink-0 flex-col justify-between gap-3 overflow-hidden rounded-[18px] border border-fg/10 bg-surface p-5 text-left transition-[transform,border-color] duration-200 hover:-translate-y-1 hover:border-accent/40"
              >
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.06em] text-accent-ink">
                  <History size={14} aria-hidden />
                  <span>{m.eyebrow}</span>
                </div>
                <div className="flex flex-col gap-1">
                  <span className="line-clamp-2 font-display text-[17px] font-extrabold leading-snug text-text">
                    {m.title}
                  </span>
                  <span className="truncate text-[13px] text-subtle">{m.detail}</span>
                </div>
              </Link>
            );
          })}
        </RowSection>
      )}

      {almostDone.length > 0 && (
        <RowSection
          title={t('Presque terminés')}
          right={<span className="text-sm text-subtle">{t('70 à 99 % des succès')}</span>}
        >
          {almostDone.map((g, i) => (
            <LandscapeCard key={g.id} game={g} index={i} reduced={reduced} onOpen={openGame} />
          ))}
        </RowSection>
      )}

      {dusty.length > 0 && (
        <RowSection
          title={t('Pas lancé depuis longtemps')}
          right={<span className="text-sm text-subtle">{t('Plus de 2 mois')}</span>}
        >
          {dusty.map((g, i) => (
            <LandscapeCard key={g.id} game={g} index={i} reduced={reduced} onOpen={openGame} />
          ))}
        </RowSection>
      )}

      {favorites.length > 0 && (
        <RowSection
          title={t('Favoris')}
          right={
            favoritesTotal > favorites.length ? (
              <Link
                to="/library"
                state={{ favorites: true }}
                className="text-[15px] font-semibold text-soft hover:text-fg"
              >
                {t('Tout voir ({favoritesTotal}) →', { favoritesTotal })}
              </Link>
            ) : (
              <span className="text-sm text-subtle">{plural(favoritesTotal, '{n} jeu', '{n} jeux')}</span>
            )
          }
        >
          {favorites.map((g, i) => (
            <LandscapeCard key={g.id} game={g} index={i} reduced={reduced} onOpen={openGame} />
          ))}
        </RowSection>
      )}

      {installed.length > 0 && (
        <RowSection
          title={t('Installés')}
          right={
            <Link to="/library" className="text-sm font-semibold text-soft hover:text-fg">
              {t('Voir dans la bibliothèque →')}
            </Link>
          }
        >
          {installed.map((g, i) => (
            <LandscapeCard key={g.id} game={g} index={i} reduced={reduced} onOpen={openGame} />
          ))}
        </RowSection>
      )}

      {(() => {
        const steamSale = getSteamSaleStatus();
        const isActive = steamSale.state === 'active';
        return (
          <section aria-label={t('Calendrier des soldes Steam')} className="px-14 pt-10">
            <button
              type="button"
              onClick={() =>
                void api
                  .openExternalUrl('https://store.steampowered.com/specials')
                  .catch((e) => emitToast(actionErrorMessage(e)))
              }
              className="group flex w-full cursor-pointer flex-wrap items-center justify-between gap-4 rounded-[18px] border border-fg/10 bg-surface px-5 py-4 text-left transition-colors hover:border-accent/40"
            >
              <div className="flex min-w-0 items-center gap-3.5">
                <span
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                    isActive ? 'bg-accent text-on-accent' : 'bg-fg/8 text-accent-ink'
                  }`}
                >
                  {isActive ? <Flame size={19} aria-hidden /> : <Calendar size={19} aria-hidden />}
                </span>
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="truncate text-[15px] font-bold text-text">
                    {formatSteamSaleHeadline(steamSale)}
                  </span>
                  <span className="truncate text-xs text-subtle">
                    {formatSteamSaleRange(steamSale.sale)}
                    {!isActive && steamSale.soon ? t(' · Pense à attendre avant d’acheter plein tarif') : ''}
                  </span>
                </div>
              </div>
              <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-semibold text-soft group-hover:text-fg">
                {t('Boutique Steam')}
                <ExternalLink size={13} aria-hidden />
              </span>
            </button>
          </section>
        );
      })()}

      {wishlistDeals.length > 0 && (
        <RowSection
          title={t('Ta wishlist en promo')}
          right={
            <Link to="/wishlist" className="text-sm font-semibold text-soft hover:text-fg">
              {t('Voir toute la wishlist →')}
            </Link>
          }
        >
          {wishlistDeals.map((item) => {
            const best = bestWishlistOffer(item);
            const discount = maxWishlistDiscount(item);
            const url = (best?.platform === 'epic' ? item.epicUrl : item.steamUrl) ?? item.steamUrl ?? item.epicUrl;
            const isLow = item.platform === 'steam' && item.platformId ? historicalLows[item.platformId]?.isCurrentLow : false;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (url) void api.openExternalUrl(url).catch((e) => emitToast(actionErrorMessage(e)));
                  else navigate('/wishlist');
                }}
                data-focus-card
                className="group flex w-[300px] shrink-0 cursor-pointer flex-col gap-3 rounded-[18px] text-left outline-none transition-transform duration-200 hover:-translate-y-1"
              >
                <div className="cover-frame relative aspect-[460/215] w-full overflow-hidden rounded-[18px] bg-surface transition-[box-shadow,transform] duration-200 group-hover:shadow-[0_18px_40px_rgba(0,0,0,.55)]">
                  <ArtImage
                    srcs={[item.image]}
                    alt={item.title}
                    fallback={
                      <div
                        style={{ background: titleGradient(item.title) }}
                        className="flex h-full w-full items-end p-4"
                      >
                        <span className="truncate font-display text-base font-extrabold text-on-art">
                          {item.title}
                        </span>
                      </div>
                    }
                    className="block h-full w-full object-cover"
                  />
                  <span className="absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-full bg-accent px-2.5 py-[3px] text-[11px] font-bold text-on-accent tabular-nums">
                    <Tag size={12} aria-hidden />
                    −{discount} %
                  </span>
                  {isLow && (
                    <span className="absolute right-2.5 top-2.5 inline-flex items-center gap-1 rounded-full border border-recent/40 bg-bg/85 px-2.5 py-[3px] text-[11px] font-bold text-recent backdrop-blur-sm">
                      <TrendingDown size={12} aria-hidden />
                      {t('Plus bas historique')}
                    </span>
                  )}
                </div>
                <div className="flex min-w-0 flex-col gap-1 px-1">
                  <span className="truncate text-[15px] font-semibold text-text">{item.title}</span>
                  {best && (
                    <span className="flex items-center justify-between gap-2 text-[13px] text-subtle">
                      <span>{best.platform === 'steam' ? 'Steam' : 'Epic Games'}</span>
                      <span className="flex shrink-0 items-baseline gap-1.5 tabular-nums">
                        <span className="text-xs text-muted line-through">
                          {formatPrice({ ...best.price, final: best.price.initial })}
                        </span>
                        <span className="font-semibold text-text">{formatPrice(best.price)}</span>
                      </span>
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </RowSection>
      )}

      {freeEpicGames.length > 0 && (
        <RowSection
          title={t('Gratuit sur Epic cette semaine')}
          right={
            <button
              type="button"
              onClick={() =>
                void api
                  .openExternalUrl(`https://store.epicgames.com/${getLanguage() === 'en' ? 'en-US' : 'fr'}/free-games`)
                  .catch((e) => emitToast(actionErrorMessage(e)))
              }
              className="inline-flex cursor-pointer items-center gap-1.5 text-sm font-semibold text-soft hover:text-fg"
            >
              {t("Ouvrir l'Epic Store")}
              <ExternalLink size={14} aria-hidden />
            </button>
          }
        >
          {freeEpicGames.map((item) => {
            const subLabel = item.upcoming
              ? formatUpcomingFreeDate(item.startsAt)
              : item.endsAt
                ? t('Jusqu’au {date}', { date: dateFormat({ day: 'numeric', month: 'long' }).format(new Date(item.endsAt)) })
                : t('Offre limitée');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => void api.openExternalUrl(item.url).catch((e) => emitToast(actionErrorMessage(e)))}
                data-focus-card
                className="group flex w-[300px] shrink-0 cursor-pointer flex-col gap-3 rounded-[18px] text-left outline-none transition-transform duration-200 hover:-translate-y-1"
              >
                <div className="cover-frame relative aspect-[460/215] w-full overflow-hidden rounded-[18px] bg-surface transition-[box-shadow,transform] duration-200 group-hover:shadow-[0_18px_40px_rgba(0,0,0,.55)]">
                  <ArtImage
                    srcs={[item.image]}
                    alt={item.title}
                    fallback={
                      <div
                        style={{ background: titleGradient(item.title) }}
                        className="flex h-full w-full items-end p-4"
                      >
                        <span className="truncate font-display text-base font-extrabold text-on-art">
                          {item.title}
                        </span>
                      </div>
                    }
                    className={`block h-full w-full object-cover${item.upcoming ? ' opacity-85' : ''}`}
                  />
                  {item.upcoming ? (
                    <span className="absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-full border border-fg/20 bg-bg/80 px-2.5 py-[3px] text-[11px] font-bold text-text backdrop-blur-sm">
                      <Calendar size={12} aria-hidden />
                      {t('À venir')}
                    </span>
                  ) : (
                    <span className="absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-full bg-accent px-2.5 py-[3px] text-[11px] font-bold text-on-accent">
                      <Gift size={12} aria-hidden />
                      {t('Gratuit')}
                    </span>
                  )}
                </div>
                <div className="flex min-w-0 flex-col gap-1 px-1">
                  <span className="truncate text-[15px] font-semibold text-text">{item.title}</span>
                  <span className="truncate text-[13px] text-subtle">{subLabel}</span>
                </div>
              </button>
            );
          })}
        </RowSection>
      )}

      {discountedDlcs.length > 0 && (
        <RowSection
          title={t('DLC de tes jeux en promo')}
          right={
            <span className="text-sm text-subtle">
              {plural(discountedDlcs.length, '{n} offre', '{n} offres')}
            </span>
          }
        >
          {discountedDlcs.map((dlc) => (
            <button
              key={dlc.id}
              type="button"
              onClick={() => void api.openExternalUrl(dlc.url).catch((e) => emitToast(actionErrorMessage(e)))}
              data-focus-card
                className="group flex w-[300px] shrink-0 cursor-pointer flex-col gap-3 rounded-[18px] text-left outline-none transition-transform duration-200 hover:-translate-y-1"
            >
              <div className="cover-frame relative aspect-[460/215] w-full overflow-hidden rounded-[18px] bg-surface transition-[box-shadow,transform] duration-200 group-hover:shadow-[0_18px_40px_rgba(0,0,0,.55)]">
                <ArtImage
                  srcs={[dlc.image]}
                  alt={dlc.name}
                  fallback={
                    <div
                      style={{ background: titleGradient(dlc.name) }}
                      className="flex h-full w-full items-end p-4"
                    >
                      <span className="truncate font-display text-base font-extrabold text-on-art">
                        {dlc.name}
                      </span>
                    </div>
                  }
                  className="block h-full w-full object-cover"
                />
                <span className="absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-full bg-accent px-2.5 py-[3px] text-[11px] font-bold text-on-accent tabular-nums">
                  <Tag size={12} aria-hidden />
                  −{dlc.price.discount} %
                </span>
              </div>
                <div className="flex min-w-0 flex-col gap-1 px-1">
                  <span className="truncate text-[15px] font-semibold text-text">{dlc.name}</span>
                  <span className="flex items-center justify-between gap-2 text-[13px] text-subtle">
                    <span className="truncate">{dlc.gameTitle}</span>
                    <span className="flex shrink-0 items-baseline gap-1.5 tabular-nums">
                      <span className="text-xs text-muted line-through">
                        {formatPrice({ ...dlc.price, final: dlc.price.initial })}
                      </span>
                      <span className="font-semibold text-text">{formatPrice(dlc.price)}</span>
                    </span>
                  </span>
                </div>
              </button>
            ))}
          </RowSection>
        )}

        {steamSpecials.length > 0 && (
          <RowSection
            title={t('Meilleures offres du moment')}
            right={
              <div className="flex items-center gap-1.5">
                {([50, 75, 80] as const).map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    aria-pressed={specialsMinDiscount === pct}
                    onClick={() => chooseSpecialsMin(pct)}
                    className={`cursor-pointer rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors ${
                      specialsMinDiscount === pct
                        ? 'border-accent bg-accent text-on-accent'
                        : 'border-border bg-surface text-subtle hover:text-text'
                    }`}
                  >
                    −{pct} %+
                  </button>
                ))}
              </div>
            }
          >
            {filteredSpecials.length > 0 ? (
              filteredSpecials.map((deal) => {
                const isLow = historicalLows[deal.id]?.isCurrentLow;
                return (
                <button
                  key={deal.id}
                  type="button"
                  onClick={() => void api.openExternalUrl(deal.url).catch((e) => emitToast(actionErrorMessage(e)))}
                  data-focus-card
                className="group flex w-[300px] shrink-0 cursor-pointer flex-col gap-3 rounded-[18px] text-left outline-none transition-transform duration-200 hover:-translate-y-1"
                >
                  <div className="cover-frame relative aspect-[460/215] w-full overflow-hidden rounded-[18px] bg-surface transition-[box-shadow,transform] duration-200 group-hover:shadow-[0_18px_40px_rgba(0,0,0,.55)]">
                    <ArtImage
                      srcs={[deal.image]}
                      alt={deal.title}
                      fallback={
                        <div
                          style={{ background: titleGradient(deal.title) }}
                          className="flex h-full w-full items-end p-4"
                        >
                          <span className="truncate font-display text-base font-extrabold text-on-art">
                            {deal.title}
                          </span>
                        </div>
                      }
                      className="block h-full w-full object-cover"
                    />
                    <span className="absolute left-2.5 top-2.5 inline-flex items-center gap-1 rounded-full bg-accent px-2.5 py-[3px] text-[11px] font-bold text-on-accent tabular-nums">
                      <Tag size={12} aria-hidden />
                      −{deal.price.discount} %
                    </span>
                    {isLow && (
                      <span className="absolute right-2.5 top-2.5 inline-flex items-center gap-1 rounded-full border border-recent/40 bg-bg/85 px-2.5 py-[3px] text-[11px] font-bold text-recent backdrop-blur-sm">
                        <TrendingDown size={12} aria-hidden />
                        {t('Plus bas historique')}
                      </span>
                    )}
                  </div>
                  <div className="flex min-w-0 flex-col gap-1 px-1">
                    <span className="truncate text-[15px] font-semibold text-text">{deal.title}</span>
                    <span className="flex items-baseline gap-1.5 text-[13px] tabular-nums">
                      <span className="font-semibold text-text">{formatPrice(deal.price)}</span>
                      <span className="text-xs text-muted line-through">
                        {formatPrice({ ...deal.price, final: deal.price.initial })}
                      </span>
                    </span>
                  </div>
                </button>
                );
              })
            ) : (
              <p className="m-0 py-4 text-sm text-subtle">
                {t('Aucune offre Steam en ce moment à −{specialsMinDiscount} % et plus.', { specialsMinDiscount })}
              </p>
            )}
          </RowSection>
        )}
      {randomOpen && <RandomGameModal games={games} onClose={() => setRandomOpen(false)} />}
      {activeMenuGame && menu && (
        <GameMenu
          game={activeMenuGame}
          allCollections={userCollections}
          position={menu.position}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
}

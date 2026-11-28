import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { isRecentlyPlayed } from '@shared/format';
import { bestUnplayed, hasUpdate, sortGames } from '@shared/library';
import type { Game } from '@shared/types';
import { gamePath, useAction, useLibrary, useSettings } from '../hooks';
import { ArtImage, CoverArt, titleGradient } from '../components/ArtImage';
import { formatCoverMeta, type GameAction } from '../components/GameCover';
import { GameMenu } from '../components/GameMenu';
import { Hero } from '../components/Hero';
import { useReducedMotionPref } from '../appearance';

/** Au-delà, « Tout voir » ouvre la bibliothèque triée par note (n° 6). */
const TOP_UNPLAYED_LIMIT = 15;

const UPDATE_LABEL: Record<string, string> = {
  available: 'Mise à jour',
  queued: 'En file',
  downloading: 'Téléchargement',
  paused: 'En pause',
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
  const platformColor = game.platform === 'steam' ? 'var(--steam)' : 'var(--epic)';

  return (
    <motion.div
      initial={reduced ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduced ? 0 : 0.22, delay: reduced ? 0 : Math.min(index, 10) * 0.04 }}
      className="w-[300px] shrink-0"
    >
      <Link
        to={gamePath(game.id)}
        onClick={(e) => {
          e.preventDefault();
          onOpen(game);
        }}
        className="group flex flex-col gap-3 rounded-[18px] transition-transform duration-200 hover:-translate-y-1"
      >
        <div className="relative aspect-[460/215] overflow-hidden rounded-[18px] bg-surface transition-shadow duration-200 group-hover:shadow-[0_18px_40px_rgba(0,0,0,.55)]">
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
            className="absolute left-2.5 top-2.5 rounded-full bg-bg/75 px-2.5 py-[3px] text-[11px] font-semibold backdrop-blur-sm"
            style={{ color: platformColor }}
          >
            {game.platform === 'steam' ? 'Steam' : 'Epic'}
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

    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || e.deltaY === 0) return;
      const max = el.scrollWidth - el.clientWidth;
      if (max <= 4) return;
      const goingRight = e.deltaY > 0 && el.scrollLeft < max - 1;
      const goingLeft = e.deltaY < 0 && el.scrollLeft > 1;
      if (!goingRight && !goingLeft) return;
      e.preventDefault();
      el.scrollLeft = Math.max(0, Math.min(max, el.scrollLeft + e.deltaY));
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
        <h2 className="m-0 font-display text-[28px] font-extrabold tracking-[-0.01em] text-text">{title}</h2>
        {right}
      </div>
      <div className="group/row relative">
        <div ref={trackRef} data-testid="row-track" className="flex gap-5 overflow-x-auto pb-2">
          {children}
        </div>
        {canLeft && (
          <div
            data-testid="row-fade-left"
            aria-hidden
            className="pointer-events-none absolute inset-y-0 left-0 w-12"
            style={{ background: 'linear-gradient(90deg, var(--page-bg) 0%, transparent 100%)' }}
          />
        )}
        {canRight && (
          <div
            data-testid="row-fade-right"
            aria-hidden
            className="pointer-events-none absolute inset-y-0 right-0 w-16"
            style={{ background: 'linear-gradient(270deg, var(--page-bg) 0%, transparent 100%)' }}
          />
        )}
        {canLeft && (
          <button
            type="button"
            aria-label={`Faire défiler « ${title} » vers la gauche`}
            onClick={() => scrollBy(-1)}
            className={`${arrowCls} left-2`}
          >
            <ChevronLeft size={20} aria-hidden />
          </button>
        )}
        {canRight && (
          <button
            type="button"
            aria-label={`Faire défiler « ${title} » vers la droite`}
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
  const { data: library, isLoading } = useLibrary();
  const { data: settings } = useSettings();
  const actions = useAction();
  const [menu, setMenu] = useState<{ game: Game; position: { x: number; y: number } } | null>(null);

  const games = useMemo(() => (library?.games ?? []).filter((g) => !g.hidden), [library?.games]);
  const userCollections = useMemo(() => {
    const set = new Set<string>();
    for (const g of games) for (const c of g.collections) set.add(c);
    return [...set].sort((a, b) => a.localeCompare(b, 'fr'));
  }, [games]);

  const { hero, resume, playing, updates, topUnplayed, topUnplayedTotal, installed } = useMemo(() => {
    const byRecent = sortGames(games, 'recent');
    const heroGame = byRecent[0] ?? null;
    const resumeList = byRecent
      .filter((g) => g.id !== heroGame?.id && g.lastPlayed !== null)
      .slice(0, 8);
    const playingList = byRecent.filter((g) => g.status === 'playing');
    const updatesList = games.filter(hasUpdate);
    const unplayed = bestUnplayed(games, TOP_UNPLAYED_LIMIT);
    const installedList = byRecent.filter((g) => g.installed).slice(0, 12);
    return {
      hero: heroGame,
      resume: resumeList,
      playing: playingList,
      updates: updatesList,
      topUnplayed: unplayed.list,
      topUnplayedTotal: unplayed.total,
      installed: installedList,
    };
  }, [games]);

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
            {unconfigured ? 'Connecte Steam ou essaie le mode démo' : 'Ta bibliothèque est vide'}
          </h1>
          <p className="m-0 text-sm leading-relaxed text-subtle">
            Configure ton compte Steam ou Epic dans les réglages, ou active le mode démo pour explorer Steammm immédiatement.
          </p>
          <Link
            to="/settings"
            className="inline-flex h-12 items-center rounded-full bg-accent px-6 text-sm font-bold text-on-accent transition-transform hover:scale-[1.03]"
          >
            Ouvrir les réglages
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="pb-16">
      <Hero
        game={hero}
        variant="home"
        onAction={handleAction}
        onOpenDetail={openGame}
        onOpenMenu={openMenu}
      />

      {resume.length > 0 && (
        <RowSection
          title="Reprendre"
          right={
            <Link to="/library" className="text-[15px] font-semibold text-soft hover:text-fg">
              Tous les {games.length} jeux →
            </Link>
          }
        >
          {resume.map((g, i) => (
            <LandscapeCard key={g.id} game={g} index={i} reduced={reduced} onOpen={openGame} />
          ))}
        </RowSection>
      )}

      {playing.length > 0 && (
        <RowSection
          title="En cours"
          right={<span className="text-sm text-subtle">{playing.length} jeu{playing.length > 1 ? 'x' : ''}</span>}
        >
          {playing.map((g, i) => (
            <LandscapeCard key={g.id} game={g} index={i} reduced={reduced} onOpen={openGame} />
          ))}
        </RowSection>
      )}

      {updates.length > 0 && (
        <RowSection
          title="Mises à jour disponibles"
          right={<span className="text-sm text-subtle">{updates.length} en attente</span>}
        >
          {updates.map((g, i) => (
            <LandscapeCard key={g.id} game={g} index={i} reduced={reduced} onOpen={openGame} />
          ))}
        </RowSection>
      )}

      {topUnplayed.length > 0 && (
        <RowSection
          title="Mieux notés, jamais lancés"
          right={
            topUnplayedTotal > topUnplayed.length ? (
              <Link
                to="/library"
                state={{ sort: 'critic' }}
                className="text-[15px] font-semibold text-soft hover:text-fg"
              >
                Tout voir ({topUnplayedTotal}) →
              </Link>
            ) : (
              <span className="text-sm text-subtle">Note de la critique ≥ 80</span>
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
                className="group flex flex-col gap-2.5 rounded-[16px] transition-transform duration-200 hover:-translate-y-1"
              >
                <div className="relative aspect-[2/3] overflow-hidden rounded-[16px] bg-surface transition-shadow duration-200 group-hover:shadow-[0_18px_40px_rgba(0,0,0,.55)]">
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

      {installed.length > 0 && (
        <RowSection
          title="Installés"
          right={
            <Link to="/library" className="text-sm font-semibold text-soft hover:text-fg">
              Voir dans la bibliothèque →
            </Link>
          }
        >
          {installed.map((g, i) => (
            <LandscapeCard key={g.id} game={g} index={i} reduced={reduced} onOpen={openGame} />
          ))}
        </RowSection>
      )}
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

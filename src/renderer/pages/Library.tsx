import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useVirtualizer } from '@tanstack/react-virtual';
import { motion } from 'framer-motion';
import { Check, ChevronDown } from 'lucide-react';
import { autoCategories, filterGames, hasUpdate, sortGames, type Filter, type SortKey } from '@shared/library';
import type { Game } from '@shared/types';
import { Chip } from '../components/Chip';
import { GameCover, type GameAction } from '../components/GameCover';
import { GameMenu } from '../components/GameMenu';
import { AmbientBackdrop } from '../components/AmbientBackdrop';
import { gamePath, useAction, useLibrary } from '../hooks';
import { gridColumns, useAppearance, useReducedMotionPref } from '../appearance';

const SORT_LABELS: Record<SortKey, string> = {
  recent: 'Récemment joué',
  playtime: 'Temps de jeu',
  name: 'Nom',
  critic: 'Note de la critique',
  release: 'Année de sortie',
  achievements: 'Progression des succès',
};

const SORT_KEYS: SortKey[] = ['recent', 'playtime', 'name', 'critic', 'release', 'achievements'];

const FILTER_STORAGE_KEY = 'steammm.library.filter';
const SORT_STORAGE_KEY = 'steammm.library.sort';

const numberFmt = new Intl.NumberFormat('fr-FR');
const collator = new Intl.Collator('fr', { sensitivity: 'base' });

function loadFilter(): Filter {
  try {
    const raw = localStorage.getItem(FILTER_STORAGE_KEY);
    if (!raw) return { kind: 'all' };
    const parsed = JSON.parse(raw) as Filter;
    if (parsed && typeof parsed.kind === 'string') return parsed;
  } catch {
    // ignore storage errors
  }
  return { kind: 'all' };
}

function loadSort(): SortKey {
  try {
    const raw = localStorage.getItem(SORT_STORAGE_KEY) as SortKey | null;
    if (raw && raw in SORT_LABELS) return raw;
  } catch {
    // ignore storage errors
  }
  return 'recent';
}

function sameFilter(a: Filter, b: Filter): boolean {
  if (a.kind !== b.kind) return false;
  if ('value' in a && 'value' in b) return a.value === b.value;
  return true;
}

const GAP_X = 22;
const GAP_Y = 28;
const DEFAULT_WIDTH = 1200;

export default function Library() {
  const navigate = useNavigate();
  const reduced = useReducedMotionPref();
  const { data: library } = useLibrary();
  const actions = useAction();

  const location = useLocation();
  // « Tout voir » de l'accueil ouvre la bibliothèque sur un tri donné (n° 6).
  const requestedSort = (location.state as { sort?: SortKey } | null)?.sort;
  const sortRequested = !!requestedSort && requestedSort in SORT_LABELS;
  const [sort, setSort] = useState<SortKey>(() => (sortRequested ? requestedSort! : loadSort()));
  const [filter, setFilter] = useState<Filter>(() => (sortRequested ? { kind: 'all' } : loadFilter()));
  const [sortOpen, setSortOpen] = useState(false);
  // Densité choisie dans Réglages → Apparence (n° 34).
  const { density } = useAppearance();
  const [menu, setMenu] = useState<{ game: Game; position: { x: number; y: number } } | null>(null);

  const sortMenuRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const [gridWidth, setGridWidth] = useState(DEFAULT_WIDTH);
  const [scrollEl, setScrollEl] = useState<HTMLElement | null>(null);
  const [scrollMargin, setScrollMargin] = useState(0);

  useEffect(() => {
    try {
      localStorage.setItem(FILTER_STORAGE_KEY, JSON.stringify(filter));
    } catch {
      // ignore storage errors
    }
  }, [filter]);

  useEffect(() => {
    try {
      localStorage.setItem(SORT_STORAGE_KEY, sort);
    } catch {
      // ignore storage errors
    }
  }, [sort]);

  useEffect(() => {
    if (!sortOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSortOpen(false);
    };
    const onDown = (e: globalThis.MouseEvent) => {
      if (sortMenuRef.current && !sortMenuRef.current.contains(e.target as Node)) setSortOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [sortOpen]);

  useEffect(() => {
    const el = gridRef.current;
    if (!el) return;
    const main = el.closest('main');
    setScrollEl(main);

    const updateMetrics = () => {
      const w = el.clientWidth;
      if (w > 0) setGridWidth(w);
      if (main) {
        const margin = Math.max(0, el.getBoundingClientRect().top - main.getBoundingClientRect().top + main.scrollTop);
        setScrollMargin(margin);
      } else {
        setScrollMargin(el.offsetTop);
      }
    };
    updateMetrics();

    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(updateMetrics);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const games = library?.games ?? [];
  const updatesCount = useMemo(() => games.filter(hasUpdate).length, [games]);
  const categories = useMemo(() => autoCategories(games), [games]);
  const userCollections = useMemo(() => {
    const set = new Set<string>();
    for (const g of games) for (const c of g.collections) set.add(c);
    return [...set].sort((a, b) => collator.compare(a, b));
  }, [games]);

  const visible = useMemo(() => sortGames(filterGames(games, filter), sort), [games, filter, sort]);

  const columns = gridColumns(gridWidth, density);
  const cardWidth = (gridWidth - (columns - 1) * GAP_X) / columns;
  const rowHeight = Math.max(220, Math.round(cardWidth * 1.5 + 56 + GAP_Y));
  const rowCount = Math.ceil(visible.length / columns);

  const virtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement: () => scrollEl,
    estimateSize: () => rowHeight,
    overscan: 2,
    scrollMargin,
    initialRect: { width: DEFAULT_WIDTH, height: 900 },
  });

  useEffect(() => {
    virtualizer.measure();
  }, [virtualizer, rowHeight, columns]);

  // Keep menu game object fresh after favorite/collection edits
  const activeMenuGame = menu ? games.find((g) => g.id === menu.game.id) ?? menu.game : null;

  const handleOpen = (game: Game) => navigate(gamePath(game.id));
  const handleAction = (action: GameAction, game: Game) => {
    void actions[action](game.id);
  };
  const handleMenu = (e: MouseEvent, game: Game) => {
    setMenu({ game, position: { x: e.clientX, y: e.clientY } });
  };

  // N° 11 : flèches entre les jaquettes (la ligne visée est d'abord amenée à l'écran si besoin).
  const onGridKeyDown = (e: React.KeyboardEvent) => {
    const from = Number((e.target as HTMLElement).getAttribute?.('data-index'));
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns }[e.key];
    if (!step || Number.isNaN(from) || e.altKey || e.ctrlKey) return;
    const to = from + step;
    if (to < 0 || to >= visible.length) return;
    e.preventDefault();
    const focus = () => {
      const el = gridRef.current?.querySelector<HTMLElement>(`[data-index="${to}"]`);
      el?.focus({ preventScroll: false });
      return !!el;
    };
    if (!focus()) {
      virtualizer.scrollToIndex(Math.floor(to / columns), { align: 'auto' });
      requestAnimationFrame(() => requestAnimationFrame(focus));
    }
  };

  const countText = `${numberFmt.format(visible.length)} ${visible.length <= 1 ? 'jeu' : 'jeux'}`;

  return (
    <div className="relative isolate flex flex-col gap-[26px] px-14 pb-16 pt-9">
      <AmbientBackdrop games={games} />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <h1 className="m-0 font-display text-[40px] font-extrabold leading-none tracking-[-0.02em]">
            Ta bibliothèque
          </h1>
          <span className="text-[15px] text-subtle">
            {countText} · triés par {SORT_LABELS[sort].toLowerCase()}
          </span>
        </div>

        <div ref={sortMenuRef} className="relative">
          <button
            type="button"
            aria-label={`Trier par : ${SORT_LABELS[sort]}`}
            aria-haspopup="menu"
            aria-expanded={sortOpen}
            onClick={() => setSortOpen((o) => !o)}
            className="ghost no-drag inline-flex h-11 cursor-pointer items-center gap-2.5 rounded-full border border-fg/10 bg-surface px-[18px] text-sm font-semibold text-text"
          >
            {SORT_LABELS[sort]}
            <ChevronDown size={15} className={`transition-transform ${sortOpen ? 'rotate-180' : ''}`} aria-hidden />
          </button>
          {sortOpen && (
            <div
              role="menu"
              aria-label="Tri"
              className="absolute right-0 top-[calc(100%+8px)] z-40 w-[230px] rounded-[16px] border border-fg/10 bg-popover/97 p-1.5 shadow-[0_20px_60px_rgba(0,0,0,.6)] backdrop-blur-xl"
            >
              {SORT_KEYS.map((key) => {
                const selected = key === sort;
                return (
                  <button
                    key={key}
                    type="button"
                    role="menuitemradio"
                    aria-checked={selected}
                    onClick={() => {
                      setSort(key);
                      setSortOpen(false);
                    }}
                    className="flex w-full cursor-pointer items-center justify-between rounded-[10px] px-3 py-2 text-left text-sm text-text transition-colors hover:bg-fg/[.08]"
                  >
                    <span>{SORT_LABELS[key]}</span>
                    {selected && <Check size={15} className="text-accent" aria-hidden />}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2.5" role="toolbar" aria-label="Filtres">
        <Chip active={sameFilter(filter, { kind: 'all' })} onClick={() => setFilter({ kind: 'all' })}>
          Tous
        </Chip>
        <Chip active={sameFilter(filter, { kind: 'installed' })} onClick={() => setFilter({ kind: 'installed' })}>
          Installés
        </Chip>
        <Chip active={sameFilter(filter, { kind: 'steam' })} onClick={() => setFilter({ kind: 'steam' })}>
          Steam
        </Chip>
        <Chip active={sameFilter(filter, { kind: 'epic' })} onClick={() => setFilter({ kind: 'epic' })}>
          Epic
        </Chip>
        <Chip active={sameFilter(filter, { kind: 'favorites' })} onClick={() => setFilter({ kind: 'favorites' })}>
          Favoris
        </Chip>
        {updatesCount > 0 && (
          <Chip active={sameFilter(filter, { kind: 'updates' })} onClick={() => setFilter({ kind: 'updates' })}>
            Mises à jour ({updatesCount})
          </Chip>
        )}

        {categories.length > 0 && (
          <>
            <span aria-hidden className="mx-1 h-6 w-px bg-fg/12" />
            {categories.map((cat) => (
              <Chip
                key={`cat:${cat}`}
                active={sameFilter(filter, { kind: 'category', value: cat })}
                onClick={() => setFilter({ kind: 'category', value: cat })}
              >
                {cat}
              </Chip>
            ))}
          </>
        )}

        {userCollections.length > 0 && (
          <>
            <span aria-hidden className="mx-1 h-6 w-px bg-fg/12" />
            {userCollections.map((col) => (
              <Chip
                key={`col:${col}`}
                active={sameFilter(filter, { kind: 'collection', value: col })}
                onClick={() => setFilter({ kind: 'collection', value: col })}
              >
                {col}
              </Chip>
            ))}
          </>
        )}
      </div>

      <div ref={gridRef} className="relative w-full" onKeyDown={onGridKeyDown}>
        {visible.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-[22px] border border-border bg-surface/60 px-6 py-16 text-center">
            <p className="m-0 text-base font-semibold text-text">Aucun jeu dans ce filtre</p>
            <button
              type="button"
              onClick={() => setFilter({ kind: 'all' })}
              className="ghost cursor-pointer rounded-full border border-fg/15 px-4 py-2 text-sm font-medium text-text"
            >
              Afficher tous les jeux
            </button>
          </div>
        ) : (
          <div style={{ height: virtualizer.getTotalSize(), position: 'relative', width: '100%' }}>
            {virtualizer.getVirtualItems().map((vRow) => {
              const startIdx = vRow.index * columns;
              const rowGames = visible.slice(startIdx, startIdx + columns);
              return (
                <div
                  key={vRow.key}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    transform: `translateY(${vRow.start - virtualizer.options.scrollMargin}px)`,
                    display: 'grid',
                    gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
                    gap: `${GAP_X}px`,
                    paddingBottom: `${GAP_Y}px`,
                  }}
                >
                  {rowGames.map((game, colIdx) => {
                    const globalIndex = startIdx + colIdx;
                    const card = (
                      <GameCover
                        key={game.id}
                        game={game}
                        index={globalIndex}
                        onOpen={handleOpen}
                        onAction={handleAction}
                        onMenu={handleMenu}
                      />
                    );
                    if (globalIndex < 30 && !reduced) {
                      return (
                        <motion.div
                          key={game.id}
                          initial={{ opacity: 0, y: 10 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ duration: 0.2, delay: globalIndex * 0.015 }}
                        >
                          {card}
                        </motion.div>
                      );
                    }
                    return <div key={game.id}>{card}</div>;
                  })}
                </div>
              );
            })}
          </div>
        )}
      </div>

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

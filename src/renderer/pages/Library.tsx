import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useVirtualizer } from '@tanstack/react-virtual';
import { motion } from 'framer-motion';
import { Check, CheckSquare, ChevronDown, Dices, Layers, LayoutGrid, List } from 'lucide-react';
import {
  allCategories,
  collectionInfos,
  defaultSortDir,
  EMPTY_QUERY,
  groupGames,
  hasUpdate,
  queryGames,
  sortGames,
  type GroupBy,
  type LibraryQuery,
  type SortDir,
  type SortKey,
} from '@shared/library';
import { groupDuplicateGames } from '@shared/game-groups';
import type { Game, Platform } from '@shared/types';
import { LibraryFilters } from '../components/LibraryFilters';
import { CollectionsManager } from '../components/CollectionsManager';
import { RandomGameModal } from '../components/RandomGameModal';
import { SelectionBar } from '../components/SelectionBar';
import { LibraryListHeader, LibraryListRow } from '../components/LibraryList';
import { loadDisplay, loadQuery, loadSort, saveDisplay, saveQuery, saveSort, type LibraryDisplay } from '../library-query';
import { GameCover, type GameAction } from '../components/GameCover';
import { GameMenu } from '../components/GameMenu';
import { AmbientBackdrop } from '../components/AmbientBackdrop';
import { gamePath, useAction, useFriendsOverview, useLibrary } from '../hooks';
import { friendsByApp, friendsScore, type FriendOnGame } from '@shared/friends-hub';
import { gridColumns, useAppearance, useReducedMotionPref } from '../appearance';
import { setGameGrouping, useGameGrouping } from '../game-grouping';
import { numberFormat, plural, t } from '@shared/i18n';

const SORT_LABELS: Record<SortKey, string> = {
  get recent() { return t('Récemment joué'); },
  get playtime() { return t('Temps de jeu'); },
  get name() { return t('Nom'); },
  get critic() { return t('Note de la critique'); },
  get reviews() { return t('Avis Steam'); },
  get release() { return t('Année de sortie'); },
  get achievements() { return t('Progression des succès'); },
  get size() { return t('Taille sur le disque'); },
  get friends() { return t('Populaire chez tes amis'); },
};

const SORT_KEYS: SortKey[] = ['recent', 'playtime', 'name', 'critic', 'reviews', 'release', 'achievements', 'size', 'friends'];

const GROUP_LABELS: Record<GroupBy, string> = {
  get none() { return t('Aucun regroupement'); },
  get platform() { return t('Plateforme'); },
  get genre() { return t('Genre'); },
  get status() { return t('Statut'); },
  get year() { return t('Année'); },
  alpha: 'A–Z',
};

const GROUP_KEYS: GroupBy[] = ['none', 'platform', 'genre', 'status', 'year', 'alpha'];

const numberFmt = () => numberFormat();
const collator = new Intl.Collator('fr', { sensitivity: 'base' });

const GAP_X = 22;
const GAP_Y = 28;
const DEFAULT_WIDTH = 1200;
const HEADER_HEIGHT = 54;
const LIST_ROW_HEIGHT = 70;

type VirtualRow =
  | { kind: 'header'; key: string; label: string; count: number }
  | { kind: 'grid'; key: string; games: Game[]; startIndex: number }
  | { kind: 'list'; key: string; game: Game; index: number };

export default function Library() {
  const navigate = useNavigate();
  const reduced = useReducedMotionPref();
  const { data: library } = useLibrary();
  const actions = useAction();

  const location = useLocation();
  // « Tout voir » de l'accueil ouvre la bibliothèque sur un tri donné (n° 6) ; Ctrl+K peut ouvrir le tirage au sort (n° 43) ; la barre latérale Brume peut filtrer les favoris.
  const navState = location.state as { sort?: SortKey; random?: boolean; favorites?: boolean } | null;
  const requestedSort = navState?.sort;
  const sortRequested = !!requestedSort && requestedSort in SORT_LABELS;
  const [sort, setSort] = useState<SortKey>(() => (sortRequested ? requestedSort! : loadSort()));
  const [sortDir, setSortDir] = useState<SortDir>(() => defaultSortDir(sortRequested ? requestedSort! : loadSort()));
  const [query, setQuery] = useState<LibraryQuery>(() => {
    if (navState?.favorites === true) return { ...EMPTY_QUERY, states: ['favorites'] };
    if (navState?.favorites === false) {
      const saved = loadQuery();
      return { ...saved, states: saved.states.filter((s) => s !== 'favorites') };
    }
    return sortRequested ? { ...EMPTY_QUERY } : loadQuery();
  });

  const navFavorites = navState?.favorites;
  useEffect(() => {
    if (navFavorites === true) {
      setQuery({ ...EMPTY_QUERY, states: ['favorites'] });
    } else if (navFavorites === false) {
      setQuery((prev) =>
        prev.states.includes('favorites')
          ? { ...prev, states: prev.states.filter((s) => s !== 'favorites') }
          : prev,
      );
    }
  }, [location.key, navFavorites]);
  // N° 17 : mode d'affichage (grille réglable / liste / regroupements).
  const [display, setDisplay] = useState<LibraryDisplay>(() => loadDisplay());
  const [sortOpen, setSortOpen] = useState(false);
  const [groupOpen, setGroupOpen] = useState(false);
  // N° 14 : gestion des collections et sélection multiple.
  const [managerOpen, setManagerOpen] = useState(false);
  const [selected, setSelected] = useState<string[] | null>(null);
  // N° 43 : tirage au sort « Je ne sais pas à quoi jouer ».
  const [randomOpen, setRandomOpen] = useState(() => !!navState?.random);
  // N° 46 : afficher les jeux masqués à la demande.
  const [showHidden, setShowHidden] = useState(false);
  // Densité choisie dans Réglages → Apparence (n° 34).
  const { density } = useAppearance();
  const [menu, setMenu] = useState<{ game: Game; position: { x: number; y: number } } | null>(null);

  const sortMenuRef = useRef<HTMLDivElement>(null);
  const groupMenuRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const [gridWidth, setGridWidth] = useState(DEFAULT_WIDTH);
  const [scrollEl, setScrollEl] = useState<HTMLElement | null>(null);
  const [scrollMargin, setScrollMargin] = useState(0);

  useEffect(() => saveQuery(query), [query]);
  useEffect(() => saveSort(sort), [sort]);
  useEffect(() => saveDisplay(display), [display]);

  useEffect(() => {
    if (!sortOpen && !groupOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSortOpen(false);
        setGroupOpen(false);
      }
    };
    const onDown = (e: globalThis.MouseEvent) => {
      if (sortMenuRef.current && !sortMenuRef.current.contains(e.target as Node)) setSortOpen(false);
      if (groupMenuRef.current && !groupMenuRef.current.contains(e.target as Node)) setGroupOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [sortOpen, groupOpen]);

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
  }, [display.mode, display.groupBy]);

  const allGames = library?.games ?? [];
  const hiddenGames = useMemo(() => allGames.filter((g) => g.hidden), [allGames]);
  const unhiddenGames = useMemo(() => allGames.filter((g) => !g.hidden), [allGames]);
  useEffect(() => {
    if (showHidden && hiddenGames.length === 0) setShowHidden(false);
  }, [showHidden, hiddenGames.length]);

  const grouping = useGameGrouping();
  const games = showHidden ? hiddenGames : unhiddenGames;
  const updatesCount = useMemo(() => unhiddenGames.filter(hasUpdate).length, [unhiddenGames]);
  const categories = useMemo(() => allCategories(unhiddenGames), [unhiddenGames]);
  /** Connecteurs : une puce par plateforme ayant des jeux (Steam et Epic toujours proposés). */
  const platformsPresent = useMemo(() => [...new Set<Platform>(['steam', 'epic', ...allGames.map((g) => g.platform)])], [allGames]);
  const userCollections = useMemo(() => {
    const set = new Set<string>();
    for (const g of allGames) for (const c of g.collections) set.add(c);
    return [...set].sort((a, b) => collator.compare(a, b));
  }, [allGames]);

  const collectionList = useMemo(() => library?.collections ?? collectionInfos(allGames, [], {}), [library?.collections, allGames]);
  // Amis Steam : qui a joué à quel jeu (filtre, tri et mini-avatars des jaquettes).
  const { data: friendsOverview } = useFriendsOverview();
  const friendsOnGames = useMemo(() => {
    const byApp = friendsByApp(friendsOverview);
    const byGame = new Map<string, FriendOnGame[]>();
    for (const [appId, list] of byApp) byGame.set(`steam:${appId}`, list);
    return byGame;
  }, [friendsOverview]);
  // Contexte seulement quand les jeux des amis sont connus : sinon filtre et tri « amis » sans effet.
  const friendsKnown = friendsOverview?.status === 'ok' && friendsOverview.friends.some((f) => Array.isArray(f.games));
  const friendsCtx = useMemo(
    () => (friendsKnown ? { scores: new Map([...friendsOnGames].map(([id, list]) => [id, friendsScore(list)])) } : undefined),
    [friendsKnown, friendsOnGames],
  );
  const queried = useMemo(() => queryGames(games, query, friendsCtx), [games, query, friendsCtx]);
  const grouped = useMemo(
    () => groupDuplicateGames(queried, showHidden ? { ...grouping, enabled: false } : grouping),
    [queried, grouping, showHidden],
  );
  const sorted = useMemo(() => sortGames(grouped.games, sort, sortDir, friendsCtx), [grouped.games, sort, sortDir, friendsCtx]);
  const groups = useMemo(() => groupGames(sorted, display.groupBy), [sorted, display.groupBy]);
  // Ordre réellement affiché (suivi par la navigation fiche précédente / suivante, n° 15).
  const visible = useMemo(() => groups.flatMap((gr) => gr.games), [groups]);

  // En mode grille : curseur perso si réglé, sinon densité des Réglages (n° 34).
  const defaultCardSize = density === 'compact' ? 160 : density === 'large' ? 240 : 195;
  const effectiveCardSize = display.cardSize ?? defaultCardSize;
  const columns = display.cardSize
    ? Math.max(2, Math.floor((gridWidth + GAP_X) / (display.cardSize + GAP_X)))
    : gridColumns(gridWidth, density);
  const cardWidth = (gridWidth - (columns - 1) * GAP_X) / columns;
  const gridRowHeight = Math.max(220, Math.round(cardWidth * 1.5 + 56 + GAP_Y));

  const { rows, groupRowIndex } = useMemo(() => {
    const out: VirtualRow[] = [];
    const indexByGroup = new Map<string, number>();
    let globalIndex = 0;
    for (const gr of groups) {
      if (display.groupBy !== 'none') {
        indexByGroup.set(gr.key, out.length);
        out.push({ kind: 'header', key: `h:${gr.key}`, label: gr.label, count: gr.games.length });
      }
      if (display.mode === 'list') {
        for (const g of gr.games) {
          out.push({ kind: 'list', key: `l:${g.id}`, game: g, index: globalIndex++ });
        }
      } else {
        for (let i = 0; i < gr.games.length; i += columns) {
          out.push({
            kind: 'grid',
            key: `g:${gr.key}:${i}`,
            games: gr.games.slice(i, i + columns),
            startIndex: globalIndex,
          });
          globalIndex += Math.min(columns, gr.games.length - i);
        }
      }
    }
    return { rows: out, groupRowIndex: indexByGroup };
  }, [groups, display.groupBy, display.mode, columns]);

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollEl,
    estimateSize: (i) => {
      const r = rows[i];
      if (!r) return gridRowHeight;
      if (r.kind === 'header') return HEADER_HEIGHT;
      return r.kind === 'list' ? LIST_ROW_HEIGHT : gridRowHeight;
    },
    overscan: 2,
    scrollMargin,
    initialRect: { width: DEFAULT_WIDTH, height: 900 },
  });

  useEffect(() => {
    virtualizer.measure();
  }, [virtualizer, gridRowHeight, columns, display.mode, display.groupBy]);

  // Keep menu game object fresh after favorite/collection edits
  const activeMenuGame = menu ? games.find((g) => g.id === menu.game.id) ?? menu.game : null;

  const handleOpen = (game: Game) =>
    navigate(gamePath(game.id), { state: { list: visible.map((g) => g.id) } });
  const handleAction = (action: GameAction, game: Game) => {
    void actions[action](game.id);
  };
  const handleMenu = (e: MouseEvent, game: Game) => {
    setMenu({ game, position: { x: e.clientX, y: e.clientY } });
  };
  const toggleSelected = (game: Game) => {
    setSelected((s) => (s ? (s.includes(game.id) ? s.filter((x) => x !== game.id) : [...s, game.id]) : s));
  };

  const handleColumnSort = (key: SortKey) => {
    if (key === sort) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSort(key);
      setSortDir(defaultSortDir(key));
    }
  };

  // N° 11 : flèches entre les jaquettes (ou lignes en vue Liste).
  const onGridKeyDown = (e: React.KeyboardEvent) => {
    // Seulement depuis une jaquette (ou une ligne) elle-même, pas depuis un de ses boutons.
    const rawIndex = (e.target as HTMLElement).getAttribute?.('data-index');
    if (rawIndex === null || rawIndex === undefined) return;
    const from = Number(rawIndex);
    const stepMap =
      display.mode === 'list'
        ? { ArrowDown: 1, ArrowUp: -1 }
        : { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns };
    const step = (stepMap as Record<string, number | undefined>)[e.key];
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
      const targetRow = rows.findIndex((r) =>
        r.kind === 'list'
          ? r.index === to
          : r.kind === 'grid' && to >= r.startIndex && to < r.startIndex + r.games.length,
      );
      if (targetRow >= 0) virtualizer.scrollToIndex(targetRow, { align: 'auto' });
      requestAnimationFrame(() => requestAnimationFrame(focus));
    }
  };

  const countText = plural(visible.length, '{n} jeu', '{n} jeux');

  return (
    <div className="relative isolate flex flex-col gap-[26px] px-14 pb-16 pt-9">
      <AmbientBackdrop games={games} />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <h1 className="m-0 font-display text-[40px] font-extrabold leading-none tracking-[-0.02em]">
            {t('Ta bibliothèque')}
          </h1>
          <span className="text-[15px] text-subtle">
            {t('{countText} · triés par', { countText })}{' '} {SORT_LABELS[sort].toLowerCase()}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* N° 17 : bascule Grille / Liste + taille des jaquettes */}
          <div className="inline-flex h-11 items-center rounded-full border border-fg/10 bg-surface p-1">
            <button
              type="button"
              aria-label={t('Vue grille')}
              aria-pressed={display.mode === 'grid'}
              onClick={() => setDisplay((d) => ({ ...d, mode: 'grid' }))}
              className={`flex h-9 w-9 cursor-pointer items-center justify-center rounded-full transition-colors ${
                display.mode === 'grid' ? 'bg-text text-on-light' : 'text-subtle hover:text-text'
              }`}
            >
              <LayoutGrid size={16} aria-hidden />
            </button>
            <button
              type="button"
              aria-label={t('Vue liste')}
              aria-pressed={display.mode === 'list'}
              onClick={() => setDisplay((d) => ({ ...d, mode: 'list' }))}
              className={`flex h-9 w-9 cursor-pointer items-center justify-center rounded-full transition-colors ${
                display.mode === 'list' ? 'bg-text text-on-light' : 'text-subtle hover:text-text'
              }`}
            >
              <List size={16} aria-hidden />
            </button>
          </div>

          {display.mode === 'grid' && (
            <label className="inline-flex h-11 items-center gap-2 rounded-full border border-fg/10 bg-surface px-3.5 text-xs text-subtle">
              <span className="sr-only">{t('Taille des jaquettes')}</span>
              <span aria-hidden className="text-[11px] font-bold">
                −
              </span>
              <input
                type="range"
                min={130}
                max={260}
                step={10}
                aria-label={t('Taille des jaquettes')}
                value={effectiveCardSize}
                onChange={(e) => setDisplay((d) => ({ ...d, cardSize: Number(e.target.value) }))}
                className="w-20 cursor-pointer accent-accent"
              />
              <span aria-hidden className="text-[11px] font-bold">
                +
              </span>
            </label>
          )}

          <button
            type="button"
            onClick={() => setRandomOpen(true)}
            title={t('Je ne sais pas à quoi jouer')}
            className="ghost no-drag inline-flex h-11 cursor-pointer items-center gap-2 rounded-full border border-fg/10 bg-surface px-[18px] text-sm font-semibold text-text"
          >
            <Dices size={15} aria-hidden />
            {t('Au hasard')}
          </button>

          <button
            type="button"
            aria-pressed={selected !== null}
            onClick={() => setSelected((s) => (s ? null : []))}
            className={`ghost no-drag inline-flex h-11 cursor-pointer items-center gap-2 rounded-full border px-[18px] text-sm font-semibold ${
              selected ? 'border-accent bg-accent/10 text-text' : 'border-fg/10 bg-surface text-text'
            }`}
          >
            <CheckSquare size={15} aria-hidden />
            {selected ? t('Terminer') : t('Sélectionner')}
          </button>

          {/* N° 17 : Regroupement */}
          <div ref={groupMenuRef} className="relative">
            <button
              type="button"
              aria-label={t('Regrouper : {label}', { label: GROUP_LABELS[display.groupBy] })}
              aria-haspopup="menu"
              aria-expanded={groupOpen}
              onClick={() => {
                setGroupOpen((o) => !o);
                setSortOpen(false);
              }}
              className={`ghost no-drag inline-flex h-11 cursor-pointer items-center gap-2 rounded-full border px-[18px] text-sm font-semibold text-text ${
                display.groupBy !== 'none' ? 'border-accent bg-accent/10' : 'border-fg/10 bg-surface'
              }`}
            >
              <Layers size={15} aria-hidden />
              <span>{display.groupBy === 'none' ? t('Regrouper') : GROUP_LABELS[display.groupBy]}</span>
              <ChevronDown size={15} className={`transition-transform ${groupOpen ? 'rotate-180' : ''}`} aria-hidden />
            </button>
            {groupOpen && (
              <div
                role="menu"
                aria-label={t('Regrouper par')}
                className="absolute right-0 top-[calc(100%+8px)] z-40 w-[250px] rounded-[16px] border border-fg/10 bg-popover/97 p-1.5 shadow-[0_20px_60px_rgba(0,0,0,.6)] backdrop-blur-xl"
              >
                {GROUP_KEYS.map((key) => {
                  const active = key === display.groupBy;
                  return (
                    <button
                      key={key}
                      type="button"
                      role="menuitemradio"
                      aria-checked={active}
                      onClick={() => {
                        setDisplay((d) => ({ ...d, groupBy: key }));
                        setGroupOpen(false);
                      }}
                      className="flex w-full cursor-pointer items-center justify-between rounded-[10px] px-3 py-2 text-left text-sm text-text transition-colors hover:bg-fg/[.08]"
                    >
                      <span>{GROUP_LABELS[key]}</span>
                      {active && <Check size={15} className="text-accent-ink" aria-hidden />}
                    </button>
                  );
                })}
                <div className="my-1.5 h-px bg-fg/[.08]" />
                <button
                  type="button"
                  role="menuitemcheckbox"
                  aria-checked={grouping.enabled}
                  onClick={() => setGameGrouping({ ...grouping, enabled: !grouping.enabled })}
                  className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-[10px] px-3 py-2 text-left text-sm text-text transition-colors hover:bg-fg/[.08]"
                >
                  <span>{t('Regrouper les doublons et versions')}</span>
                  <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded border border-fg/20">
                    {grouping.enabled && <Check size={12} className="text-accent-ink" aria-hidden />}
                  </span>
                </button>
              </div>
            )}
          </div>

          <div ref={sortMenuRef} className="relative">
            <button
              type="button"
              aria-label={t('Trier par : {label}', { label: SORT_LABELS[sort] })}
              aria-haspopup="menu"
              aria-expanded={sortOpen}
              onClick={() => {
                setSortOpen((o) => !o);
                setGroupOpen(false);
              }}
              className="ghost no-drag inline-flex h-11 cursor-pointer items-center gap-2.5 rounded-full border border-fg/10 bg-surface px-[18px] text-sm font-semibold text-text"
            >
              {SORT_LABELS[sort]}
              <ChevronDown size={15} className={`transition-transform ${sortOpen ? 'rotate-180' : ''}`} aria-hidden />
            </button>
            {sortOpen && (
              <div
                role="menu"
                aria-label={t('Tri')}
                className="absolute right-0 top-[calc(100%+8px)] z-40 w-[230px] rounded-[16px] border border-fg/10 bg-popover/97 p-1.5 shadow-[0_20px_60px_rgba(0,0,0,.6)] backdrop-blur-xl"
              >
                {SORT_KEYS.map((key) => {
                  const isCurrent = key === sort;
                  return (
                    <button
                      key={key}
                      type="button"
                      role="menuitemradio"
                      aria-checked={isCurrent}
                      onClick={() => {
                        setSort(key);
                        setSortDir(defaultSortDir(key));
                        setSortOpen(false);
                      }}
                      className="flex w-full cursor-pointer items-center justify-between rounded-[10px] px-3 py-2 text-left text-sm text-text transition-colors hover:bg-fg/[.08]"
                    >
                      <span>{SORT_LABELS[key]}</span>
                      {isCurrent && <Check size={15} className="text-accent-ink" aria-hidden />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      <LibraryFilters
        query={query}
        onChange={setQuery}
        sort={sort}
        onApplyView={(v) => {
          setQuery(v.query);
          setSort(v.sort);
          setSortDir(defaultSortDir(v.sort));
        }}
        categories={categories}
        collections={collectionList}
        updatesCount={updatesCount}
        hiddenCount={hiddenGames.length}
        showHidden={showHidden}
        onToggleHidden={() => setShowHidden((h) => !h)}
        friendsAvailable={friendsOverview?.status === 'ok'}
        platforms={platformsPresent}
        onManageCollections={() => setManagerOpen(true)}
      />

      {display.groupBy === 'alpha' && groups.length > 0 && (
        <nav aria-label={t('Index alphabétique')} className="flex flex-wrap items-center gap-1">
          {groups.map((gr) => (
            <button
              key={gr.key}
              type="button"
              onClick={() => {
                const idx = groupRowIndex.get(gr.key);
                if (idx !== undefined) virtualizer.scrollToIndex(idx, { align: 'start' });
              }}
              className="ghost flex h-8 min-w-8 cursor-pointer items-center justify-center rounded-lg border border-fg/10 bg-surface/80 px-2 text-xs font-bold text-soft hover:border-accent hover:text-text"
            >
              {gr.label}
            </button>
          ))}
        </nav>
      )}

      <div ref={gridRef} className="relative w-full" onKeyDown={onGridKeyDown}>
        {visible.length === 0 && library && library.games.length === 0 ? (
          // Aucun jeu du tout (rien de configuré ou détecté) : « dans ce filtre » serait trompeur.
          <div className="flex flex-col items-center gap-3 rounded-[22px] border border-border bg-surface/60 px-6 py-16 text-center">
            <p className="m-0 text-base font-semibold text-text">{t('Aucun jeu pour l’instant')}</p>
            <p className="m-0 max-w-md text-sm text-subtle">{t('Connecte Steam ou Epic, ou ajoute un jeu à la main : tout se règle dans les réglages.')}</p>
            <Link to="/settings" className="ghost rounded-full border border-fg/15 px-4 py-2 text-sm font-medium text-text">
              {t('Ouvrir les réglages')}
            </Link>
          </div>
        ) : visible.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-[22px] border border-border bg-surface/60 px-6 py-16 text-center">
            <p className="m-0 text-base font-semibold text-text">{t('Aucun jeu dans ce filtre')}</p>
            <button
              type="button"
              onClick={() => setQuery({ ...EMPTY_QUERY })}
              className="ghost cursor-pointer rounded-full border border-fg/15 px-4 py-2 text-sm font-medium text-text"
            >
              {t('Afficher tous les jeux')}
            </button>
          </div>
        ) : display.mode === 'list' ? (
          <div role="table" aria-label={t('Liste des jeux')} className="flex flex-col gap-2">
            <div role="rowgroup">
              <LibraryListHeader sort={sort} sortDir={sortDir} onSort={handleColumnSort} />
            </div>
            <div role="rowgroup" style={{ height: virtualizer.getTotalSize(), position: 'relative', width: '100%' }}>
              {virtualizer.getVirtualItems().map((vRow) => {
                const row = rows[vRow.index];
                if (!row) return null;
                const style = {
                  position: 'absolute' as const,
                  top: 0,
                  left: 0,
                  width: '100%',
                  transform: `translateY(${vRow.start - virtualizer.options.scrollMargin}px)`,
                };
                if (row.kind === 'header') {
                  return (
                    <div key={row.key} style={style} className="flex items-end justify-between pb-2 pt-4">
                      <h2 className="m-0 font-display text-xl font-extrabold text-text">{row.label}</h2>
                      <span className="text-xs font-semibold text-subtle">
                        {plural(row.count, '{n} jeu', '{n} jeux')}
                      </span>
                    </div>
                  );
                }
                if (row.kind !== 'list') return null;
                return (
                  <div key={row.key} style={style} className="pb-2">
                    <LibraryListRow
                      game={row.game}
                      index={row.index}
                      onOpen={handleOpen}
                      onAction={handleAction}
                      onContextMenu={handleMenu}
                      selection={
                        selected
                          ? { selected: selected.includes(row.game.id), onToggle: toggleSelected }
                          : undefined
                      }
                    />
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div style={{ height: virtualizer.getTotalSize(), position: 'relative', width: '100%' }}>
            {virtualizer.getVirtualItems().map((vRow) => {
              const row = rows[vRow.index];
              if (!row) return null;
              if (row.kind === 'header') {
                return (
                  <div
                    key={row.key}
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      transform: `translateY(${vRow.start - virtualizer.options.scrollMargin}px)`,
                    }}
                    className="flex items-end justify-between border-b border-fg/[.06] pb-2 pt-3"
                  >
                    <h2 className="m-0 font-display text-xl font-extrabold text-text">{row.label}</h2>
                    <span className="text-xs font-semibold text-subtle">
                      {plural(row.count, '{n} jeu', '{n} jeux')}
                    </span>
                  </div>
                );
              }
              if (row.kind !== 'grid') return null;
              return (
                <div
                  key={row.key}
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
                  {row.games.map((game, colIdx) => {
                    const globalIndex = row.startIndex + colIdx;
                    const card = (
                      <GameCover
                        key={game.id}
                        game={game}
                        index={globalIndex}
                        onOpen={handleOpen}
                        onAction={handleAction}
                        onMenu={handleMenu}
                        friends={friendsOnGames.get(game.id)}
                        versions={grouped.byPrimaryId.get(game.id)?.versions}
                        selection={
                          selected
                            ? {
                                selected: selected.includes(game.id),
                                onToggle: () => toggleSelected(game),
                              }
                            : undefined
                        }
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

      {selected && (
        <SelectionBar
          selected={selected}
          games={games}
          collections={collectionList}
          onSelectAll={() => setSelected(visible.map((g) => g.id))}
          onDone={() => setSelected(null)}
        />
      )}
      {managerOpen && (
        <CollectionsManager
          collections={collectionList}
          smartCollections={library?.smartCollections}
          genres={categories}
          onClose={() => setManagerOpen(false)}
        />
      )}
      {randomOpen && <RandomGameModal games={unhiddenGames} onClose={() => setRandomOpen(false)} />}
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

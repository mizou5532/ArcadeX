import { useCallback, useEffect, useMemo, useState, type CSSProperties, type MouseEvent } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, ExternalLink, FolderOpen, Layers, LayoutList, Puzzle, Star } from 'lucide-react';
import { formatBytes, formatLastPlayed, formatPlaytime } from '@shared/format';
import { combinedPlaytime, editionLabel, findGameGroup } from '@shared/game-groups';
import { isTechnicalCategory, queryGames, similarGames, sortGames } from '@shared/library';
import type { Game, NewsItem } from '@shared/types';
import { api } from '../bridge';
import { imageSrc } from '../image-src';
import { useAppearance } from '../appearance';
import { setGroupPrimaryOverride, useGameGrouping } from '../game-grouping';
import { ambientStyle, useAmbientColor } from '../ambient';
import { loadQuery, loadSort } from '../library-query';
import { gamePath, useAction, useGameDetails, useLibrary, useToast } from '../hooks';
import { actionErrorMessage } from '../toast';
import { AchievementRing } from '../components/AchievementRing';
import { Carousel } from '../components/Carousel';
import { GameCover, type GameAction } from '../components/GameCover';
import { GameMenu } from '../components/GameMenu';
import { GameTrackerCard } from '../components/GameTrackerCard';
import { Hero } from '../components/Hero';
import { PLATFORM_NAME, PlatformIcon } from '../components/PlatformBadge';
import { PLATFORM_INFO, platformColor, platformName, storeUrl } from '@shared/platforms';
import { StatTiles } from '../components/StatTiles';
import { CoverZoom } from '../components/CoverZoom';
import { DetailSection } from '../components/DetailSection';
import { FriendsDetailCard, PlatformFriendsCard } from '../components/FriendsSection';
import { GameLinks } from '../components/GameLinks';
import { GameJournal } from '../components/GameJournal';
import { GameTodos } from '../components/GameTodos';
import { GameTimeToBeat } from '../components/GameTimeToBeat';
import { GamePrices } from '../components/GamePrices';
import { GameSavesCard } from '../components/GameSavesCard';
import { GameHistoryPanel } from '../components/GameHistoryPanel';
import { DetailLayoutEditor } from '../components/DetailLayoutEditor';
import { sectionsOf, useDetailLayout, type DetailSectionId } from '../detail-layout';
import { dateFormat, locale, plural, t } from '@shared/i18n';

type NewsFilter = 'all' | 'news' | 'patch';
type MediaTab = 'trailer' | 'official' | 'local' | 'wallpapers';

const dateFmt = () => dateFormat({ day: 'numeric', month: 'long', year: 'numeric' });

function formatNewsDate(iso: string): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '—';
  const diffDays = Math.floor((Date.now() - ts) / 86_400_000);
  if (diffDays <= 6) {
    const label = formatLastPlayed(iso, 1);
    const played = t('Joué ');
    if (label.startsWith(played)) {
      const rest = label.slice(played.length);
      return rest.charAt(0).toUpperCase() + rest.slice(1);
    }
  }
  if (diffDays > 6 && diffDays < 35) {
    const weeks = Math.max(1, Math.round(diffDays / 7));
    return plural(weeks, 'Il y a {n} semaine', 'Il y a {n} semaines');
  }
  return dateFmt().format(new Date(ts));
}

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));

export default function GameDetail() {
  const { id: rawId } = useParams();
  const id = rawId ? decodeURIComponent(rawId) : '';
  const location = useLocation();
  const navigate = useNavigate();
  const { data: library } = useLibrary();
  const { data: details, isLoading, error } = useGameDetails(id);
  const actions = useAction();
  const toast = useToast();

  const [newsFilter, setNewsFilter] = useState<NewsFilter>('all');
  const [mediaTab, setMediaTab] = useState<MediaTab>('official');
  const [menuPos, setMenuPos] = useState<{ x: number; y: number } | null>(null);
  const [layoutOpen, setLayoutOpen] = useState(false);
  const layout = useDetailLayout();

  useEffect(() => {
    setMediaTab('official');
  }, [id]);

  const games = library?.games ?? [];
  const byId = useMemo(() => new Map(games.map((g) => [g.id, g])), [games]);
  const userCollections = useMemo(() => {
    const set = new Set<string>();
    for (const g of games) for (const c of g.collections) set.add(c);
    return [...set].sort((a, b) => a.localeCompare(b, 'fr'));
  }, [games]);

  // N° 15 : liste parcourue (celle de la bibliothèque filtrée si transmise, sinon tri courant).
  const stateList = (location.state as { list?: unknown } | null)?.list;
  const browseIds = useMemo(() => {
    if (Array.isArray(stateList)) {
      const valid = stateList.filter((x): x is string => typeof x === 'string' && byId.has(x));
      if (valid.includes(id)) return valid;
    }
    if (games.length === 0) return [];
    const sort = loadSort();
    const filtered = sortGames(queryGames(games, loadQuery()), sort).map((g) => g.id);
    if (filtered.includes(id)) return filtered;
    return sortGames(games, sort).map((g) => g.id);
  }, [stateList, byId, id, games]);

  const browseIndex = browseIds.indexOf(id);
  const prevGame = browseIndex > 0 ? byId.get(browseIds[browseIndex - 1]) : undefined;
  const nextGame = browseIndex >= 0 && browseIndex < browseIds.length - 1 ? byId.get(browseIds[browseIndex + 1]) : undefined;

  const goTo = useCallback(
    (target: Game | undefined) => {
      if (!target) return;
      navigate(gamePath(target.id), { replace: true, state: { list: browseIds } });
    },
    [navigate, browseIds],
  );

  // N° 15 : Page préc. / Page suiv. (LB / RB à la manette) pour parcourir les fiches ; les flèches servent
  // à la navigation au clavier (spatial-nav.ts).
  useEffect(() => {
    if (browseIds.length <= 1) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (e.key !== 'PageUp' && e.key !== 'PageDown') return;
      if (isTyping(e.target)) return;
      if (document.querySelector('[role="dialog"]')) return;
      const target = e.key === 'PageUp' ? prevGame : nextGame;
      if (!target) return;
      e.preventDefault();
      goTo(target);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [browseIds.length, prevGame, nextGame, goTo]);

  const gameFromLibrary = byId.get(id);
  const game: Game | undefined = useMemo(() => {
    if (!details?.game) return gameFromLibrary;
    if (!gameFromLibrary) return details.game;
    return {
      ...details.game,
      favorite: gameFromLibrary.favorite,
      hidden: gameFromLibrary.hidden,
      collections: gameFromLibrary.collections,
      update: gameFromLibrary.update,
    };
  }, [details, gameFromLibrary]);

  const grouping = useGameGrouping();
  const gameGroup = useMemo(
    () => (game ? findGameGroup(games, game.id, grouping) : null),
    [games, game, grouping],
  );

  // N° 31 : la fiche entière prend la teinte (et, en mode « Couleur du jeu », l'accent) de l'illustration.
  const { ambient, accent } = useAppearance();
  const ambientColor = useAmbientColor([game?.art.header, game?.art.hero, game?.art.cover], ambient || accent === 'auto');
  const pageStyle: CSSProperties = {
    ...(ambientStyle(ambientColor, { ambient, accent }) as CSSProperties),
    ...(ambient && ambientColor
      ? { background: 'linear-gradient(180deg, color-mix(in srgb, var(--ambient) 12%, var(--page-bg)) 0, var(--page-bg) 1100px)' }
      : {}),
  };

  const filteredNews = useMemo(() => {
    const items = details?.news ?? [];
    if (newsFilter === 'all') return items;
    return items.filter((n) => n.kind === newsFilter);
  }, [details?.news, newsFilter]);

  if (isLoading && !game) {
    return <div className="h-[700px] animate-pulse bg-surface/40" />;
  }

  if (error || !game) {
    return (
      <div className="flex min-h-[70vh] flex-col items-center justify-center gap-4 px-6 pt-28 text-center">
        <h1 className="m-0 font-display text-3xl font-extrabold">{t('Jeu introuvable')}</h1>
        <p className="m-0 text-sm text-subtle">{t("Ce jeu n'existe pas dans ta bibliothèque.")}</p>
        <Link to="/library" className="rounded-full bg-accent px-6 py-3 text-sm font-bold text-on-accent">
          {t('Retour à la bibliothèque')}
        </Link>
      </div>
    );
  }

  const isSteam = game.platform === 'steam';
  const showSteamBanner = isSteam && library?.steamRunning === false;
  const tags = [...new Set([...(game.meta?.genres ?? []), ...(game.meta?.tags ?? [])])].filter(
    (t) => !isTechnicalCategory(t),
  );
  const screenshots = game.meta?.screenshots ?? [];
  const localScreenshots = details?.localScreenshots ?? [];

  const handleAction = (action: GameAction, g: Game) => {
    void actions[action](g.id);
  };

  const handleOpenMenu = (e: MouseEvent) => {
    setMenuPos({ x: e.clientX, y: e.clientY });
  };

  const openStore = () => {
    void api.openStorePage(game.id).catch((e: unknown) => toast(actionErrorMessage(e)));
  };

  const steamBanner = showSteamBanner ? (
    <div className="inline-flex items-center gap-3 rounded-full border border-fg/[.08] bg-surface/70 py-1.5 pl-4 pr-1.5 text-sm text-soft backdrop-blur-md">
      <span className="h-[7px] w-[7px] rounded-full bg-subtle" aria-hidden />
      <span>{t("Steam n'est pas lancé — Jouer le démarre")}</span>
      <button
        type="button"
        onClick={() =>
          void api.startSteam().catch((e: unknown) => toast(e instanceof Error ? e.message : String(e)))
        }
        className="h-8 cursor-pointer rounded-full bg-text px-3.5 text-[13px] font-semibold text-on-light transition-opacity hover:opacity-90"
      >
        {t('Lancer Steam')}
      </button>
    </div>
  ) : null;

  const navPill =
    browseIds.length > 1 && browseIndex >= 0 ? (
      <nav
        aria-label={t('Navigation entre fiches')}
        className="ml-auto inline-flex items-center gap-1 rounded-full border border-fg/12 bg-surface/65 p-1 text-sm text-text backdrop-blur-md"
      >
        <button
          type="button"
          disabled={!prevGame}
          onClick={() => goTo(prevGame)}
          aria-label={prevGame ? t('Fiche précédente : {title}', { title: prevGame.title }) : t('Fiche précédente')}
          title={prevGame ? `${prevGame.title} (←)` : undefined}
          className="ghost inline-flex h-8 cursor-pointer items-center gap-1 rounded-full px-3 text-[13px] font-semibold text-text disabled:cursor-default disabled:opacity-35"
        >
          <ChevronLeft size={15} aria-hidden />
          <span className="max-w-[140px] truncate">{prevGame ? prevGame.title : t('Précédent')}</span>
        </button>
        <span className="px-1.5 text-xs font-semibold tabular-nums text-subtle">
          {browseIndex + 1} / {browseIds.length}
        </span>
        <button
          type="button"
          disabled={!nextGame}
          onClick={() => goTo(nextGame)}
          aria-label={nextGame ? t('Fiche suivante : {title}', { title: nextGame.title }) : t('Fiche suivante')}
          title={nextGame ? `${nextGame.title} (→)` : undefined}
          className="ghost inline-flex h-8 cursor-pointer items-center gap-1 rounded-full px-3 text-[13px] font-semibold text-text disabled:cursor-default disabled:opacity-35"
        >
          <span className="max-w-[140px] truncate">{nextGame ? nextGame.title : t('Suivant')}</span>
          <ChevronRight size={15} aria-hidden />
        </button>
      </nav>
    ) : null;

  const topBanner =
    steamBanner || navPill ? (
      <div className="flex flex-wrap items-center justify-between gap-3 px-8">
        {steamBanner}
        {navPill}
      </div>
    ) : undefined;

  const linkCls =
    'ghost inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-full border border-fg/10 bg-transparent px-4 text-sm font-semibold text-text';

  const newsPill = (active: boolean) =>
    `h-9 cursor-pointer rounded-full border px-3.5 text-[13px] font-semibold transition-colors ${
      active
        ? 'border-text bg-text text-on-light'
        : 'border-fg/10 bg-surface text-soft hover:bg-fg/10'
    }`;

  // N° 20 : panneau Infos (données locales + métadonnées).
  const infoPanel = (
          <aside
            aria-label={t('Infos')}
            className="flex flex-col gap-4 rounded-[24px] border border-fg/[.06] bg-surface p-[26px]"
          >
            <h2 className="m-0 font-display text-2xl font-extrabold">{t('Infos')}</h2>
            <dl className="m-0 flex flex-col divide-y divide-fg/[.06] text-sm">
              <div className="flex items-baseline justify-between gap-4 py-2.5 first:pt-0">
                <dt className="shrink-0 text-subtle">{t('Plateforme')}</dt>
                <dd className="m-0 text-right font-semibold text-text">
                  {platformName(game.platform)}
                </dd>
              </div>
              {game.meta?.developer && (
                <div className="flex items-baseline justify-between gap-4 py-2.5">
                  <dt className="shrink-0 text-subtle">{t('Développeur')}</dt>
                  <dd className="m-0 truncate text-right font-semibold text-text" title={game.meta.developer}>
                    {game.meta.developer}
                  </dd>
                </div>
              )}
              {game.meta?.publisher && (
                <div className="flex items-baseline justify-between gap-4 py-2.5">
                  <dt className="shrink-0 text-subtle">{t('Éditeur')}</dt>
                  <dd className="m-0 truncate text-right font-semibold text-text" title={game.meta.publisher}>
                    {game.meta.publisher}
                  </dd>
                </div>
              )}
              {game.meta?.releaseYear && (
                <div className="flex items-baseline justify-between gap-4 py-2.5">
                  <dt className="shrink-0 text-subtle">{t('Sortie')}</dt>
                  <dd className="m-0 text-right font-semibold tabular-nums text-text">{game.meta.releaseYear}</dd>
                </div>
              )}
              {!game.installed && <RequiredSpaceRow game={game} />}
              {game.sizeOnDisk != null && (
                <div className="flex items-baseline justify-between gap-4 py-2.5">
                  <dt className="shrink-0 text-subtle">{t('Taille sur le disque')}</dt>
                  <dd className="m-0 text-right font-semibold tabular-nums text-text">
                    {formatBytes(game.sizeOnDisk)}
                  </dd>
                </div>
              )}
              {game.version && (
                <div className="flex items-baseline justify-between gap-4 py-2.5">
                  <dt className="shrink-0 text-subtle">{t('Version')}</dt>
                  <dd className="m-0 truncate text-right font-semibold text-text" title={game.version}>
                    {game.version}
                  </dd>
                </div>
              )}
              {(
                [
                  [t('Ajouté à la bibliothèque'), game.addedAt],
                  [t('Installé le'), game.install?.installedAt],
                  [t('Dernière mise à jour'), game.install?.updatedAt],
                ] as const
              ).map(([label, iso]) =>
                iso && !Number.isNaN(Date.parse(iso)) ? (
                  <div key={label} className="flex items-baseline justify-between gap-4 py-2.5">
                    <dt className="shrink-0 text-subtle">{label}</dt>
                    <dd className="m-0 text-right font-semibold tabular-nums text-text">{dateFmt().format(new Date(iso))}</dd>
                  </div>
                ) : null,
              )}
              {game.install?.buildId && (
                <div className="flex items-baseline justify-between gap-4 py-2.5">
                  <dt className="shrink-0 text-subtle">{t('Build')}</dt>
                  <dd className="m-0 text-right font-semibold tabular-nums text-text">{game.install.buildId}</dd>
                </div>
              )}
              {game.install?.branch && (
                <div className="flex items-baseline justify-between gap-4 py-2.5">
                  <dt className="shrink-0 text-subtle">{t('Branche bêta')}</dt>
                  <dd className="m-0 truncate text-right font-semibold text-text">{game.install.branch}</dd>
                </div>
              )}
              {localScreenshots.length > 0 && (
                <div className="flex items-baseline justify-between gap-4 py-2.5">
                  <dt className="shrink-0 text-subtle">{t('Mes captures')}</dt>
                  <dd className="m-0 text-right font-semibold tabular-nums text-text">{localScreenshots.length}</dd>
                </div>
              )}
              <div className="flex items-baseline justify-between gap-4 py-2.5">
                <dt className="shrink-0 text-subtle">{PLATFORM_INFO[game.platform]?.idLabel ?? t('Identifiant')}</dt>
                <dd className="m-0 flex min-w-0 items-center gap-2">
                  <span className="truncate font-mono text-xs text-soft" title={game.platformId}>{game.platformId}</span>
                  <button
                    type="button"
                    aria-label={t('Copier l’identifiant')}
                    onClick={() =>
                      void navigator.clipboard
                        ?.writeText(game.platformId)
                        .then(() => toast(t('Identifiant copié')))
                        .catch(() => toast(t('Copie impossible')))
                    }
                    className="cursor-pointer text-xs font-semibold text-accent-ink hover:underline"
                  >
                    {t('Copier')}
                  </button>
                </dd>
              </div>
              {game.installPath && (
                <div className="flex flex-col gap-1.5 pt-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-subtle">{t('Dossier')}</dt>
                    <button
                      type="button"
                      onClick={() =>
                        void api
                          .openFolder(game.id)
                          .catch((e: unknown) => toast(e instanceof Error ? e.message : String(e)))
                      }
                      className="cursor-pointer text-xs font-semibold text-accent-ink hover:underline"
                    >
                      {t('Ouvrir')}
                    </button>
                  </div>
                  <dd className="m-0 truncate font-mono text-xs text-soft" title={game.installPath}>
                    {game.installPath}
                  </dd>
                </div>
              )}
            </dl>
          </aside>
  );

  return (
    <div className="pb-16" style={pageStyle}>
      <CoverZoom gameId={game.id} />
      <Hero
        game={game}
        variant="detail"
        onAction={handleAction}
        onOpenMenu={handleOpenMenu}
        topBanner={topBanner}
        rightContent={<StatTiles game={game} />}
      />

      {gameGroup && gameGroup.versions.length > 1 && (() => {
        const versions = gameGroup.versions;
        const totalMin = combinedPlaytime(versions);
        const multiPlaytimeCount = versions.filter((v) => (v.playtimeMinutes ?? 0) > 0).length;
        const isCurrentPrimary = gameGroup.primary.id === game.id;
        const hasManualOverride = grouping.primaryOverrides[gameGroup.key] === game.id;
        return (
          <section
            aria-label={t('Versions et plateformes')}
            className="mx-14 mt-4 flex flex-col gap-3 rounded-[20px] border border-fg/[.08] bg-surface/90 px-5 py-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.08em] text-subtle">
                  <Layers size={14} className="text-accent-ink" aria-hidden />
                  {t('Versions disponibles ({length})', { length: versions.length })}
                </span>
                {totalMin !== null && multiPlaytimeCount >= 2 && (
                  <span className="rounded-full bg-fg/[.06] px-2.5 py-0.5 text-xs font-semibold text-soft tabular-nums">
                    {t('Total combiné : {totalMin}', { totalMin: formatPlaytime(totalMin) })}
                  </span>
                )}
              </div>
              {isCurrentPrimary ? (
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full bg-accent/15 px-2.5 py-0.5 text-xs font-semibold text-accent-ink">
                    <Star size={12} aria-hidden />
                    {t('Version principale')}
                  </span>
                  {hasManualOverride && (
                    <button
                      type="button"
                      onClick={() => {
                        setGroupPrimaryOverride(gameGroup.key, null);
                        toast(t('Priorité automatique rétablie pour ce jeu'));
                      }}
                      className="cursor-pointer bg-transparent p-0 text-xs font-semibold text-subtle underline-offset-2 hover:text-text hover:underline"
                    >
                      {t('Rétablir auto')}
                    </button>
                  )}
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setGroupPrimaryOverride(gameGroup.key, game.id);
                    toast(t('Version mise en avant par défaut'));
                  }}
                  className="ghost inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-fg/12 px-3 text-xs font-semibold text-text hover:border-accent"
                >
                  <Star size={12} aria-hidden />
                  {t('Mettre en avant par défaut')}
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-2" role="tablist" aria-label={t('Choisir une version du jeu')}>
              {versions.map((v) => {
                const active = v.id === game.id;
                const edition = editionLabel(v, versions);
                const label = edition ? `${PLATFORM_NAME[v.platform]} · ${edition}` : PLATFORM_NAME[v.platform];
                const playLabel = v.playtimeMinutes && v.playtimeMinutes > 0 ? formatPlaytime(v.playtimeMinutes) : null;
                return (
                  <button
                    key={v.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      if (!active) navigate(gamePath(v.id), { replace: true, state: location.state });
                    }}
                    className={`inline-flex cursor-pointer items-center gap-2 rounded-full border px-3.5 py-2 text-sm font-semibold transition-colors ${
                      active
                        ? 'border-accent bg-accent/15 text-text'
                        : 'border-fg/10 bg-surface-2/60 text-soft hover:border-fg/25 hover:text-text'
                    }`}
                  >
                    <span
                      style={{ color: platformColor(v.platform) }}
                      className="inline-flex shrink-0"
                    >
                      <PlatformIcon platform={v.platform} size={14} />
                    </span>
                    <span>{label}</span>
                    {playLabel && (
                      <span className="text-xs font-medium text-subtle tabular-nums">· {playLabel}</span>
                    )}
                    {v.installed && (
                      <span
                        title={t('Installé sur ce PC')}
                        className="h-2 w-2 shrink-0 rounded-full bg-recent"
                        aria-label={t('Installé')}
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </section>
        );
      })()}

      <div className="flex flex-wrap gap-2.5 px-14 pt-4">
        <button type="button" onClick={() => setLayoutOpen(true)} className={linkCls}>
          <LayoutList size={15} aria-hidden />
          {t('Personnaliser la fiche')}
        </button>
        {storeUrl(game) && (
          <button type="button" onClick={openStore} className={linkCls}>
            {t('Boutique ↗')}
          </button>
        )}
        {game.installPath && (
          <button
            type="button"
            onClick={() =>
              void api.openFolder(game.id).catch((e: unknown) => toast(e instanceof Error ? e.message : String(e)))
            }
            className={linkCls}
          >
            <FolderOpen size={15} aria-hidden />
            {t('Ouvrir le dossier')}
          </button>
        )}
      </div>

      {(() => {
        const rk = game.id;
        const section = (id: DetailSectionId, collapsed: boolean) => {
          switch (id) {
            case 'about':
              return (
                <DetailSection key={id} title={t('À propos')} collapsedByDefault={collapsed} resetKey={rk}>
                  <p className="m-0 max-w-[760px] text-base leading-relaxed text-soft">
                    {game.meta?.description || t('Aucune description disponible pour ce jeu.')}
                  </p>
                  {tags.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {tags.map((tag) => (
                        <span key={tag} className="rounded-full border border-border bg-surface px-3 py-1.5 text-[13px] text-soft">
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}
                  {!isSteam && !game.meta && (
                    <p className="m-0 rounded-[18px] border border-fg/[.06] bg-surface/60 px-5 py-4 text-sm text-subtle">
                      {t('Connecte IGDB dans les')}{' '}
                      <Link to="/settings" className="font-semibold text-accent-ink hover:underline">
                        {t('Réglages')}
                      </Link>{' '}
                      {t('pour compléter automatiquement le résumé, la note et les captures de ce jeu.')}
                    </p>
                  )}
                </DetailSection>
              );
            case 'history':
              return (
                <DetailSection key={id} title={t('Ton historique')} collapsedByDefault={collapsed} resetKey={rk}>
                  <GameHistoryPanel history={details?.history} />
                </DetailSection>
              );
            case 'journal':
              return (
                <DetailSection key={id} title={t('Journal de partie')} collapsedByDefault={collapsed} resetKey={rk}>
                  <GameJournal game={game} />
                </DetailSection>
              );
            case 'todos':
              return (
                <DetailSection key={id} card title={t('À faire')} collapsedByDefault={collapsed} resetKey={rk}>
                  <GameTodos game={game} />
                </DetailSection>
              );
            case 'duration':
              return (
                <DetailSection key={id} card title={t('Durée pour finir')} collapsedByDefault={collapsed} resetKey={rk}>
                  <GameTimeToBeat game={game} />
                </DetailSection>
              );
            case 'dlc':
              return (
                <DetailSection key={id} card title={t('Prix et DLC')} collapsedByDefault={collapsed} resetKey={rk}>
                  <GamePrices game={game} dlc={details ? (details.dlc ?? (isSteam ? null : [])) : undefined} />
                </DetailSection>
              );
            case 'workshop': {
              if (!isSteam) return null;
              const mods = details?.workshopMods ?? [];
              if (mods.length === 0 && !game.installed) return null;
              const totalSize = mods.reduce((s, m) => s + (m.size ?? 0), 0);
              const workshopUrl = `https://steamcommunity.com/app/${game.platformId}/workshop/`;
              return (
                <DetailSection key={id} card title={t('Mods Workshop')} collapsedByDefault={collapsed} resetKey={rk}>
                  <aside aria-label={t('Mods Workshop')} className="flex flex-col gap-3 rounded-[24px] border border-fg/[.06] bg-surface p-[26px]">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="m-0 inline-flex items-center gap-2 font-display text-2xl font-extrabold">
                        <Puzzle size={20} className="text-accent-ink" aria-hidden />
                        {t('Mods Workshop')}
                      </h2>
                      {mods.length > 0 && (
                        <span className="text-xs font-semibold text-subtle tabular-nums">
                          {plural(mods.length, '{n} mod', '{n} mods')}
                          {totalSize > 0 ? ` · ${formatBytes(totalSize)}` : ''}
                        </span>
                      )}
                    </div>
                    {mods.length > 0 ? (
                      <ul className="m-0 flex max-h-[260px] list-none flex-col gap-1.5 overflow-y-auto p-0 pr-1">
                        {mods.map((mod) => (
                          <li key={mod.id}>
                            <button
                              type="button"
                              onClick={() => void api.openExternalUrl(mod.url).catch((e) => toast(e instanceof Error ? e.message : String(e)))}
                              className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-[12px] px-2 py-1.5 text-left hover:bg-fg/[.04]"
                            >
                              <span className="flex min-w-0 flex-col">
                                <span className="truncate text-sm font-medium text-text">{mod.title}</span>
                                {mod.updatedAt && (
                                  <span className="text-[11px] text-subtle">
                                    {t('Mis à jour le')}{' '} {new Date(mod.updatedAt).toLocaleDateString(locale())}
                                  </span>
                                )}
                              </span>
                              <span className="inline-flex shrink-0 items-center gap-1 text-xs tabular-nums text-subtle">
                                {mod.size ? formatBytes(mod.size) : ''}
                                <ExternalLink size={11} aria-hidden />
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="m-0 text-sm text-subtle">{t('Aucun mod Workshop installé pour ce jeu.')}</p>
                    )}
                    <button
                      type="button"
                      onClick={() => void api.openExternalUrl(workshopUrl).catch((e) => toast(e instanceof Error ? e.message : String(e)))}
                      className="inline-flex w-fit cursor-pointer items-center gap-1.5 text-xs font-semibold text-steam hover:underline"
                    >
                      {t('Ouvrir le Workshop Steam')}
                      <ExternalLink size={12} aria-hidden />
                    </button>
                  </aside>
                </DetailSection>
              );
            }
            case 'saves':
              return (
                <DetailSection key={id} card title={t('Sauvegardes')} collapsedByDefault={collapsed} resetKey={rk}>
                  <GameSavesCard game={game} />
                </DetailSection>
              );
            case 'my-screenshots':
              if (localScreenshots.length === 0) return null;
              return (
                <DetailSection
                  key={id}
                  title={t('Tes captures')}
                  collapsedByDefault={collapsed}
                  resetKey={rk}
                  actions={<span className="text-xs font-semibold text-subtle">{plural(localScreenshots.length, '{n} capture', '{n} captures')}</span>}
                >
                  <Carousel key={`${game.id}-mine`} screenshots={localScreenshots} title={game.title} />
                </DetailSection>
              );
            case 'screenshots': {
              // N° 53 : médias : bande-annonce (avec le son), captures du jeu, mes captures, fonds d'écran.
              const trailer = game.meta?.trailerUrl;
              const wallpapers = [...new Set([game.art.hero, game.art.header].filter((u): u is string => !!u))];
              const tabs: { id: MediaTab; label: string; count?: number }[] = [
                ...(trailer ? [{ id: 'trailer' as const, label: t('Bande-annonce') }] : []),
                ...(screenshots.length ? [{ id: 'official' as const, label: t('Captures du jeu'), count: screenshots.length }] : []),
                ...(localScreenshots.length ? [{ id: 'local' as const, label: t('Mes captures'), count: localScreenshots.length }] : []),
                ...(wallpapers.length ? [{ id: 'wallpapers' as const, label: t("Fonds d'écran"), count: wallpapers.length }] : []),
              ];
              if (tabs.length === 0) return null;
              const active = tabs.some((t) => t.id === mediaTab) ? mediaTab : tabs.find((t) => t.id !== 'trailer')?.id ?? tabs[0].id;
              return (
                <DetailSection
                  key={id}
                  title={t('Médias')}
                  collapsedByDefault={collapsed}
                  resetKey={rk}
                  actions={
                    tabs.length > 1 ? (
                      <div role="tablist" aria-label={t('Médias')} className="flex flex-wrap gap-2">
                        {tabs.map((t) => (
                          <button key={t.id} type="button" role="tab" aria-selected={active === t.id} onClick={() => setMediaTab(t.id)} className={newsPill(active === t.id)}>
                            {t.label}
                            {t.count !== undefined ? ` (${t.count})` : ''}
                          </button>
                        ))}
                      </div>
                    ) : undefined
                  }
                >
                  {active === 'trailer' && trailer && (
                    <video
                      key={trailer}
                      src={trailer}
                      controls
                      preload="metadata"
                      poster={game.art.hero ? imageSrc(game.art.hero) : undefined}
                      aria-label={t('Bande-annonce de {title}', { title: game.title })}
                      className="aspect-video w-full rounded-[18px] bg-black"
                    />
                  )}
                  {(active === 'official' || active === 'local') && (
                    <Carousel key={`${game.id}-${active}`} screenshots={active === 'local' ? localScreenshots : screenshots} title={game.title} />
                  )}
                  {active === 'wallpapers' && (
                    <div className="grid gap-4 sm:grid-cols-2">
                      {wallpapers.map((u) => (
                        <figure key={u} className="m-0 flex flex-col gap-2">
                          <img src={imageSrc(u)} alt="" loading="lazy" className="aspect-video w-full rounded-[14px] object-cover" />
                          {u.startsWith('https://') && (
                            <a href={u} target="_blank" rel="noreferrer" className="self-start text-xs font-semibold text-accent-ink hover:underline">
                              {t('Ouvrir l’image en grand ↗')}
                            </a>
                          )}
                        </figure>
                      ))}
                    </div>
                  )}
                </DetailSection>
              );
            }
            case 'news':
              if (!isSteam) return null;
              return (
                <DetailSection
                  key={id}
                  title={t('Actus')}
                  collapsedByDefault={collapsed}
                  resetKey={rk}
                  actions={
                    <div className="flex gap-2">
                      <button type="button" onClick={() => setNewsFilter('all')} className={newsPill(newsFilter === 'all')}>
                        {t('Toutes')}
                      </button>
                      <button type="button" onClick={() => setNewsFilter('news')} className={newsPill(newsFilter === 'news')}>
                        {t('Actus')}
                      </button>
                      <button type="button" onClick={() => setNewsFilter('patch')} className={newsPill(newsFilter === 'patch')}>
                        {t('Mises à jour')}
                      </button>
                    </div>
                  }
                >
                  <span className="-mt-2 text-sm text-subtle">
                    {game.meta?.developer ? t("De {developer}, les plus récentes d'abord", { developer: game.meta.developer }) : t("Les plus récentes d'abord")}
                  </span>
                  {filteredNews.length === 0 ? (
                    <p className="m-0 rounded-[20px] border border-fg/[.06] bg-surface p-6 text-sm text-subtle">
                      {t('Aucune actualité dans cette catégorie.')}
                    </p>
                  ) : (
                    <div className="flex flex-col gap-4">
                      {filteredNews.map((item: NewsItem) => (
                        <a
                          key={item.id}
                          href={item.url}
                          target="_blank"
                          rel="noreferrer"
                          className="flex flex-wrap gap-5 rounded-[20px] border border-fg/[.06] bg-surface p-4 transition-colors hover:border-fg/15"
                        >
                          {item.image && (
                            <img src={imageSrc(item.image)} alt="" loading="lazy" className="aspect-video w-[260px] max-w-full shrink-0 rounded-[14px] object-cover" />
                          )}
                          <div className="flex min-w-0 flex-[1_1_260px] flex-col gap-2.5 py-1">
                            <div className="flex items-center gap-2.5 text-[13px] text-subtle">
                              <span
                                className={`rounded-md px-2 py-0.5 text-[11px] font-bold tracking-[0.08em] ${
                                  item.kind === 'patch' ? 'bg-steam/15 text-steam' : 'bg-accent/15 text-accent-ink'
                                }`}
                              >
                                {item.kind === 'patch' ? t('MISE À JOUR') : t('ACTU')}
                              </span>
                              <span>{formatNewsDate(item.date)}</span>
                            </div>
                            <h3 className="m-0 font-display text-xl font-extrabold leading-snug text-text">{item.title}</h3>
                            {item.excerpt && <p className="m-0 line-clamp-3 text-sm leading-relaxed text-subtle">{item.excerpt}</p>}
                          </div>
                        </a>
                      ))}
                    </div>
                  )}
                </DetailSection>
              );
            case 'achievements':
              if (!isSteam) return null;
              return (
                <DetailSection key={id} card title={t('Succès')} collapsedByDefault={collapsed} resetKey={rk}>
                  {game.achievements && game.achievements.total > 0 ? (
                    <AchievementRing summary={game.achievements} all={details?.achievements ?? null} />
                  ) : (
                    <aside className="flex flex-col gap-2 rounded-[24px] border border-fg/[.06] bg-surface p-[26px]">
                      <h2 className="m-0 font-display text-2xl font-extrabold">{t('Succès')}</h2>
                      <p className="m-0 text-sm text-subtle">{t('Aucun succès disponible pour ce jeu.')}</p>
                    </aside>
                  )}
                </DetailSection>
              );
            case 'friends':
              if (!isSteam) return <PlatformFriendsCard key={id} game={game} collapsed={collapsed} resetKey={rk} />;
              return <FriendsDetailCard key={id} game={game} collapsed={collapsed} resetKey={rk} />;
            case 'tracker':
              return (
                <DetailSection key={id} card title={t('Mon suivi')} collapsedByDefault={collapsed} resetKey={rk}>
                  {/* N° 40 : suivi personnel (statut, note sur 5, notes libres). */}
                  <GameTrackerCard game={game} />
                </DetailSection>
              );
            case 'info':
              return (
                <DetailSection key={id} card title={t('Infos')} collapsedByDefault={collapsed} resetKey={rk}>
                  {infoPanel}
                </DetailSection>
              );
            case 'links':
              return (
                <DetailSection key={id} card title={t('Liens')} collapsedByDefault={collapsed} resetKey={rk}>
                  <GameLinks game={game} />
                </DetailSection>
              );
            case 'similar': {
              const similar = similarGames(game, games, 6);
              if (similar.length === 0) return null;
              return (
                <DetailSection key={id} title={t('Dans ta bibliothèque aussi')} collapsedByDefault={collapsed} resetKey={rk}>
                  <div className="grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-6">
                    {similar.map((g, i) => (
                      <GameCover
                        key={g.id}
                        game={g}
                        index={i}
                        onOpen={(target) => navigate(gamePath(target.id))}
                        onAction={handleAction}
                        onMenu={(e) => setMenuPos({ x: e.clientX, y: e.clientY })}
                      />
                    ))}
                  </div>
                </DetailSection>
              );
            }
          }
        };
        const render = (column: 'main' | 'side' | 'bottom') => sectionsOf(layout, column).map((p) => section(p.id, p.collapsed));
        return (
          <>
            <div className="flex flex-wrap items-start gap-8 px-14 pt-10">
              <div className="flex min-w-0 flex-[999_1_640px] flex-col gap-10">{render('main')}</div>
              <div className="flex min-w-0 flex-1 basis-[360px] flex-col gap-6">{render('side')}</div>
            </div>
            <div className="flex flex-col gap-10 px-14 pt-12">{render('bottom')}</div>
          </>
        );
      })()}

      {layoutOpen && <DetailLayoutEditor onClose={() => setLayoutOpen(false)} />}

      {menuPos && (
        <GameMenu
          game={game}
          allCollections={userCollections}
          position={menuPos}
          onClose={() => setMenuPos(null)}
          hideOpenDetail
        />
      )}
    </div>
  );
}

/** Jeu pas installé : espace disque demandé par la boutique (configurations requises). */
function RequiredSpaceRow({ game }: { game: Game }) {
  const sys = api.platform() === 'darwin' ? 'mac' : 'windows';
  const known = game.meta?.diskRequirement?.[sys];
  const { data } = useQuery({
    queryKey: ['installOptions', game.id],
    queryFn: () => api.getInstallOptions(game.id),
    enabled: known === undefined,
    staleTime: 15_000,
    retry: false,
  });
  const bytes = known ?? data?.requiredBytes ?? null;
  if (bytes === null) return null;
  return (
    <div className="flex items-baseline justify-between gap-4 py-2.5">
      <dt className="shrink-0 text-subtle">{t('Espace nécessaire')}</dt>
      <dd className="m-0 text-right font-semibold tabular-nums text-text">{formatBytes(bytes)}</dd>
    </div>
  );
}

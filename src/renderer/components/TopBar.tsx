import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { ArrowLeft, Download, Home, Maximize2, Minimize2, RefreshCw, Search, Tag, Tv } from 'lucide-react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { formatPlaytime, formatRefreshedAt } from '@shared/format';
import { groupDuplicateGames } from '@shared/game-groups';
import { hasUpdate } from '@shared/library';
import { api } from '../bridge';
import { useGameGrouping } from '../game-grouping';
import { gamePath, isFriendsPath, isStorePath, useFriends, useFriendsNavOn, useLibrary, useSettings, useStoreNavOn, useWishlist } from '../hooks';
import { imageSrc } from '../image-src';
import { actionErrorMessage, emitToast } from '../toast';
import { AppUpdatePill } from './AppUpdatePill';
import { FriendsButton, hasSteamFriendsButton } from './FriendsButton';
import { UpdatesPanel } from './UpdatesPanel';
import { WindowControls } from './WindowControls';
import { useUnseenWishlistAlerts } from '../wishlist-seen';
import { plural, t } from '@shared/i18n';

const ICON_BTN =
  'ghost no-drag relative flex h-11 w-11 @max-[74rem]:h-10 @max-[74rem]:w-10 @max-[62rem]:h-9 @max-[62rem]:w-9 shrink-0 items-center justify-center rounded-full border border-border text-text cursor-pointer';

export function TopBar({
  overlay,
  scrolled = false,
  minimal = false,
  onOpenSearch,
}: {
  overlay: boolean;
  scrolled?: boolean;
  minimal?: boolean;
  onOpenSearch: () => void;
}) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { data } = useLibrary();
  const { data: settings } = useSettings();
  const [updatesOpen, setUpdatesOpen] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [, setTick] = useState(0);
  const updatesWrapRef = useRef<HTMLDivElement>(null);
  const avatarUrl = !data?.demo ? settings?.steam.avatarUrl : undefined;
  const activeSession = data?.activeSession ?? null;
  const activeGame = activeSession ? data?.games.find((g) => g.id === activeSession.gameId) : undefined;

  useEffect(() => {
    setAvatarFailed(false);
  }, [avatarUrl]);

  useEffect(() => {
    if (!activeSession) return;
    const id = window.setInterval(() => setTick((t) => t + 1), 30_000);
    return () => window.clearInterval(id);
  }, [activeSession]);

  const [fullScreen, setFullScreen] = useState(false);

  useEffect(() => {
    let alive = true;
    const sync = () => {
      void api.getWindowState().then((s) => alive && setFullScreen(Boolean(s.fullScreen))).catch(() => undefined);
    };
    sync();
    const onFs = () => sync();
    document.addEventListener('fullscreenchange', onFs);
    window.addEventListener('resize', onFs);
    return () => {
      alive = false;
      document.removeEventListener('fullscreenchange', onFs);
      window.removeEventListener('resize', onFs);
    };
  }, []);

  const toggleFullScreen = () => {
    void api
      .setFullScreen(!fullScreen)
      .then((next) => setFullScreen(next))
      .catch(() => undefined);
  };

  useEffect(() => {
    if (!updatesOpen) return;
    const onDown = (e: MouseEvent) => {
      if (updatesWrapRef.current && !updatesWrapRef.current.contains(e.target as Node)) {
        setUpdatesOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [updatesOpen]);

  // Même ensemble que la palette de recherche : jeux non masqués, regroupés selon le réglage actif.
  const grouping = useGameGrouping();
  const count = useMemo(
    () => groupDuplicateGames((data?.games ?? []).filter((g) => !g.hidden), grouping).games.length,
    [data?.games, grouping],
  );
  const updates = data?.games.filter(hasUpdate).length ?? 0;
  const refreshing = data?.refreshing ?? false;
  // N° 10 : depuis quand et, pendant la récupération des infos des jeux, où elle en est.
  const enrichment = data?.enrichment ?? null;
  const progressText = enrichment ? t('Infos des jeux : {done} / {total}', { done: enrichment.done, total: enrichment.total }) : '';
  const refreshTitle = [formatRefreshedAt(data?.refreshedAt ?? null), progressText].filter(Boolean).join(' · ');
  const glass = overlay ? 'glass' : 'bg-surface';
  // L'accueil a son propre bouton : « Bibliothèque » n'y est pas sélectionnée (n° 6).
  const libraryActive = pathname.startsWith('/library') || pathname.startsWith('/game/');
  const persona = settings?.steam.personaName || t('Mon profil');
  const { data: wishlistSnap } = useWishlist();
  const wishlistAlerts = useUnseenWishlistAlerts(wishlistSnap);
  const friendsOn = useFriendsNavOn();
  const storeOn = useStoreNavOn();
  // Fenêtre étroite (< 1 280 px) : la pastille « Amis » ne se cache que si le bouton « Amis Steam » mène à la page.
  const { data: friendsSnap } = useFriends();
  const friendsPillNarrow = hasSteamFriendsButton(friendsSnap) ? 'hidden xl:inline-block' : '';
  const friendsActive = isFriendsPath(pathname);
  const storeActive = isStorePath(pathname);

  const pill = (active: boolean) =>
    `rounded-full whitespace-nowrap px-[18px] @max-[74rem]:px-3 @max-[62rem]:px-2.5 py-2.5 @max-[62rem]:py-1.5 text-sm @max-[62rem]:text-[13px] no-drag ${
      active ? 'bg-text font-semibold text-on-light' : 'ghost font-medium text-text'
    }`;

  return (
    <header
      // Toujours sur une ligne (<= 82 px) : le bandeau d'erreur se place juste dessous en mode flottant.
      data-scrolled={scrolled}
      // `@container` : la barre se resserre selon sa propre largeur (fenêtre réduite, zoom 110-125 %) au lieu de
      // déborder sous les boutons Réduire / Agrandir / Fermer de Windows.
      className={`@container drag z-20 flex flex-nowrap items-center gap-4 @max-[74rem]:gap-2 @max-[62rem]:gap-1.5 px-6 @max-[74rem]:px-4 @max-[62rem]:px-3 ${minimal ? 'py-3' : 'py-4'} transition-[background-color,box-shadow,backdrop-filter] duration-200 motion-reduce:transition-none ${
        overlay ? 'absolute inset-x-0 top-0' : 'relative border-b border-fg/[.06] bg-bg'
      } ${
        scrolled
          ? 'bg-bg/85 shadow-[inset_0_-1px_0_color-mix(in_srgb,var(--fg)_6%,transparent)] backdrop-blur-xl'
          : ''
      }`}
    >
      {api.platform() === 'darwin' && !minimal && <div aria-hidden data-testid="mac-traffic-lights-space" className="w-[64px] shrink-0 self-stretch" />}
      <div className="flex shrink-0 items-center gap-2 @max-[62rem]:gap-1">
        <button type="button" aria-label={t('Retour')} className={`${ICON_BTN} ${glass}`} onClick={() => navigate(-1)}>
          <ArrowLeft size={18} />
        </button>
        {!minimal && (
          <button
            type="button"
            aria-label={t('Accueil')}
            className={`${ICON_BTN} ${glass} ${pathname === '/' ? 'text-accent-ink' : ''}`}
            onClick={() => navigate('/')}
          >
            <Home size={18} />
          </button>
        )}
      </div>
      {!minimal && (
        <nav aria-label={t('Navigation')} className={`no-drag flex shrink-0 gap-1 @max-[62rem]:gap-0.5 rounded-full border border-border p-1 ${glass}`}>
          <NavLink to="/library" className={pill(libraryActive)}>{t('Bibliothèque')}</NavLink>
          <NavLink to="/stats" className={({ isActive }) => pill(isActive)}>{t('Stats')}</NavLink>
          {storeOn && (
            <NavLink to="/store" className={pill(storeActive)}>{t('Boutique')}</NavLink>
          )}
          {friendsOn && (
            <NavLink to="/friends" className={`${pill(friendsActive)} ${friendsPillNarrow}`}>{t('Amis')}</NavLink>
          )}
        </nav>
      )}
      <button
        type="button"
        onClick={onOpenSearch}
        aria-label={t('Rechercher parmi tes {count} jeux', { count })}
        className={`topbar-search @container no-drag ${minimal ? 'mr-auto max-w-[460px]' : 'mx-auto max-w-[600px]'} flex h-11 @max-[74rem]:h-10 @max-[62rem]:h-9 min-w-11 @max-[74rem]:min-w-10 @max-[62rem]:min-w-9 flex-1 cursor-text items-center justify-center gap-2.5 rounded-full border border-border px-3 @max-[62rem]:px-2 @min-[4.5rem]:justify-start @min-[4.5rem]:px-4 text-sm text-subtle ${glass}`}
      >
        <Search size={18} aria-hidden className="shrink-0" />
        {/* Fenêtre réduite : « Rechercher » en entier plutôt qu'une phrase coupée (« Rech… »), puis la loupe seule. */}
        <span className="hidden min-w-0 flex-1 truncate text-left @min-[12rem]:inline">{t('Rechercher parmi tes {count} jeux', { count })}</span>
        <span className="hidden min-w-0 flex-1 truncate text-left @min-[4.5rem]:inline @min-[12rem]:hidden" aria-hidden>{t('Rechercher')}</span>
        {/* Barre étroite (fenêtre de 1 100 px) : le raccourci se cache au lieu de déborder sur le bouton voisin. */}
        <kbd className="hidden shrink-0 rounded-md bg-fg/[.08] px-2 py-[3px] font-sans text-xs @min-[13rem]:inline-block">Ctrl K</kbd>
      </button>
      <div className="flex shrink-0 items-center gap-2 @max-[74rem]:gap-1.5 @max-[62rem]:gap-1">
        {activeSession && activeGame && (
          <button
            type="button"
            onClick={() => navigate(gamePath(activeGame.id))}
            title={t('En jeu sur {title}', { title: activeGame.title })}
            className={`no-drag inline-flex h-10 @max-[62rem]:h-9 max-w-[240px] cursor-pointer items-center gap-2 rounded-full border border-recent/35 bg-recent/15 px-3.5 @max-[75rem]:px-[15px] @max-[62rem]:px-3 text-xs font-semibold text-text ${glass}`}
          >
            <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-recent" aria-hidden />
            <span className="truncate @max-[75rem]:hidden">
              {t('En jeu · {title} ·', { title: activeGame.title })}{' '}
              {formatPlaytime(Math.max(1, Math.round((Date.now() - Date.parse(activeSession.startedAt)) / 60_000)))}
            </span>
          </button>
        )}
        <FriendsButton className={glass} />
        <AppUpdatePill />
        {!minimal && (
          <button
            type="button"
            aria-label={wishlistAlerts > 0 ? plural(wishlistAlerts, 'Liste de souhaits : {n} alerte rabais', 'Liste de souhaits : {n} alertes rabais') : t('Liste de souhaits')}
            title={wishlistAlerts > 0 ? plural(wishlistAlerts, 'Liste de souhaits · {n} alerte rabais', 'Liste de souhaits · {n} alertes rabais') : t('Liste de souhaits')}
            className={`${ICON_BTN} ${glass} ${pathname === '/wishlist' ? 'text-accent-ink' : ''}`}
            onClick={() => navigate('/wishlist')}
          >
            <Tag size={17} />
            {wishlistAlerts > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-accent px-1 text-[11px] font-bold text-on-accent">
                {wishlistAlerts}
              </span>
            )}
          </button>
        )}
        {!minimal && (
          <button
            type="button"
            aria-label={t('Mode salon (TV)')}
            title={t('Mode salon (interface TV & manette)')}
            className={`${ICON_BTN} ${glass}`}
            onClick={() => navigate('/salon')}
          >
            <Tv size={17} />
          </button>
        )}
        <button
          type="button"
          aria-label={fullScreen ? t('Quitter le plein écran') : t('Plein écran')}
          aria-pressed={fullScreen}
          title={fullScreen ? t('Quitter le plein écran (F11)') : t('Plein écran (F11)')}
          className={`${ICON_BTN} ${glass} ${fullScreen ? 'text-accent-ink' : ''}`}
          onClick={toggleFullScreen}
        >
          {fullScreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
        </button>
        <div ref={updatesWrapRef} className="relative">
          <button
            type="button"
            aria-label={t('Mises à jour : {updates}', { updates })}
            aria-expanded={updatesOpen}
            aria-haspopup="dialog"
            className={`${ICON_BTN} ${glass}`}
            onClick={() => setUpdatesOpen((o) => !o)}
          >
            <Download size={18} />
            {updates > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-accent px-1 text-[11px] font-bold text-on-accent">
                {updates}
              </span>
            )}
          </button>
          <AnimatePresence>
            {updatesOpen && (
              <UpdatesPanel games={data?.games ?? []} downloads={data?.downloads} onClose={() => setUpdatesOpen(false)} />
            )}
          </AnimatePresence>
        </div>
        <button
          type="button"
          aria-label={progressText ? t('Actualiser · {progressText}', { progressText }) : t('Actualiser')}
          title={refreshTitle}
          className={`${ICON_BTN} ${glass}`}
          onClick={() => void api.refresh().catch((e: unknown) => emitToast(actionErrorMessage(e)))}
        >
          <RefreshCw size={18} className={refreshing ? 'animate-spin' : ''} />
          {enrichment && enrichment.total > 0 && (
            <svg aria-hidden viewBox="0 0 44 44" className="pointer-events-none absolute inset-[-1px] -rotate-90">
              <circle cx="22" cy="22" r="21" fill="none" stroke="var(--accent)" strokeWidth="2" pathLength={100} strokeDasharray={`${(enrichment.done / enrichment.total) * 100} 100`} strokeLinecap="round" />
            </svg>
          )}
        </button>
        {!minimal && (
          <button
            type="button"
            aria-label={t('Réglages')}
            onClick={() => navigate('/settings')}
            className={`ghost no-drag flex h-11 @max-[74rem]:h-10 @max-[62rem]:h-9 cursor-pointer items-center gap-2.5 rounded-full border border-border py-0 pl-1.5 @max-[62rem]:pl-0.5 pr-4 @max-[75rem]:pr-1.5 @max-[62rem]:pr-0.5 text-sm font-semibold text-text ${glass}`}
          >
            {avatarUrl && !avatarFailed ? (
              <img
                src={imageSrc(avatarUrl)}
                alt=""
                onError={() => setAvatarFailed(true)}
                className="h-8 w-8 @max-[74rem]:h-7 @max-[74rem]:w-7 shrink-0 rounded-full object-cover"
              />
            ) : (
              <span className="flex h-8 w-8 @max-[74rem]:h-7 @max-[74rem]:w-7 shrink-0 items-center justify-center rounded-full bg-surface-3 text-[13px]">
                {persona.charAt(0).toUpperCase()}
              </span>
            )}
            <span className="max-w-[160px] truncate @max-[75rem]:hidden">{persona}</span>
          </button>
        )}
        <WindowControls />
      </div>
    </header>
  );
}

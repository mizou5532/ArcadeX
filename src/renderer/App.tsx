import { Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { HashRouter, Navigate, Route, Routes, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig, motion } from 'framer-motion';
import { TopBar } from './components/TopBar';
import { SearchPalette } from './components/SearchPalette';
import { ErrorBanner } from './components/ErrorBanner';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Toasts } from './components/Toasts';
import { useFriendsSync, useLibrary, useLibrarySync, useSettings } from './hooks';
import { api } from './bridge';
import { LanguageProvider } from './i18n';
import { onLanguageChange } from '@shared/i18n';
import { emitToast } from './toast';
import { CustomArtHost } from './components/CustomArtModal';
import { rememberScroll, scrollTarget } from './scroll-memory';
import { useGlobalShortcuts } from './shortcuts';
import { useSpatialNavigation } from './spatial-nav';
import { useGamepadNavigation } from './gamepad';
import { ShortcutsHelp } from './components/ShortcutsHelp';
import { InstallDialogHost } from './components/InstallDialog';
import { ThemeBackdrop } from './components/ThemeBackdrop';
import { BrumeSidebar } from './components/BrumeSidebar';
import Home from './pages/Home';
import Library from './pages/Library';
import { useAppearance, useReducedMotionPref } from './appearance';
import { lazyPage } from './lazy-page';

// N° 19 : l'accueil et la bibliothèque (ouverts au lancement) restent dans le fichier principal ;
// les autres pages (graphiques des Stats, mode salon, réglages…) se chargent à la première visite.
const GameDetail = lazyPage(() => import('./pages/GameDetail'));
const Stats = lazyPage(() => import('./pages/Stats'));
const FriendProfile = lazyPage(() => import('./pages/FriendProfile'));
const FriendsHub = lazyPage(() => import('./pages/FriendsHub'));
const PersonProfile = lazyPage(() => import('./pages/PersonProfile'));
const Settings = lazyPage(() => import('./pages/Settings'));
const Wishlist = lazyPage(() => import('./pages/Wishlist'));
const Store = lazyPage(() => import('./pages/Store'));
const StoreGame = lazyPage(() => import('./pages/StoreGame'));
const Salon = lazyPage(() => import('./pages/Salon'));

/** Charge d'avance les pages à la demande : quand l'appli est au repos après le démarrage (pas
 *  d'écran vide à la première visite), et dans les tests. */
export function preloadPages(): Promise<unknown> {
  return Promise.all([GameDetail, Stats, FriendProfile, FriendsHub, PersonProfile, Settings, Wishlist, Store, StoreGame, Salon].map((page) => page.preload()));
}

/** Pages dont la barre du haut flotte, translucide, sur une bannière. */
const isOverlayRoute = (path: string) => path === '/' || path.startsWith('/game/');

/** Défilement (px) au-delà duquel la barre flottante devient opaque. */
const SCROLL_THRESHOLD = 24;

/** Écran d'attente (le temps de lire une page chargée à la demande) : vide, pour ne rien faire clignoter. */
function PageFallback() {
  return <div className="min-h-full" aria-busy="true" />;
}

/** Images (~0,5 s) pendant lesquelles on réessaie de restaurer une position : la page peut encore grandir. */
const RESTORE_FRAMES = 30;

export function Shell() {
  const location = useLocation();
  const navigationType = useNavigationType();
  const navigate = useNavigate();
  const reduced = useReducedMotionPref();
  const { theme } = useAppearance();
  const brume = theme === 'brume';
  const { data: settings } = useSettings();
  useLibrarySync();
  useFriendsSync();
  useEffect(() => api.onNotice(emitToast), []);
  useEffect(() => {
    if (typeof window.requestIdleCallback !== 'function') return;
    const id = window.requestIdleCallback(() => void preloadPages().catch(() => undefined), { timeout: 5000 });
    return () => window.cancelIdleCallback(id);
  }, []);
  useEffect(
    () =>
      api.onEnterSalon(() => {
        setSearchOpen(false);
        setHelpOpen(false);
        navigate('/salon', { replace: true });
      }),
    [navigate],
  );
  const { data: library } = useLibrary();
  const [searchOpen, setSearchOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const redirectedRef = useRef(false);
  const mainRef = useRef<HTMLElement>(null);
  const locationKeyRef = useRef(location.key);

  useEffect(() => {
    if (redirectedRef.current || !settings) return;
    const configured = settings.demo || settings.steam.configured || settings.epic.loggedIn;
    if (!configured && location.pathname !== '/settings') {
      redirectedRef.current = true;
      navigate('/settings?welcome=1', { replace: true });
    }
  }, [settings, location.pathname, navigate]);

  // N° 11 : raccourcis clavier (Ctrl+K, Ctrl+1/2/3, Alt+←, F5, zoom, « ? ») et boutons de la souris.
  const [helpOpen, setHelpOpen] = useState(false);
  const isSalonRoute = location.pathname === '/salon';
  const openSearch = useCallback(() => {
    if (isSalonRoute) {
      window.dispatchEvent(new CustomEvent('steammm:salon-menu'));
      return;
    }
    setSearchOpen(true);
  }, [isSalonRoute]);
  const openSalonMenu = useCallback(() => {
    if (isSalonRoute) window.dispatchEvent(new CustomEvent('steammm:salon-menu'));
  }, [isSalonRoute]);
  const openSalonDetails = useCallback(() => {
    if (isSalonRoute) window.dispatchEvent(new CustomEvent('steammm:salon-details'));
  }, [isSalonRoute]);
  const openHelp = useCallback(() => setHelpOpen(true), []);
  useGlobalShortcuts({ openSearch, openHelp });
  useSpatialNavigation();
  useGamepadNavigation({ openSearch, onHome: openSalonMenu, onDetails: openSalonDetails });

  const overlay = !brume && isOverlayRoute(location.pathname);
  const onMainScroll = (e: React.UIEvent<HTMLElement>) => {
    const y = e.currentTarget.scrollTop;
    rememberScroll(locationKeyRef.current, y);
    setScrolled(y > SCROLL_THRESHOLD);
  };

  // Le <main> est partagé par toutes les pages : une nouvelle page démarre en haut, un retour
  // (Précédent / Suivant) retrouve la position où on l'avait laissée (n° 1 et 2).
  useLayoutEffect(() => {
    locationKeyRef.current = location.key;
    const main = mainRef.current;
    if (!main) return;
    const target = scrollTarget(location.key, navigationType);
    main.scrollTop = target;
    setScrolled(target > SCROLL_THRESHOLD);
    if (target === 0) return;
    let frames = 0;
    let raf = 0;
    const retry = () => {
      if (Math.abs(main.scrollTop - target) <= 1 || ++frames > RESTORE_FRAMES) return;
      main.scrollTop = target;
      raf = requestAnimationFrame(retry);
    };
    raf = requestAnimationFrame(retry);
    return () => cancelAnimationFrame(raf);
    // navigationType change toujours avec location.key.
  }, [location.key]); // eslint-disable-line react-hooks/exhaustive-deps

  // Fondu d'entrée court, sans attendre la sortie de l'ancienne page (~150 ms au lieu de ~470 ms, n° 7).
  const duration = reduced ? 0 : 0.15;

  const isSalon = location.pathname === '/salon';

  const contentColumn = (
    <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
      {!isSalon && (
        <>
          <TopBar overlay={overlay} scrolled={overlay && scrolled} minimal={brume} onOpenSearch={() => setSearchOpen(true)} />
          <ErrorBanner overlay={overlay} />
        </>
      )}
      <main ref={mainRef} onScroll={onMainScroll} className={`relative min-h-0 flex-1 ${isSalon ? 'overflow-hidden' : 'overflow-y-auto'}`}>
        <motion.div
          key={location.pathname}
          initial={{ opacity: 0, y: reduced ? 0 : 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration, ease: 'easeOut' }}
          className="min-h-full"
        >
          <ErrorBoundary resetKey={location.pathname}>
            <Suspense fallback={<PageFallback />}>
              <Routes location={location}>
                <Route path="/" element={<Home />} />
                <Route path="/library" element={<Library />} />
                <Route path="/game/:id" element={<GameDetail />} />
                <Route path="/stats" element={<Stats />} />
                <Route path="/friend/:steamId" element={<FriendProfile />} />
                <Route path="/friends" element={<FriendsHub />} />
                <Route path="/ami/:id" element={<PersonProfile />} />
                <Route path="/wishlist" element={<Wishlist />} />
                <Route path="/store" element={<Store />} />
                <Route path="/store/game/:id" element={<StoreGame />} />
                <Route path="/salon" element={<Salon />} />
                <Route path="/settings" element={<Settings />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </Suspense>
          </ErrorBoundary>
        </motion.div>
      </main>
    </div>
  );

  return (
    <MotionConfig reducedMotion={reduced ? 'always' : 'user'}>
      <div className={`relative flex h-full overflow-hidden ${brume && !isSalon ? 'flex-row' : 'flex-col'}`}>
        {!isSalon && <ThemeBackdrop />}
        {brume && !isSalon && <BrumeSidebar />}
        {contentColumn}
        {searchOpen && <SearchPalette onClose={() => setSearchOpen(false)} onOpenHelp={openHelp} />}
        {helpOpen && <ShortcutsHelp onClose={() => setHelpOpen(false)} />}
        <CustomArtHost games={library?.games} />
        <InstallDialogHost />
        <Toasts />
      </div>
    </MotionConfig>
  );
}

const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });
// Les données affichées (genres, descriptions, actus) dépendent de la langue : on les redemande.
onLanguageChange(() => void queryClient.invalidateQueries());

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <LanguageProvider>
        <HashRouter>
          <Shell />
        </HashRouter>
      </LanguageProvider>
    </QueryClientProvider>
  );
}

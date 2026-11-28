import { useEffect, useRef, useState } from 'react';
import { HashRouter, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AnimatePresence, MotionConfig, motion, useReducedMotion } from 'framer-motion';
import { TopBar } from './components/TopBar';
import { SearchPalette } from './components/SearchPalette';
import { ErrorBanner } from './components/ErrorBanner';
import { Toasts } from './components/Toasts';
import { useLibrarySync, useSettings } from './hooks';
import Home from './pages/Home';
import Library from './pages/Library';
import GameDetail from './pages/GameDetail';
import Stats from './pages/Stats';
import Settings from './pages/Settings';

/** Pages dont la barre du haut flotte, translucide, sur une bannière. */
const isOverlayRoute = (path: string) => path === '/' || path.startsWith('/game/');

/** Défilement (px) au-delà duquel la barre flottante devient opaque. */
const SCROLL_THRESHOLD = 24;

export function Shell() {
  const location = useLocation();
  const navigate = useNavigate();
  const reduced = useReducedMotion();
  const { data: settings } = useSettings();
  useLibrarySync();
  const [searchOpen, setSearchOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const redirectedRef = useRef(false);

  useEffect(() => {
    if (redirectedRef.current || !settings) return;
    const configured = settings.demo || settings.steam.configured || settings.epic.loggedIn;
    if (!configured && location.pathname !== '/settings') {
      redirectedRef.current = true;
      navigate('/settings?welcome=1', { replace: true });
    }
  }, [settings, location.pathname, navigate]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const overlay = isOverlayRoute(location.pathname);
  const onMainScroll = (e: React.UIEvent<HTMLElement>) => setScrolled(e.currentTarget.scrollTop > SCROLL_THRESHOLD);

  // Une nouvelle page démarre en haut : la barre redevient transparente.
  useEffect(() => setScrolled(false), [location.pathname]);
  const duration = reduced ? 0 : 0.2;

  return (
    <MotionConfig reducedMotion="user">
      <div className="relative flex h-full flex-col overflow-hidden">
        <TopBar overlay={overlay} scrolled={overlay && scrolled} onOpenSearch={() => setSearchOpen(true)} />
        <ErrorBanner overlay={overlay} />
        <main onScroll={onMainScroll} className="relative min-h-0 flex-1 overflow-y-auto">
          <AnimatePresence mode="wait">
            <motion.div
              key={location.pathname}
              initial={{ opacity: 0, y: reduced ? 0 : 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration }}
              className="min-h-full"
            >
              <Routes location={location}>
                <Route path="/" element={<Home />} />
                <Route path="/library" element={<Library />} />
                <Route path="/game/:id" element={<GameDetail />} />
                <Route path="/stats" element={<Stats />} />
                <Route path="/settings" element={<Settings />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </motion.div>
          </AnimatePresence>
        </main>
        {searchOpen && <SearchPalette onClose={() => setSearchOpen(false)} />}
        <Toasts />
      </div>
    </MotionConfig>
  );
}

const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } });

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <HashRouter>
        <Shell />
      </HashRouter>
    </QueryClientProvider>
  );
}

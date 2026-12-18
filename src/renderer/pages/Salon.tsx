import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Gamepad2,
  Heart,
  Info,
  Layers,
  LogOut,
  Menu as MenuIcon,
  Play,
  RefreshCw,
  ShieldCheck,
  Star,
  Tv,
  X,
} from 'lucide-react';
import { formatPlaytime } from '@shared/format';
import { groupDuplicateGames } from '@shared/game-groups';
import { isLocalMultiplayer, sortGames } from '@shared/library';
import type { DiagnosticRecordingState, Game, GameBarGuideStatus, TelemetrySnapshot } from '@shared/types';
import { useReducedMotionPref } from '../appearance';
import { setGroupPrimaryOverride, useGameGrouping } from '../game-grouping';
import { api } from '../bridge';
import { ArtImage, CoverArt } from '../components/ArtImage';
import { DiagnosticModal } from '../components/DiagnosticModal';
import { GamepadTesterModal } from '../components/GamepadTesterModal';
import { primaryGameAction } from '../components/GameCover';
import { PLATFORM_NAME, PlatformIcon } from '../components/PlatformBadge';
import { platformColor as colorOf } from '@shared/platforms';
import { SalonHud, collectClientMetricsSample, useFpsMonitor } from '../components/SalonHud';
import { useAction, useLibrary, useToast } from '../hooks';
import { locale, plural, t } from '@shared/i18n';

type SalonTab = 'recent' | 'installed' | 'favorites' | 'party' | 'all';

const TABS: { id: SalonTab; label: string }[] = [
  { id: 'recent', get label() { return t('Récents'); } },
  { id: 'installed', get label() { return t('Installés'); } },
  { id: 'favorites', get label() { return t('Favoris'); } },
  { id: 'party', get label() { return t('Soirée'); } },
  { id: 'all', get label() { return t('Tous'); } },
];

function formatClock(d: Date): string {
  return d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
}

/** N° 77 : Mode salon plein écran 100 % pilotable à la manette pour la télé (Sunshine + Moonlight). */
export default function Salon() {
  const navigate = useNavigate();
  const reduced = useReducedMotionPref();
  const toast = useToast();
  const { data: library } = useLibrary();
  const actions = useAction();
  const { data: salonInfo } = useQuery({
    queryKey: ['salon-info'],
    queryFn: () => api.getSalonInfo(),
    staleTime: 60_000,
    retry: false,
  });

  const [tab, setTab] = useState<SalonTab>('recent');
  const [selectedIndex, setSelectedIndex] = useState(0);

  // Overlays internes (tous 100 % manette, jamais de fenêtre externe ni de sortie vers le bureau)
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmExit, setConfirmExit] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [detailsVersionId, setDetailsVersionId] = useState<string | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const [testerOpen, setTesterOpen] = useState(false);
  const [diagOpen, setDiagOpen] = useState(false);

  const [gameBarStatus, setGameBarStatus] = useState<GameBarGuideStatus | null>(null);
  const [gameBarBusy, setGameBarBusy] = useState(false);

  const [hudOpen, setHudOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem('steammm.salon.hud') === '1';
    } catch {
      return false;
    }
  });
  const [telemetry, setTelemetry] = useState<TelemetrySnapshot | null>(null);
  const [recordingState, setRecordingState] = useState<DiagnosticRecordingState>({
    recording: false,
    startedAt: null,
    category: 'lag',
    sampleCount: 0,
  });
  const [copied, setCopied] = useState(false);
  const [clock, setClock] = useState(() => formatClock(new Date()));

  const cardRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const playBtnRef = useRef<HTMLButtonElement>(null);
  const detailsBtnRef = useRef<HTMLButtonElement>(null);
  const menuBtnRef = useRef<HTMLButtonElement>(null);
  const tabRefs = useRef<Map<SalonTab, HTMLButtonElement>>(new Map());
  const menuPanelRef = useRef<HTMLDivElement>(null);
  const detailsPanelRef = useRef<HTMLDivElement>(null);
  const guidePanelRef = useRef<HTMLDivElement>(null);
  const initialFocusedRef = useRef(false);
  const anyOverlayOpen = menuOpen || detailsOpen || guideOpen || testerOpen || diagOpen;
  const prevOverlayOpenRef = useRef(false);

  const toggleHud = useCallback(() => {
    setHudOpen((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('steammm.salon.hud', next ? '1' : '0');
      } catch {
        // ignoré
      }
      return next;
    });
  }, []);

  const metricsActive = hudOpen || recordingState.recording || diagOpen;
  const fpsStats = useFpsMonitor(metricsActive);
  const fpsRef = useRef(fpsStats);
  fpsRef.current = fpsStats;

  // Synchronise l'état d'enregistrement + statut Xbox Game Bar au montage
  useEffect(() => {
    let alive = true;
    void api.getDiagnosticState().then((s) => alive && setRecordingState(s)).catch(() => undefined);
    void api.getGameBarStatus().then((st) => alive && setGameBarStatus(st)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  // Sonde la télémétrie backend toutes les 2 s seulement quand le HUD ou un enregistrement est actif
  useEffect(() => {
    if (!hudOpen && !recordingState.recording) return;
    let alive = true;
    const poll = () => {
      void api.getTelemetry().then((t) => alive && setTelemetry(t)).catch(() => undefined);
      if (recordingState.recording) {
        void api.getDiagnosticState().then((s) => alive && setRecordingState(s)).catch(() => undefined);
      }
    };
    poll();
    const id = window.setInterval(poll, 2_000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [hudOpen, recordingState.recording]);

  // Envoie les métriques FPS/manettes au backend pendant un enregistrement d'incident
  useEffect(() => {
    if (!recordingState.recording) return;
    const id = window.setInterval(() => {
      void api.pushDiagnosticSample(collectClientMetricsSample('/salon', fpsRef.current)).catch(() => undefined);
    }, 1_500);
    return () => window.clearInterval(id);
  }, [recordingState.recording]);

  // Horloge en direct
  useEffect(() => {
    const id = window.setInterval(() => setClock(formatClock(new Date())), 15_000);
    return () => window.clearInterval(id);
  }, []);

  // Passe en plein écran à l'entrée du mode salon
  useEffect(() => {
    void api.setFullScreen(true).catch(() => undefined);
  }, []);

  const exitSalon = useCallback(() => {
    void api.setFullScreen(false).catch(() => undefined);
    navigate('/');
  }, [navigate]);

  const grouping = useGameGrouping();
  const grouped = useMemo(
    () => groupDuplicateGames((library?.games ?? []).filter((g) => !g.hidden), grouping),
    [library?.games, grouping],
  );
  const visibleGames = grouped.games;

  const list = useMemo(() => {
    const byRecent = sortGames(visibleGames, 'recent');
    switch (tab) {
      case 'recent': {
        const played = byRecent.filter((g) => g.lastPlayed !== null);
        return played.length > 0 ? played.slice(0, 24) : byRecent.slice(0, 24);
      }
      case 'installed':
        return byRecent.filter((g) => g.installed);
      case 'favorites':
        return byRecent.filter((g) => g.favorite);
      case 'party':
        return byRecent.filter(isLocalMultiplayer);
      case 'all':
        return sortGames(visibleGames, 'name');
    }
  }, [visibleGames, tab]);

  const safeIndex = list.length > 0 ? Math.min(selectedIndex, list.length - 1) : 0;
  const current: Game | null = list[safeIndex] ?? null;
  const currentGroup = current ? grouped.byPrimaryId.get(current.id) ?? null : null;

  // Jeu affiché dans la modale « Détails du jeu » (supporte le changement de version sur place)
  const detailGame: Game | null = useMemo(() => {
    if (!current) return null;
    if (detailsVersionId && currentGroup) {
      const found = currentGroup.versions.find((v) => v.id === detailsVersionId);
      if (found) return found;
    }
    return current;
  }, [current, currentGroup, detailsVersionId]);

  const focusActiveCarouselCard = useCallback(() => {
    if (current) {
      const card = cardRefs.current.get(current.id);
      if (card) {
        card.focus({ preventScroll: true });
        return;
      }
    }
    tabRefs.current.get(tab)?.focus({ preventScroll: true });
  }, [current, tab]);

  // Focus initial sur la première jaquette pour pouvoir jouer immédiatement avec ✕ / A ou flèches
  useEffect(() => {
    if (initialFocusedRef.current || !current) return;
    const el = cardRefs.current.get(current.id);
    if (el) {
      initialFocusedRef.current = true;
      el.focus({ preventScroll: true });
    }
  }, [current]);

  // Restaure toujours le focus sur le carrousel quand un overlay se ferme
  useEffect(() => {
    if (prevOverlayOpenRef.current && !anyOverlayOpen) {
      window.setTimeout(() => focusActiveCarouselCard(), 0);
    }
    prevOverlayOpenRef.current = anyOverlayOpen;
  }, [anyOverlayOpen, focusActiveCarouselCard]);

  // Auto-focus dans Menu rapide Salon / Détails du jeu / Guide TV à l'ouverture
  useEffect(() => {
    if (menuOpen) {
      const first = menuPanelRef.current?.querySelector<HTMLButtonElement>('button:not([disabled])');
      first?.focus({ preventScroll: true });
    }
  }, [menuOpen, confirmExit]);

  useEffect(() => {
    if (detailsOpen) {
      const first = detailsPanelRef.current?.querySelector<HTMLButtonElement>('[data-nav-default], button:not([disabled])');
      first?.focus({ preventScroll: true });
    }
  }, [detailsOpen]);

  useEffect(() => {
    if (guideOpen) {
      const first = guidePanelRef.current?.querySelector<HTMLButtonElement>('[data-nav-default], button:not([disabled])');
      first?.focus({ preventScroll: true });
    }
  }, [guideOpen]);

  // Centre la jaquette sélectionnée dans le carrousel
  useEffect(() => {
    if (!current) return;
    const el = cardRefs.current.get(current.id);
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ inline: 'center', block: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
    }
  }, [current, reduced]);

  const launchGame = useCallback(
    (game: Game | null) => {
      if (!game) return;
      const { action } = primaryGameAction(game);
      void actions[action](game.id);
    },
    [actions],
  );

  const openDetails = useCallback(() => {
    if (!current) return;
    setMenuOpen(false);
    setConfirmExit(false);
    setGuideOpen(false);
    setDetailsVersionId(current.id);
    setDetailsOpen(true);
  }, [current]);

  const openQuickMenu = useCallback(() => {
    setDetailsOpen(false);
    setGuideOpen(false);
    setConfirmExit(false);
    setMenuOpen(true);
  }, []);

  const toggleGameBar = async () => {
    if (!gameBarStatus?.supported || gameBarBusy) return;
    setGameBarBusy(true);
    try {
      const next = await api.setGameBarDisabled(!gameBarStatus.disabled);
      setGameBarStatus(next);
      toast(
        next.disabled
          ? t('Xbox Game Bar désactivée sur le bouton PS / Xbox')
          : t('Xbox Game Bar réactivée sur le bouton PS / Xbox'),
      );
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e));
    } finally {
      setGameBarBusy(false);
    }
  };

  // Événements manette globaux : bouton PS (#16) / Options (#9) → Menu rapide Salon, bouton △ (#3) → Détails
  useEffect(() => {
    const onSalonMenu = () => {
      if (testerOpen || diagOpen) return;
      if (menuOpen) {
        setMenuOpen(false);
        setConfirmExit(false);
      } else {
        openQuickMenu();
      }
    };
    const onSalonDetails = () => {
      if (testerOpen || diagOpen || menuOpen || guideOpen) return;
      if (detailsOpen) setDetailsOpen(false);
      else openDetails();
    };
    window.addEventListener('steammm:salon-menu', onSalonMenu);
    window.addEventListener('steammm:salon-details', onSalonDetails);
    return () => {
      window.removeEventListener('steammm:salon-menu', onSalonMenu);
      window.removeEventListener('steammm:salon-details', onSalonDetails);
    };
  }, [testerOpen, diagOpen, menuOpen, guideOpen, detailsOpen, openQuickMenu, openDetails]);

  // Navigation dédiée manette + clavier (0 impasse, 0 sortie accidentelle)
  useEffect(() => {
    const moveInsideContainer = (container: HTMLElement | null, dir: 1 | -1) => {
      if (!container) return;
      const buttons = [...container.querySelectorAll<HTMLButtonElement>('button:not([disabled])')];
      if (buttons.length === 0) return;
      const idx = buttons.indexOf(document.activeElement as HTMLButtonElement);
      const nextIdx = idx === -1 ? 0 : (idx + dir + buttons.length) % buttons.length;
      buttons[nextIdx]?.focus({ preventScroll: true });
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === 'F3') {
        e.preventDefault();
        toggleHud();
        return;
      }
      // Les modales enfants gèrent leurs propres touches
      if (testerOpen || diagOpen) return;

      // Navigation interne aux overlays de Salon (Menu rapide / Détails / Guide TV)
      if (menuOpen || detailsOpen || guideOpen) {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          if (menuOpen) {
            if (confirmExit) setConfirmExit(false);
            else setMenuOpen(false);
          } else if (detailsOpen) {
            setDetailsOpen(false);
          } else if (guideOpen) {
            setGuideOpen(false);
          }
          return;
        }
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault();
          const panel = menuOpen ? menuPanelRef.current : detailsOpen ? detailsPanelRef.current : guidePanelRef.current;
          const dir = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1;
          moveInsideContainer(panel, dir);
        }
        return;
      }

      // Touche ○ / B / Échap sur l'écran principal du Salon :
      // depuis le bandeau ou les actions → retour au carrousel ; depuis le carrousel → ouvre le Menu rapide (jamais quitter par accident)
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        const active = document.activeElement;
        const inCarousel = Boolean(active && active.closest('[data-salon-carousel]'));
        if (!inCarousel && list.length > 0) {
          focusActiveCarouselCard();
        } else {
          openQuickMenu();
        }
        return;
      }

      // L1 / R1 : changer d'onglet catégorie
      if (e.key === 'PageUp' || e.key === 'PageDown') {
        e.preventDefault();
        const dir = e.key === 'PageDown' ? 1 : -1;
        setTab((prev) => {
          const i = TABS.findIndex((t) => t.id === prev);
          return TABS[(i + dir + TABS.length) % TABS.length].id;
        });
        setSelectedIndex(0);
        return;
      }

      const active = document.activeElement;
      const inHeader = Boolean(active && active.closest('[data-salon-header]'));
      const inActions = Boolean(active && active.closest('[data-salon-actions]'));
      const inCarousel = Boolean(active && active.closest('[data-salon-carousel]'));

      // Garde-fou : si le focus s'est perdu sur body, la première flèche le remet sur le carrousel
      if (!inHeader && !inActions && !inCarousel && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        e.preventDefault();
        focusActiveCarouselCard();
        return;
      }

      if (e.key === 'ArrowUp') {
        if (inCarousel) {
          e.preventDefault();
          if (playBtnRef.current) playBtnRef.current.focus({ preventScroll: true });
          else tabRefs.current.get(tab)?.focus({ preventScroll: true });
          return;
        }
        if (inActions) {
          e.preventDefault();
          tabRefs.current.get(tab)?.focus({ preventScroll: true });
          return;
        }
      }

      if (e.key === 'ArrowDown') {
        if (inHeader) {
          e.preventDefault();
          if (playBtnRef.current) playBtnRef.current.focus({ preventScroll: true });
          else focusActiveCarouselCard();
          return;
        }
        if (inActions) {
          e.preventDefault();
          focusActiveCarouselCard();
          return;
        }
      }

      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        const dir = e.key === 'ArrowRight' ? 1 : -1;
        if (inHeader) {
          e.preventDefault();
          const headerEl = active?.closest('[data-salon-header]') as HTMLElement | null;
          moveInsideContainer(headerEl, dir);
          return;
        }
        if (inActions) {
          e.preventDefault();
          const actionsEl = active?.closest('[data-salon-actions]') as HTMLElement | null;
          moveInsideContainer(actionsEl, dir);
          return;
        }
        if (list.length === 0) return;
        e.preventDefault();
        const nextIdx = Math.max(0, Math.min(list.length - 1, safeIndex + dir));
        setSelectedIndex(nextIdx);
        const target = list[nextIdx];
        if (target) cardRefs.current.get(target.id)?.focus({ preventScroll: true });
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [
    menuOpen,
    confirmExit,
    detailsOpen,
    guideOpen,
    testerOpen,
    diagOpen,
    toggleHud,
    list,
    safeIndex,
    tab,
    focusActiveCarouselCard,
    openQuickMenu,
  ]);

  const copyLaunchCommand = async () => {
    const cmd = salonInfo?.launchCommand;
    if (!cmd) return;
    try {
      await navigator.clipboard.writeText(cmd);
      setCopied(true);
      toast(t('Commande copiée pour Sunshine'));
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      toast(t('Impossible de copier automatiquement.'));
    }
  };

  const primary = current ? primaryGameAction(current) : null;
  const PrimaryIcon = primary?.action === 'play' ? Play : primary?.action === 'update' ? RefreshCw : Download;
  const platformColor = current ? colorOf(current.platform) : 'var(--epic)';

  const detailPrimary = detailGame ? primaryGameAction(detailGame) : null;
  const DetailPrimaryIcon = detailPrimary?.action === 'play' ? Play : detailPrimary?.action === 'update' ? RefreshCw : Download;

  return (
    <div className="relative flex h-screen w-screen flex-col overflow-hidden bg-bg text-text select-none">
      {/* Fond immersif du jeu sélectionné */}
      {current && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
          <ArtImage
            key={current.id}
            srcs={[current.art.hero, current.art.header, current.art.cover]}
            alt=""
            fallback={<div className="h-full w-full bg-surface" />}
            className="h-full w-full scale-105 object-cover opacity-45 blur-[10px] transition-opacity duration-300"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-bg via-bg/85 to-bg/55" />
          <div className="absolute inset-0 bg-gradient-to-r from-bg/95 via-bg/60 to-transparent" />
        </div>
      )}

      {/* Bandeau supérieur console épuré (10-foot UI) */}
      <header
        data-salon-header
        className="relative z-10 flex flex-wrap items-center justify-between gap-4 px-10 pt-7 pb-4 short:pt-4 short:pb-2"
      >
        <div className="flex flex-wrap items-center gap-6">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-accent text-on-accent">
              <Tv size={22} aria-hidden />
            </span>
            <div className="flex flex-col">
              <span className="font-display text-xl font-extrabold leading-tight tracking-tight">ArcadeX</span>
              <span className="text-xs font-semibold uppercase tracking-[0.14em] text-accent-ink">{t('Mode salon')}</span>
            </div>
          </div>

          <nav aria-label={t('Catégories du mode salon')} className="flex flex-wrap items-center gap-2">
            {TABS.map((t) => {
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  ref={(el) => {
                    if (el) tabRefs.current.set(t.id, el);
                    else tabRefs.current.delete(t.id);
                  }}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setTab(t.id);
                    setSelectedIndex(0);
                  }}
                  className={`cursor-pointer rounded-full px-5 py-2.5 text-base font-bold outline-none transition-colors focus:ring-4 focus:ring-accent ${
                    active
                      ? 'bg-accent text-on-accent shadow-lg'
                      : 'bg-surface/75 text-soft hover:bg-surface hover:text-text'
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-3">
          {recordingState.recording && (
            <button
              type="button"
              onClick={() => setDiagOpen(true)}
              className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-red-400/60 bg-red-500/20 px-4 py-2.5 text-sm font-extrabold text-red-400 outline-none focus:ring-4 focus:ring-accent"
            >
              <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-red-400" aria-hidden />
              {t('REC · Arrêter')}
            </button>
          )}
          <span className="rounded-full bg-surface/75 px-4 py-2 font-display text-lg font-bold tabular-nums text-text">
            {clock}
          </span>
          <button
            ref={menuBtnRef}
            type="button"
            aria-label={t('Ouvrir le menu salon')}
            onClick={openQuickMenu}
            className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-fg/15 bg-surface/85 px-5 py-2.5 text-base font-extrabold text-text outline-none hover:border-accent/60 focus:ring-4 focus:ring-accent"
          >
            <MenuIcon size={18} aria-hidden />
            {t('Menu')}
          </button>
        </div>
      </header>

      {/* Zone centrale : jeu en vedette */}
      <section aria-live="polite" className="relative z-10 flex min-h-0 flex-1 flex-col justify-center px-12 py-4 short:py-2">
        {current ? (
          <div className="flex max-w-3xl flex-col gap-5 short:gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <span
                className="inline-flex items-center gap-2 rounded-full bg-surface/85 px-3.5 py-1.5 text-sm font-bold backdrop-blur-sm"
                style={{ color: platformColor }}
              >
                <PlatformIcon platform={current.platform} size={16} />
                {PLATFORM_NAME[current.platform]}
              </span>
              {current.installed && (
                <span className="rounded-full bg-recent/20 px-3.5 py-1.5 text-sm font-bold text-recent">
                  {t('Installé')}
                </span>
              )}
              {currentGroup && currentGroup.versions.length > 1 && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-accent/20 px-3.5 py-1.5 text-sm font-bold text-accent-ink">
                  <Layers size={14} aria-hidden />
                  {plural(currentGroup.versions.length, '{n} version', '{n} versions')}
                </span>
              )}
              {(current.playtimeMinutes ?? 0) > 0 && (
                <span className="rounded-full bg-surface/80 px-3.5 py-1.5 text-sm font-semibold text-soft tabular-nums">
                  {formatPlaytime(current.playtimeMinutes)}
                </span>
              )}
              {(current.meta?.genres ?? []).slice(0, 3).map((g) => (
                <span key={g} className="rounded-full bg-surface/70 px-3 py-1 text-sm text-subtle">
                  {g}
                </span>
              ))}
            </div>

            <h1 className="m-0 line-clamp-2 font-display text-4xl font-extrabold leading-[1.08] tracking-tight text-text lg:text-6xl short:text-4xl">
              {current.title}
            </h1>

            {current.meta?.description && (
              <p className="m-0 line-clamp-2 max-w-2xl text-lg leading-relaxed text-soft short:line-clamp-1 short:text-base">
                {current.meta.description}
              </p>
            )}

            <div data-salon-actions className="flex flex-wrap items-center gap-4 pt-2 short:pt-0">
              {primary && (
                <button
                  ref={playBtnRef}
                  type="button"
                  data-nav-default
                  onClick={() => launchGame(current)}
                  className="inline-flex h-14 short:h-12 cursor-pointer items-center gap-3 rounded-full bg-accent px-8 text-lg font-extrabold text-on-accent shadow-[0_14px_36px_rgba(0,0,0,.45)] outline-none transition-transform hover:scale-[1.03] focus:ring-4 focus:ring-fg"
                >
                  <PrimaryIcon size={22} aria-hidden />
                  {primary.label}
                </button>
              )}
              <button
                ref={detailsBtnRef}
                type="button"
                onClick={openDetails}
                className="inline-flex h-14 short:h-12 cursor-pointer items-center gap-2.5 rounded-full border border-fg/20 bg-surface/80 px-6 text-base font-bold text-text backdrop-blur-sm outline-none hover:border-accent/50 focus:ring-4 focus:ring-accent"
              >
                <Info size={19} aria-hidden />
                {t('Détails (△)')}
              </button>
            </div>
          </div>
        ) : (
          <div className="flex max-w-xl flex-col gap-3">
            <h1 className="m-0 font-display text-4xl font-extrabold">{t('Aucun jeu dans cette catégorie')}</h1>
            <p className="m-0 text-lg text-subtle">
              {t('Change de catégorie avec L1 / R1 ou sélectionne « Tous » en haut de l’écran.')}
            </p>
          </div>
        )}
      </section>

      {/* Carrousel géant en bas */}
      <section data-salon-carousel aria-label={t('Jeux du mode salon')} className="relative z-10 px-12 pb-3">
        <div className="relative">
          <div className="-mx-6 flex items-end gap-6 overflow-x-auto px-6 pt-8 pb-5 short:gap-4 short:pt-5 short:pb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {list.map((g, i) => {
              const selected = i === safeIndex;
              return (
                <button
                  key={g.id}
                  ref={(el) => {
                    if (el) cardRefs.current.set(g.id, el);
                    else cardRefs.current.delete(g.id);
                  }}
                  type="button"
                  data-focus-card
                  aria-current={selected ? 'true' : undefined}
                  onFocus={() => setSelectedIndex(i)}
                  onMouseEnter={() => setSelectedIndex(i)}
                  onClick={() => {
                    if (selected) launchGame(current);
                    else setSelectedIndex(i);
                  }}
                  className={`group relative flex w-[182px] shrink-0 cursor-pointer flex-col gap-3 rounded-[20px] text-left outline-none transition-all duration-200 sm:w-[204px] short:w-[132px] short:gap-2 ${
                    selected
                      ? 'z-10 -translate-y-2 scale-[1.05]'
                      : 'opacity-70 hover:opacity-100'
                  }`}
                >
                  <div
                    className={`cover-frame relative aspect-[2/3] w-full overflow-hidden rounded-[20px] bg-surface transition-shadow duration-200 ${
                      selected
                        ? 'shadow-[0_0_0_3px_var(--bg),0_0_0_6px_var(--accent),0_22px_50px_rgba(0,0,0,.75)]'
                        : 'ring-1 ring-fg/15'
                    }`}
                  >
                    <CoverArt game={g} />
                  </div>
                  <span className={`truncate px-1 text-sm font-bold transition-colors ${selected ? 'text-text' : 'text-subtle'}`}>
                    {g.title}
                  </span>
                </button>
              );
            })}
          </div>
          <div
            aria-hidden
            className="pointer-events-none absolute inset-y-0 -right-6 w-24"
            style={{ background: 'linear-gradient(270deg, var(--bg) 0%, transparent 100%)' }}
          />
        </div>
      </section>

      {/* Légende manette en pied d'écran */}
      <footer className="relative z-10 flex flex-wrap items-center justify-between gap-4 border-t border-fg/10 bg-bg/75 px-10 py-3 text-sm text-subtle backdrop-blur-md">
        <div className="flex flex-wrap items-center gap-5">
          <span className="inline-flex items-center gap-2 font-semibold text-text">
            <Gamepad2 size={16} className="text-accent-ink" aria-hidden />
            {t('Manette prête')}
          </span>
          <span><strong className="text-text">✕ / A</strong> {' '}{t('Jouer')}</span>
          <span><strong className="text-text">△ / Y</strong> {' '}{t('Détails')}</span>
          <span><strong className="text-text">← →</strong> {' '}{t('Choisir un jeu')}</span>
          <span><strong className="text-text">L1 / R1</strong> {' '}{t('Catégories')}</span>
          <span><strong className="text-text">{t('PS / Options / ○')}</strong> {' '}{t('Menu salon')}</span>
        </div>
        <span className="text-xs text-muted">
          {plural(list.length, '{n} jeu', '{n} jeux')}
        </span>
      </footer>

      {/* Menu rapide Salon (tiroir console 100 % manette) */}
      {menuOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-end bg-bg/80 p-6 backdrop-blur-md"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) {
              setMenuOpen(false);
              setConfirmExit(false);
            }
          }}
        >
          <div
            ref={menuPanelRef}
            role="dialog"
            aria-modal="true"
            aria-label={t('Menu rapide Salon')}
            className="flex max-h-[92vh] w-full max-w-md flex-col gap-4 overflow-y-auto rounded-[28px] border border-fg/15 bg-popover p-7 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-accent/15 text-accent-ink">
                  <Tv size={22} aria-hidden />
                </span>
                <div>
                  <h2 className="m-0 font-display text-2xl font-extrabold">{t('Menu salon')}</h2>
                  <p className="m-0 text-xs text-subtle">{t('↑ ↓ Naviguer · ✕ Choisir · ○ Fermer')}</p>
                </div>
              </div>
              <button
                type="button"
                aria-label={t('Fermer le menu salon')}
                onClick={() => {
                  setMenuOpen(false);
                  setConfirmExit(false);
                }}
                className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-fg/15 bg-surface text-text outline-none hover:bg-fg/15 focus:ring-4 focus:ring-accent"
              >
                <X size={18} />
              </button>
            </div>

            {confirmExit ? (
              <div className="flex flex-col gap-4 rounded-2xl border border-fg/12 bg-surface p-5">
                <div className="flex flex-col gap-1">
                  <span className="text-lg font-extrabold text-text">{t('Quitter le Mode salon ?')}</span>
                  <span className="text-sm text-subtle">
                    {t('ArcadeX repassera en mode bureau PC fenêtré.')}
                  </span>
                </div>
                <div className="flex flex-col gap-2.5">
                  <button
                    type="button"
                    onClick={exitSalon}
                    className="inline-flex h-13 w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-red-500 px-5 text-base font-extrabold text-on-danger outline-none focus:ring-4 focus:ring-fg"
                  >
                    <LogOut size={18} aria-hidden />
                    {t('Confirmer (retour au bureau PC)')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmExit(false)}
                    className="inline-flex h-13 w-full cursor-pointer items-center justify-center gap-2 rounded-2xl border border-fg/15 bg-surface-2 px-5 text-base font-bold text-text outline-none focus:ring-4 focus:ring-accent"
                  >
                    {t('Rester en Mode salon')}
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-2.5">
                <button
                  type="button"
                  aria-pressed={hudOpen}
                  onClick={toggleHud}
                  className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-fg/12 bg-surface px-5 py-4 text-left outline-none hover:border-accent/60 focus:ring-4 focus:ring-accent"
                >
                  <span className="flex items-center gap-3">
                    <Activity size={20} className="text-accent-ink" aria-hidden />
                    <span className="flex flex-col">
                      <span className="text-base font-extrabold text-text">{t('Stats TV en direct')}</span>
                      <span className="text-xs text-subtle">{t('FPS, latence, résolution, CPU/GPU')}</span>
                    </span>
                  </span>
                  <span
                    className={`rounded-full px-3 py-1 text-xs font-extrabold ${
                      hudOpen ? 'bg-accent text-on-accent' : 'bg-fg/10 text-subtle'
                    }`}
                  >
                    {hudOpen ? t('Activé') : t('Désactivé')}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setTesterOpen(true);
                  }}
                  className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-fg/12 bg-surface px-5 py-4 text-left outline-none hover:border-accent/60 focus:ring-4 focus:ring-accent"
                >
                  <span className="flex items-center gap-3">
                    <Gamepad2 size={20} className="text-accent-ink" aria-hidden />
                    <span className="flex flex-col">
                      <span className="text-base font-extrabold text-text">{t('Test manette & latence')}</span>
                      <span className="text-xs text-subtle">{t('Sticks, gâchettes, vibrations et réactivité')}</span>
                    </span>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setDiagOpen(true);
                  }}
                  className={`flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border px-5 py-4 text-left outline-none focus:ring-4 focus:ring-accent ${
                    recordingState.recording
                      ? 'border-red-400/60 bg-red-500/15'
                      : 'border-fg/12 bg-surface hover:border-accent/60'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    {recordingState.recording ? (
                      <span className="h-3.5 w-3.5 animate-pulse rounded-full bg-red-400" aria-hidden />
                    ) : (
                      <AlertTriangle size={20} className="text-accent-ink" aria-hidden />
                    )}
                    <span className="flex flex-col">
                      <span className="text-base font-extrabold text-text">
                        {recordingState.recording ? t('Arrêter l’enregistrement ● REC') : t('Signaler un problème')}
                      </span>
                      <span className="text-xs text-subtle">{t('Enregistrer un rapport détaillé pour déboguer')}</span>
                    </span>
                  </span>
                </button>

                {gameBarStatus?.supported && (
                  <button
                    type="button"
                    disabled={gameBarBusy}
                    onClick={() => void toggleGameBar()}
                    className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-fg/12 bg-surface px-5 py-4 text-left outline-none hover:border-accent/60 focus:ring-4 focus:ring-accent disabled:opacity-60"
                  >
                    <span className="flex items-center gap-3">
                      <ShieldCheck size={20} className="text-accent-ink" aria-hidden />
                      <span className="flex flex-col">
                        <span className="text-base font-extrabold text-text">{t('Bouton PS : bloquer Game Bar')}</span>
                        <span className="text-xs text-subtle">{t('Empêche Xbox Game Bar d’apparaître en jeu')}</span>
                      </span>
                    </span>
                    <span
                      className={`shrink-0 rounded-full px-3 py-1 text-xs font-extrabold ${
                        gameBarStatus.disabled ? 'bg-recent/20 text-recent' : 'bg-fg/10 text-subtle'
                      }`}
                    >
                      {gameBarStatus.disabled ? t('Bloqué ✓') : t('Actif')}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setGuideOpen(true);
                  }}
                  className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-fg/12 bg-surface px-5 py-4 text-left outline-none hover:border-accent/60 focus:ring-4 focus:ring-accent"
                >
                  <span className="flex items-center gap-3">
                    <Tv size={20} className="text-accent-ink" aria-hidden />
                    <span className="flex flex-col">
                      <span className="text-base font-extrabold text-text">{t('Guide TV & raccourcis')}</span>
                      <span className="text-xs text-subtle">{t('Sunshine, Moonlight et réglages manette')}</span>
                    </span>
                  </span>
                </button>

                <div className="my-1 h-px bg-fg/10" />

                <button
                  type="button"
                  onClick={() => setConfirmExit(true)}
                  className="flex w-full cursor-pointer items-center gap-3 rounded-2xl border border-fg/12 bg-surface px-5 py-4 text-left text-soft outline-none hover:border-red-400/50 hover:text-text focus:ring-4 focus:ring-accent"
                >
                  <LogOut size={20} aria-hidden />
                  <span className="flex flex-col">
                    <span className="text-base font-extrabold">{t('Quitter le Mode salon')}</span>
                    <span className="text-xs text-subtle">{t('Revenir à l’interface bureau PC')}</span>
                  </span>
                </button>
              </div>
            )}

            {gameBarStatus?.supported && !confirmExit && (
              <p className="m-0 rounded-xl border border-fg/10 bg-surface-2/60 px-3.5 py-2.5 text-xs leading-relaxed text-subtle">
                <strong className="text-text">{t('Astuce bouton PS dans un jeu Steam :')}</strong> {' '}{t('si le menu Steam s’ouvre encore, désactive « Le bouton Guide active Steam » dans Steam › Paramètres › Contrôleur.')}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Détails du jeu en overlay interne (sans jamais quitter le Mode salon !) */}
      {detailsOpen && detailGame && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-bg/85 p-6 backdrop-blur-md"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setDetailsOpen(false);
          }}
        >
          <div
            ref={detailsPanelRef}
            role="dialog"
            aria-modal="true"
            aria-label={t('Détails de {title}', { title: detailGame.title })}
            className="flex max-h-[88vh] w-full max-w-3xl flex-col gap-6 overflow-y-auto rounded-[28px] border border-fg/15 bg-popover p-7 shadow-2xl"
          >
            <div className="flex flex-col gap-6 sm:flex-row">
              <div className="aspect-[2/3] w-40 shrink-0 overflow-hidden rounded-2xl bg-surface ring-1 ring-fg/15">
                <CoverArt game={detailGame} />
              </div>

              <div className="flex min-w-0 flex-1 flex-col gap-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="inline-flex items-center gap-1.5 rounded-full bg-surface px-3 py-1 text-xs font-bold"
                      style={{ color: colorOf(detailGame.platform) }}
                    >
                      <PlatformIcon platform={detailGame.platform} size={14} />
                      {PLATFORM_NAME[detailGame.platform]}
                    </span>
                    {detailGame.installed && (
                      <span className="rounded-full bg-recent/20 px-3 py-1 text-xs font-bold text-recent">{t('Installé')}</span>
                    )}
                    {(detailGame.playtimeMinutes ?? 0) > 0 && (
                      <span className="rounded-full bg-surface px-3 py-1 text-xs font-semibold text-soft tabular-nums">
                        {formatPlaytime(detailGame.playtimeMinutes)}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    aria-label={t('Fermer les détails du jeu')}
                    onClick={() => setDetailsOpen(false)}
                    className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-full border border-fg/15 bg-surface text-text outline-none hover:bg-fg/15 focus:ring-4 focus:ring-accent"
                  >
                    <X size={18} />
                  </button>
                </div>

                <h2 className="m-0 font-display text-3xl font-extrabold leading-tight text-text">{detailGame.title}</h2>

                {detailGame.meta?.genres && detailGame.meta.genres.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {detailGame.meta.genres.slice(0, 5).map((genre) => (
                      <span key={genre} className="rounded-full bg-surface px-3 py-1 text-xs text-subtle">
                        {genre}
                      </span>
                    ))}
                  </div>
                )}

                {detailGame.meta?.description && (
                  <p className="m-0 text-sm leading-relaxed text-soft">{detailGame.meta.description}</p>
                )}
              </div>
            </div>

            {/* Sélecteur de version / plateforme si le jeu est regroupé */}
            {currentGroup && currentGroup.versions.length > 1 && (
              <div className="flex flex-col gap-2 rounded-2xl border border-fg/10 bg-surface p-4">
                <span className="text-xs font-bold uppercase tracking-wider text-subtle">
                  {t('Versions disponibles ({length})', { length: currentGroup.versions.length })}
                </span>
                <div className="flex flex-wrap gap-2">
                  {currentGroup.versions.map((ver) => {
                    const active = ver.id === detailGame.id;
                    return (
                      <button
                        key={ver.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          // Consultation seulement : la version principale par défaut ne change
                          // que par le bouton explicite ci-dessous, comme sur la fiche bureau.
                          setDetailsVersionId(ver.id);
                        }}
                        className={`inline-flex cursor-pointer items-center gap-2 rounded-full border px-4 py-2 text-sm font-bold outline-none focus:ring-4 focus:ring-accent ${
                          active
                            ? 'border-accent bg-accent text-on-accent'
                            : 'border-fg/15 bg-surface-2 text-text hover:border-accent/50'
                        }`}
                      >
                        <PlatformIcon platform={ver.platform} size={14} />
                        <span>{ver.title}</span>
                        {(ver.playtimeMinutes ?? 0) > 0 && (
                          <span className="text-xs opacity-80">({formatPlaytime(ver.playtimeMinutes)})</span>
                        )}
                      </button>
                    );
                  })}
                </div>
                {detailGame.id === currentGroup.primary.id ? (
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-subtle">
                    <Star size={12} aria-hidden />
                    {t('Version principale')}
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setGroupPrimaryOverride(currentGroup.key, detailGame.id);
                      toast(t('Version mise en avant par défaut'));
                    }}
                    className="inline-flex cursor-pointer items-center gap-1.5 self-start rounded-full border border-fg/15 bg-surface-2 px-3.5 py-1.5 text-xs font-bold text-text outline-none hover:border-accent/50 focus:ring-4 focus:ring-accent"
                  >
                    <Star size={12} aria-hidden />
                    {t('Mettre en avant par défaut')}
                  </button>
                )}
              </div>
            )}

            {/* Actions 100 % manette */}
            <div className="flex flex-wrap items-center gap-3">
              {detailPrimary && (
                <button
                  type="button"
                  data-nav-default
                  onClick={() => {
                    setDetailsOpen(false);
                    launchGame(detailGame);
                  }}
                  className="inline-flex h-13 cursor-pointer items-center gap-2.5 rounded-full bg-accent px-7 text-base font-extrabold text-on-accent outline-none focus:ring-4 focus:ring-fg"
                >
                  <DetailPrimaryIcon size={20} aria-hidden />
                  {detailPrimary.label}
                </button>
              )}
              <button
                type="button"
                aria-pressed={detailGame.favorite}
                onClick={() => {
                  const nextFav = !detailGame.favorite;
                  void api
                    .setFavorite(detailGame.id, nextFav)
                    .then(() => toast(nextFav ? t('Ajouté aux favoris') : t('Retiré des favoris')))
                    .catch((e) => toast(e instanceof Error ? e.message : String(e)));
                }}
                className={`inline-flex h-13 cursor-pointer items-center gap-2 rounded-full border px-6 text-base font-bold outline-none focus:ring-4 focus:ring-accent ${
                  detailGame.favorite
                    ? 'border-accent bg-accent/20 text-accent-ink'
                    : 'border-fg/15 bg-surface text-text hover:border-accent/50'
                }`}
              >
                <Heart size={18} fill={detailGame.favorite ? 'currentColor' : 'none'} aria-hidden />
                {detailGame.favorite ? t('Retirer des favoris') : t('Ajouter aux favoris')}
              </button>
              <button
                type="button"
                onClick={() => setDetailsOpen(false)}
                className="inline-flex h-13 cursor-pointer items-center gap-2 rounded-full border border-fg/15 bg-surface px-6 text-base font-bold text-soft outline-none hover:text-text focus:ring-4 focus:ring-accent"
              >
                {t('Fermer (○)')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modale Guide TV (100 % interne au Mode salon : aucun lien navigateur externe ne vole le focus !) */}
      {guideOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-bg/85 p-6 backdrop-blur-md"
          onMouseDown={(e) => e.target === e.currentTarget && setGuideOpen(false)}
        >
          <div
            ref={guidePanelRef}
            role="dialog"
            aria-modal="true"
            aria-label={t('Guide TV et raccourcis (Sunshine + Moonlight)')}
            className="flex max-h-[88vh] w-full max-w-2xl flex-col gap-5 overflow-y-auto rounded-[28px] border border-fg/15 bg-popover p-7 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-accent/15 text-accent-ink">
                  <Tv size={22} aria-hidden />
                </span>
                <div>
                  <h2 className="m-0 font-display text-2xl font-extrabold">{t('Guide TV (Sunshine + Moonlight)')}</h2>
                  <p className="m-0 text-sm text-subtle">{t('Tout piloter depuis le canapé à la manette')}</p>
                </div>
              </div>
              <button
                type="button"
                aria-label={t('Fermer le guide TV')}
                onClick={() => setGuideOpen(false)}
                className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-fg/15 bg-surface text-text outline-none hover:bg-fg/15 focus:ring-4 focus:ring-accent"
              >
                <X size={18} />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-fg/10 bg-surface p-4">
              <div className="flex items-center gap-2.5">
                <CheckCircle2
                  size={18}
                  className={salonInfo?.sunshineInstalled ? 'text-recent' : 'text-subtle'}
                  aria-hidden
                />
                <span className="text-sm font-semibold text-text">
                  {salonInfo?.sunshineInstalled
                    ? t('Sunshine détecté — bascule automatique en Mode salon activée')
                    : t('Sunshine non détecté sur cet ordinateur')}
                </span>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-muted">
                {t('Commande directe pour Sunshine (Applications › Ajouter)')}
              </span>
              <div className="flex items-center gap-2 rounded-xl border border-fg/12 bg-bg px-3.5 py-2.5">
                <code className="min-w-0 flex-1 truncate font-mono text-xs text-text">
                  {salonInfo?.launchCommand ?? t('"ArcadeX.exe" --salon')}
                </code>
                <button
                  type="button"
                  onClick={() => void copyLaunchCommand()}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-surface px-4 py-2 text-xs font-bold text-text outline-none hover:bg-accent hover:text-on-accent focus:ring-4 focus:ring-accent"
                >
                  {copied ? <Check size={13} aria-hidden /> : <Copy size={13} aria-hidden />}
                  {copied ? t('Copié') : t('Copier')}
                </button>
              </div>
            </div>

            <ol className="m-0 flex list-decimal flex-col gap-2.5 pl-5 text-sm leading-relaxed text-soft">
              <li><strong className="text-text">{t('Ouverture automatique')}</strong> {' '}{t(': dès que Moonlight se connecte, ArcadeX bascule automatiquement en plein écran Mode salon.')}</li>
              <li><strong className="text-text">{t('Bouton PS / Xbox en jeu')}</strong> {' '}{t(': active « Bloquer Game Bar » dans le Menu salon pour éviter qu’un menu Windows bloque ta manette.')}</li>
              <li><strong className="text-text">{t('Stats Moonlight en jeu')}</strong> {' '}{t(': maintiens')}{' '} <code className="rounded bg-fg/10 px-1.5 py-0.5 text-text">L1 + R1 + Create + Options</code> {' '}{t('pour voir les FPS et la latence réseau en jeu.')}</li>
              <li><strong className="text-text">{t('Retour fluide')}</strong> {' '}{t(': quand tu fermes un jeu, ArcadeX reprend automatiquement le premier plan plein écran.')}</li>
            </ol>

            <div className="flex justify-end">
              <button
                type="button"
                data-nav-default
                onClick={() => setGuideOpen(false)}
                className="inline-flex h-12 cursor-pointer items-center gap-2 rounded-full bg-accent px-6 text-sm font-extrabold text-on-accent outline-none focus:ring-4 focus:ring-fg"
              >
                {t('Fermer (○)')}
              </button>
            </div>
          </div>
        </div>
      )}

      {(hudOpen || recordingState.recording) && (
        <SalonHud telemetry={telemetry} fps={fpsStats} recording={recordingState} />
      )}

      {testerOpen && <GamepadTesterModal onClose={() => setTesterOpen(false)} />}

      {diagOpen && (
        <DiagnosticModal
          tvMode
          onClose={() => setDiagOpen(false)}
          recordingState={recordingState}
          onRecordingStateChange={setRecordingState}
          getCurrentSample={() => collectClientMetricsSample('/salon', fpsRef.current)}
        />
      )}
    </div>
  );
}

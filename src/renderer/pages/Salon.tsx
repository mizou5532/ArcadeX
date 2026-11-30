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
  ExternalLink,
  Gamepad2,
  Info,
  LogOut,
  Play,
  RefreshCw,
  Tv,
  X,
} from 'lucide-react';
import { formatPlaytime } from '@shared/format';
import { groupDuplicateGames } from '@shared/game-groups';
import { isLocalMultiplayer, sortGames } from '@shared/library';
import type { DiagnosticRecordingState, Game, TelemetrySnapshot } from '@shared/types';
import { useReducedMotionPref } from '../appearance';
import { useGameGrouping } from '../game-grouping';
import { api } from '../bridge';
import { ArtImage, CoverArt } from '../components/ArtImage';
import { DiagnosticModal } from '../components/DiagnosticModal';
import { GamepadTesterModal } from '../components/GamepadTesterModal';
import { primaryGameAction } from '../components/GameCover';
import { PLATFORM_NAME, PlatformIcon } from '../components/PlatformBadge';
import { SalonHud, collectClientMetricsSample, useFpsMonitor } from '../components/SalonHud';
import { gamePath, useAction, useLibrary, useToast } from '../hooks';
import { actionErrorMessage, emitToast } from '../toast';

type SalonTab = 'recent' | 'installed' | 'favorites' | 'party' | 'all';

const TABS: { id: SalonTab; label: string }[] = [
  { id: 'recent', label: 'Récents' },
  { id: 'installed', label: 'Installés' },
  { id: 'favorites', label: 'Favoris' },
  { id: 'party', label: 'Soirée entre amis' },
  { id: 'all', label: 'Tous' },
];

function formatClock(d: Date): string {
  return d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}

/** N° 77 : Mode salon plein écran pensé pour la télé (Sunshine + Moonlight) et la manette. */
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
  const [guideOpen, setGuideOpen] = useState(false);
  const [testerOpen, setTesterOpen] = useState(false);
  const [diagOpen, setDiagOpen] = useState(false);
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
  const tabRefs = useRef<Map<SalonTab, HTMLButtonElement>>(new Map());
  const initialFocusedRef = useRef(false);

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

  // Synchronise l'état d'enregistrement d'incident au montage
  useEffect(() => {
    let alive = true;
    void api.getDiagnosticState().then((s) => alive && setRecordingState(s)).catch(() => undefined);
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

  // Horloge en direct (mise à jour toutes les 15 s)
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
  const visibleGames = useMemo(
    () => groupDuplicateGames((library?.games ?? []).filter((g) => !g.hidden), grouping).games,
    [library?.games, grouping],
  );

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

  // Focus initial sur la première jaquette pour pouvoir jouer immédiatement avec A ou flèches
  useEffect(() => {
    if (initialFocusedRef.current || !current) return;
    const el = cardRefs.current.get(current.id);
    if (el) {
      initialFocusedRef.current = true;
      el.focus({ preventScroll: true });
    }
  }, [current]);

  // Centre la jaquette sélectionnée dans le carrousel
  useEffect(() => {
    if (!current) return;
    const el = cardRefs.current.get(current.id);
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ inline: 'center', block: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
    }
  }, [current, reduced]);

  const launchCurrent = useCallback(() => {
    if (!current) return;
    const { action } = primaryGameAction(current);
    void actions[action](current.id);
  }, [current, actions]);

  // Navigation dédiée manette + clavier (← → carrousel, ↑ ↓ entre zones, LB/RB onglets, F3 stats TV, Échap/B quitter)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === 'F3') {
        e.preventDefault();
        toggleHud();
        return;
      }
      if (testerOpen || diagOpen) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        if (guideOpen) setGuideOpen(false);
        else exitSalon();
        return;
      }
      if (guideOpen) return;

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

      if (e.key === 'ArrowUp') {
        if (inCarousel && playBtnRef.current) {
          e.preventDefault();
          playBtnRef.current.focus({ preventScroll: true });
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
          else if (current) cardRefs.current.get(current.id)?.focus({ preventScroll: true });
          return;
        }
        if (inActions && current) {
          e.preventDefault();
          cardRefs.current.get(current.id)?.focus({ preventScroll: true });
          return;
        }
      }

      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        if (list.length === 0) return;
        if (inHeader || inActions) return;
        e.preventDefault();
        const dir = e.key === 'ArrowRight' ? 1 : -1;
        const nextIdx = Math.max(0, Math.min(list.length - 1, safeIndex + dir));
        setSelectedIndex(nextIdx);
        const target = list[nextIdx];
        if (target) cardRefs.current.get(target.id)?.focus({ preventScroll: true });
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [guideOpen, testerOpen, diagOpen, toggleHud, exitSalon, list, safeIndex, tab, current]);

  const copyLaunchCommand = async () => {
    const cmd = salonInfo?.launchCommand;
    if (!cmd) return;
    try {
      await navigator.clipboard.writeText(cmd);
      setCopied(true);
      toast('Commande copiée pour Sunshine');
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      toast('Impossible de copier automatiquement : sélectionne le texte.');
    }
  };

  const openUrl = (url: string) => {
    void api.openExternalUrl(url).catch((e) => emitToast(actionErrorMessage(e)));
  };

  const primary = current ? primaryGameAction(current) : null;
  const PrimaryIcon = primary?.action === 'play' ? Play : primary?.action === 'update' ? RefreshCw : Download;
  const platformColor = current?.platform === 'steam' ? 'var(--steam)' : 'var(--epic)';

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

      {/* Bandeau supérieur épuré (10-foot UI) */}
      <header
        data-salon-header
        className="relative z-10 flex flex-wrap items-center justify-between gap-4 px-10 pt-7 pb-4"
      >
        <div className="flex items-center gap-6">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-accent text-on-accent">
              <Tv size={22} aria-hidden />
            </span>
            <div className="flex flex-col">
              <span className="font-display text-xl font-extrabold leading-tight tracking-tight">ArcadeX</span>
              <span className="text-xs font-semibold uppercase tracking-[0.14em] text-accent">Mode salon</span>
            </div>
          </div>

          <nav aria-label="Catégories du mode salon" className="flex items-center gap-2">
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
                  className={`cursor-pointer rounded-full px-5 py-2.5 text-base font-bold transition-colors outline-none focus-visible:ring-4 focus-visible:ring-accent ${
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

        <div className="flex flex-wrap items-center gap-2.5">
          <span className="rounded-full bg-surface/75 px-4 py-2 font-display text-lg font-bold tabular-nums text-text">
            {clock}
          </span>
          <button
            type="button"
            aria-pressed={hudOpen}
            title="Afficher ou masquer les stats en direct (F3)"
            onClick={toggleHud}
            className={`inline-flex cursor-pointer items-center gap-2 rounded-full border px-4 py-2.5 text-sm font-bold outline-none focus-visible:ring-4 focus-visible:ring-accent ${
              hudOpen
                ? 'border-accent bg-accent text-on-accent'
                : 'border-fg/15 bg-surface/80 text-text hover:border-accent/50'
            }`}
          >
            <Activity size={16} aria-hidden />
            Stats TV
          </button>
          <button
            type="button"
            onClick={() => setTesterOpen(true)}
            className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-fg/15 bg-surface/80 px-4 py-2.5 text-sm font-bold text-text outline-none hover:border-accent/50 focus-visible:ring-4 focus-visible:ring-accent"
          >
            <Gamepad2 size={16} aria-hidden />
            Test manette
          </button>
          <button
            type="button"
            onClick={() => setDiagOpen(true)}
            className={`inline-flex cursor-pointer items-center gap-2 rounded-full border px-4 py-2.5 text-sm font-bold outline-none focus-visible:ring-4 focus-visible:ring-accent ${
              recordingState.recording
                ? 'border-red-400/60 bg-red-500/20 text-red-400'
                : 'border-fg/15 bg-surface/80 text-text hover:border-accent/50'
            }`}
          >
            {recordingState.recording ? (
              <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-red-400" aria-hidden />
            ) : (
              <AlertTriangle size={16} aria-hidden />
            )}
            {recordingState.recording ? 'REC · Problème' : 'Problème'}
          </button>
          <button
            type="button"
            onClick={() => setGuideOpen(true)}
            className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-fg/15 bg-surface/80 px-4 py-2.5 text-sm font-bold text-text outline-none hover:border-accent/50 focus-visible:ring-4 focus-visible:ring-accent"
          >
            <Tv size={16} aria-hidden />
            Guide TV
          </button>
          <button
            type="button"
            onClick={exitSalon}
            className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-fg/15 bg-surface/80 px-4 py-2.5 text-sm font-bold text-soft outline-none hover:text-text focus-visible:ring-4 focus-visible:ring-accent"
          >
            <LogOut size={16} aria-hidden />
            Quitter
          </button>
        </div>
      </header>

      {/* Zone centrale : jeu en vedette */}
      <section aria-live="polite" className="relative z-10 flex min-h-0 flex-1 flex-col justify-center px-12 py-4">
        {current ? (
          <div className="flex max-w-3xl flex-col gap-5">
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
                  Installé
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

            <h1 className="m-0 font-display text-4xl font-extrabold leading-[1.08] tracking-tight text-text lg:text-6xl">
              {current.title}
            </h1>

            {current.meta?.description && (
              <p className="m-0 line-clamp-2 max-w-2xl text-lg leading-relaxed text-soft">
                {current.meta.description}
              </p>
            )}

            <div data-salon-actions className="flex flex-wrap items-center gap-4 pt-2">
              {primary && (
                <button
                  ref={playBtnRef}
                  type="button"
                  data-nav-default
                  onClick={launchCurrent}
                  className="inline-flex h-14 cursor-pointer items-center gap-3 rounded-full bg-accent px-8 text-lg font-extrabold text-on-accent shadow-[0_14px_36px_rgba(0,0,0,.45)] outline-none transition-transform hover:scale-[1.03] focus-visible:ring-4 focus-visible:ring-fg"
                >
                  <PrimaryIcon size={22} aria-hidden />
                  {primary.label}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  void api.setFullScreen(false).catch(() => undefined);
                  navigate(gamePath(current.id));
                }}
                className="inline-flex h-14 cursor-pointer items-center gap-2.5 rounded-full border border-fg/20 bg-surface/80 px-6 text-base font-bold text-text backdrop-blur-sm outline-none hover:border-accent/50 focus-visible:ring-4 focus-visible:ring-accent"
              >
                <Info size={19} aria-hidden />
                Fiche du jeu
              </button>
            </div>
          </div>
        ) : (
          <div className="flex max-w-xl flex-col gap-3">
            <h1 className="m-0 font-display text-4xl font-extrabold">Aucun jeu dans cette catégorie</h1>
            <p className="m-0 text-lg text-subtle">
              Change de catégorie avec LB / RB ou sélectionne « Tous » en haut de l’écran.
            </p>
          </div>
        )}
      </section>

      {/* Carrousel géant en bas */}
      <section data-salon-carousel aria-label="Jeux du mode salon" className="relative z-10 px-12 pb-3">
        <div className="relative">
          <div className="-mx-6 flex items-end gap-6 overflow-x-auto px-6 pt-8 pb-5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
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
                    if (selected) launchCurrent();
                    else setSelectedIndex(i);
                  }}
                  className={`group relative flex w-[182px] shrink-0 cursor-pointer flex-col gap-3 rounded-[20px] text-left outline-none transition-all duration-200 sm:w-[204px] ${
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
            <Gamepad2 size={16} className="text-accent" aria-hidden />
            Manette prête
          </span>
          <span><strong className="text-text">A / Entrée</strong> Jouer</span>
          <span><strong className="text-text">← →</strong> Choisir un jeu</span>
          <span><strong className="text-text">LB / RB</strong> Changer de catégorie</span>
          <span><strong className="text-text">Menu</strong> Rechercher</span>
          <span><strong className="text-text">B / Échap</strong> Quitter le salon</span>
        </div>
        <span className="text-xs text-muted">
          {list.length} jeu{list.length > 1 ? 'x' : ''}
        </span>
      </footer>

      {/* Modale Guide TV (Sunshine + Moonlight) */}
      {guideOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-6 backdrop-blur-sm"
          onMouseDown={(e) => e.target === e.currentTarget && setGuideOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Configurer le mode salon (Sunshine + Moonlight)"
            className="flex max-h-[85vh] w-full max-w-2xl flex-col gap-5 overflow-y-auto rounded-[24px] border border-fg/15 bg-popover p-7 shadow-[0_30px_90px_rgba(0,0,0,.75)]"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent/15 text-accent">
                  <Tv size={20} aria-hidden />
                </span>
                <div>
                  <h2 className="m-0 font-display text-2xl font-extrabold">Jouer sur la télé (Sunshine + Moonlight)</h2>
                  <p className="m-0 text-sm text-subtle">Streaming local 1080p/4K à 60 images/s depuis ton PC</p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Fermer le guide TV"
                onClick={() => setGuideOpen(false)}
                className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-border text-text hover:bg-surface"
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
                    ? 'Sunshine détecté sur cet ordinateur'
                    : 'Sunshine n’est pas détecté sur cet ordinateur'}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {salonInfo?.sunshineInstalled ? (
                  <button
                    type="button"
                    onClick={() => openUrl('https://localhost:47990')}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-accent px-4 py-1.5 text-xs font-bold text-on-accent"
                  >
                    Ouvrir Sunshine
                    <ExternalLink size={12} aria-hidden />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => openUrl('https://github.com/LizardByte/Sunshine/releases')}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-accent px-4 py-1.5 text-xs font-bold text-on-accent"
                  >
                    Télécharger Sunshine
                    <ExternalLink size={12} aria-hidden />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => openUrl('https://moonlight-stream.org/')}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-fg/15 bg-bg px-4 py-1.5 text-xs font-semibold text-text hover:border-accent/50"
                >
                  Moonlight (télé)
                  <ExternalLink size={12} aria-hidden />
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-muted">
                Commande à coller dans Sunshine (Applications › Ajouter)
              </span>
              <div className="flex items-center gap-2 rounded-xl border border-fg/12 bg-bg px-3.5 py-2.5">
                <code className="min-w-0 flex-1 truncate font-mono text-xs text-text">
                  {salonInfo?.launchCommand ?? '"ArcadeX.exe" --salon'}
                </code>
                <button
                  type="button"
                  onClick={() => void copyLaunchCommand()}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-surface px-3 py-1.5 text-xs font-bold text-text hover:bg-accent hover:text-on-accent"
                >
                  {copied ? <Check size={13} aria-hidden /> : <Copy size={13} aria-hidden />}
                  {copied ? 'Copié' : 'Copier'}
                </button>
              </div>
              <p className="m-0 text-xs text-subtle">
                En lançant cette commande depuis Moonlight sur la télé, ArcadeX s’ouvre directement en plein écran dans le Mode salon.
              </p>
            </div>

            <ol className="m-0 flex list-decimal flex-col gap-2 pl-5 text-sm leading-relaxed text-soft">
              <li><strong className="text-text">Réseau fluide</strong> : branche le PC en Ethernet ; la télé en Ethernet ou Wi-Fi 5/6 GHz proche du routeur.</li>
              <li><strong className="text-text">Encodage matériel</strong> : laisse NVENC (NVIDIA) ou l’encodeur GPU activé dans Sunshine pour 60 images/s sans latence.</li>
              <li><strong className="text-text">Manette au canapé</strong> : appaire ta manette Bluetooth directement à la télé (ou Apple TV / Shield / box) — Moonlight renvoie les commandes au PC.</li>
              <li><strong className="text-text">Lancement 1 clic</strong> : ouvre « ArcadeX » dans Moonlight, choisis ton jeu Steam ou Epic à la manette et appuie sur A.</li>
            </ol>
          </div>
        </div>
      )}
      {(hudOpen || recordingState.recording) && (
        <SalonHud telemetry={telemetry} fps={fpsStats} recording={recordingState} />
      )}

      {testerOpen && <GamepadTesterModal onClose={() => setTesterOpen(false)} />}

      {diagOpen && (
        <DiagnosticModal
          onClose={() => setDiagOpen(false)}
          recordingState={recordingState}
          onRecordingStateChange={setRecordingState}
          getCurrentSample={() => collectClientMetricsSample('/salon', fpsRef.current)}
        />
      )}
    </div>
  );
}

import { useEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import { Download, Pause, Play, RefreshCw, SlidersHorizontal, Volume2, VolumeX } from 'lucide-react';
import { formatLastPlayed, formatPlaytime } from '@shared/format';
import type { Game } from '@shared/types';
import { ArtImage, LogoFallback, MissingArtReporter, heroSrcs, logoSrcs, titleGradient } from './ArtImage';
import { PlatformBadge } from './PlatformBadge';
import { primaryGameAction, type GameAction } from './GameCover';
import { useUpdateRequestInFlight } from '../update-requests';
import { useAppearance, useReducedMotionPref } from '../appearance';
import { AMBIENT_GLOW, ambientStyle, useAmbientColor } from '../ambient';
import { t } from '@shared/i18n';

/** Fond de page à `pct` % d'opacité : fond la bannière dans la page, quel que soit le thème. */
const fadeBg = (pct: number) => `color-mix(in srgb, var(--bg) ${pct}%, transparent)`;
const TRAILER_DELAY_MS = 2000;

export interface HeroProps {
  game: Game;
  variant: 'home' | 'detail';
  onAction: (action: GameAction, game: Game) => void;
  onOpenDetail?: (game: Game) => void;
  onOpenMenu?: (e: MouseEvent, game: Game) => void;
  topBanner?: ReactNode;
  rightContent?: ReactNode;
}

export function Hero({
  game,
  variant,
  onAction,
  onOpenDetail,
  onOpenMenu,
  topBanner,
  rightContent,
}: HeroProps) {
  const reduced = useReducedMotionPref();
  const sectionRef = useRef<HTMLElement>(null);
  const [parallaxY, setParallaxY] = useState(0);

  useEffect(() => {
    if (reduced) {
      setParallaxY(0);
      return;
    }
    const scroller = sectionRef.current?.closest('main');
    if (!scroller) return;
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        setParallaxY(Math.min(scroller.scrollTop * 0.16, 90));
      });
    };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      scroller.removeEventListener('scroll', onScroll);
    };
  }, [reduced]);

  // N° 31 : halo et accent aux couleurs de l'illustration du jeu.
  const { theme, ambient, accent, trailers } = useAppearance();
  const brume = theme === 'brume';
  const ambientColor = useAmbientColor([game.art.header, game.art.hero, game.art.cover], ambient || accent === 'auto');
  const ambientVars = ambientStyle(ambientColor, { ambient, accent });

  const { action, label } = primaryGameAction(game);
  const updateInFlight = useUpdateRequestInFlight(game.id);
  const actionBusy = action === 'update' && updateInFlight;
  const lastPlayedLabel = formatLastPlayed(game.lastPlayed, game.playtimeMinutes);
  const playtimeLabel = formatPlaytime(game.playtimeMinutes);
  const isDetail = variant === 'detail';
  const trailerUrl = isDetail ? game.meta?.trailerUrl : undefined;

  // N° 24 : bande-annonce Steam en fond de fiche après 2 s, muette et en boucle, désactivable.
  const [trailerActive, setTrailerActive] = useState(false);
  const [trailerReady, setTrailerReady] = useState(false);
  const [trailerMuted, setTrailerMuted] = useState(true);
  const [trailerFailed, setTrailerFailed] = useState(false);

  useEffect(() => {
    setTrailerActive(false);
    setTrailerReady(false);
    setTrailerMuted(true);
    setTrailerFailed(false);
    if (!trailerUrl || !trailers || reduced) return;
    const id = window.setTimeout(() => setTrailerActive(true), TRAILER_DELAY_MS);
    return () => window.clearTimeout(id);
  }, [game.id, trailerUrl, trailers, reduced]);

  const detailMeta = [
    ...(game.meta?.genres.slice(0, 2) ?? []),
    game.meta?.developer,
    game.meta?.releaseYear ? String(game.meta.releaseYear) : undefined,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <section
      ref={sectionRef}
      data-testid="hero"
      style={ambientVars as CSSProperties}
      className={`on-scrim relative flex flex-col overflow-hidden ${
        brume
          ? `mx-14 mt-5 rounded-[24px] shadow-[0_14px_34px_rgba(0,0,0,0.12)] ${isDetail ? 'min-h-[460px]' : 'min-h-[390px]'}`
          : isDetail
            ? 'min-h-[700px]'
            : 'min-h-[660px]'
      }`}
    >
      <div
        className="absolute inset-0 will-change-transform"
        style={reduced ? undefined : { transform: `translate3d(0, ${parallaxY}px, 0) scale(1.04)` }}
      >
        <ArtImage
          srcs={heroSrcs(game)}
          alt=""
          loading="eager"
          fallback={
            <>
              <MissingArtReporter gameId={game.id} kind="hero" />
              <div className="h-full w-full" style={{ background: titleGradient(game.title) }} />
            </>
          }
          className="h-full w-full object-cover object-[60%_30%]"
        />
        {trailerUrl && trailerActive && !trailerFailed && (
          <video
            key={trailerUrl}
            src={trailerUrl}
            autoPlay
            muted={trailerMuted}
            loop
            playsInline
            onCanPlay={() => setTrailerReady(true)}
            onError={() => {
              setTrailerFailed(true);
              setTrailerActive(false);
            }}
            className={`pointer-events-none absolute inset-0 h-full w-full object-cover transition-opacity duration-700 ${
              trailerReady ? 'opacity-100' : 'opacity-0'
            }`}
          />
        )}
      </div>

      <div
        className="pointer-events-none absolute inset-0"
        style={{ background: `linear-gradient(90deg, ${fadeBg(94)} 0%, ${fadeBg(58)} 36%, ${fadeBg(0)} 64%)` }}
      />
      <div
        className="pointer-events-none absolute inset-0"
        style={{ background: `linear-gradient(0deg, var(--bg) 0%, ${fadeBg(40)} 30%, ${fadeBg(0)} 56%)` }}
      />

      {ambient && ambientColor && <div data-testid="ambient-glow" className="pointer-events-none absolute inset-0" style={AMBIENT_GLOW} />}

      {/* Fondu final vers le fond de la page (utile quand la page est claire, inutile sur la carte arrondie Brume). */}
      {!brume && (
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 h-14"
          style={{ background: 'linear-gradient(0deg, var(--page-bg), transparent)' }}
        />
      )}

      {topBanner && <div className={`relative z-10 px-6 ${brume ? 'pt-5' : 'pt-[88px]'}`}>{topBanner}</div>}

      <div
        data-testid="hero-content"
        className={`relative mt-auto flex flex-col gap-[22px] pt-8 ${
          brume
            ? `mx-10 mb-9 ${isDetail ? '' : 'max-w-[600px]'}`
            : `mx-14 ${isDetail ? 'mb-14' : 'mb-16 max-w-[600px]'}`
        }`}
      >
        {!isDetail && (
          <div className="flex items-center gap-2.5 text-[13px] font-bold tracking-[0.12em] text-text">
            <span className="h-2 w-2 rounded-full bg-accent" aria-hidden />
            <span>
              {t('REPRENDRE')}{lastPlayedLabel !== '—' ? ` · ${lastPlayedLabel.toUpperCase()}` : ''}
            </span>
          </div>
        )}

        <div className="max-w-[420px]">
          <ArtImage
            srcs={logoSrcs(game)}
            alt={game.title}
            loading="eager"
            fallback={<LogoFallback title={game.title} />}
            className="max-h-[150px] w-auto max-w-full object-contain object-left drop-shadow-[0_8px_24px_rgba(0,0,0,.6)]"
          />
        </div>

        {isDetail ? (
          <div className="flex flex-wrap items-center gap-3 text-[15px] text-soft">
            {detailMeta && <span>{detailMeta}</span>}
            <PlatformBadge platform={game.platform} />
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-3 text-[15px] text-soft">
            <span>
              <strong className="text-fg">{playtimeLabel}</strong>
              {playtimeLabel !== '—' ? t(' au total') : ''}
            </span>
            <span aria-hidden>•</span>
            <span>{game.installed ? t('Installé') : t('Non installé')}</span>
            <span aria-hidden>•</span>
            <PlatformBadge platform={game.platform} />
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3.5">
          <button
            type="button"
            data-nav-default
            disabled={actionBusy}
            aria-busy={actionBusy || undefined}
            onClick={() => onAction(action, game)}
            className={`btn-primary inline-flex cursor-pointer items-center gap-2.5 rounded-full bg-accent font-bold text-on-accent shadow-[0_10px_30px_color-mix(in_srgb,var(--accent)_25%,transparent)] transition-all duration-200 hover:scale-[1.03] hover:brightness-105 disabled:cursor-default disabled:opacity-60 ${
              isDetail ? 'h-[60px] px-[34px] text-lg' : 'h-[56px] px-[30px] text-[17px]'
            }`}
          >
            {action === 'play' && <Play size={17} fill="currentColor" aria-hidden />}
            {action === 'install' && <Download size={18} aria-hidden />}
            {action === 'update' && <RefreshCw size={17} aria-hidden />}
            {label}
          </button>

          {!isDetail && onOpenDetail && (
            <button
              type="button"
              onClick={() => onOpenDetail(game)}
              className="ghost inline-flex h-[56px] cursor-pointer items-center rounded-full border border-fg/18 bg-surface/45 px-[26px] text-base font-semibold text-text backdrop-blur-md"
            >
              {t('Fiche du jeu')}
            </button>
          )}

          {onOpenMenu && (
            <button
              type="button"
              aria-label={t('Options')}
              onClick={(e) => onOpenMenu(e, game)}
              className={`ghost flex cursor-pointer items-center justify-center rounded-full border border-fg/18 bg-surface/45 text-text backdrop-blur-md ${
                isDetail ? 'h-[60px] w-[60px]' : 'h-[56px] w-[56px]'
              }`}
            >
              <SlidersHorizontal size={20} aria-hidden />
            </button>
          )}

          {rightContent}
        </div>
      </div>

      {trailerUrl && !trailerFailed && (
        <div className="absolute bottom-5 right-8 z-10 flex items-center gap-1.5 rounded-full border border-fg/15 bg-surface/65 p-1 backdrop-blur-md">
          <button
            type="button"
            aria-label={trailerActive ? t('Mettre en pause la bande-annonce') : t('Lire la bande-annonce')}
            title={trailerActive ? t('Mettre en pause la bande-annonce') : t('Lire la bande-annonce')}
            onClick={() => {
              setTrailerReady(false);
              setTrailerActive((v) => !v);
            }}
            className="ghost flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-text"
          >
            {trailerActive ? <Pause size={14} aria-hidden /> : <Play size={14} aria-hidden />}
          </button>
          {trailerActive && (
            <button
              type="button"
              aria-label={trailerMuted ? t('Activer le son de la bande-annonce') : t('Couper le son de la bande-annonce')}
              title={trailerMuted ? t('Activer le son') : t('Couper le son')}
              onClick={() => setTrailerMuted((m) => !m)}
              className="ghost flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-text"
            >
              {trailerMuted ? <VolumeX size={14} aria-hidden /> : <Volume2 size={14} aria-hidden />}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

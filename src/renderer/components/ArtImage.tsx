import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { Game } from '@shared/types';
import { imageSrc } from '../image-src';
import { api } from '../bridge';

export interface ArtImageProps {
  srcs: (string | undefined)[];
  alt: string;
  fallback: ReactNode;
  className?: string;
  style?: CSSProperties;
  loading?: 'lazy' | 'eager';
  /** Optionnel : dimensions réelles de l'image chargée (utile pour distinguer portrait et paysage). */
  onDimensions?: (width: number, height: number) => void;
}

// Mémoire de session : une image déjà affichée réapparaît sans fondu (plus de clignotement au retour
// sur une page) et une adresse en échec (404) n'est pas retentée à chaque montage.
const loadedSrcs = new Set<string>();
const failedSrcs = new Set<string>();

/** Tests seulement : oublie les images vues. */
export function resetArtCache(): void {
  loadedSrcs.clear();
  failedSrcs.clear();
}

export function ArtImage({ srcs, alt, fallback, className = '', style, loading = 'lazy', onDimensions }: ArtImageProps) {
  const list = srcs.filter((s): s is string => Boolean(s) && !failedSrcs.has(s!));
  const key = list.join('\0');
  const [state, setState] = useState(() => ({ key, index: 0, loaded: list[0] ? loadedSrcs.has(list[0]) : false }));
  const imgRef = useRef<HTMLImageElement>(null);
  const onDimensionsRef = useRef(onDimensions);
  onDimensionsRef.current = onDimensions;

  const index = state.key === key ? state.index : 0;
  const current = list[index];
  const loaded = state.key === key ? state.loaded : current ? loadedSrcs.has(current) : false;

  useEffect(() => {
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      if (current) loadedSrcs.add(current);
      onDimensionsRef.current?.(el.naturalWidth, el.naturalHeight);
      setState((prev) => (prev.key === key && prev.index === index && prev.loaded ? prev : { key, index, loaded: true }));
    }
  }, [key, index, current]);

  if (!current) return <>{fallback}</>;

  return (
    <img
      ref={imgRef}
      src={imageSrc(current)}
      alt={alt}
      loading={loading}
      style={style}
      onLoad={(e) => {
        loadedSrcs.add(current);
        const img = e.currentTarget;
        if (img.naturalWidth > 0 && img.naturalHeight > 0) onDimensionsRef.current?.(img.naturalWidth, img.naturalHeight);
        setState((prev) => (prev.key === key && prev.index === index && prev.loaded ? prev : { key, index, loaded: true }));
      }}
      onError={() => {
        failedSrcs.add(current);
        setState({ key, index: index + 1, loaded: false });
      }}
      className={`transition-opacity duration-300 ${loaded ? 'opacity-100' : 'opacity-0'} ${className}`}
    />
  );
}

// Images introuvables déjà signalées pendant la session (le processus principal cherche un remplacement).
const reportedMissing = new Set<string>();

/** Signale une fois qu'un jeu n'a aucune image utilisable de ce type (rendu dans le repli). */
export function MissingArtReporter({ gameId, kind }: { gameId: string; kind: 'cover' | 'hero' }) {
  useEffect(() => {
    const key = `${gameId}|${kind}`;
    if (reportedMissing.has(key)) return;
    reportedMissing.add(key);
    void api.reportMissingArt(gameId, kind).catch(() => undefined);
  }, [gameId, kind]);
  return null;
}

/** Deterministic dark gradient derived from the game title. */
export function titleGradient(title: string): string {
  let hash = 2166136261;
  for (let i = 0; i < title.length; i++) {
    hash ^= title.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hue = Math.abs(hash) % 360;
  const hue2 = (hue + 42) % 360;
  return `linear-gradient(135deg, hsl(${hue} 38% 22%) 0%, hsl(${hue2} 42% 11%) 100%)`;
}

/** Jaquettes verticales seulement : sans elles, voir `CoverArt` (bannière entière, jamais recadrée). */
export const coverSrcs = (game: Game): (string | undefined)[] => [game.art.cover];
export const logoSrcs = (game: Game): (string | undefined)[] => [game.art.logo];
export const heroSrcs = (game: Game): (string | undefined)[] => [
  game.art.hero,
  game.art.header,
  game.meta?.screenshots[0],
];

export function CoverFallback({ title, className = '' }: { title: string; className?: string }) {
  return (
    <div
      style={{ background: titleGradient(title) }}
      className={`flex h-full w-full items-end p-3.5 ${className}`}
    >
      <span className="line-clamp-3 font-display text-base font-extrabold leading-tight tracking-tight text-on-art drop-shadow">
        {title}
      </span>
    </div>
  );
}

export function LogoFallback({ title, className = '' }: { title: string; className?: string }) {
  return (
    <h1 className={`m-0 font-display text-4xl font-extrabold leading-tight tracking-tight text-text drop-shadow-[0_6px_24px_rgba(0,0,0,.6)] md:text-5xl ${className}`}>
      {title}
    </h1>
  );
}

/**
 * Jaquette d'un jeu (2:3). Sans jaquette verticale, la bannière horizontale est montrée entière,
 * centrée sur un fond flou d'elle-même, avec le titre ; sans bannière, le dégradé titré.
 */
export function CoverArt({ game, className = '', compact = false }: { game: Game; className?: string; compact?: boolean }) {
  return (
    <ArtImage
      srcs={coverSrcs(game)}
      alt={game.title}
      fallback={
        <>
          <MissingArtReporter gameId={game.id} kind="cover" />
          <HeaderCover game={game} className={className} compact={compact} />
        </>
      }
      className={`block h-full w-full object-cover ${className}`}
    />
  );
}

function HeaderCover({ game, className, compact }: { game: Game; className: string; compact: boolean }) {
  const fallback = <CoverFallback title={game.title} className={compact ? 'p-1 text-[9px]' : ''} />;
  if (!game.art.header || failedSrcs.has(game.art.header)) return fallback;
  return (
    <div
      data-testid="header-cover"
      style={{ background: titleGradient(game.title) }}
      className={`relative flex h-full w-full flex-col items-center justify-center overflow-hidden ${className}`}
    >
      <ArtImage
        srcs={[game.art.header]}
        alt=""
        fallback={null}
        className="absolute inset-0 h-full w-full scale-125 object-cover blur-xl brightness-[0.45] saturate-150"
      />
      <ArtImage
        srcs={[game.art.header]}
        alt={game.title}
        fallback={fallback}
        className="relative w-full object-contain shadow-[0_10px_30px_rgba(0,0,0,.55)]"
      />
      {!compact && (
        <span className="absolute inset-x-3 bottom-3 line-clamp-2 text-center font-display text-sm font-extrabold leading-tight text-on-art drop-shadow">
          {game.title}
        </span>
      )}
    </div>
  );
}

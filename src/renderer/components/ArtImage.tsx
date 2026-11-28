import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { Game } from '@shared/types';

export interface ArtImageProps {
  srcs: (string | undefined)[];
  alt: string;
  fallback: ReactNode;
  className?: string;
  style?: CSSProperties;
  loading?: 'lazy' | 'eager';
}

export function ArtImage({ srcs, alt, fallback, className = '', style, loading = 'lazy' }: ArtImageProps) {
  const list = srcs.filter((s): s is string => Boolean(s));
  const key = list.join('\0');
  const [state, setState] = useState({ key, index: 0, loaded: false });
  const imgRef = useRef<HTMLImageElement>(null);

  const index = state.key === key ? state.index : 0;
  const loaded = state.key === key ? state.loaded : false;
  const current = list[index];

  useEffect(() => {
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      setState((prev) => (prev.key === key && prev.index === index ? { ...prev, loaded: true } : { key, index, loaded: true }));
    }
  }, [key, index, current]);

  if (!current) return <>{fallback}</>;

  return (
    <img
      ref={imgRef}
      src={current}
      alt={alt}
      loading={loading}
      style={style}
      onLoad={() => setState({ key, index, loaded: true })}
      onError={() => setState({ key, index: index + 1, loaded: false })}
      className={`transition-opacity duration-300 ${loaded ? 'opacity-100' : 'opacity-0'} ${className}`}
    />
  );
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

export const coverSrcs = (game: Game): (string | undefined)[] => [game.art.cover, game.art.header];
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
      <span className="line-clamp-3 font-display text-base font-extrabold leading-tight tracking-tight text-text drop-shadow">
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

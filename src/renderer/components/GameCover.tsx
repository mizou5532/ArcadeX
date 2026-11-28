import type { MouseEvent } from 'react';
import { Download, MoreHorizontal, Play, RefreshCw } from 'lucide-react';
import { formatLastPlayed, formatPlaytime, isRecentlyPlayed } from '@shared/format';
import { hasUpdate } from '@shared/library';
import type { Game } from '@shared/types';
import { ArtImage, CoverFallback, coverSrcs } from './ArtImage';

export type GameAction = 'play' | 'install' | 'update';

export interface GameCoverProps {
  game: Game;
  onOpen: (game: Game) => void;
  onAction: (action: GameAction, game: Game) => void;
  onMenu?: (e: MouseEvent, game: Game) => void;
}

export function primaryGameAction(game: Game): { action: GameAction; label: string } {
  if (!game.installed) return { action: 'install', label: 'Installer' };
  if (hasUpdate(game)) {
    return { action: 'update', label: game.platform === 'epic' ? 'Mettre à jour et jouer' : 'Mettre à jour' };
  }
  return { action: 'play', label: 'Jouer' };
}

export function formatCoverMeta(game: Game): string {
  const last = formatLastPlayed(game.lastPlayed, game.playtimeMinutes);
  const playtime = formatPlaytime(game.playtimeMinutes);
  if (last === 'Jamais joué') return last;
  if (last === '—' && playtime === '—') return '—';
  if (last === '—') return playtime;
  if (playtime === '—') return last;
  return `${last} · ${playtime}`;
}

export function GameCover({ game, onOpen, onAction, onMenu }: GameCoverProps) {
  const updatable = hasUpdate(game);
  const recent = isRecentlyPlayed(game.lastPlayed);
  const { action, label } = primaryGameAction(game);
  const meta = formatCoverMeta(game);
  const platformLabel = game.platform === 'steam' ? 'Steam' : 'Epic';
  const platformColor = game.platform === 'steam' ? 'var(--steam)' : 'var(--epic)';

  return (
    <article
      tabIndex={0}
      onClick={() => onOpen(game)}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          onOpen(game);
        }
      }}
      onContextMenu={
        onMenu
          ? (e) => {
              e.preventDefault();
              onMenu(e, game);
            }
          : undefined
      }
      className="group flex cursor-pointer flex-col gap-2.5 rounded-[18px] outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
    >
      <div className="relative aspect-[2/3] overflow-hidden rounded-[16px] bg-surface transition-all duration-200 group-hover:scale-[1.03] group-hover:shadow-[0_18px_40px_rgba(0,0,0,.6)]">
        <ArtImage
          srcs={coverSrcs(game)}
          alt={game.title}
          fallback={<CoverFallback title={game.title} />}
          className={`block h-full w-full object-cover ${game.installed ? '' : 'grayscale-[30%] brightness-[0.82]'}`}
        />

        <span
          className="absolute left-2 top-2 rounded-full bg-[#07080c]/75 px-2 py-[3px] text-[11px] font-semibold backdrop-blur-sm"
          style={{ color: platformColor }}
        >
          {platformLabel}
        </span>

        {updatable && (
          <span className="absolute right-2 top-2 rounded-full bg-accent px-2 py-[3px] text-[11px] font-bold text-on-accent shadow">
            Mise à jour
          </span>
        )}

        {onMenu && (
          <button
            type="button"
            aria-label={`Options pour ${game.title}`}
            onClick={(e) => {
              e.stopPropagation();
              onMenu(e, game);
            }}
            className="absolute bottom-2.5 left-2.5 flex h-9 w-9 translate-y-1.5 items-center justify-center rounded-full border border-white/15 bg-[#07080c]/80 text-text opacity-0 backdrop-blur-sm transition-all duration-200 hover:bg-[#1a1d26] group-hover:translate-y-0 group-hover:opacity-100 group-focus-within:translate-y-0 group-focus-within:opacity-100 cursor-pointer"
          >
            <MoreHorizontal size={16} aria-hidden />
          </button>
        )}

        <button
          type="button"
          aria-label={`${label} ${game.title}`}
          onClick={(e) => {
            e.stopPropagation();
            onAction(action, game);
          }}
          className="absolute bottom-2.5 right-2.5 flex h-11 w-11 translate-y-1.5 items-center justify-center rounded-full bg-accent text-on-accent opacity-0 shadow-[0_8px_20px_rgba(0,0,0,.5)] transition-all duration-200 hover:brightness-105 group-hover:translate-y-0 group-hover:opacity-100 group-focus-within:translate-y-0 group-focus-within:opacity-100 cursor-pointer"
        >
          {action === 'play' && <Play size={17} fill="currentColor" aria-hidden />}
          {action === 'install' && <Download size={18} aria-hidden />}
          {action === 'update' && <RefreshCw size={17} aria-hidden />}
        </button>
      </div>

      <div className="flex min-w-0 flex-col gap-[3px] px-0.5">
        <span className="truncate text-sm font-semibold text-text">{game.title}</span>
        <span className="flex items-center gap-1.5 truncate text-xs text-[#a3a8b8]">
          {recent && <span className="h-[7px] w-[7px] shrink-0 rounded-full bg-recent" aria-hidden />}
          <span className="truncate">{meta}</span>
        </span>
      </div>
    </article>
  );
}

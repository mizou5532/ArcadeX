import type { MouseEvent } from 'react';
import { ArrowDown, ArrowUp, Check, Download, Heart, Play, RefreshCw } from 'lucide-react';
import { formatBytes, formatLastPlayed, formatPlaytime, isRecentlyPlayed } from '@shared/format';
import { hasUpdate, type SortDir, type SortKey } from '@shared/library';
import type { Game } from '@shared/types';
import { ArtImage, titleGradient } from './ArtImage';
import { primaryGameAction, type GameAction } from './GameCover';
import { PlatformBadge } from './PlatformBadge';
import { t } from '@shared/i18n';

/** Colonnes du tableau en vue Liste (n° 17) : grille partagée entre l'en-tête et chaque ligne. */
export const LIST_GRID_COLS =
  'grid-cols-[minmax(220px,1fr)_100px_150px_92px_72px_104px_136px]';

const COLUMNS: { key: SortKey; label: string; align?: 'right' }[] = [
  { key: 'name', get label() { return t('Jeu'); } },
  { key: 'playtime', get label() { return t('Temps'); }, align: 'right' },
  { key: 'recent', get label() { return t('Dernière session'); } },
  { key: 'size', get label() { return t('Taille'); }, align: 'right' },
  { key: 'critic', get label() { return t('Note'); }, align: 'right' },
  { key: 'achievements', get label() { return t('Succès'); }, align: 'right' },
];

function scoreStyle(score: number): { background: string; color: string } {
  if (score >= 80) return { background: 'var(--score-high)', color: 'var(--on-score-high)' };
  if (score >= 60) return { background: 'var(--score-mid)', color: 'var(--on-score-mid)' };
  return { background: 'var(--score-low)', color: 'var(--on-score-low)' };
}

export function LibraryListHeader({
  sort,
  sortDir,
  onSort,
}: {
  sort: SortKey;
  sortDir: SortDir;
  onSort: (key: SortKey) => void;
}) {
  return (
    <div
      role="row"
      className={`grid ${LIST_GRID_COLS} items-center gap-3 rounded-[14px] border border-fg/[.06] bg-surface/80 px-3.5 py-2.5 text-xs font-bold tracking-[0.06em] uppercase text-subtle`}
    >
      {COLUMNS.map((col) => {
        const active = sort === col.key;
        return (
          <div
            key={col.key}
            role="columnheader"
            aria-sort={active ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
            className={col.align === 'right' ? 'flex justify-end' : 'flex'}
          >
            <button
              type="button"
              onClick={() => onSort(col.key)}
              className={`inline-flex cursor-pointer items-center gap-1 rounded-md px-1 py-0.5 text-xs font-bold tracking-[0.06em] uppercase transition-colors hover:text-text ${
                active ? 'text-text' : 'text-subtle'
              }`}
            >
              <span>{col.label}</span>
              {active && (sortDir === 'asc' ? <ArrowUp size={12} aria-hidden /> : <ArrowDown size={12} aria-hidden />)}
            </button>
          </div>
        );
      })}
      <div role="columnheader" className="text-right">
        {t('Action')}
      </div>
    </div>
  );
}

export function LibraryListRow({
  game,
  index,
  selection,
  onOpen,
  onAction,
  onContextMenu,
}: {
  game: Game;
  index: number;
  selection?: { selected: boolean; onToggle: (game: Game) => void };
  onOpen: (game: Game) => void;
  onAction: (action: GameAction, game: Game) => void;
  onContextMenu: (e: MouseEvent, game: Game) => void;
}) {
  const { action, label } = primaryGameAction(game);
  const recent = isRecentlyPlayed(game.lastPlayed);
  const score = game.meta?.criticScore;
  const ach = game.achievements && game.achievements.total > 0 ? game.achievements : null;
  const achPct = ach ? Math.round((ach.unlocked / ach.total) * 100) : 0;

  return (
    <div
      role="row"
      tabIndex={0}
      data-index={index}
      aria-selected={selection?.selected}
      onClick={() => (selection ? selection.onToggle(game) : onOpen(game))}
      onContextMenu={(e) => {
        e.preventDefault();
        onContextMenu(e, game);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          if (selection) selection.onToggle(game);
          else if (e.ctrlKey || e.metaKey) onAction(action, game);
          else onOpen(game);
        }
      }}
      className={`group grid ${LIST_GRID_COLS} h-[62px] cursor-pointer items-center gap-3 rounded-[14px] border px-3.5 text-sm transition-colors ${
        selection?.selected
          ? 'border-accent bg-accent/10'
          : 'border-fg/[.05] bg-surface/65 hover:border-fg/12 hover:bg-surface'
      }`}
    >
      {/* Jeu */}
      <div role="cell" className="flex min-w-0 items-center gap-3">
        {selection && (
          <span
            aria-hidden
            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
              selection.selected ? 'border-accent bg-accent text-on-accent' : 'border-fg/40 bg-bg/50'
            }`}
          >
            {selection.selected && <Check size={12} strokeWidth={3} />}
          </span>
        )}
        <div className="h-10 w-[72px] shrink-0 overflow-hidden rounded-lg bg-bg">
          <ArtImage
            srcs={[game.art.header, game.art.cover, game.art.hero]}
            alt=""
            fallback={<div className="h-full w-full" style={{ background: titleGradient(game.title) }} />}
            className="block h-full w-full object-cover"
          />
        </div>
        <div className="flex min-w-0 flex-col gap-0.5">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="truncate font-semibold text-text">{game.title}</span>
            {game.favorite && <Heart size={12} className="shrink-0 fill-accent text-accent-ink" aria-label={t('Favori')} />}
          </div>
          <div className="flex items-center gap-2 text-xs text-subtle">
            <PlatformBadge platform={game.platform} />
            {hasUpdate(game) && (
              <span className="rounded-full bg-accent/15 px-2 py-0.5 text-[10px] font-bold text-accent-ink">
                {t('Mise à jour')}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Temps de jeu */}
      <div role="cell" className="text-right font-medium tabular-nums text-soft">
        {formatPlaytime(game.playtimeMinutes)}
      </div>

      {/* Dernière session */}
      <div role="cell" className="flex min-w-0 items-center gap-1.5 text-xs text-subtle">
        {recent && <span className="h-[7px] w-[7px] shrink-0 rounded-full bg-recent" aria-hidden />}
        <span className="truncate">{formatLastPlayed(game.lastPlayed, game.playtimeMinutes)}</span>
      </div>

      {/* Taille */}
      <div role="cell" className="text-right text-xs tabular-nums text-subtle">
        {game.sizeOnDisk ? formatBytes(game.sizeOnDisk) : '—'}
      </div>

      {/* Note */}
      <div role="cell" className="flex justify-end">
        {score != null ? (
          <span
            className="rounded-md px-2 py-0.5 font-display text-xs font-extrabold tabular-nums"
            style={scoreStyle(score)}
          >
            {score}
          </span>
        ) : (
          <span className="text-xs text-subtle">—</span>
        )}
      </div>

      {/* Succès */}
      <div role="cell" className="flex flex-col items-end gap-1">
        {ach ? (
          <>
            <span className="text-xs font-medium tabular-nums text-soft">
              {ach.unlocked}/{ach.total}
            </span>
            <span className="h-1 w-16 overflow-hidden rounded-full bg-fg/10" aria-hidden>
              <span className="block h-full rounded-full bg-accent" style={{ width: `${achPct}%` }} />
            </span>
          </>
        ) : (
          <span className="text-xs text-subtle">—</span>
        )}
      </div>

      {/* Action */}
      <div role="cell" className="flex justify-end">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onAction(action, game);
          }}
          className={`inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-bold transition-transform hover:scale-[1.03] ${
            action === 'play'
              ? 'bg-accent text-on-accent'
              : 'border border-fg/12 bg-surface text-text hover:bg-fg/10'
          }`}
        >
          {action === 'play' && <Play size={12} fill="currentColor" aria-hidden />}
          {action === 'install' && <Download size={12} aria-hidden />}
          {action === 'update' && <RefreshCw size={12} aria-hidden />}
          <span>{label}</span>
        </button>
      </div>
    </div>
  );
}

import { useRef, type MouseEvent } from 'react';
import { Check, Download, MoreHorizontal, Play, Puzzle, RefreshCw } from 'lucide-react';
import { formatLastPlayed, formatPlaytime, isRecentlyPlayed } from '@shared/format';
import { hasUpdate, isMacCompatible } from '@shared/library';
import { api } from '../bridge';
import type { Game } from '@shared/types';
import type { FriendOnGame } from '@shared/friends-hub';
import { imageSrc } from '../image-src';
import { CoverArt } from './ArtImage';
import { PLATFORM_NAME, PlatformIcon } from './PlatformBadge';
import { platformColor as colorOf } from '@shared/platforms';
import { rarityOf, useAppearance, useReducedMotionPref } from '../appearance';
import { recordCoverTransition } from '../cover-transition';
import { plural, t } from '@shared/i18n';

/** N° 33 : inclinaison maximale (degrés) de l'effet 3D. */
const TILT_DEG = 12;

export type GameAction = 'play' | 'install' | 'update';

export interface GameCoverProps {
  game: Game;
  /** Position dans la grille (navigation aux flèches, n° 11). */
  index?: number;
  onOpen: (game: Game) => void;
  onAction: (action: GameAction, game: Game) => void;
  onMenu?: (e: MouseEvent, game: Game) => void;
  /** N° 14 : mode sélection : un clic coche ou décoche au lieu d'ouvrir la fiche. */
  selection?: { selected: boolean; onToggle: () => void };
  /** Amis qui ont joué à ce jeu (mini-avatars, 3 au plus puis « +N »). */
  friends?: readonly FriendOnGame[];
  /** Versions / plateformes regroupées sur cette jaquette (quand > 1). */
  versions?: readonly Game[];
}

export function primaryGameAction(game: Game): { action: GameAction; label: string } {
  // Sur Mac, un jeu Windows seulement ne s'installe pas (l'action affiche un message à la place).
  if (!game.installed && api.platform() === 'darwin' && isMacCompatible(game) === false) return { action: 'install', label: t('Windows seulement') };
  // Première installation en cours (Steam télécharge) : la fenêtre « Installer » renvoie au suivi.
  if (!game.installed && game.update && ['downloading', 'queued', 'paused'].includes(game.update.status)) return { action: 'install', label: t('Installation…') };
  if (!game.installed) return { action: 'install', label: t('Installer') };
  if (hasUpdate(game)) {
    return { action: 'update', label: game.platform === 'epic' ? t('Mettre à jour et jouer') : t('Mettre à jour') };
  }
  return { action: 'play', label: t('Jouer') };
}

export function formatCoverMeta(game: Game): string {
  const last = formatLastPlayed(game.lastPlayed, game.playtimeMinutes);
  const playtime = formatPlaytime(game.playtimeMinutes);
  if (last === t('Jamais joué')) return last;
  if (last === '—' && playtime === '—') return '—';
  if (last === '—') return playtime;
  if (playtime === '—') return last;
  return `${last} · ${playtime}`;
}

export function GameCover({ game, index, onOpen, onAction, onMenu, selection, friends, versions }: GameCoverProps) {
  const updatable = hasUpdate(game);
  const recent = isRecentlyPlayed(game.lastPlayed);
  const { action, label } = primaryGameAction(game);
  const meta = formatCoverMeta(game);
  const platformColor = colorOf(game.platform);
  const versionList = versions && versions.length > 1 ? versions : null;
  const distinctPlatforms = versionList
    ? [...new Set(versionList.map((v) => v.platform))]
    : [game.platform];
  const platformTitle = versionList
    ? `${versionList.length} versions : ${versionList.map((v) => `${v.title} (${PLATFORM_NAME[v.platform]})`).join(' · ')}`
    : PLATFORM_NAME[game.platform];
  const { tilt } = useAppearance();
  const reduced = useReducedMotionPref();
  const tiltOn = tilt && !reduced;
  const frameRef = useRef<HTMLDivElement>(null);
  const setTilt = (rx: number, ry: number, mx: number, my: number) => {
    const el = frameRef.current;
    if (!el) return;
    el.style.setProperty('--rx', `${rx}deg`);
    el.style.setProperty('--ry', `${ry}deg`);
    el.style.setProperty('--mx', `${mx}%`);
    el.style.setProperty('--my', `${my}%`);
  };
  const onTiltMove = (e: MouseEvent) => {
    const r = frameRef.current?.getBoundingClientRect();
    if (!r || r.width === 0 || r.height === 0) return;
    const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    setTilt((0.5 - y) * TILT_DEG, (x - 0.5) * TILT_DEG, x * 100, y * 100);
  };

  return (
    <article
      tabIndex={0}
      data-index={index}
      data-nav-default
      aria-selected={selection ? selection.selected : undefined}
      onClick={() => {
        if (selection) return selection.onToggle();
        // N° 8 : la fiche fera grandir la jaquette depuis cette position.
        const r = frameRef.current?.getBoundingClientRect();
        if (r && game.art.cover) recordCoverTransition(game.id, r, game.art.cover);
        onOpen(game);
      }}
      onMouseMove={tiltOn ? onTiltMove : undefined}
      onMouseLeave={tiltOn ? () => setTilt(0, 0, 50, 50) : undefined}
      onKeyDown={(e) => {
        if (selection && e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          selection.onToggle();
        } else if (e.target === e.currentTarget && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          onAction(action, game);
        } else if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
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
      data-focus-card
      className="group flex cursor-pointer flex-col gap-2.5 rounded-[18px] outline-none"
    >
      <div
        ref={frameRef}
        data-tilt={tiltOn ? 'on' : undefined}
        data-rarity={rarityOf(game.playtimeMinutes)}
        className={`cover-frame relative aspect-[2/3] overflow-hidden rounded-[16px] bg-surface transition-all duration-200 group-hover:shadow-[0_18px_40px_rgba(0,0,0,.6)] ${
          tiltOn ? 'tilt-card' : 'group-hover:scale-[1.03]'
        }`}
      >
        <CoverArt game={game} className={game.installed ? '' : 'grayscale-[30%] brightness-[0.82]'} />

        {tiltOn && <span className="tilt-glare" aria-hidden />}
        {selection && (
          <span
            aria-hidden
            className={`absolute inset-0 z-10 flex items-end justify-end rounded-[16px] p-2.5 transition-colors ${
              selection.selected ? 'bg-accent/20 ring-[3px] ring-inset ring-accent' : 'bg-black/10'
            }`}
          >
            <span className={`flex h-7 w-7 items-center justify-center rounded-full border-2 ${selection.selected ? 'border-accent bg-accent text-on-accent' : 'border-fg/70 bg-black/30'}`}>
              {selection.selected && <Check size={15} strokeWidth={3} />}
            </span>
          </span>
        )}

        <span
          title={platformTitle}
          className={`absolute left-2 top-2 flex h-6 items-center justify-center gap-1 rounded-full bg-bg/75 backdrop-blur-sm ${
            versionList ? 'px-2' : 'w-6'
          }`}
          style={{ color: platformColor }}
        >
          {distinctPlatforms.map((p) => (
            <span key={p} style={{ color: colorOf(p) }} className="inline-flex">
              <PlatformIcon platform={p} size={13} />
            </span>
          ))}
          {versionList && (
            <span className="text-[10px] font-bold text-text tabular-nums">×{versionList.length}</span>
          )}
          <span className="sr-only">{platformTitle}</span>
        </span>
        {api.platform() === 'darwin' && isMacCompatible(game) === true && (
          <span className="absolute bottom-2 left-2 rounded-full bg-bg/75 px-2 py-[2px] text-[10px] font-bold text-text backdrop-blur-sm" title={t('Jouable sur ce Mac')}>
            Mac
          </span>
        )}
        {(game.workshopModCount ?? 0) > 0 && (
          <span
            className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-full bg-bg/80 px-2 py-[2px] text-[10px] font-bold text-text backdrop-blur-sm tabular-nums"
            title={`${game.workshopModCount} mod${game.workshopModCount! > 1 ? 's' : ''} Workshop`}
          >
            <Puzzle size={10} aria-hidden />
            {game.workshopModCount}
          </span>
        )}

        {friends && friends.length > 0 && (
          <span
            className="absolute left-9 top-2 flex items-center rounded-full bg-bg/75 p-[3px] pr-1.5 backdrop-blur-sm"
            title={t('Joué par {names}', { names: friends.map((f) => f.name).join(', ') })}
          >
            <span className="sr-only">{plural(friends.length, 'Joué par {n} ami', 'Joué par {n} amis')}</span>
            {friends.slice(0, 3).map((f, i) => (
              <span key={f.steamId} className={`flex h-[18px] w-[18px] items-center justify-center overflow-hidden rounded-full bg-surface-3 text-[9px] font-bold text-soft ring-1 ring-bg ${i ? '-ml-1.5' : ''}`} aria-hidden>
                {f.avatarUrl ? <img src={imageSrc(f.avatarUrl)} alt="" className="h-full w-full object-cover" /> : f.name.charAt(0).toUpperCase()}
              </span>
            ))}
            {friends.length > 3 && <span className="ml-1 text-[10px] font-bold text-text" aria-hidden>+{friends.length - 3}</span>}
          </span>
        )}

        {updatable ? (
          <span className="absolute right-2 top-2 rounded-full bg-accent px-2 py-[3px] text-[11px] font-bold text-on-accent shadow">
            {t('Mise à jour')}
          </span>
        ) : game.isNew ? (
          <span className="absolute right-2 top-2 rounded-full bg-recent px-2 py-[3px] text-[11px] font-bold text-on-accent shadow">
            {t('Nouveau')}
          </span>
        ) : null}

        {onMenu && !selection && (
          <button
            type="button"
            aria-label={t('Options pour {title}', { title: game.title })}
            onClick={(e) => {
              e.stopPropagation();
              onMenu(e, game);
            }}
            className="absolute bottom-2.5 left-2.5 flex h-9 w-9 translate-y-1.5 items-center justify-center rounded-full border border-fg/15 bg-bg/80 text-text opacity-0 backdrop-blur-sm transition-all duration-200 hover:bg-surface-2 group-hover:translate-y-0 group-hover:opacity-100 group-focus-within:translate-y-0 group-focus-within:opacity-100 cursor-pointer"
          >
            <MoreHorizontal size={16} aria-hidden />
          </button>
        )}

        {!selection && (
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
        )}
      </div>

      <div className="flex min-w-0 flex-col gap-[3px] px-0.5">
        <span className="truncate text-sm font-semibold text-text">{game.title}</span>
        <span className="flex items-center gap-1.5 truncate text-xs text-subtle">
          {recent && <span className="h-[7px] w-[7px] shrink-0 rounded-full bg-recent" aria-hidden />}
          <span className="truncate">{meta}</span>
        </span>
      </div>
    </article>
  );
}

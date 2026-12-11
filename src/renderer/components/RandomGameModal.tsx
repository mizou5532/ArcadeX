import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Dices, ExternalLink, Play, RefreshCw, X } from 'lucide-react';
import { isTechnicalCategory } from '@shared/library';
import type { Game } from '@shared/types';
import { useReducedMotionPref } from '../appearance';
import { gamePath, useAction } from '../hooks';
import { CoverArt } from './ArtImage';
import { formatCoverMeta, primaryGameAction } from './GameCover';
import { PlatformBadge } from './PlatformBadge';
import { plural, t } from '@shared/i18n';

export interface RandomFilter {
  installed: boolean;
  unplayed: boolean;
  short: boolean;
  genre: string;
}

export function filterRandomCandidates(games: Game[], f: RandomFilter): Game[] {
  return games.filter((g) => {
    if (g.hidden) return false;
    if (f.installed && !g.installed) return false;
    if (f.unplayed && g.playtimeMinutes !== 0) return false;
    if (f.short && (g.playtimeMinutes === null || g.playtimeMinutes >= 300)) return false;
    if (f.genre && !(g.meta?.genres ?? []).includes(f.genre)) return false;
    return true;
  });
}

export function pickRandomGame(candidates: Game[], excludeId?: string, rng = Math.random): Game | null {
  if (candidates.length === 0) return null;
  const pool =
    excludeId && candidates.length > 1 ? candidates.filter((g) => g.id !== excludeId) : candidates;
  const idx = Math.floor(rng() * pool.length) % pool.length;
  return pool[idx] ?? pool[0] ?? null;
}

/**
 * N° 43 : « Je ne sais pas à quoi jouer » — tirage au sort avec filtres rapides.
 */
export function RandomGameModal({ games, onClose }: { games: Game[]; onClose: () => void }) {
  const navigate = useNavigate();
  const actions = useAction();
  const reduced = useReducedMotionPref();

  const visibleGames = useMemo(() => games.filter((g) => !g.hidden), [games]);
  const genres = useMemo(() => {
    const set = new Set<string>();
    for (const g of visibleGames) {
      for (const genre of g.meta?.genres ?? []) {
        if (!isTechnicalCategory(genre)) set.add(genre);
      }
    }
    return [...set].sort((a, b) => a.localeCompare(b, 'fr'));
  }, [visibleGames]);

  const [filter, setFilter] = useState<RandomFilter>(() => ({
    installed: visibleGames.some((g) => g.installed),
    unplayed: false,
    short: false,
    genre: '',
  }));

  const candidates = useMemo(() => filterRandomCandidates(visibleGames, filter), [visibleGames, filter]);
  const [picked, setPicked] = useState<Game | null>(() => pickRandomGame(candidates));
  const [rolling, setRolling] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(() => clearTimer, []);

  // Recalculer automatiquement si le filtre change et exclut le jeu affiché
  useEffect(() => {
    if (candidates.length === 0) {
      setPicked(null);
      return;
    }
    if (!picked || !candidates.some((g) => g.id === picked.id)) {
      setPicked(pickRandomGame(candidates));
    }
  }, [candidates, picked]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const roll = useCallback(() => {
    clearTimer();
    if (candidates.length === 0) {
      setPicked(null);
      return;
    }
    const finalPick = pickRandomGame(candidates, picked?.id);
    if (reduced || candidates.length === 1) {
      setPicked(finalPick);
      return;
    }
    setRolling(true);
    let step = 0;
    const totalSteps = 6;
    const tick = () => {
      step++;
      if (step < totalSteps) {
        setPicked(pickRandomGame(candidates));
        timerRef.current = setTimeout(tick, 60 + step * 15);
      } else {
        setPicked(finalPick);
        setRolling(false);
      }
    };
    timerRef.current = setTimeout(tick, 55);
  }, [candidates, picked?.id, reduced]);

  const primary = picked ? primaryGameAction(picked) : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4 backdrop-blur-sm"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('Je ne sais pas à quoi jouer')}
        className="flex w-full max-w-[560px] flex-col gap-5 rounded-[24px] border border-fg/10 bg-popover p-6 shadow-[0_24px_80px_rgba(0,0,0,.65)]"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-accent/15 text-accent-ink">
              <Dices size={20} aria-hidden />
            </span>
            <div>
              <h2 className="m-0 font-display text-xl font-extrabold text-text">{t('Je ne sais pas à quoi jouer')}</h2>
              <p className="m-0 text-xs text-subtle">
                {plural(candidates.length, '{n} jeu dans le tirage', '{n} jeux dans le tirage')}
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label={t('Fermer')}
            onClick={onClose}
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-subtle transition-colors hover:bg-fg/10 hover:text-text"
          >
            <X size={18} />
          </button>
        </div>

        {/* Filtres rapides */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={filter.installed}
            onClick={() => setFilter((f) => ({ ...f, installed: !f.installed }))}
            className={`cursor-pointer rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              filter.installed
                ? 'border-accent bg-accent/15 text-text'
                : 'border-fg/10 bg-surface text-subtle hover:text-text'
            }`}
          >
            {t('Installés')}
          </button>
          <button
            type="button"
            aria-pressed={filter.unplayed}
            onClick={() => setFilter((f) => ({ ...f, unplayed: !f.unplayed }))}
            className={`cursor-pointer rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              filter.unplayed
                ? 'border-accent bg-accent/15 text-text'
                : 'border-fg/10 bg-surface text-subtle hover:text-text'
            }`}
          >
            {t('Jamais lancés')}
          </button>
          <button
            type="button"
            aria-pressed={filter.short}
            onClick={() => setFilter((f) => ({ ...f, short: !f.short }))}
            className={`cursor-pointer rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              filter.short
                ? 'border-accent bg-accent/15 text-text'
                : 'border-fg/10 bg-surface text-subtle hover:text-text'
            }`}
          >
            {t('Courts (< 5 h)')}
          </button>
          {genres.length > 0 && (
            <select
              aria-label={t('Filtrer par genre')}
              value={filter.genre}
              onChange={(e) => setFilter((f) => ({ ...f, genre: e.target.value }))}
              className="cursor-pointer rounded-full border border-fg/10 bg-surface px-3.5 py-1.5 text-xs font-semibold text-text outline-none focus:border-accent"
            >
              <option value="">{t('Tous les genres')}</option>
              {genres.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Résultat du tirage */}
        {picked ? (
          <div
            data-testid="random-picked"
            className={`flex gap-5 rounded-[18px] border border-fg/[.08] bg-surface p-4 transition-opacity ${
              rolling ? 'opacity-70' : 'opacity-100'
            }`}
          >
            <div className="h-[168px] w-[112px] shrink-0 overflow-hidden rounded-[12px] bg-surface-2">
              <CoverArt game={picked} />
            </div>
            <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center gap-2">
                  <PlatformBadge platform={picked.platform} />
                  {picked.meta?.criticScore != null && (
                    <span className="rounded-md bg-accent/15 px-1.5 py-0.5 text-xs font-bold text-accent-ink">
                      {picked.meta.criticScore}
                    </span>
                  )}
                </div>
                <h3 className="m-0 truncate font-display text-xl font-extrabold text-text">{picked.title}</h3>
                <p className="m-0 text-xs text-subtle">{formatCoverMeta(picked)}</p>
                {picked.meta?.genres && picked.meta.genres.length > 0 && (
                  <p className="m-0 truncate text-xs text-muted">
                    {picked.meta.genres.filter((g) => !isTechnicalCategory(g)).slice(0, 3).join(' · ')}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {primary && (
                  <button
                    type="button"
                    disabled={rolling}
                    onClick={() => {
                      void actions[primary.action](picked.id);
                      onClose();
                    }}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-accent px-4 py-2 text-xs font-bold text-on-accent transition-opacity hover:opacity-90 disabled:opacity-50"
                  >
                    <Play size={13} aria-hidden />
                    {primary.label}
                  </button>
                )}
                <button
                  type="button"
                  disabled={rolling}
                  onClick={() => {
                    onClose();
                    navigate(gamePath(picked.id));
                  }}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-fg/10 bg-surface-2 px-4 py-2 text-xs font-semibold text-text transition-colors hover:bg-fg/10 disabled:opacity-50"
                >
                  <ExternalLink size={13} aria-hidden />
                  {t('Voir la fiche')}
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="rounded-[18px] border border-fg/[.08] bg-surface p-6 text-center text-sm text-subtle">
            {t('Aucun jeu ne correspond à ces critères. Essaie de retirer un filtre !')}
          </div>
        )}

        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={roll}
            disabled={candidates.length === 0 || rolling}
            className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-fg/10 bg-surface px-4 py-2.5 text-sm font-semibold text-text transition-colors hover:bg-fg/10 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <RefreshCw size={15} className={rolling ? 'animate-spin' : ''} aria-hidden />
            {t('Relancer le tirage')}
          </button>
        </div>
      </div>
    </div>
  );
}

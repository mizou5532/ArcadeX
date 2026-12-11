import { useEffect, useState } from 'react';
import { Star } from 'lucide-react';
import { GAME_STATUSES, GAME_STATUS_LABELS } from '@shared/library';
import type { Game, GameStatus } from '@shared/types';
import { api } from '../bridge';
import { useToast } from '../hooks';
import { plural, t } from '@shared/i18n';

/**
 * N° 40 : suivi personnel d'un jeu sur sa fiche (statut À jouer / En cours / Terminé / 100 % /
 * Abandonné, note perso sur 5 étoiles). Les notes libres sont dans le journal de partie (n° 55).
 */
export function GameTrackerCard({ game }: { game: Game }) {
  const toast = useToast();
  const [status, setStatus] = useState<GameStatus | undefined>(game.status);
  const [rating, setRating] = useState<number | undefined>(game.userRating);

  useEffect(() => {
    setStatus(game.status);
    setRating(game.userRating);
  }, [game.id, game.status, game.userRating]);

  const save = (patch: { status?: GameStatus | null; rating?: number | null; note?: string | null }) => {
    void api.setGameNote(game.id, patch).catch((e: unknown) => toast(e instanceof Error ? e.message : String(e)));
  };

  const toggleStatus = (st: GameStatus) => {
    const next = status === st ? undefined : st;
    setStatus(next);
    save({ status: next ?? null });
  };

  const toggleRating = (n: number) => {
    const next = rating === n ? undefined : n;
    setRating(next);
    save({ rating: next ?? null });
  };

  return (
    <aside
      aria-label={t('Mon suivi')}
      className="flex flex-col gap-4 rounded-[24px] border border-fg/[.06] bg-surface p-[26px]"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="m-0 font-display text-2xl font-extrabold">{t('Mon suivi')}</h2>
        <div className="flex items-center gap-0.5" role="group" aria-label={t('Note personnelle')}>
          {[1, 2, 3, 4, 5].map((n) => {
            const filled = (rating ?? 0) >= n;
            return (
              <button
                key={n}
                type="button"
                aria-label={plural(n, '{n} étoile', '{n} étoiles')}
                aria-pressed={rating === n}
                onClick={() => toggleRating(n)}
                className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-full transition-transform hover:scale-110 ${
                  filled ? 'text-accent-ink' : 'text-fg/25 hover:text-fg/55'
                }`}
              >
                <Star size={17} fill={filled ? 'currentColor' : 'none'} aria-hidden />
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('Statut du jeu')}>
        {GAME_STATUSES.map((st) => {
          const active = status === st;
          return (
            <button
              key={st}
              type="button"
              aria-pressed={active}
              onClick={() => toggleStatus(st)}
              className={`h-8 cursor-pointer rounded-full border px-3 text-xs font-semibold transition-colors ${
                active
                  ? 'border-accent bg-accent text-on-accent'
                  : 'border-fg/10 bg-surface-2/60 text-soft hover:bg-fg/10'
              }`}
            >
              {GAME_STATUS_LABELS[st]}
            </button>
          );
        })}
      </div>

    </aside>
  );
}

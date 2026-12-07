import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Calendar, Sparkles, Trophy, X } from 'lucide-react';
import { formatPlaytime } from '@shared/format';
import { buildYearRecap } from '@shared/recap';
import type { ActivityDay, Game } from '@shared/types';
import { gamePath } from '../hooks';
import { CoverArt } from './ArtImage';
import { numberFormat, t } from '@shared/i18n';

const intFmt = () => numberFormat();

/**
 * N° 44 : modale récapitulative « Ton année YYYY ».
 */
export function YearRecapModal({
  games,
  activity,
  initialYear,
  onClose,
}: {
  games: Game[];
  activity: ActivityDay[];
  initialYear?: number;
  onClose: () => void;
}) {
  const defaultYear = initialYear ?? new Date().getFullYear();
  const [year, setYear] = useState(defaultYear);
  const recap = useMemo(() => buildYearRecap(games, activity, year), [games, activity, year]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const years = recap.availableYears.includes(year) ? recap.availableYears : [year, ...recap.availableYears];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4 py-6 backdrop-blur-sm"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('Ton année {year}', { year })}
        className="flex max-h-[90vh] w-full max-w-[680px] flex-col gap-6 overflow-y-auto rounded-[28px] border border-fg/12 bg-popover p-7 shadow-[0_28px_90px_rgba(0,0,0,.7)]"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent/15 text-accent">
              <Sparkles size={24} aria-hidden />
            </span>
            <div>
              <h2 className="m-0 font-display text-3xl font-extrabold tracking-tight text-text">
                {t('Ton année {year}', { year })}
              </h2>
              <p className="m-0 text-sm text-subtle">{t('Rétrospective de toute ta bibliothèque')}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {years.length > 1 && (
              <select
                aria-label={t('Choisir une année')}
                value={year}
                onChange={(e) => setYear(Number(e.target.value))}
                className="cursor-pointer rounded-full border border-fg/12 bg-surface px-3.5 py-1.5 text-sm font-semibold text-text outline-none focus:border-accent"
              >
                {years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              aria-label={t('Fermer')}
              onClick={onClose}
              className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-subtle transition-colors hover:bg-fg/10 hover:text-text"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {recap.gamesPlayedCount === 0 ? (
          <div className="rounded-[20px] border border-fg/[.08] bg-surface p-8 text-center text-sm text-subtle">
            {t('Aucune partie enregistrée pour {year}.', { year })}
          </div>
        ) : (
          <>
            {/* 4 chiffres clés */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="flex flex-col gap-1 rounded-[18px] border border-fg/[.06] bg-surface p-4">
                <span className="text-[11px] font-bold uppercase tracking-wider text-subtle">{t('Jeux lancés')}</span>
                <span className="font-display text-3xl font-extrabold text-text">
                  {intFmt().format(recap.gamesPlayedCount)}
                </span>
              </div>
              <div className="flex flex-col gap-1 rounded-[18px] border border-fg/[.06] bg-surface p-4">
                <span className="text-[11px] font-bold uppercase tracking-wider text-subtle">
                  {recap.estimatedFromTotal ? t('Temps cumulé') : t('Temps joué')}
                </span>
                <span className="font-display text-3xl font-extrabold text-accent">
                  {formatPlaytime(recap.totalMinutes)}
                </span>
              </div>
              <div className="flex flex-col gap-1 rounded-[18px] border border-fg/[.06] bg-surface p-4">
                <span className="text-[11px] font-bold uppercase tracking-wider text-subtle">{t('Jours actifs')}</span>
                <span className="font-display text-3xl font-extrabold text-text">
                  {intFmt().format(recap.activeDays)}
                </span>
              </div>
              <div className="flex flex-col gap-1 rounded-[18px] border border-fg/[.06] bg-surface p-4">
                <span className="text-[11px] font-bold uppercase tracking-wider text-subtle">{t('Succès')}</span>
                <span className="font-display text-3xl font-extrabold text-text">
                  {intFmt().format(recap.achievementsUnlocked)}
                </span>
              </div>
            </div>

            {/* Faits marquants */}
            {(recap.favoriteGenre || recap.mostActiveMonth) && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {recap.favoriteGenre && (
                  <div className="flex items-center gap-3 rounded-[18px] border border-fg/[.06] bg-surface px-4 py-3.5">
                    <Trophy size={18} className="shrink-0 text-accent" aria-hidden />
                    <div className="min-w-0">
                      <div className="text-xs text-subtle">{t("Genre de l'année")}</div>
                      <div className="truncate font-display text-base font-extrabold text-text">
                        {recap.favoriteGenre.genre}{' '}
                        <span className="text-xs font-normal text-subtle">
                          ({recap.favoriteGenre.count} jeu{recap.favoriteGenre.count > 1 ? 'x' : ''})
                        </span>
                      </div>
                    </div>
                  </div>
                )}
                {recap.mostActiveMonth && (
                  <div className="flex items-center gap-3 rounded-[18px] border border-fg/[.06] bg-surface px-4 py-3.5">
                    <Calendar size={18} className="shrink-0 text-accent" aria-hidden />
                    <div className="min-w-0">
                      <div className="text-xs text-subtle">{t('Mois le plus actif')}</div>
                      <div className="truncate font-display text-base font-extrabold capitalize text-text">
                        {recap.mostActiveMonth.label}{' '}
                        <span className="text-xs font-normal normal-case text-subtle">
                          ({recap.mostActiveMonth.days} jour{recap.mostActiveMonth.days > 1 ? 's' : ''})
                        </span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Top 5 */}
            {recap.topGames.length > 0 && (
              <div className="flex flex-col gap-2.5">
                <h3 className="m-0 font-display text-lg font-extrabold text-text">
                  {t('Tes {length} jeux de {year}', { length: recap.topGames.length, year })}
                </h3>
                <div className="flex flex-col gap-2">
                  {recap.topGames.map((item, idx) => (
                    <Link
                      key={item.game.id}
                      to={gamePath(item.game.id)}
                      onClick={onClose}
                      className="flex items-center gap-3 rounded-[14px] border border-fg/[.05] bg-surface px-3 py-2 transition-colors hover:border-accent/40 hover:bg-surface-2"
                    >
                      <span className="w-5 text-center font-display text-sm font-extrabold text-accent">
                        #{idx + 1}
                      </span>
                      <div className="h-[44px] w-[30px] shrink-0 overflow-hidden rounded-md bg-surface-2">
                        <CoverArt game={item.game} compact />
                      </div>
                      <span className="min-w-0 flex-1 truncate text-sm font-semibold text-text">
                        {item.game.title}
                      </span>
                      <span className="shrink-0 text-xs font-semibold text-subtle">
                        {item.minutes > 0 ? formatPlaytime(item.minutes) : t('Lancé')}
                      </span>
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

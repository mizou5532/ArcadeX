import { Link } from 'react-router-dom';
import { ExternalLink } from 'lucide-react';
import { formatPlaytime } from '@shared/format';
import { beatProgress } from '@shared/insights';
import type { Game } from '@shared/types';
import { useSettings } from '../hooks';
import { t } from '@shared/i18n';

/** N° 64 : durée pour finir (IGDB) et progression d'après le temps joué. */
export function GameTimeToBeat({ game }: { game: Game }) {
  const { data: settings } = useSettings();
  const ttb = game.meta?.timeToBeat;
  const hltb = `https://howlongtobeat.com/?q=${encodeURIComponent(game.title)}`;
  const progress = beatProgress(game);
  const rows = ttb
    ? ([[t('Histoire'), ttb.main], [t('Histoire + extras'), ttb.extra], ['100 %', ttb.completionist]] as const).filter(([, v]) => !!v)
    : [];
  const max = Math.max(1, ...rows.map(([, v]) => v ?? 0));

  return (
    <aside aria-label={t('Durée pour finir')} className="flex flex-col gap-4 rounded-[24px] border border-fg/[.06] bg-surface p-[26px]">
      <h2 className="m-0 font-display text-2xl font-extrabold">{t('Durée pour finir')}</h2>
      {rows.length > 0 ? (
        <>
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {rows.map(([label, v]) => (
              <li key={label} className="flex flex-col gap-1.5">
                <div className="flex items-baseline justify-between text-sm">
                  <span className="text-soft">{label}</span>
                  <span className="font-semibold tabular-nums text-text">{formatPlaytime(v ?? null)}</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-fg/10">
                  <div className="h-full rounded-full bg-fg/40" style={{ width: `${((v ?? 0) / max) * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
          {progress !== null && (
            <div className="flex flex-col gap-1.5 rounded-[14px] border border-fg/[.06] bg-bg/40 p-3.5">
              <div className="flex items-baseline justify-between text-sm">
                <span className="font-semibold text-text">{t('Ta progression')}</span>
                <span className="font-display text-lg font-extrabold tabular-nums text-accent-ink">{progress} %</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-fg/10" role="progressbar" aria-label={t('Progression vers la fin de l’histoire')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
                <div className="h-full rounded-full bg-accent" style={{ width: `${progress}%` }} />
              </div>
              <span className="text-xs text-subtle">
                {progress >= 100 ? t('Tu as dépassé la durée moyenne de l’histoire.') : t('Environ {time} restantes pour l’histoire, d’après ton temps de jeu.', { time: formatPlaytime(Math.max(0, (ttb!.main ?? ttb!.extra ?? 0) - (game.playtimeMinutes ?? 0))) })}
              </span>
            </div>
          )}
          <span className="text-[11px] text-muted">{t('Durées moyennes des joueurs (IGDB).')}</span>
        </>
      ) : ttb === null ? (
        <p className="m-0 text-sm text-subtle">{t('Durée inconnue pour ce jeu.')}</p>
      ) : settings && !settings.igdb.configured ? (
        <p className="m-0 text-sm text-subtle">
          {t('Connecte IGDB dans les')}{' '}
          <Link to="/settings" className="font-semibold text-accent-ink hover:underline">{t('Réglages')}</Link>{' '}
          {t('pour connaître la durée de tes jeux.')}
        </p>
      ) : (
        <p className="m-0 text-sm text-subtle">{t('Durée en cours de recherche…')}</p>
      )}
      <a href={hltb} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 self-start text-xs font-semibold text-steam hover:underline">
        {t('Voir sur HowLongToBeat')}
        <ExternalLink size={12} aria-hidden />
      </a>
    </aside>
  );
}

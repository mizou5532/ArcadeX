import { reviewLabel } from '@shared/reviews';
import { formatBytes, formatLastPlayed, formatPlaytime } from '@shared/format';
import { hasUpdate } from '@shared/library';
import type { Game } from '@shared/types';
import { locale, t } from '@shared/i18n';

function shortLastPlayed(iso: string | null, playtime: number | null): string {
  const full = formatLastPlayed(iso, playtime);
  const played = t('Joué ');
  if (full.startsWith(played)) {
    const rest = full.slice(played.length);
    return rest.charAt(0).toUpperCase() + rest.slice(1);
  }
  return full;
}

function criticBadgeStyle(score: number): { background: string; color: string } {
  if (score >= 75) return { background: 'var(--score-high)', color: 'var(--on-score-high)' };
  if (score >= 50) return { background: 'var(--score-mid)', color: 'var(--on-score-mid)' };
  return { background: 'var(--score-low)', color: 'var(--on-score-low)' };
}

export function StatTiles({ game }: { game: Game }) {
  const isSteam = game.platform === 'steam';
  const last = shortLastPlayed(game.lastPlayed, game.playtimeMinutes);
  const playtime = formatPlaytime(game.playtimeMinutes);
  const ach = game.achievements && game.achievements.total > 0 ? game.achievements : null;
  const achPct = ach ? Math.round((ach.unlocked / ach.total) * 100) : 0;
  const critic = game.meta?.criticScore;
  const criticSource =
    game.meta?.criticSource === 'metacritic'
      ? 'Metacritic'
      : game.meta?.criticSource === 'igdb'
        ? 'IGDB'
        : undefined;

  const tileCls = 'flex flex-col gap-1 px-[22px] py-3';
  const labelCls = 'text-[11px] font-bold tracking-[0.1em] text-subtle';

  // N° 19 : pour Epic, on n'affiche que les tuiles utiles (état, taille, version, note, temps si connu).
  if (!isSteam) {
    const statusLabel = hasUpdate(game) ? t('Mise à jour') : game.installed ? t('Installé') : t('Non installé');
    return (
      <div className="flex flex-wrap divide-x divide-fg/[.07] overflow-hidden rounded-[18px] border border-fg/[.08] bg-surface/72 backdrop-blur-md">
        <div className={tileCls}>
          <span className={labelCls}>{t('ÉTAT')}</span>
          <span className="text-lg font-bold text-text">{statusLabel}</span>
        </div>

        {game.sizeOnDisk != null && (
          <div className={tileCls}>
            <span className={labelCls}>{t('TAILLE')}</span>
            <span className="text-lg font-bold text-text">{formatBytes(game.sizeOnDisk)}</span>
          </div>
        )}

        {game.playtimeMinutes !== null && (
          <div className={tileCls}>
            <span className={labelCls}>{t('TEMPS DE JEU')}</span>
            <span className="text-lg font-bold text-text">{playtime}</span>
          </div>
        )}

        {game.lastPlayed && (
          <div className={tileCls}>
            <span className={labelCls}>{t('DERNIÈRE SESSION')}</span>
            <span className="text-lg font-bold text-text">{last}</span>
          </div>
        )}

        {game.version && (
          <div className={tileCls}>
            <span className={labelCls}>{t('VERSION')}</span>
            <span className="max-w-[160px] truncate text-lg font-bold text-text" title={game.version}>
              {game.version}
            </span>
          </div>
        )}

        {critic != null && (
          <div className={tileCls} title={criticSource ? `Source : ${criticSource}` : undefined}>
            <span className={labelCls}>{t('NOTE CRITIQUE')}</span>
            <span className="flex items-center gap-2 text-lg font-bold">
              <span
                className="rounded-lg px-2 py-[1px] font-display font-extrabold"
                style={criticBadgeStyle(critic)}
              >
                {Math.round(critic)}
              </span>
              {criticSource && <span className="text-[13px] font-medium text-subtle">{criticSource}</span>}
            </span>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-wrap divide-x divide-fg/[.07] overflow-hidden rounded-[18px] border border-fg/[.08] bg-surface/72 backdrop-blur-md">
      <div className={tileCls}>
        <span className={labelCls}>{t('DERNIÈRE SESSION')}</span>
        <span className="text-lg font-bold text-text">{last}</span>
      </div>

      <div className={tileCls}>
        <span className={labelCls}>{t('TEMPS DE JEU')}</span>
        <span className="text-lg font-bold text-text">{playtime}</span>
      </div>

      <div data-testid="stat-achievements" className={tileCls}>
        <span className={labelCls}>{t('SUCCÈS')}</span>
        {ach ? (
          <div className="flex items-center gap-3">
            <span className="text-lg font-bold text-text">
              {ach.unlocked}/{ach.total}
            </span>
            <span className="h-1.5 w-[110px] overflow-hidden rounded-full bg-fg/12">
              <span
                className="block h-full rounded-full bg-accent transition-all duration-300"
                style={{ width: `${achPct}%` }}
              />
            </span>
          </div>
        ) : (
          <span className="text-lg font-bold text-text">—</span>
        )}
      </div>

      {game.meta?.steamReviews && (
        <div
          className={tileCls}
          title={t('{toLocaleString} avis sur Steam', { toLocaleString: game.meta.steamReviews.total.toLocaleString(locale()) })}
        >
          <span className={labelCls}>{t('AVIS STEAM')}</span>
          <span className="flex items-center gap-2 text-lg font-bold">
            <span
              className="rounded-lg px-2 py-[1px] font-display font-extrabold"
              style={criticBadgeStyle(game.meta.steamReviews.score)}
            >
              {game.meta.steamReviews.score} %
            </span>
            <span className="text-[13px] font-medium text-subtle">{reviewLabel(game.meta.steamReviews.label)}</span>
          </span>
        </div>
      )}

      {(critic != null || !game.meta?.steamReviews) && (
        <div className={tileCls} title={criticSource ? `Source : ${criticSource}` : undefined}>
          <span className={labelCls}>{t('NOTE CRITIQUE')}</span>
          {critic != null ? (
            <span className="flex items-center gap-2 text-lg font-bold">
              <span
                className="rounded-lg px-2 py-[1px] font-display font-extrabold"
                style={criticBadgeStyle(critic)}
              >
                {Math.round(critic)}
              </span>
              {criticSource && <span className="text-[13px] font-medium text-subtle">{criticSource}</span>}
            </span>
          ) : (
            <span className="text-lg font-bold text-text">—</span>
          )}
        </div>
      )}
    </div>
  );
}

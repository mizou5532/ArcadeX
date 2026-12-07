import { useEffect, useMemo, useRef, useState } from 'react';
import { buildActivityCalendar, type CalendarCell } from '@shared/activity';
import { formatPlaytime } from '@shared/format';
import type { ActivityDay, Game } from '@shared/types';
import { dateFormat, plural, t } from '@shared/i18n';

const CELL_STYLES: Record<CalendarCell['level'], string> = {
  0: 'color-mix(in srgb, var(--fg) 7%, transparent)',
  1: 'color-mix(in srgb, var(--accent) 28%, transparent)',
  2: 'color-mix(in srgb, var(--accent) 52%, transparent)',
  3: 'color-mix(in srgb, var(--accent) 76%, transparent)',
  4: 'var(--accent)',
};

const dateFmt = () => dateFormat({ day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

function cellTitle(c: CalendarCell): string {
  const label = dateFmt().format(new Date(`${c.date}T12:00:00Z`));
  if (c.level === 0) return t('{label} · aucune session enregistrée', { label });
  const parts: string[] = [label];
  if (c.minutes > 0) parts.push(formatPlaytime(c.minutes));
  if (c.gameCount > 0) parts.push(plural(c.gameCount, '{n} jeu', '{n} jeux'));
  return parts.join(' · ');
}

/**
 * N° 41 : calendrier d'activité façon « contributions » sur les 26 dernières semaines (6 mois).
 */
/** Cellule 14 px + espace 6 px : nombre de semaines qui tiennent dans la largeur (6 mois à 1 an). */
const COLUMN_PX = 20;
export const weeksForWidth = (width: number): number => Math.max(26, Math.min(53, Math.floor((width + 6) / COLUMN_PX)));

function periodLabel(weeks: number): string {
  if (weeks >= 52) return t('Dernière année');
  return t('{n} derniers mois', { n: Math.max(6, Math.round(weeks / 4.35)) });
}

export function ActivityCalendar({ games, activity }: { games: Game[]; activity: ActivityDay[] }) {
  // Remplit toute la largeur de la carte : autant de semaines qu'il en tient (6 mois minimum, 1 an maximum).
  const gridRef = useRef<HTMLDivElement>(null);
  const [weekCount, setWeekCount] = useState(26);
  useEffect(() => {
    const el = gridRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([entry]) => setWeekCount(weeksForWidth(entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const cal = useMemo(() => buildActivityCalendar(games, activity, new Date(), weekCount), [games, activity, weekCount]);

  const weeks = useMemo(() => {
    const cols: CalendarCell[][] = [];
    for (let i = 0; i < cal.days.length; i += 7) {
      cols.push(cal.days.slice(i, i + 7));
    }
    return cols;
  }, [cal.days]);

  return (
    <section
      aria-label={t("Calendrier d'activité")}
      className="flex flex-col gap-5 rounded-[22px] border border-fg/[.07] bg-surface/85 p-6"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-4">
        <div>
          <h2 className="m-0 font-display text-xl font-extrabold text-text">{t("Calendrier d'activité")}</h2>
          <p className="m-0 mt-1 text-xs text-subtle">
            {t('{periodLabel} (sessions enregistrées, dernières parties et succès débloqués)', { periodLabel: periodLabel(weekCount) })}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <span className="text-soft">
            <strong className="font-display font-extrabold text-text">{cal.activeDays}</strong> jour{cal.activeDays > 1 ? 's' : ''} actif{cal.activeDays > 1 ? 's' : ''}
          </span>
          {cal.currentStreak > 0 && (
            <span className="text-soft">
              {t('Série :')}{' '} <strong className="font-display font-extrabold text-accent">{cal.currentStreak} j</strong>
            </span>
          )}
          {cal.bestStreak > 1 && (
            <span className="text-soft">
              {t('Record :')}{' '} <strong className="font-display font-extrabold text-text">{cal.bestStreak} j</strong>
            </span>
          )}
        </div>
      </div>

      <div ref={gridRef} className="w-full overflow-x-auto pb-1">
        <div className="flex w-full min-w-max justify-between gap-1.5" role="grid" aria-label={t("Jours d'activité")}>
          {weeks.map((week, wi) => (
            <div key={week[0]?.date ?? wi} className="flex flex-col gap-1.5" role="row">
              {week.map((cell) => (
                <div
                  key={cell.date}
                  role="gridcell"
                  title={cellTitle(cell)}
                  aria-label={cellTitle(cell)}
                  style={{ background: CELL_STYLES[cell.level] }}
                  className="h-3.5 w-3.5 rounded-[4px] transition-transform hover:scale-125"
                />
              ))}
            </div>
          ))}
        </div>
      </div>

      <div className="flex items-center justify-end gap-1.5 text-[11px] text-subtle">
        <span>{t('Moins')}</span>
        {([0, 1, 2, 3, 4] as const).map((lvl) => (
          <span
            key={lvl}
            aria-hidden
            style={{ background: CELL_STYLES[lvl] }}
            className="h-3 w-3 rounded-[3px]"
          />
        ))}
        <span>{t('Plus')}</span>
      </div>
    </section>
  );
}

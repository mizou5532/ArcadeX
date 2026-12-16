import { useMemo } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatPlaytime } from '@shared/format';
import { summarizeGameHistory } from '@shared/game-history';
import type { GameHistory } from '@shared/types';
import { AXIS, BAR_CURSOR, TOOLTIP_PROPS } from '../chart-theme';
import { useReducedMotionPref } from '../appearance';
import { dateFormat, t } from '@shared/i18n';

const dateFmt = () => dateFormat({ day: 'numeric', month: 'long', year: 'numeric' });
const shortFmt = () => dateFormat({ day: 'numeric', month: 'short' });
const sessionFmt = () => dateFormat({ weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const day = (d: string | null) => (d ? dateFmt().format(new Date(`${d}T12:00:00Z`)) : '—');

/** N° 54 : « Ton historique » : temps par semaine, première et dernière partie, sessions. */
export function GameHistoryPanel({ history }: { history: GameHistory | undefined }) {
  const reduced = useReducedMotionPref();
  const s = useMemo(() => summarizeGameHistory(history, new Date()), [history]);

  if (!history || (s.sessions === 0 && s.totalRecorded === 0)) {
    return (
      <p className="m-0 rounded-[18px] border border-fg/[.06] bg-surface/60 px-5 py-4 text-sm text-subtle">
        {t('ArcadeX enregistre ton temps de jeu au fil de tes parties : ton historique apparaîtra ici après ta prochaine session.')}
      </p>
    );
  }

  const tiles: [string, string][] = [
    [t('Première partie'), day(s.firstPlayed)],
    [t('Dernière partie'), day(s.lastPlayed)],
    [t('Cette semaine'), formatPlaytime(s.weekMinutes || null).replace('—', '0 min')],
    [t('Ce mois-ci'), formatPlaytime(s.monthMinutes || null).replace('—', '0 min')],
    ['Sessions', String(s.sessions)],
    [t('Moyenne / session'), s.averageMinutes !== null ? formatPlaytime(s.averageMinutes) : '—'],
    [t('Plus longue session'), s.longest ? formatPlaytime(s.longest.minutes) : '—'],
    [t('Temps enregistré'), formatPlaytime(s.totalRecorded || null)],
  ];
  const chart = s.weeks.map((w) => ({ label: shortFmt().format(new Date(`${w.week}T12:00:00Z`)), hours: Math.round((w.minutes / 60) * 10) / 10 }));

  return (
    <div className="flex flex-col gap-5">
      <dl className="m-0 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {tiles.map(([label, value]) => (
          <div key={label} className="flex flex-col gap-1 rounded-[16px] border border-fg/[.06] bg-surface px-4 py-3">
            <dt className="text-[11px] font-bold uppercase tracking-wider text-muted">{label}</dt>
            <dd className="m-0 font-display text-lg font-extrabold tabular-nums text-text">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="rounded-[20px] border border-fg/[.06] bg-surface p-4">
        <span className="text-xs font-semibold text-subtle">{t('Heures par semaine (6 derniers mois)')}</span>
        <div className="h-[180px] w-full">
          <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 600, height: 180 }}>
            <BarChart data={chart} margin={{ top: 10, right: 6, bottom: 0, left: -18 }}>
              <CartesianGrid stroke={AXIS.grid} vertical={false} />
              <XAxis dataKey="label" stroke={AXIS.muted} fontSize={11} tickLine={false} axisLine={false} interval={3} />
              <YAxis stroke={AXIS.muted} fontSize={11} tickLine={false} axisLine={false} allowDecimals={false} />
              <Tooltip cursor={BAR_CURSOR} {...TOOLTIP_PROPS} formatter={(v) => [`${String(v).replace('.', ',')} h`, t('Temps')]} />
              <Bar dataKey="hours" fill="var(--accent)" radius={[6, 6, 0, 0]} isAnimationActive={!reduced} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
      {s.recent.length > 0 && (
        <div className="flex flex-col gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-muted">{t('Dernières sessions')}</span>
          <ul className="m-0 flex list-none flex-col gap-1 p-0">
            {s.recent.map((x) => (
              <li key={x.start} className="flex items-center justify-between gap-3 rounded-[12px] px-3 py-2 text-sm odd:bg-fg/[.03]">
                <span className="text-soft">{sessionFmt().format(new Date(x.start))}</span>
                <span className="font-semibold tabular-nums text-text">
                  {formatPlaytime(x.minutes)}
                  {!x.live && <span className="ml-1.5 text-xs font-normal text-muted" title={t('Durée déduite du temps de jeu de la plateforme')}>{t('estimée')}</span>}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

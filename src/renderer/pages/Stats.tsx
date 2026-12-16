import { useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { LayoutList, Sparkles } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatBytes, formatPlaytime } from '@shared/format';
import { libraryStats } from '@shared/library';
import { PLATFORM_INFO, platformColor, platformName, PLATFORMS } from '@shared/platforms';
import { CoverArt } from '../components/ArtImage';
import { ActivityCalendar } from '../components/ActivityCalendar';
import { AmbientBackdrop } from '../components/AmbientBackdrop';
import { StoragePanel } from '../components/StoragePanel';
import { YearRecapModal } from '../components/YearRecapModal';
import { StatsLayoutEditor } from '../components/StatsLayoutEditor';
import { AchievementsBlock, BacklogBlock, BadgesBlock, MoneyBlock, CompareBlock, FunBlock, HabitsBlock, LibraryBlock } from '../components/StatsInsights';
import { STATS_BLOCKS, useStatsLayout, type StatsBlockId } from '../stats-layout';
import { gamePath, useLibrary } from '../hooks';
import { AXIS, BAR_CURSOR, TOOLTIP_PROPS, tint } from '../chart-theme';
import { useReducedMotionPref } from '../appearance';
import { numberFormat, plural, t } from '@shared/i18n';

const intFmt = () => numberFormat();
const decFmt = () => numberFormat({ maximumFractionDigits: 1 });


/** De l'accent pur vers un accent fondu dans la surface : suit la couleur d'accent du thème. */
const GENRE_COLORS = Array.from({ length: 9 }, (_, i) => `color-mix(in srgb, var(--accent) ${100 - i * 7}%, var(--surface))`);

const TOOLTIP_STYLE = TOOLTIP_PROPS.contentStyle;

function formatHoursWhole(minutes: number): string {
  const h = Math.round(minutes / 60);
  return `${intFmt().format(h)}\u00a0h`;
}

function formatDaysSubtitle(minutes: number): string {
  const days = minutes / 60 / 24;
  if (days < 1) return t('soit {duration}', { duration: formatPlaytime(minutes) });
  return t('soit {days} jours', { days: decFmt().format(days) });
}

export default function Stats() {
  const navigate = useNavigate();
  const reduced = useReducedMotionPref();
  const { data: library, isLoading } = useLibrary();

  const games = useMemo(() => (library?.games ?? []).filter((g) => !g.hidden), [library?.games]);
  const stats = useMemo(() => libraryStats(games), [games]);

  const gamesById = useMemo(() => new Map(games.map((g) => [g.id, g])), [games]);
  const totalDiskBytes = useMemo(
    () => games.reduce((sum, g) => sum + (g.installed && g.sizeOnDisk ? g.sizeOnDisk : 0), 0),
    [games],
  );

  /** Connecteurs : « 12 Steam · 4 Epic · 1 Riot Games » (Steam et Epic toujours cités). */
  const platformCounts = PLATFORMS.map((platform) => ({
    platform,
    games: stats.byPlatform.find((p) => p.platform === platform)?.games ?? 0,
  }))
    .filter((p) => p.games > 0 || p.platform === 'steam' || p.platform === 'epic')
    .map((p) => `${intFmt().format(p.games)} ${PLATFORM_INFO[p.platform].short}`)
    .join(' · ');
  const installedPct = stats.totalGames > 0 ? Math.round((stats.installedCount / stats.totalGames) * 100) : 0;
  const achPct =
    stats.achievements.total > 0 ? Math.round((stats.achievements.unlocked / stats.achievements.total) * 100) : null;

  const platformChart = stats.byPlatform.map((p) => ({
    platform: p.platform,
    name: platformName(p.platform),
    hours: Math.round((p.minutes / 60) * 10) / 10,
    minutes: p.minutes,
    pct: stats.totalMinutes > 0 ? Math.round((p.minutes / stats.totalMinutes) * 100) : 0,
    color: platformColor(p.platform),
  }));

  const genreChart = stats.byGenre
    .filter((g) => g.minutes > 0)
    .map((g) => ({
      genre: g.genre,
      hours: Math.round((g.minutes / 60) * 10) / 10,
    }));

  const latestYear = stats.byLastPlayedYear.at(-1)?.year;
  const topMaxMinutes = stats.topGames[0]?.minutes ?? 1;

  const scatterData = stats.criticVsPlaytime.map((p) => ({
    ...p,
    hours: Math.round(p.hours * 10) / 10,
  }));

  const neverPlayedPct = stats.totalGames > 0 ? Math.round((stats.neverPlayedCount / stats.totalGames) * 100) : 0;
  const minCriticDomain = useMemo(() => {
    if (scatterData.length === 0) return 0;
    const min = Math.min(...scatterData.map((p) => p.critic));
    return Math.max(0, Math.floor((min - 5) / 10) * 10);
  }, [scatterData]);

  const [recapOpen, setRecapOpen] = useState(false);
  const [layoutOpen, setLayoutOpen] = useState(false);
  const statsLayout = useStatsLayout();
  const activity = useMemo(() => library?.activity ?? [], [library?.activity]);
  const sessions = useMemo(() => library?.sessions ?? [], [library?.sessions]);
  const recapYear = stats.byLastPlayedYear.at(-1)?.year ?? new Date().getFullYear();

  const anim = !reduced;

  if (isLoading && !library) {
    return <div className="px-14 pt-9 text-sm text-subtle">{t('Chargement des statistiques…')}</div>;
  }

  // N° 57 : chaque bloc de la page, rendu dans l'ordre choisi (stats-layout.ts).
  const blocks: Partial<Record<StatsBlockId, ReactNode>> = {
    kpis: (
      <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-[18px]">
        <div
          data-testid="kpi-games"
          className="flex flex-col gap-2 rounded-[20px] border border-fg/[.06] bg-surface p-[22px]"
        >
          <span className="text-xs font-bold tracking-[0.1em] text-subtle">{t('JEUX')}</span>
          <span className="font-display text-[40px] font-extrabold leading-none">
            {intFmt().format(stats.totalGames)}
          </span>
          <span className="text-[13px] text-subtle">
            {platformCounts}
          </span>
          {stats.neverPlayedCount > 0 && (
            <span className="text-xs text-muted">
              {plural(stats.neverPlayedCount, '{neverPlayedCount} jamais lancé', '{neverPlayedCount} jamais lancés', { neverPlayedCount: intFmt().format(stats.neverPlayedCount) })} ({neverPlayedPct} %)
            </span>
          )}
        </div>

        <div className="flex flex-col gap-2 rounded-[20px] border border-fg/[.06] bg-surface p-[22px]">
          <span className="text-xs font-bold tracking-[0.1em] text-subtle">{t('HEURES JOUÉES')}</span>
          <span className="font-display text-[40px] font-extrabold leading-none">
            {formatHoursWhole(stats.totalMinutes)}
          </span>
          <span className="text-[13px] text-subtle">{formatDaysSubtitle(stats.totalMinutes)}</span>
          {stats.twoWeeksMinutes > 0 && (
            <span className="text-xs font-medium text-accent-ink">
              {t('{twoWeeksMinutes} ces 2 dernières semaines', { twoWeeksMinutes: formatPlaytime(stats.twoWeeksMinutes) })}
            </span>
          )}
          {stats.unknownPlaytimeCount > 0 && (
            <span className="text-xs text-muted">
              {plural(stats.unknownPlaytimeCount, 'Temps non communiqué pour {unknownPlaytimeCount} jeu', 'Temps non communiqué pour {unknownPlaytimeCount} jeux', { unknownPlaytimeCount: intFmt().format(stats.unknownPlaytimeCount) })}
            </span>
          )}
        </div>

        <div className="flex flex-col gap-2 rounded-[20px] border border-fg/[.06] bg-surface p-[22px]">
          <span className="text-xs font-bold tracking-[0.1em] text-subtle">{t('INSTALLÉS')}</span>
          <span className="font-display text-[40px] font-extrabold leading-none">
            {intFmt().format(stats.installedCount)}
          </span>
          <span className="text-[13px] text-subtle">
            {t('{installedPct} % de la bibliothèque', { installedPct })}{totalDiskBytes > 0 ? ` · ${formatBytes(totalDiskBytes)}` : ''}
          </span>
        </div>

        <div className="flex flex-col gap-2 rounded-[20px] border border-fg/[.06] bg-surface p-[22px]">
          <span className="text-xs font-bold tracking-[0.1em] text-subtle">{t('SUCCÈS DÉBLOQUÉS')}</span>
          <span className="font-display text-[40px] font-extrabold leading-none">
            {achPct !== null ? `${achPct} %` : '—'}
          </span>
          <span className="text-[13px] text-subtle">
            {stats.achievements.total > 0
              ? t('{unlocked} sur {total} (jeux chargés)', { unlocked: intFmt().format(stats.achievements.unlocked), total: intFmt().format(stats.achievements.total) })
              : t('Aucune donnée chargée')}
          </span>
        </div>
      </div>
    ),
    calendar: <ActivityCalendar games={games} activity={library?.activity ?? []} />,
    platforms: (
        <section
          aria-label={t('Heures par plateforme')}
          className="flex h-full flex-col gap-[22px] rounded-[22px] border border-fg/[.06] bg-surface p-[26px]"
        >
          <h2 className="m-0 font-display text-xl font-extrabold">{t('Heures par plateforme')}</h2>
          {platformChart.length === 0 || stats.totalMinutes === 0 ? (
            <p className="m-0 text-sm text-subtle">{t('Pas encore de temps de jeu enregistré.')}</p>
          ) : (
            <div className="flex flex-wrap items-center gap-7">
              <div className="relative h-[180px] w-[180px] shrink-0">
                <PieChart width={180} height={180}>
                  <Pie
                    data={platformChart}
                    dataKey="hours"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={58}
                    outerRadius={82}
                    strokeWidth={0}
                    isAnimationActive={anim}
                    animationBegin={0}
                    animationDuration={450}
                  >
                    {platformChart.map((entry) => (
                      <Cell key={entry.platform} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip
                    {...TOOLTIP_PROPS}
                    formatter={(val) => [`${decFmt().format(Number(val ?? 0))} h`, t('Temps de jeu')]}
                  />
                </PieChart>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                  <span className="font-display text-[26px] font-extrabold leading-tight">
                    {formatHoursWhole(stats.totalMinutes)}
                  </span>
                  <span className="text-xs text-subtle">{t('au total')}</span>
                </div>
              </div>

              <div className="flex flex-col gap-3.5">
                {platformChart.map((p) => (
                  <div key={p.platform} className="flex items-center gap-2.5">
                    <span className="h-3 w-3 rounded-[4px]" style={{ background: p.color }} />
                    <span className="text-[15px] font-semibold text-text">{p.name}</span>
                    <span className="text-sm text-subtle">
                      {formatHoursWhole(p.minutes)} · {p.pct} %
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
    ),
    genres: (
        <section
          aria-label={t('Heures par genre')}
          className="flex h-full flex-col gap-[18px] rounded-[22px] border border-fg/[.06] bg-surface p-[26px]"
        >
          <h2 className="m-0 font-display text-xl font-extrabold">{t('Heures par genre')}</h2>
          {genreChart.length === 0 ? (
            <p className="m-0 text-sm text-subtle">{t('Aucun genre renseigné pour le moment.')}</p>
          ) : (
            <div className="h-[260px] w-full">
              <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 520, height: 260 }}>
                <BarChart data={genreChart} layout="vertical" margin={{ top: 4, right: 24, bottom: 4, left: 16 }}>
                  <CartesianGrid stroke={AXIS.grid} horizontal={false} />
                  <XAxis type="number" stroke={AXIS.muted} fontSize={12} unit=" h" tickLine={false} axisLine={false} />
                  <YAxis
                    type="category"
                    dataKey="genre"
                    width={110}
                    stroke={AXIS.soft}
                    fontSize={13}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip
                    cursor={BAR_CURSOR}
                    {...TOOLTIP_PROPS}
                    formatter={(val) => [`${decFmt().format(Number(val ?? 0))} h`, t('Heures')]}
                  />
                  <Bar dataKey="hours" radius={[0, 999, 999, 0]} barSize={16} isAnimationActive={anim}>
                    {genreChart.map((entry, idx) => (
                      <Cell key={entry.genre} fill={GENRE_COLORS[idx % GENRE_COLORS.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
    ),
    top: (
        <section
          aria-label={t('Tes 10 jeux les plus joués')}
          className="flex h-full flex-col gap-[18px] rounded-[22px] border border-fg/[.06] bg-surface p-[26px]"
        >
          <h2 className="m-0 font-display text-xl font-extrabold">{t('Tes 10 jeux les plus joués')}</h2>
          {stats.topGames.length === 0 ? (
            <p className="m-0 text-sm text-subtle">{t('Aucun jeu lancé pour le moment.')}</p>
          ) : (
            <div className="flex flex-col gap-2.5">
              {stats.topGames.map((g, idx) => {
                const full = gamesById.get(g.id);
                const widthPct = Math.max(4, Math.round((g.minutes / topMaxMinutes) * 100));
                return (
                  <Link
                    key={g.id}
                    to={gamePath(g.id)}
                    className="group grid grid-cols-[26px_30px_minmax(120px,190px)_minmax(0,1fr)_74px] items-center gap-3 rounded-xl px-1.5 py-1 transition-colors hover:bg-fg/[.04]"
                  >
                    <span className="text-right text-[13px] text-subtle">{idx + 1}</span>
                    <div className="h-[45px] w-[30px] overflow-hidden rounded-md bg-surface-2">
                      {full ? (
                        <CoverArt game={full} compact />
                      ) : null}
                    </div>
                    <span className="truncate text-sm font-semibold text-text">{g.title}</span>
                    <div className="h-3 overflow-hidden rounded-full bg-fg/[.06]">
                      <div
                        className="h-full rounded-full transition-all duration-300 group-hover:brightness-110"
                        style={{
                          width: `${widthPct}%`,
                          background: 'linear-gradient(90deg, color-mix(in srgb, var(--accent) 75%, black), var(--accent))',
                        }}
                      />
                    </div>
                    <span className="text-right text-sm font-semibold text-text">{formatPlaytime(g.minutes)}</span>
                  </Link>
                );
              })}
            </div>
          )}
        </section>
    ),
    years: (
        <section
          aria-label={t('Jeux par année de dernière session')}
          className="flex h-full flex-col gap-[18px] rounded-[22px] border border-fg/[.06] bg-surface p-[26px]"
        >
          <h2 className="m-0 font-display text-xl font-extrabold">{t('Jeux par année de dernière session')}</h2>
          {stats.byLastPlayedYear.length === 0 ? (
            <p className="m-0 text-sm text-subtle">{t('Aucune date de session disponible.')}</p>
          ) : (
            <div className="h-[320px] w-full flex-1">
              <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 360, height: 320 }}>
                <BarChart data={stats.byLastPlayedYear} margin={{ top: 12, right: 12, bottom: 8, left: -12 }}>
                  <CartesianGrid stroke={AXIS.grid} vertical={false} />
                  <XAxis dataKey="year" stroke={AXIS.subtle} fontSize={12} tickLine={false} axisLine={false} />
                  <YAxis allowDecimals={false} stroke={AXIS.muted} fontSize={12} tickLine={false} axisLine={false} />
                  <Tooltip
                    cursor={BAR_CURSOR}
                    {...TOOLTIP_PROPS}
                    formatter={(val) => [plural(Number(val), '{n} jeu', '{n} jeux'), t('Dernière session')]}
                  />
                  <Bar dataKey="games" radius={[10, 10, 4, 4]} maxBarSize={52} isAnimationActive={anim}>
                    {stats.byLastPlayedYear.map((entry) => (
                      <Cell
                        key={entry.year}
                        fill={entry.year === latestYear ? 'var(--accent)' : tint('--accent', 40)}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
    ),
    scatter: (
      <section
        aria-label={t('Note critique vs temps de jeu')}
        className="flex flex-col gap-[18px] rounded-[22px] border border-fg/[.06] bg-surface p-[26px]"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex flex-col gap-1">
            <h2 className="m-0 font-display text-xl font-extrabold">{t('Note critique vs temps de jeu')}</h2>
            <span className="text-xs text-subtle">
              {t('En bas à droite : pépites à lancer · En haut à droite : coups de cœur')}
            </span>
          </div>
          <span className="text-xs text-subtle">{t('Clique sur un point pour ouvrir la fiche du jeu')}</span>
        </div>
        {scatterData.length === 0 ? (
          <p className="m-0 text-sm text-subtle">{t('Pas assez de jeux notés pour afficher le nuage de points.')}</p>
        ) : (
          <div className="h-[300px] w-full">
            <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 900, height: 300 }}>
              <ScatterChart margin={{ top: 12, right: 24, bottom: 12, left: 4 }}>
                <CartesianGrid stroke={AXIS.grid} />
                <XAxis
                  type="number"
                  dataKey="critic"
                  name={t('Note critique')}
                  domain={[minCriticDomain, 100]}
                  stroke={AXIS.subtle}
                  fontSize={12}
                  tickLine={false}
                />
                <YAxis
                  type="number"
                  dataKey="hours"
                  name={t('Heures')}
                  unit=" h"
                  stroke={AXIS.subtle}
                  fontSize={12}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ strokeDasharray: '3 3', stroke: tint('--fg', 20) }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const item = payload[0].payload as (typeof scatterData)[number];
                    return (
                      <div style={TOOLTIP_STYLE} className="px-3 py-2 shadow-lg">
                        <div className="font-semibold text-text">{item.title}</div>
                        <div className="text-xs text-subtle">
                          {t('Note :')}{' '} <strong className="text-accent-ink">{item.critic}</strong> · {decFmt().format(item.hours)} h
                        </div>
                      </div>
                    );
                  }}
                />
                <Scatter
                  data={scatterData}
                  fill="var(--accent)"
                  fillOpacity={0.85}
                  className="cursor-pointer"
                  isAnimationActive={anim}
                  onClick={(point) => {
                    const id = (point.payload as { id?: string } | undefined)?.id;
                    if (id) navigate(gamePath(id));
                  }}
                />
              </ScatterChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>
    ),
    storage: <StoragePanel games={games} />,
    habits: <HabitsBlock activity={activity} sessions={sessions} />,
    compare: <CompareBlock games={games} activity={activity} sessions={sessions} />,
    library: <LibraryBlock games={games} />,
    achievements: <AchievementsBlock games={games} />,
    fun: <FunBlock games={games} activity={activity} sessions={sessions} />,
    badges: <BadgesBlock games={games} activity={activity} sessions={sessions} />,
    backlog: <BacklogBlock games={games} activity={activity} />,
    money: <MoneyBlock games={games} />,
  };
  const visibleBlocks = statsLayout.filter((p) => p.visible && blocks[p.id] != null);

  return (
    <div className="relative isolate flex flex-col gap-7 px-14 pb-16 pt-9">
      <AmbientBackdrop games={games} />
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <h1 className="m-0 font-display text-[40px] font-extrabold leading-none tracking-[-0.02em]">{t('Tes stats')}</h1>
          <span className="text-[15px] text-subtle">{t('Toutes tes plateformes réunies')}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          onClick={() => setLayoutOpen(true)}
          className="ghost inline-flex h-10 cursor-pointer items-center gap-2 rounded-full border border-fg/15 px-4 text-sm font-semibold text-text"
        >
          <LayoutList size={15} aria-hidden />
          {t('Personnaliser')}
        </button>
        <button
          type="button"
          onClick={() => setRecapOpen(true)}
          className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-accent px-5 py-2.5 text-sm font-bold text-on-accent transition-opacity hover:opacity-90"
        >
          <Sparkles size={16} aria-hidden />
          {t('Ton année {recapYear}', { recapYear })}
        </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-[18px] xl:grid-cols-2">
        {visibleBlocks.map((p) => (
          <div key={p.id} data-block={p.id} className={`min-w-0 ${STATS_BLOCKS.find((b) => b.id === p.id)?.wide ? 'xl:col-span-2' : ''}`}>
            {blocks[p.id]}
          </div>
        ))}
      </div>

      {layoutOpen && <StatsLayoutEditor onClose={() => setLayoutOpen(false)} />}


      {recapOpen && (
        <YearRecapModal
          games={games}
          activity={library?.activity ?? []}
          initialYear={recapYear}
          onClose={() => setRecapOpen(false)}
        />
      )}
    </div>
  );
}

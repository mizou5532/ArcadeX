import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useReducedMotion } from 'framer-motion';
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
import { ArtImage, CoverFallback, coverSrcs } from '../components/ArtImage';
import { gamePath, useLibrary } from '../hooks';

const intFmt = new Intl.NumberFormat('fr-FR');
const decFmt = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });

const PLATFORM_COLOR: Record<'steam' | 'epic', string> = {
  steam: '#66c0f4',
  epic: '#e8e8e8',
};

const PLATFORM_LABEL: Record<'steam' | 'epic', string> = {
  steam: 'Steam',
  epic: 'Epic',
};

const GENRE_COLORS = ['#f5c542', '#eab338', '#dfa22e', '#d19026', '#c27e1f', '#b06d1a', '#9c5d16', '#864e13', '#6e4010'];

const TOOLTIP_STYLE = {
  backgroundColor: 'rgba(18,20,27,.96)',
  border: '1px solid rgba(255,255,255,.12)',
  borderRadius: '12px',
  color: '#f4f5f7',
  fontSize: '13px',
};

function formatHoursWhole(minutes: number): string {
  const h = Math.round(minutes / 60);
  return `${intFmt.format(h)}\u00a0h`;
}

function formatDaysSubtitle(minutes: number): string {
  const days = minutes / 60 / 24;
  if (days < 1) return `soit ${formatPlaytime(minutes)}`;
  return `soit ${decFmt.format(days)} jours`;
}

export default function Stats() {
  const navigate = useNavigate();
  const reduced = useReducedMotion();
  const { data: library, isLoading } = useLibrary();

  const games = library?.games ?? [];
  const stats = useMemo(() => libraryStats(games), [games]);

  const gamesById = useMemo(() => new Map(games.map((g) => [g.id, g])), [games]);
  const totalDiskBytes = useMemo(
    () => games.reduce((sum, g) => sum + (g.installed && g.sizeOnDisk ? g.sizeOnDisk : 0), 0),
    [games],
  );

  const steamEntry = stats.byPlatform.find((p) => p.platform === 'steam');
  const epicEntry = stats.byPlatform.find((p) => p.platform === 'epic');
  const installedPct = stats.totalGames > 0 ? Math.round((stats.installedCount / stats.totalGames) * 100) : 0;
  const achPct =
    stats.achievements.total > 0 ? Math.round((stats.achievements.unlocked / stats.achievements.total) * 100) : null;

  const platformChart = stats.byPlatform.map((p) => ({
    platform: p.platform,
    name: PLATFORM_LABEL[p.platform],
    hours: Math.round((p.minutes / 60) * 10) / 10,
    minutes: p.minutes,
    pct: stats.totalMinutes > 0 ? Math.round((p.minutes / stats.totalMinutes) * 100) : 0,
    color: PLATFORM_COLOR[p.platform],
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

  const anim = !reduced;

  if (isLoading && !library) {
    return <div className="px-14 pt-9 text-sm text-[#a3a8b8]">Chargement des statistiques…</div>;
  }

  return (
    <div className="flex flex-col gap-7 px-14 pb-16 pt-9">
      <div className="flex flex-col gap-1.5">
        <h1 className="m-0 font-display text-[40px] font-extrabold leading-none tracking-[-0.02em]">Tes stats</h1>
        <span className="text-[15px] text-[#a3a8b8]">Steam et Epic réunis</span>
      </div>

      {/* KPI cards */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-[18px]">
        <div
          data-testid="kpi-games"
          className="flex flex-col gap-2 rounded-[20px] border border-white/[.06] bg-surface p-[22px]"
        >
          <span className="text-xs font-bold tracking-[0.1em] text-[#a3a8b8]">JEUX</span>
          <span className="font-display text-[40px] font-extrabold leading-none">
            {intFmt.format(stats.totalGames)}
          </span>
          <span className="text-[13px] text-[#a3a8b8]">
            {intFmt.format(steamEntry?.games ?? 0)} Steam · {intFmt.format(epicEntry?.games ?? 0)} Epic
          </span>
        </div>

        <div className="flex flex-col gap-2 rounded-[20px] border border-white/[.06] bg-surface p-[22px]">
          <span className="text-xs font-bold tracking-[0.1em] text-[#a3a8b8]">HEURES JOUÉES</span>
          <span className="font-display text-[40px] font-extrabold leading-none">
            {formatHoursWhole(stats.totalMinutes)}
          </span>
          <span className="text-[13px] text-[#a3a8b8]">{formatDaysSubtitle(stats.totalMinutes)}</span>
        </div>

        <div className="flex flex-col gap-2 rounded-[20px] border border-white/[.06] bg-surface p-[22px]">
          <span className="text-xs font-bold tracking-[0.1em] text-[#a3a8b8]">INSTALLÉS</span>
          <span className="font-display text-[40px] font-extrabold leading-none">
            {intFmt.format(stats.installedCount)}
          </span>
          <span className="text-[13px] text-[#a3a8b8]">
            {installedPct} % de la bibliothèque{totalDiskBytes > 0 ? ` · ${formatBytes(totalDiskBytes)}` : ''}
          </span>
        </div>

        <div className="flex flex-col gap-2 rounded-[20px] border border-white/[.06] bg-surface p-[22px]">
          <span className="text-xs font-bold tracking-[0.1em] text-[#a3a8b8]">SUCCÈS DÉBLOQUÉS</span>
          <span className="font-display text-[40px] font-extrabold leading-none">
            {achPct !== null ? `${achPct} %` : '—'}
          </span>
          <span className="text-[13px] text-[#a3a8b8]">
            {stats.achievements.total > 0
              ? `${intFmt.format(stats.achievements.unlocked)} sur ${intFmt.format(stats.achievements.total)} (jeux chargés)`
              : 'Aucune donnée chargée'}
          </span>
        </div>
      </div>

      {/* Row 1: Platform donut + Hours by genre */}
      <div className="flex flex-wrap gap-[18px]">
        <section
          aria-label="Heures par plateforme"
          className="flex flex-[1_1_340px] flex-col gap-[22px] rounded-[22px] border border-white/[.06] bg-surface p-[26px]"
        >
          <h2 className="m-0 font-display text-xl font-extrabold">Heures par plateforme</h2>
          {platformChart.length === 0 || stats.totalMinutes === 0 ? (
            <p className="m-0 text-sm text-[#a3a8b8]">Pas encore de temps de jeu enregistré.</p>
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
                    contentStyle={TOOLTIP_STYLE}
                    formatter={(val) => [`${decFmt.format(Number(val ?? 0))} h`, 'Temps de jeu']}
                  />
                </PieChart>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                  <span className="font-display text-[26px] font-extrabold leading-tight">
                    {formatHoursWhole(stats.totalMinutes)}
                  </span>
                  <span className="text-xs text-[#a3a8b8]">au total</span>
                </div>
              </div>

              <div className="flex flex-col gap-3.5">
                {platformChart.map((p) => (
                  <div key={p.platform} className="flex items-center gap-2.5">
                    <span className="h-3 w-3 rounded-[4px]" style={{ background: p.color }} />
                    <span className="text-[15px] font-semibold text-text">{p.name}</span>
                    <span className="text-sm text-[#a3a8b8]">
                      {formatHoursWhole(p.minutes)} · {p.pct} %
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        <section
          aria-label="Heures par genre"
          className="flex flex-[2_1_520px] flex-col gap-[18px] rounded-[22px] border border-white/[.06] bg-surface p-[26px]"
        >
          <h2 className="m-0 font-display text-xl font-extrabold">Heures par genre</h2>
          {genreChart.length === 0 ? (
            <p className="m-0 text-sm text-[#a3a8b8]">Aucun genre renseigné pour le moment.</p>
          ) : (
            <div className="h-[260px] w-full">
              <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 520, height: 260 }}>
                <BarChart data={genreChart} layout="vertical" margin={{ top: 4, right: 24, bottom: 4, left: 16 }}>
                  <CartesianGrid stroke="rgba(255,255,255,.06)" horizontal={false} />
                  <XAxis type="number" stroke="#8b90a0" fontSize={12} unit=" h" tickLine={false} axisLine={false} />
                  <YAxis
                    type="category"
                    dataKey="genre"
                    width={110}
                    stroke="#d4d7e0"
                    fontSize={13}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: 'rgba(255,255,255,.04)' }}
                    contentStyle={TOOLTIP_STYLE}
                    formatter={(val) => [`${decFmt.format(Number(val ?? 0))} h`, 'Heures']}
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
      </div>

      {/* Row 2: Top 10 games + Games by last played year */}
      <div className="flex flex-wrap gap-[18px]">
        <section
          aria-label="Tes 10 jeux les plus joués"
          className="flex flex-[2_1_560px] flex-col gap-[18px] rounded-[22px] border border-white/[.06] bg-surface p-[26px]"
        >
          <h2 className="m-0 font-display text-xl font-extrabold">Tes 10 jeux les plus joués</h2>
          {stats.topGames.length === 0 ? (
            <p className="m-0 text-sm text-[#a3a8b8]">Aucun jeu lancé pour le moment.</p>
          ) : (
            <div className="flex flex-col gap-2.5">
              {stats.topGames.map((g, idx) => {
                const full = gamesById.get(g.id);
                const widthPct = Math.max(4, Math.round((g.minutes / topMaxMinutes) * 100));
                return (
                  <Link
                    key={g.id}
                    to={gamePath(g.id)}
                    className="group grid grid-cols-[26px_30px_minmax(120px,190px)_minmax(0,1fr)_74px] items-center gap-3 rounded-xl px-1.5 py-1 transition-colors hover:bg-white/[.04]"
                  >
                    <span className="text-right text-[13px] text-[#a3a8b8]">{idx + 1}</span>
                    <div className="h-[45px] w-[30px] overflow-hidden rounded-md bg-surface-2">
                      {full ? (
                        <ArtImage
                          srcs={coverSrcs(full)}
                          alt=""
                          fallback={<CoverFallback title={g.title} className="p-0.5 text-[7px]" />}
                          className="h-full w-full object-cover"
                        />
                      ) : null}
                    </div>
                    <span className="truncate text-sm font-semibold text-text">{g.title}</span>
                    <div className="h-3 overflow-hidden rounded-full bg-white/[.06]">
                      <div
                        className="h-full rounded-full transition-all duration-300 group-hover:brightness-110"
                        style={{
                          width: `${widthPct}%`,
                          background: 'linear-gradient(90deg, #b88a1c, #f5c542)',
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

        <section
          aria-label="Jeux par année de dernière session"
          className="flex flex-[1_1_360px] flex-col gap-[18px] rounded-[22px] border border-white/[.06] bg-surface p-[26px]"
        >
          <h2 className="m-0 font-display text-xl font-extrabold">Jeux par année de dernière session</h2>
          {stats.byLastPlayedYear.length === 0 ? (
            <p className="m-0 text-sm text-[#a3a8b8]">Aucune date de session disponible.</p>
          ) : (
            <div className="h-[320px] w-full flex-1">
              <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 360, height: 320 }}>
                <BarChart data={stats.byLastPlayedYear} margin={{ top: 12, right: 12, bottom: 8, left: -12 }}>
                  <CartesianGrid stroke="rgba(255,255,255,.06)" vertical={false} />
                  <XAxis dataKey="year" stroke="#a3a8b8" fontSize={12} tickLine={false} axisLine={false} />
                  <YAxis allowDecimals={false} stroke="#8b90a0" fontSize={12} tickLine={false} axisLine={false} />
                  <Tooltip
                    cursor={{ fill: 'rgba(255,255,255,.04)' }}
                    contentStyle={TOOLTIP_STYLE}
                    formatter={(val) => [`${val} jeu${Number(val) > 1 ? 'x' : ''}`, 'Dernière session']}
                  />
                  <Bar dataKey="games" radius={[10, 10, 4, 4]} maxBarSize={52} isAnimationActive={anim}>
                    {stats.byLastPlayedYear.map((entry) => (
                      <Cell
                        key={entry.year}
                        fill={entry.year === latestYear ? '#f5c542' : 'rgba(245,197,66,.4)'}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>

      {/* Row 3: Critic score vs Playtime scatter plot */}
      <section
        aria-label="Note critique vs temps de jeu"
        className="flex flex-col gap-[18px] rounded-[22px] border border-white/[.06] bg-surface p-[26px]"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="m-0 font-display text-xl font-extrabold">Note critique vs temps de jeu</h2>
          <span className="text-xs text-[#a3a8b8]">Clique sur un point pour ouvrir la fiche du jeu</span>
        </div>
        {scatterData.length === 0 ? (
          <p className="m-0 text-sm text-[#a3a8b8]">Pas assez de jeux notés pour afficher le nuage de points.</p>
        ) : (
          <div className="h-[300px] w-full">
            <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 900, height: 300 }}>
              <ScatterChart margin={{ top: 12, right: 24, bottom: 12, left: 4 }}>
                <CartesianGrid stroke="rgba(255,255,255,.06)" />
                <XAxis
                  type="number"
                  dataKey="critic"
                  name="Note critique"
                  domain={[0, 100]}
                  stroke="#a3a8b8"
                  fontSize={12}
                  tickLine={false}
                />
                <YAxis
                  type="number"
                  dataKey="hours"
                  name="Heures"
                  unit=" h"
                  stroke="#a3a8b8"
                  fontSize={12}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ strokeDasharray: '3 3', stroke: 'rgba(255,255,255,.2)' }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const item = payload[0].payload as (typeof scatterData)[number];
                    return (
                      <div style={TOOLTIP_STYLE} className="px-3 py-2 shadow-lg">
                        <div className="font-semibold text-text">{item.title}</div>
                        <div className="text-xs text-[#a3a8b8]">
                          Note : <strong className="text-accent">{item.critic}</strong> · {decFmt.format(item.hours)} h
                        </div>
                      </div>
                    );
                  }}
                />
                <Scatter
                  data={scatterData}
                  fill="#f5c542"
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
    </div>
  );
}

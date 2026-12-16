import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatPlaytime } from '@shared/format';
import {
  computeBacklog,
  computeAchievementInsights, computeBadges, computeFunFacts, computeHabits, computeLibraryInsights, periodStats, presetPeriods,
  type PeriodPreset, type Session,
} from '@shared/insights';
import type { ActivityDay, Game } from '@shared/types';
import { computeMoney, formatPrice } from '@shared/money';
import { AXIS, BAR_CURSOR, TOOLTIP_PROPS } from '../chart-theme';
import { gamePath, useToast } from '../hooks';
import { useReducedMotionPref } from '../appearance';
import { CoverArt } from './ArtImage';
import { dateFormat, numberFormat, plural, t } from '@shared/i18n';

/** N° 58 à 63 : blocs avancés de la page Stats. */

const intFmt = () => numberFormat();
const monthFmt = () => dateFormat({ month: 'long', year: 'numeric' });
const dayFmt = () => dateFormat({ day: 'numeric', month: 'long' });
const pt = (m: number | null) => (m ? formatPlaytime(m) : '0 min');

function Card({ title, subtitle, actions, children }: { title: string; subtitle?: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex h-full flex-col gap-[18px] rounded-[22px] border border-fg/[.06] bg-surface p-[26px]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2 className="m-0 font-display text-xl font-extrabold">{title}</h2>
          {subtitle && <span className="text-xs text-subtle">{subtitle}</span>}
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-[16px] border border-fg/[.06] bg-bg/40 px-4 py-3">
      <span className="text-[11px] font-bold uppercase tracking-wider text-muted">{label}</span>
      <span className="font-display text-lg font-extrabold tabular-nums text-text">{value}</span>
      {hint && <span className="text-xs text-subtle">{hint}</span>}
    </div>
  );
}

const Empty = ({ children }: { children: ReactNode }) => <p className="m-0 text-sm text-subtle">{children}</p>;

// ---- n° 58 ------------------------------------------------------------------------------------

export function HabitsBlock({ activity, sessions }: { activity: ActivityDay[]; sessions: Session[] }) {
  const h = useMemo(() => computeHabits(activity, sessions, new Date()), [activity, sessions]);
  if (h.activeDays === 0 && sessions.length === 0) {
    return <Card title={t('Tes habitudes')}><Empty>{t('ArcadeX apprend tes habitudes au fil de tes parties : reviens après quelques sessions.')}</Empty></Card>;
  }
  const late = h.latestSession ? new Date(Date.parse(h.latestSession.start) + h.latestSession.minutes * 60_000) : null;
  return (
    <Card title={t('Tes habitudes')} subtitle={t('D’après {activeDays} jours de jeu enregistrés', { activeDays: intFmt().format(h.activeDays) })}>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile label={t('Jour préféré')} value={h.favoriteWeekday ? h.favoriteWeekday.day : '—'} hint={h.favoriteWeekday ? t('{pt} au total', { pt: pt(h.favoriteWeekday.minutes) }) : undefined} />
        <Tile label={t('Plus longue série')} value={h.longestStreak ? plural(h.longestStreak.days, '{n} jour', '{n} jours') : '—'} hint={h.longestStreak ? t('du {from} au {to}', { from: dayFmt().format(new Date(`${h.longestStreak.from}T12:00:00Z`)), to: dayFmt().format(new Date(`${h.longestStreak.to}T12:00:00Z`)) }) : undefined} />
        <Tile label={t('Série en cours')} value={plural(h.currentStreak, '{n} jour', '{n} jours')} hint={h.currentStreak > 0 ? t('Ne la casse pas !') : t('Lance un jeu pour en démarrer une')} />
        <Tile label={t('Session moyenne')} value={h.averageSession !== null ? formatPlaytime(h.averageSession) : '—'} />
        <Tile label={t('Mois record')} value={h.recordMonth ? monthFmt().format(new Date(`${h.recordMonth.month}-15T12:00:00Z`)) : '—'} hint={h.recordMonth ? pt(h.recordMonth.minutes) : undefined} />
        <Tile label={t('Heure habituelle')} value={h.usualHour !== null ? t('vers {hour} h', { hour: h.usualHour }) : '—'} />
        <Tile label={t('Fin la plus tardive')} value={late ? `${late.getHours()} h ${String(late.getMinutes()).padStart(2, '0')}` : '—'} />
        <Tile label={t('Jours joués')} value={intFmt().format(h.activeDays)} />
      </div>
    </Card>
  );
}

// ---- n° 63 ------------------------------------------------------------------------------------

const PRESETS: { id: PeriodPreset; label: string; cur: string; prev: string }[] = [
  { id: 'week', get label() { return t('Semaine'); }, get cur() { return t('Cette semaine'); }, get prev() { return t('La semaine dernière'); } },
  { id: 'month', get label() { return t('Mois'); }, get cur() { return t('Ce mois-ci'); }, get prev() { return t('Le mois dernier'); } },
  { id: 'year', get label() { return t('Année'); }, get cur() { return t('Cette année'); }, get prev() { return t('L’an dernier'); } },
];

export function CompareBlock({ games, activity, sessions }: { games: Game[]; activity: ActivityDay[]; sessions: Session[] }) {
  const [preset, setPreset] = useState<PeriodPreset>('month');
  const info = PRESETS.find((p) => p.id === preset)!;
  const [a, b] = useMemo(() => {
    const [cur, prev] = presetPeriods(preset, new Date());
    return [periodStats(cur, games, activity, sessions), periodStats(prev, games, activity, sessions)];
  }, [preset, games, activity, sessions]);
  const rows: [string, number, number, (n: number) => string][] = [
    [t('Temps de jeu'), a.minutes, b.minutes, (n) => pt(n)],
    [t('Jours joués'), a.activeDays, b.activeDays, (n) => intFmt().format(n)],
    [t('Jeux lancés'), a.games, b.games, (n) => intFmt().format(n)],
    [t('Sessions'), a.sessions, b.sessions, (n) => intFmt().format(n)],
    [t('Nouveaux jeux'), a.newGames, b.newGames, (n) => intFmt().format(n)],
    [t('Succès récents'), a.achievements, b.achievements, (n) => intFmt().format(n)],
  ];
  return (
    <Card
      title={t('Comparer deux périodes')}
      actions={
        <div role="radiogroup" aria-label={t('Période')} className="flex gap-1.5">
          {PRESETS.map((p) => (
            <button key={p.id} type="button" role="radio" aria-checked={preset === p.id} onClick={() => setPreset(p.id)} className={`h-8 cursor-pointer rounded-full px-3 text-xs font-semibold ${preset === p.id ? 'bg-text text-on-light' : 'border border-fg/10 text-soft hover:bg-fg/10'}`}>
              {p.label}
            </button>
          ))}
        </div>
      }
    >
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="text-left text-[11px] uppercase tracking-wider text-muted">
            <th className="pb-2 font-bold" />
            <th className="pb-2 text-right font-bold">{info.cur}</th>
            <th className="pb-2 text-right font-bold">{info.prev}</th>
            <th className="pb-2 text-right font-bold">{t('Écart')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, x, y, f]) => {
            const diff = x - y;
            const pct = y > 0 ? Math.round((diff / y) * 100) : null;
            return (
              <tr key={label} className="border-t border-fg/[.06]">
                <td className="py-2.5 text-soft">{label}</td>
                <td className="py-2.5 text-right font-semibold tabular-nums text-text">{f(x)}</td>
                <td className="py-2.5 text-right tabular-nums text-subtle">{f(y)}</td>
                <td
                  className={`py-2.5 text-right text-xs font-bold tabular-nums ${diff > 0 ? 'text-recent' : diff === 0 ? 'text-muted' : ''}`}
                  style={diff < 0 ? { color: 'var(--score-low)' } : undefined}
                >
                  {diff === 0 ? '=' : `${diff > 0 ? '▲' : '▼'} ${pct !== null ? `${Math.abs(pct)} %` : t('nouveau')}`}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Card>
  );
}

// ---- n° 59 ------------------------------------------------------------------------------------

export function LibraryBlock({ games }: { games: Game[] }) {
  const reduced = useReducedMotionPref();
  const l = useMemo(() => computeLibraryInsights(games), [games]);
  /** Connecteurs : jeux hors Steam et Epic (Riot, Xbox, Battle.net…). */
  const others = games.length - l.steam - l.epic;
  const ranking = (title: string, list: { name: string; games: number; minutes: number }[]) => (
    <div className="flex flex-col gap-2">
      <span className="text-[11px] font-bold uppercase tracking-wider text-muted">{title}</span>
      {list.length === 0 ? (
        <Empty>{t('Pas encore renseigné.')}</Empty>
      ) : (
        <ol className="m-0 flex list-none flex-col gap-1 p-0">
          {list.map((d, i) => (
            <li key={d.name} className="flex items-center justify-between gap-3 text-sm">
              <span className="min-w-0 truncate text-soft"><span className="mr-2 text-muted">{i + 1}.</span>{d.name}</span>
              <span className="shrink-0 tabular-nums text-subtle">{plural(d.games, '{n} jeu', '{n} jeux')} · {pt(d.minutes)}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
  return (
    <Card title={t('Ta bibliothèque en chiffres')}>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Tile label={t('Jamais lancés')} value={intFmt().format(l.neverPlayed)} hint={games.length ? t('{pct} % de la bibliothèque', { pct: Math.round((l.neverPlayed / games.length) * 100) }) : undefined} />
        <Tile label={t('Terminés')} value={intFmt().format(l.finished)} hint={l.completionRate !== null ? t('taux de finition : {completionRate} %', { completionRate: l.completionRate }) : t('renseigne tes statuts')} />
        <Tile label={t('Abandonnés')} value={intFmt().format(l.abandoned)} />
        <Tile label="Steam / Epic" value={`${intFmt().format(l.steam)} / ${intFmt().format(l.epic)}`} hint={others > 0 ? t('+ {others} sur d’autres plateformes', { others: intFmt().format(others) }) : undefined} />
        <Tile label={t('Installés')} value={intFmt().format(l.installed)} hint={games.length ? t('sur {length}', { length: intFmt().format(games.length) }) : undefined} />
      </div>
      {l.byReleaseYear.length > 0 && (
        <div className="flex flex-col gap-1">
          <span className="text-[11px] font-bold uppercase tracking-wider text-muted">{t('Jeux par année de sortie')}</span>
          <div className="h-[170px] w-full">
            <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 800, height: 170 }}>
              <BarChart data={l.byReleaseYear} margin={{ top: 8, right: 6, bottom: 0, left: -20 }}>
                <CartesianGrid stroke={AXIS.grid} vertical={false} />
                <XAxis dataKey="year" stroke={AXIS.muted} fontSize={11} tickLine={false} axisLine={false} />
                <YAxis allowDecimals={false} stroke={AXIS.muted} fontSize={11} tickLine={false} axisLine={false} />
                <Tooltip cursor={BAR_CURSOR} {...TOOLTIP_PROPS} formatter={(v) => [plural(Number(v), '{n} jeu', '{n} jeux'), t('Sortis')]} />
                <Bar dataKey="games" fill="var(--accent)" radius={[6, 6, 0, 0]} isAnimationActive={!reduced} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
      <div className="grid gap-6 md:grid-cols-2">
        {ranking(t('Studios'), l.topDevelopers)}
        {ranking(t('Éditeurs'), l.topPublishers)}
      </div>
    </Card>
  );
}

// ---- n° 60 ------------------------------------------------------------------------------------

export function AchievementsBlock({ games }: { games: Game[] }) {
  const a = useMemo(() => computeAchievementInsights(games), [games]);
  if (a.total === 0) return <Card title={t('Succès')}><Empty>{t('Aucun succès chargé pour le moment (ils se chargent en arrière-plan pour tes jeux Steam).')}</Empty></Card>;
  return (
    <Card title={t('Succès')} subtitle={t('Pour les jeux dont les succès sont chargés')}>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile label={t('Débloqués')} value={intFmt().format(a.unlocked)} hint={t('sur {total}', { total: intFmt().format(a.total) })} />
        <Tile label={t('Moyenne par jeu')} value={a.averagePct !== null ? `${a.averagePct} %` : '—'} hint={t('jeux commencés')} />
        <Tile label={t('Jeux à 100 %')} value={intFmt().format(a.perfect.length)} />
        <Tile label={t('Le plus rare')} value={a.rarest ? `${String(a.rarest.percent).replace('.', ',')} %` : '—'} hint={a.rarest ? `${a.rarest.name} (${a.rarest.game.title})` : undefined} />
      </div>
      {a.nearlyDone.length > 0 && (
        <div className="flex flex-col gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-muted">{t('Presque finis')}</span>
          <div className="grid gap-2 md:grid-cols-2">
            {a.nearlyDone.map(({ game, pct, left }) => (
              <Link key={game.id} to={gamePath(game.id)} className="flex items-center gap-3 rounded-[12px] px-2 py-1.5 hover:bg-fg/[.04]">
                <div className="h-[42px] w-[28px] shrink-0 overflow-hidden rounded-md bg-surface-2"><CoverArt game={game} compact /></div>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="truncate text-sm font-semibold text-text">{game.title}</span>
                  <div className="h-1.5 overflow-hidden rounded-full bg-fg/10"><div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} /></div>
                </div>
                <span className="shrink-0 text-xs text-subtle">{plural(left, '{n} restant', '{n} restants')}</span>
              </Link>
            ))}
          </div>
        </div>
      )}
      {a.perfect.length > 0 && (
        <div className="flex flex-col gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-muted">{t('Tes 100 %')}</span>
          <div className="flex flex-wrap gap-2">
            {a.perfect.slice(0, 12).map((g) => (
              <Link key={g.id} to={gamePath(g.id)} title={g.title} className="h-[60px] w-[40px] overflow-hidden rounded-md ring-2 ring-accent/70"><CoverArt game={g} compact /></Link>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
}

// ---- n° 61 ------------------------------------------------------------------------------------

export function FunBlock({ games, activity, sessions }: { games: Game[]; activity: ActivityDay[]; sessions: Session[] }) {
  const facts = useMemo(() => computeFunFacts(games, activity, sessions), [games, activity, sessions]);
  if (facts.length === 0) return <Card title={t('Stats loufoques')}><Empty>{t('Joue un peu, on en reparle.')}</Empty></Card>;
  return (
    <Card title={t('Stats loufoques')} subtitle={t('Parce que les chiffres sérieux, c’est surfait')}>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {facts.map((f) => (
          <div key={f.id} className="flex gap-3 rounded-[16px] border border-fg/[.06] bg-bg/40 p-4">
            <span className="text-2xl leading-none" aria-hidden>{f.emoji}</span>
            <div className="flex flex-col gap-1">
              <span className="text-sm font-bold text-text">{f.title}</span>
              <span className="text-sm leading-relaxed text-soft">{f.text}</span>
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}

// ---- n° 62 ------------------------------------------------------------------------------------

export const BADGES_KEY = 'steammm.badges';
const dateFmt = () => dateFormat({ day: 'numeric', month: 'long', year: 'numeric' });

function loadBadgeDates(): Record<string, string> {
  try {
    const v = JSON.parse(localStorage.getItem(BADGES_KEY) ?? '{}') as unknown;
    return typeof v === 'object' && v !== null ? (v as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export function BadgesBlock({ games, activity, sessions }: { games: Game[]; activity: ActivityDay[]; sessions: Session[] }) {
  const toast = useToast();
  const badges = useMemo(() => computeBadges(games, activity, sessions), [games, activity, sessions]);
  const [dates, setDates] = useState(loadBadgeDates);
  // Retient la date d'obtention (première fois vu débloqué) et annonce les nouveaux badges.
  useEffect(() => {
    const known = loadBadgeDates();
    const fresh = badges.filter((b) => b.unlocked && !known[b.id]);
    if (fresh.length === 0) return;
    const first = Object.keys(known).length === 0;
    const now = new Date().toISOString();
    const next = { ...known, ...Object.fromEntries(fresh.map((b) => [b.id, now])) };
    try {
      localStorage.setItem(BADGES_KEY, JSON.stringify(next));
    } catch {
      // stockage indisponible
    }
    setDates(next);
    // Au tout premier affichage, pas d'avalanche de notifications pour les badges déjà mérités.
    if (!first) fresh.forEach((b) => toast(t('{emoji} Badge débloqué : {label}', { emoji: b.emoji, label: b.label })));
  }, [badges, toast]);
  const unlocked = badges.filter((b) => b.unlocked).length;
  return (
    <Card title={t('Badges ArcadeX')} subtitle={t('{unlocked} sur {length} débloqués', { unlocked, length: badges.length })}>
      <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2 xl:grid-cols-4">
        {badges.map((b) => (
          <li key={b.id} className={`flex gap-3 rounded-[16px] border p-3.5 ${b.unlocked ? 'border-accent/40 bg-accent/[.07]' : 'border-fg/[.06] bg-bg/40'}`}>
            <span className={`text-2xl leading-none ${b.unlocked ? '' : 'opacity-40 grayscale'}`} aria-hidden>{b.emoji}</span>
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="text-sm font-bold text-text">{b.label}</span>
              <span className="text-xs text-subtle">{b.description}</span>
              {b.unlocked ? (
                <span className="text-[11px] font-semibold text-accent-ink">{dates[b.id] ? t('Débloqué le {date}', { date: dateFmt().format(new Date(dates[b.id])) }) : t('Débloqué')}</span>
              ) : (
                <div className="mt-0.5 flex items-center gap-2" aria-label={t('{value} sur {goal}', { value: b.progress.value, goal: b.progress.goal })}>
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-fg/10"><div className="h-full rounded-full bg-subtle" style={{ width: `${(b.progress.value / b.progress.goal) * 100}%` }} /></div>
                  <span className="shrink-0 text-[11px] tabular-nums text-muted">{intFmt().format(b.progress.value)}/{intFmt().format(b.progress.goal)}</span>
                </div>
              )}
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

// ---- n° 65 ------------------------------------------------------------------------------------

export function BacklogBlock({ games, activity }: { games: Game[]; activity: ActivityDay[] }) {
  const b = useMemo(() => computeBacklog(games, activity, new Date()), [games, activity]);
  const fullDate = dateFormat({ day: 'numeric', month: 'long', year: 'numeric' });
  return (
    <Card title={t('Backlog')} subtitle={t('{games} jeux pas encore finis · durée connue pour {withDuration}', { games: intFmt().format(b.games), withDuration: intFmt().format(b.withDuration) })}>
      {b.withDuration === 0 ? (
        <Empty>{t('Connecte IGDB dans les Réglages : ArcadeX connaîtra la durée de tes jeux et calculera le temps pour tout finir.')}</Empty>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3">
            <Tile label={t('Pour tout finir')} value={formatPlaytime(b.remainingMinutes)} hint={t('soit {days} jours non-stop', { days: intFmt().format(Math.round(b.remainingMinutes / 60 / 24)) })} />
            <Tile
              label={t('Fin estimée')}
              value={b.finishDate ? fullDate.format(new Date(`${b.finishDate}T12:00:00Z`)) : '—'}
              hint={b.dailyPace ? t('à ton rythme ({round} par jour)', { round: formatPlaytime(Math.round(b.dailyPace)) }) : t('joue un peu pour estimer ton rythme')}
            />
          </div>
          <div className="flex flex-col gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-muted">{t('Les plus courts à finir')}</span>
            {b.shortest.map(({ game, remaining }) => (
              <Link key={game.id} to={gamePath(game.id)} className="flex items-center gap-3 rounded-[12px] px-2 py-1.5 hover:bg-fg/[.04]">
                <div className="h-[42px] w-[28px] shrink-0 overflow-hidden rounded-md bg-surface-2"><CoverArt game={game} compact /></div>
                <span className="min-w-0 flex-1 truncate text-sm font-semibold text-text">{game.title}</span>
                <span className="shrink-0 text-xs text-subtle">≈ {formatPlaytime(remaining)}</span>
              </Link>
            ))}
          </div>
        </>
      )}
    </Card>
  );
}

// ---- n° 66 ------------------------------------------------------------------------------------

export function MoneyBlock({ games }: { games: Game[] }) {
  const m = useMemo(() => computeMoney(games), [games]);
  const eur = (cents: number) => formatPrice({ currency: m.currency, initial: cents, final: cents, discount: 0 });
  if (m.priced === 0) return <Card title={t('Argent')}><Empty>{t('Les prix de tes jeux Steam se chargent en arrière-plan : reviens dans un instant.')}</Empty></Card>;
  const list = (title: string, rows: { game: Game; perHour: number }[]) => (
    <div className="flex flex-col gap-1.5">
      <span className="text-[11px] font-bold uppercase tracking-wider text-muted">{title}</span>
      {rows.map(({ game, perHour }) => (
        <Link key={game.id} to={gamePath(game.id)} className="flex items-center justify-between gap-3 rounded-[10px] px-1.5 py-1 text-sm hover:bg-fg/[.04]">
          <span className="min-w-0 truncate text-soft">{game.title}</span>
          <span className="shrink-0 tabular-nums text-subtle">{eur(perHour)} / h</span>
        </Link>
      ))}
    </div>
  );
  const subtitle =
    m.customPaidCount > 0
      ? t('Coût par heure calculé sur tes {customPaidCount} prix payés saisis (prix boutique pour le reste)', { customPaidCount: intFmt().format(m.customPaidCount) })
      : t('Au prix actuel de la boutique Steam (saisis tes prix payés sur chaque fiche)');
  return (
    <Card title={t('Argent')} subtitle={subtitle}>
      <div className="grid grid-cols-2 gap-3">
        <Tile
          label={m.customPaidCount > 0 ? t('Total réellement dépensé') : t('Valeur de la bibliothèque')}
          value={eur(m.customPaidCount > 0 ? m.spent : m.value)}
          hint={
            m.customPaidCount > 0
              ? t('Valeur actuelle : {value}', { value: eur(m.value) })
              : t('{priced} jeux payants · {free} gratuits', { priced: intFmt().format(m.priced), free: intFmt().format(m.free) })
          }
        />
        <Tile label={t('Coût par heure jouée')} value={m.perHour !== null ? eur(m.perHour) : '—'} />
        <Tile label={t('Qui dort sur l’étagère')} value={eur(m.sleeping)} hint={t('jeux jamais lancés')} />
        <Tile label={t('Sans prix connu')} value={intFmt().format(m.unknown)} hint={t('Epic, retirés de la vente…')} />
      </div>
      {m.best.length > 0 && list(t('Meilleurs investissements'), m.best)}
      {m.worst.length > 0 && list(t('Les plus chers à l’heure'), m.worst)}
    </Card>
  );
}

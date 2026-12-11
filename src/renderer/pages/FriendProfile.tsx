import { useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { formatLastPlayed, formatPlaytime } from '@shared/format';
import { formatInGameFor, formatSeenAgo } from '@shared/friends';
import { platformName } from '@shared/platforms';
import { buildProfileStats, type CommonGame, type ProfileStats } from '@shared/friend-profile';
import { personOfSteam } from '@shared/friend-links';
import { friendName } from '@shared/steam-nicknames';
import type { FriendPresence, FriendProfile, Game } from '@shared/types';
import { FriendAccountsCard, TogetherCard } from '../components/FriendAccounts';
import { FriendAvatar } from '../components/FriendsButton';
import { CARD, H2, MUTED, ProfileCard as Card } from '../components/ProfileCard';
import { friendPath, gamePath, personPath, useFriendLinks, useFriendProfile, useFriendProfileExtras, useLibrary } from '../hooks';
import { STAY_ON_CARD } from './PersonProfile';
import { imageSrc } from '../image-src';
import { dateFormat, numberFormat, plural, t } from '@shared/i18n';

/** Profil d'un ami Steam (spec 2026-11-29-friend-profile-design §5.3). */

const pct = (x: number) => `${Math.round(x * 100)} %`;
const regionNames = (() => {
  try {
    return new Intl.DisplayNames(['fr'], { type: 'region' });
  } catch {
    return null;
  }
})();

/** Vignette d'un jeu Steam (image d'en-tête du CDN, nom en repli). Cliquable si le jeu est dans ma bibliothèque. */
function GameThumb({ appId, name, to, sub }: { appId: string; name: string; to?: string; sub?: ReactNode }) {
  const [failed, setFailed] = useState(false);
  const img = failed ? (
    <span className="flex aspect-[460/215] w-full items-center justify-center rounded-xl bg-surface-3 p-2 text-center text-xs font-semibold text-soft">{name}</span>
  ) : (
    <img
      src={imageSrc(`https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/header.jpg`)}
      alt=""
      loading="lazy"
      onError={() => setFailed(true)}
      className="aspect-[460/215] w-full rounded-xl object-cover"
    />
  );
  const body = (
    <>
      {img}
      <span className="truncate text-sm font-semibold text-text" title={name}>
        {name}
      </span>
      {sub && <span className="text-xs text-subtle">{sub}</span>}
    </>
  );
  return to ? (
    <Link to={to} className="flex min-w-0 flex-col gap-1.5 rounded-xl transition-transform hover:-translate-y-0.5">
      {body}
    </Link>
  ) : (
    <div className="flex min-w-0 flex-col gap-1.5">{body}</div>
  );
}

function Bar({ value, max, className = 'bg-accent' }: { value: number; max: number; className?: string }) {
  const w = max > 0 ? Math.max(2, Math.round((value / max) * 100)) : 0;
  return (
    <span className="h-2 flex-1 overflow-hidden rounded-full bg-fg/10" aria-hidden>
      <span className={`block h-full rounded-full ${className}`} style={{ width: `${w}%` }} />
    </span>
  );
}

function statusPill(p: FriendPresence): { text: string; cls: string } {
  const now = new Date();
  switch (p.status) {
    case 'ingame':
      return { text: [t('En jeu'), p.gameName, formatInGameFor(p.inGameSince, now)].filter(Boolean).join(' · '), cls: 'bg-recent/15 text-recent' };
    case 'online':
      return { text: t('En ligne'), cls: 'bg-steam/15 text-steam' };
    case 'busy':
      return { text: t('Occupé'), cls: 'bg-accent/15 text-accent-ink' };
    case 'away':
      return { text: t('Absent'), cls: 'bg-accent/15 text-accent-ink' };
    default:
      return { text: [t('Hors ligne'), formatSeenAgo(p.lastSeen, now)].filter(Boolean).join(' · '), cls: 'bg-fg/10 text-soft' };
  }
}

function Header({ profile, stats }: { profile: FriendProfile; stats: ProfileStats | null }) {
  const p = profile.presence;
  const pill = statusPill(p);
  const created = profile.createdAt ? new Date(profile.createdAt) : null;
  const years = created ? Math.floor((Date.now() - created.getTime()) / (365.25 * 86_400_000)) : null;
  const chips = [
    profile.level !== null ? t('Niveau {level}', { level: profile.level }) : null,
    profile.badges !== null ? `${profile.badges} badge${profile.badges > 1 ? 's' : ''}` : null,
    profile.xp !== null ? `${numberFormat().format(profile.xp)} XP` : null,
    profile.country ? (regionNames?.of(profile.country) ?? profile.country) : null,
    created ? (years ? plural(years, 'Membre depuis {year} · {n} an', 'Membre depuis {year} · {n} ans', { year: created.getFullYear() }) : t('Membre depuis {year}', { year: created.getFullYear() })) : null,
    profile.friendSince ? t('Amis depuis {date}', { date: dateFormat({ month: 'long', year: 'numeric' }).format(new Date(profile.friendSince)) }) : null,
  ].filter((c): c is string => !!c);
  return (
    <header className="flex flex-wrap items-center gap-7 rounded-[26px] border border-fg/[.06] bg-surface p-7">
      <FriendAvatar name={p.name} url={profile.avatarFull ?? p.avatarUrl} size={120} />
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <h1 className="m-0 truncate font-display text-[40px] font-extrabold leading-none tracking-[-0.02em]">{p.name}</h1>
        {p.personaName && <p className="m-0 text-sm text-subtle">{t('Pseudo Steam : {name}', { name: p.personaName })}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <span className={`rounded-full px-3 py-1 text-sm font-semibold ${pill.cls}`}>{pill.text}</span>
          {p.private && <span className="rounded-full bg-fg/10 px-3 py-1 text-sm font-semibold text-soft">{t('Profil privé')}</span>}
          {stats?.gamesKnown && stats.playedCount > 0 && (
            <span className="rounded-full border border-accent/40 px-3 py-1 text-sm font-semibold text-text" title={stats.style.reason}>
              {stats.style.label}
            </span>
          )}
        </div>
        {chips.length > 0 && (
          <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-sm text-subtle">
            {chips.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        )}
      </div>
    </header>
  );
}

function Tiles({ stats, extrasLoading }: { stats: ProfileStats; extrasLoading: boolean }) {
  const tiles: [string, string][] = [
    [t('HEURES DE JEU'), formatPlaytime(stats.totalMinutes)],
    [t('JEUX'), `${stats.gameCount}`],
    [t('EN COMMUN'), `${stats.common.length}`],
    [t('AFFINITÉ'), pct(stats.affinity)],
    [t('2 DERNIÈRES SEMAINES'), stats.minutes2Weeks === null ? '—' : formatPlaytime(stats.minutes2Weeks)],
    [t('SUCCÈS (JEUX PHARES)'), stats.achievements ? pct(stats.achievements.avgRate) : extrasLoading ? '…' : '—'],
  ];
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
      {tiles.map(([label, value]) => (
        <div key={label} className="flex flex-col gap-1 rounded-[18px] border border-fg/[.06] bg-surface px-5 py-4">
          <span className="text-[11px] font-bold tracking-[0.1em] text-subtle">{label}</span>
          <span className="font-display text-2xl font-extrabold text-text">{value}</span>
        </div>
      ))}
    </div>
  );
}

function VersusCard({ stats, name }: { stats: ProfileStats; name: string }) {
  const max = Math.max(stats.totalMinutes, stats.mine.totalMinutes);
  return (
    <Card title={t('Vous deux')} className="xl:col-span-2">
      <div className="grid gap-6 md:grid-cols-2">
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-3 text-sm">
            <span className="w-20 shrink-0 font-semibold text-text">{t('Toi')}</span>
            <Bar value={stats.mine.totalMinutes} max={max} className="bg-steam" />
            <span className="w-20 shrink-0 text-right tabular-nums text-soft">{formatPlaytime(stats.mine.totalMinutes)}</span>
          </div>
          <div className="flex items-center gap-3 text-sm">
            <span className="w-20 shrink-0 truncate font-semibold text-text">{name}</span>
            <Bar value={stats.totalMinutes} max={max} />
            <span className="w-20 shrink-0 text-right tabular-nums text-soft">{formatPlaytime(stats.totalMinutes)}</span>
          </div>
          {stats.hoursComparison && <p className="m-0 text-sm font-semibold text-text">{stats.hoursComparison}</p>}
          <p className={MUTED}>
            {t('Sur vos jeux en commun : {name} mène sur {his}, toi sur {mine}.', { name, his: stats.leads.his, mine: stats.leads.mine })}
          </p>
        </div>
        <div className="flex flex-col gap-2">
          <div className="flex items-baseline gap-3">
            <span className="font-display text-4xl font-extrabold text-accent-ink">{pct(stats.affinity)}</span>
            <span className="text-sm font-semibold text-text">{stats.affinityLabel}</span>
          </div>
          <p className={MUTED}>
            {plural(stats.common.length, '{n} jeu', '{n} jeux')} {t('en commun : {pct} de sa bibliothèque, {pct2} de la tienne.', { pct: pct(stats.commonShareOfHis), pct2: pct(stats.commonShareOfMine) })}
          </p>
          <p className={MUTED}>
            {stats.commonGenres.length ? t('Genres que vous aimez tous les deux : {join}.', { join: stats.commonGenres.join(', ') }) : t('Pas encore de genre préféré en commun.')}
          </p>
        </div>
      </div>
    </Card>
  );
}

function SoloCard({ stats }: { stats: ProfileStats }) {
  const rows: [string, string][] = [
    [t('Jeux lancés'), t('{playedCount} sur {gameCount}', { playedCount: stats.playedCount, gameCount: stats.gameCount })],
    [t('Jamais lancés'), pct(stats.neverPlayedShare)],
    [t('Moyenne par jeu lancé'), stats.avgMinutesPerPlayed === null ? '—' : formatPlaytime(Math.round(stats.avgMinutesPerPlayed))],
    [t('Jeu le plus joué'), stats.topGame ? t('{name} ({pct} de ses heures)', { name: stats.topGame.name, pct: pct(stats.topGameShare) }) : '—'],
    [t('Dernier jeu lancé'), stats.lastGame ? `${stats.lastGame.name} · ${formatLastPlayed(stats.lastGame.lastPlayed, stats.lastGame.playtimeMinutes)}` : '—'],
    [t('Style de joueur'), `${stats.style.label} : ${stats.style.reason}`],
  ];
  return (
    <Card title={t('En chiffres')}>
      <dl className="m-0 grid gap-x-6 gap-y-3 sm:grid-cols-[auto_1fr]">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-sm text-subtle">{k}</dt>
            <dd className="m-0 text-sm font-semibold text-text">{v}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

function TopGamesCard({ stats, owned }: { stats: ProfileStats; owned: Map<string, Game> }) {
  const max = stats.topGames[0]?.playtimeMinutes ?? 0;
  return (
    <Card title={t('Ses jeux les plus joués')}>
      {stats.topGames.length === 0 ? (
        <p className={MUTED}>{t('Aucun jeu lancé.')}</p>
      ) : (
        <ol className="m-0 flex list-none flex-col gap-2.5 p-0">
          {stats.topGames.map((g, i) => {
            const mine = owned.get(g.appId);
            return (
              <li key={g.appId} className="flex items-center gap-3 text-sm">
                <span className="w-5 shrink-0 text-right font-bold text-subtle">{i + 1}</span>
                {mine ? (
                  <Link to={gamePath(mine.id)} className="w-44 shrink-0 truncate font-semibold text-text hover:underline" title={g.name}>
                    {g.name}
                  </Link>
                ) : (
                  <span className="w-44 shrink-0 truncate font-semibold text-text" title={g.name}>
                    {g.name}
                  </span>
                )}
                <Bar value={g.playtimeMinutes} max={max} />
                <span className="w-20 shrink-0 text-right tabular-nums text-soft">{formatPlaytime(g.playtimeMinutes)}</span>
              </li>
            );
          })}
        </ol>
      )}
    </Card>
  );
}

function RecentCard({ profile, owned }: { profile: FriendProfile; owned: Map<string, Game> }) {
  const recent = profile.recent;
  return (
    <Card title={t('Joué récemment')} aside={<span className="text-xs text-subtle">{t('2 dernières semaines')}</span>}>
      {recent === 'private' ? (
        <p className={MUTED}>{t('Steam ne partage pas son activité récente.')}</p>
      ) : recent === null ? (
        <p className={MUTED}>—</p>
      ) : recent.length === 0 ? (
        <p className={MUTED}>{t('Rien joué ces deux dernières semaines.')}</p>
      ) : (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
          {recent.map((r) => (
            <GameThumb
              key={r.appId}
              appId={r.appId}
              name={r.name}
              to={owned.has(r.appId) ? gamePath(owned.get(r.appId)!.id) : undefined}
              sub={t('{minutes2Weeks} sur 2 semaines · {playtimeMinutes} au total', { minutes2Weeks: formatPlaytime(r.minutes2Weeks), playtimeMinutes: formatPlaytime(r.playtimeMinutes) })}
            />
          ))}
        </div>
      )}
    </Card>
  );
}

function GenresCard({ stats, loading }: { stats: ProfileStats; loading: boolean }) {
  const max = stats.genres[0]?.minutes ?? 0;
  return (
    <Card title={t('Ses genres')} aside={stats.genres.length > 0 ? <span className="text-xs text-subtle">{t('sur {pct} de ses heures', { pct: pct(stats.genresCoverage) })}</span> : undefined}>
      {stats.genres.length === 0 ? (
        <p className={MUTED}>{loading ? t('Chargement…') : '—'}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
          {stats.genres.map((g) => (
            <li key={g.name} className="flex items-center gap-3 text-sm">
              <span className="w-32 shrink-0 truncate font-semibold text-text">{g.name}</span>
              <Bar value={g.minutes} max={max} />
              <span className="w-12 shrink-0 text-right tabular-nums text-soft">{pct(g.share)}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function BucketsCard({ stats }: { stats: ProfileStats }) {
  const max = Math.max(...stats.buckets.map((b) => b.count), 0);
  return (
    <Card title={t('Répartition de ses heures')} aside={<span className="text-xs text-subtle">{t('jeux lancés, par temps passé')}</span>}>
      <div className="flex h-40 items-end gap-3">
        {stats.buckets.map((b) => (
          <div key={b.label} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5">
            <span className="text-sm font-bold tabular-nums text-text">{b.count}</span>
            <span className="w-full rounded-t-lg bg-accent/80" style={{ height: `${max ? Math.max(4, (b.count / max) * 100) : 4}%` }} aria-hidden />
            <span className="text-xs text-subtle">{b.label}</span>
          </div>
        ))}
      </div>
    </Card>
  );
}

function AchievementsCard({ stats, loading, name }: { stats: ProfileStats; loading: boolean; name: string }) {
  const a = stats.achievements;
  return (
    <Card title={t('Succès')} aside={<span className="text-xs text-subtle">{t('sur ses jeux les plus joués')}</span>}>
      {!a ? (
        <p className={MUTED}>{loading ? t('Chargement…') : t('Succès inconnus (profil ou jeux sans succès).')}</p>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-6">
            <div>
              <div className="font-display text-3xl font-extrabold text-text">
                {a.unlocked}/{a.total}
              </div>
              <div className="text-xs text-subtle">{t('débloqués sur {games} jeux', { games: a.games })}</div>
            </div>
            <div>
              <div className="font-display text-3xl font-extrabold text-accent-ink">{pct(a.avgRate)}</div>
              <div className="text-xs text-subtle">{t('taux moyen')}</div>
            </div>
            <div>
              <div className="font-display text-3xl font-extrabold text-recent">{a.perfect}</div>
              <div className="text-xs text-subtle">{plural(a.perfect, 'jeu à 100 %', 'jeux à 100 %')}</div>
            </div>
          </div>
          {stats.achievementsCompared.length > 0 && (
            <div className="flex flex-col gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-subtle">{t('Toi vs {name}', { name })}</span>
              {stats.achievementsCompared.map((c) => (
                <div key={c.appId} className="flex items-center gap-3 text-sm">
                  <Link to={gamePath(c.myGameId)} className="w-40 shrink-0 truncate font-semibold text-text hover:underline">
                    {c.name}
                  </Link>
                  <span className="w-12 shrink-0 text-right tabular-nums text-steam">{pct(c.myRate)}</span>
                  <span className="text-subtle">vs</span>
                  <span className="w-12 shrink-0 tabular-nums text-accent-ink">{pct(c.hisRate)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

/** Ma copie d'un jeu en commun quand elle n'est pas sur Steam (« toi sur GOG »). */
function myCopyLabel(c: CommonGame): string | null {
  if (c.myPlatform === 'steam') return null;
  return c.myPlatform === 'manual' ? t('toi : jeu ajouté') : t('toi sur {platformName}', { platformName: platformName(c.myPlatform) });
}

function leader(c: CommonGame, name: string): ReactNode {
  if (c.myMinutes === null) return <span className="text-subtle" title={t('Ton temps sur {platformName} est inconnu', { platformName: platformName(c.myPlatform) })}>—</span>;
  if (c.myMinutes === c.hisMinutes) return <span className="text-subtle">{t('Égalité')}</span>;
  return c.myMinutes > c.hisMinutes ? <span className="text-steam">{t('Toi')}</span> : <span className="text-accent-ink">{name}</span>;
}

function CommonGamesCard({ stats, name }: { stats: ProfileStats; name: string }) {
  const [all, setAll] = useState(false);
  const rows: CommonGame[] = all ? stats.common : stats.common.slice(0, 10);
  return (
    <Card title={t('Jeux en commun')} className="xl:col-span-2" aside={<span className="text-xs text-subtle">{plural(stats.common.length, '{n} jeu', '{n} jeux')}</span>}>
      {stats.common.length === 0 ? (
        <p className={MUTED}>{t('Aucun jeu en commun.')}</p>
      ) : (
        <>
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wider text-subtle">
                <th className="pb-2 font-bold">{t('Jeu')}</th>
                <th className="pb-2 text-right font-bold">{t('Toi')}</th>
                <th className="pb-2 text-right font-bold">{name}</th>
                <th className="pb-2 pl-4 font-bold">{t('Qui mène')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.appId} className="border-t border-fg/[.06]">
                  <td className="py-2 pr-3">
                    <Link to={gamePath(c.myGameId)} className="font-semibold text-text hover:underline">
                      {c.name}
                    </Link>
                    {myCopyLabel(c) && <span className="ml-2 whitespace-nowrap rounded-full bg-fg/[.06] px-2 py-0.5 text-[11px] font-semibold text-subtle">{myCopyLabel(c)}</span>}
                  </td>
                  <td className="py-2 text-right tabular-nums text-soft">{formatPlaytime(c.myMinutes)}</td>
                  <td className="py-2 text-right tabular-nums text-soft">{formatPlaytime(c.hisMinutes)}</td>
                  <td className="py-2 pl-4 text-xs font-semibold">{leader(c, name)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!all && stats.common.length > 10 && (
            <button type="button" onClick={() => setAll(true)} className="cursor-pointer self-start text-sm font-semibold text-accent-ink hover:underline">
              {t('Voir les {n} autres', { n: stats.common.length - 10 })}
            </button>
          )}
          {stats.tips.length > 0 && (
            <p className={MUTED}>
              {t('Tu as ces jeux mais ne les as jamais lancés, {name} oui :', { name })}{' '} {stats.tips.slice(0, 5).map((t) => t.name).join(', ')}.
            </p>
          )}
        </>
      )}
    </Card>
  );
}

function HisNotMineCard({ stats, name }: { stats: ProfileStats; name: string }) {
  return (
    <Card title={t("{name} l'a, pas toi", { name })} aside={<span className="text-xs text-subtle">{t('ses jeux joués absents de ta bibliothèque')}</span>}>
      {stats.hisNotMine.length === 0 ? (
        <p className={MUTED}>{t('Tu as déjà tous les jeux auxquels {name} a joué.', { name })}</p>
      ) : (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
          {stats.hisNotMine.map((g) => (
            <GameThumb key={g.appId} appId={g.appId} name={g.name} sub={formatPlaytime(g.playtimeMinutes)} />
          ))}
        </div>
      )}
    </Card>
  );
}

function MineNotHisCard({ stats, name }: { stats: ProfileStats; name: string }) {
  return (
    <Card title={t('Toi, pas {name}', { name })} aside={<span className="text-xs text-subtle">{t('à faire découvrir à {name}', { name })}</span>}>
      {stats.mineNotHis.length === 0 ? (
        <p className={MUTED}>{t('{name} a déjà tous tes jeux joués.', { name })}</p>
      ) : (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
          {stats.mineNotHis.map((g) => (
            <GameThumb key={g.id} appId={g.platformId} name={g.title} to={gamePath(g.id)} sub={formatPlaytime(g.playtimeMinutes)} />
          ))}
        </div>
      )}
    </Card>
  );
}

function CommonFriendsCard({ profile }: { profile: FriendProfile }) {
  const list = profile.commonFriends;
  return (
    <Card title={t('Amis en commun')} className="xl:col-span-2">
      {list === 'private' ? (
        <p className={MUTED}>{t("Sa liste d'amis est privée.")}</p>
      ) : list === null ? (
        <p className={MUTED}>—</p>
      ) : list.length === 0 ? (
        <p className={MUTED}>{t('Aucun ami en commun.')}</p>
      ) : (
        <ul className="m-0 flex list-none flex-wrap gap-3 p-0">
          {list.map((f) => (
            <li key={f.steamId}>
              <Link to={friendPath(f.steamId)} className="flex items-center gap-2.5 rounded-full border border-fg/10 py-1.5 pl-1.5 pr-4 hover:border-fg/25">
                <FriendAvatar name={f.name} url={f.avatarUrl} size={32} />
                <span className="flex flex-col">
                  <span className="text-sm font-semibold text-text">{f.name}</span>
                  <span className="text-xs text-subtle">{statusPill(f).text}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export default function FriendProfilePage() {
  const { steamId = '' } = useParams();
  // Un autre ami ouvert depuis « Amis en commun » repart d'un état neuf (listes repliées…).
  return <FriendProfileBody key={steamId} steamId={steamId} />;
}

function FriendProfileBody({ steamId }: { steamId: string }) {
  const navigate = useNavigate();
  const { data: profile, isLoading } = useFriendProfile(steamId);
  const { data: library } = useLibrary();
  const myGames = useMemo(() => library?.games ?? [], [library]);
  // Mêmes jeux que les statistiques (Steam, non masqués).
  const owned = useMemo(() => new Map(myGames.filter((g) => g.platform === 'steam' && !g.hidden).map((g) => [g.platformId, g])), [myGames]);
  // Jeux dont le genre est déjà connu dans la bibliothèque : inutile de les demander à la boutique.
  const myAppIds = useMemo(
    () => (profile && Array.isArray(profile.games) && library ? [...owned.values()].filter((g) => (g.meta?.genres?.length ?? 0) > 0).map((g) => g.platformId) : null),
    [profile, library, owned],
  );
  const gamesVersion = profile && Array.isArray(profile.games) ? profile.games.length : 0;
  const extras = useFriendProfileExtras(steamId, myAppIds, gamesVersion);
  const stats = useMemo(() => (profile ? buildProfileStats(profile, extras.data, myGames) : null), [profile, extras.data, myGames]);
  const extrasLoading = extras.achievementsLoading;
  const genresLoading = extras.genresLoading;
  // Sa fiche multi-plateformes (comptes associés), s'il en a une.
  const { data: links } = useFriendLinks();
  const person = useMemo(() => personOfSteam(links ?? [], steamId), [links, steamId]);
  const accounts = useMemo(() => person?.accounts ?? [], [person]);

  const back = (
    <button
      type="button"
      onClick={() => navigate(-1)}
      className="ghost inline-flex h-10 w-fit cursor-pointer items-center gap-2 rounded-full border border-fg/15 px-4 text-sm font-semibold text-text"
    >
      <ArrowLeft size={16} aria-hidden />
      {t('Retour')}
    </button>
  );

  if (isLoading) return <div className="flex flex-col gap-6 px-14 pb-16 pt-9">{back}<p className={MUTED}>{t('Chargement du profil…')}</p></div>;
  if (!profile || !stats) {
    return (
      <div className="flex flex-col gap-6 px-14 pb-16 pt-9">
        {back}
        <div className={CARD}>
          <h1 className={H2}>{t('Profil introuvable')}</h1>
          <p className={MUTED}>{t("Ce joueur n'est pas (ou plus) dans ta liste d'amis Steam, ou les amis sont désactivés dans les Réglages.")}</p>
          {person && (
            <Link to={personPath(person.id)} state={STAY_ON_CARD} className="w-fit text-sm font-semibold text-accent-ink hover:underline">
              {t('Voir la fiche de {name}', { name: person.name })}
            </Link>
          )}
        </div>
      </div>
    );
  }
  // Le nom donné dans sa fiche s'affiche tout de suite (le profil venu de Steam peut dater d'avant).
  const persona = profile.presence.personaName ?? profile.presence.name;
  const name = friendName({ persona, nickname: profile.presence.personaName ? profile.presence.name : undefined, card: person?.name });
  const shown: FriendProfile = { ...profile, presence: { ...profile.presence, name, personaName: name !== persona ? persona : undefined } };

  return (
    <div className="relative isolate flex flex-col gap-6 px-14 pb-16 pt-9">
      {back}
      <Header profile={shown} stats={stats} />
      <FriendAccountsCard person={person} steam={{ steamId, name }} />
      {!stats.gamesKnown ? (
        <>
          <div className={CARD}>
            <h2 className={H2}>{profile.games === 'private' ? t('Profil privé') : t('Jeux indisponibles')}</h2>
            <p className={MUTED}>
              {profile.games === 'private'
                ? t('Steam ne partage pas les jeux de {name} : ses détails de jeu sont privés.', { name })
                : t("Impossible de charger les jeux de {name} pour l'instant. Réessaie plus tard.", { name })}
            </p>
          </div>
          <TogetherCard name={name} accounts={accounts} steamFriend />
          <CommonFriendsCard profile={profile} />
        </>
      ) : (
        <>
          <Tiles stats={stats} extrasLoading={extrasLoading} />
          <div className="grid gap-6 xl:grid-cols-2">
            <VersusCard stats={stats} name={name} />
            <TogetherCard name={name} accounts={accounts} steamFriend />
            <SoloCard stats={stats} />
            <TopGamesCard stats={stats} owned={owned} />
            <RecentCard profile={profile} owned={owned} />
            <GenresCard stats={stats} loading={genresLoading} />
            <BucketsCard stats={stats} />
            <AchievementsCard stats={stats} loading={extrasLoading} name={name} />
            <CommonGamesCard stats={stats} name={name} />
            <HisNotMineCard stats={stats} name={name} />
            <MineNotHisCard stats={stats} name={name} />
            <CommonFriendsCard profile={profile} />
          </div>
        </>
      )}
    </div>
  );
}

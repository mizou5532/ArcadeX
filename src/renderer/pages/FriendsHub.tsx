import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { formatPlaytime } from '@shared/format';
import { formatInGameFor, formatSeenAgo, groupFriends } from '@shared/friends';
import { buildLeaderboards, recentSummary, type Leaderboard } from '@shared/friends-hub';
import type { FriendOverviewEntry } from '@shared/types';
import { FriendActivityList } from '../components/FriendActivity';
import { FriendAvatar } from '../components/FriendsButton';
import { friendPath, useFriends, useFriendsOverview, useLibrary, useSettings } from '../hooks';

/** Page « Tes amis » (spec 2026-11-29-friends-hub-design) : classements, fil d'activité, tous les amis. */

const CARD = 'flex flex-col gap-4 rounded-[22px] border border-fg/[.06] bg-surface p-[22px]';
const MEDALS = ['bg-accent text-on-accent', 'bg-fg/25 text-text', 'bg-accent/35 text-text'];

function formatValue(b: Leaderboard, v: number): string {
  if (b.unit === 'minutes') return formatPlaytime(v);
  if (b.unit === 'percent') return `${Math.round(v * 100)} %`;
  return new Intl.NumberFormat('fr-FR').format(v);
}

function Board({ board }: { board: Leaderboard }) {
  const rows = board.rows.slice(0, 8);
  return (
    <section aria-label={board.title} className={CARD}>
      <h3 className="m-0 font-display text-lg font-extrabold">{board.title}</h3>
      {rows.length === 0 ? (
        <p className="m-0 text-sm text-subtle">—</p>
      ) : (
        <ol className="m-0 flex list-none flex-col gap-1.5 p-0">
          {rows.map((r, i) => {
            const name = r.me ? (
              <span className="truncate font-semibold text-steam">{r.name}</span>
            ) : (
              <Link to={friendPath(r.id)} className="truncate font-semibold text-text hover:underline">
                {r.name}
              </Link>
            );
            return (
              <li key={r.id} className={`flex items-center gap-2.5 rounded-xl px-2 py-1.5 text-sm ${r.me ? 'bg-steam/10' : ''}`}>
                <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${MEDALS[i] ?? 'text-subtle'}`}>{i + 1}</span>
                <FriendAvatar name={r.name} url={r.avatarUrl} size={26} />
                <span className="flex min-w-0 flex-1">{name}</span>
                <span className="shrink-0 tabular-nums text-soft">{formatValue(board, r.value)}</span>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

function FriendCard({ entry }: { entry: FriendOverviewEntry }) {
  const p = entry.presence;
  const recent = recentSummary(entry.recent);
  const now = new Date();
  const status =
    p.status === 'ingame'
      ? [`En jeu · ${p.gameName ?? 'un jeu'}`, formatInGameFor(p.inGameSince, now)].filter(Boolean).join(' · ')
      : p.status === 'online'
        ? 'En ligne'
        : p.status === 'busy'
          ? 'Occupé'
          : p.status === 'away'
            ? 'Absent'
            : formatSeenAgo(p.lastSeen, now) || 'Hors ligne';
  const games = Array.isArray(entry.games) ? entry.games : null;
  return (
    <Link to={friendPath(p.steamId)} className={`${CARD} gap-3 transition-colors hover:border-fg/20`}>
      <div className="flex items-center gap-3">
        <FriendAvatar name={p.name} url={p.avatarUrl} size={44} />
        <div className="flex min-w-0 flex-col">
          <span className="truncate font-semibold text-text">{p.name}</span>
          <span className={`truncate text-xs ${p.status === 'ingame' ? 'text-recent' : 'text-subtle'}`}>{status}</span>
        </div>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-subtle">
        {games ? <span>{games.length} jeux · {formatPlaytime(games.reduce((s, [, m]) => s + m, 0))}</span> : <span>{entry.games === 'private' ? 'Profil privé' : 'Jeux en cours de chargement'}</span>}
        {recent && <span>2 semaines : {formatPlaytime(recent.minutes)}{recent.topGame ? `, surtout ${recent.topGame}` : ''}</span>}
      </div>
    </Link>
  );
}

export default function FriendsHub() {
  const { data: rawOverview, isLoading } = useFriendsOverview();
  const { data: snap } = useFriends();
  // Présence en direct (liste Amis) par-dessus l'aperçu, relu plus rarement.
  const overview = useMemo(() => {
    if (!rawOverview || rawOverview.status !== 'ok' || !snap) return rawOverview;
    const live = new Map(snap.friends.map((f) => [f.steamId, f]));
    return { ...rawOverview, friends: rawOverview.friends.map((f) => ({ ...f, presence: live.get(f.presence.steamId) ?? f.presence })) };
  }, [rawOverview, snap]);
  const { data: library } = useLibrary();
  const { data: settings } = useSettings();
  const games = useMemo(() => library?.games ?? [], [library]);
  const boards = useMemo(
    () => (overview?.status === 'ok' ? buildLeaderboards(overview, games, { name: 'Toi', ...(settings?.steam.avatarUrl && !overview.demo ? { avatarUrl: settings.steam.avatarUrl } : {}) }) : []),
    [overview, games, settings],
  );
  const ordered = useMemo(() => {
    if (overview?.status !== 'ok') return [];
    const g = groupFriends(overview.friends.map((f) => f.presence));
    const byId = new Map(overview.friends.map((f) => [f.presence.steamId, f]));
    return [...g.ingame, ...g.online, ...g.away, ...g.offline].map((p) => byId.get(p.steamId)!);
  }, [overview]);

  const header = (
    <div className="flex flex-col gap-1.5">
      <h1 className="m-0 font-display text-[40px] font-extrabold leading-none tracking-[-0.02em]">Tes amis</h1>
      <span className="text-[15px] text-subtle">Classements, activité et profils de tes amis Steam</span>
    </div>
  );

  if (isLoading || !overview) return <div className="flex flex-col gap-7 px-14 pb-16 pt-9">{header}<p className="m-0 text-sm text-subtle">Chargement…</p></div>;
  if (overview.status !== 'ok') {
    return (
      <div className="flex flex-col gap-7 px-14 pb-16 pt-9">
        {header}
        <div className={CARD}>
          <p className="m-0 text-sm text-soft">
            {overview.status === 'loading'
              ? 'Chargement de tes amis… Ça prend une minute la première fois.'
              : "Amis indisponibles : vérifie dans les Réglages que Steam est connecté, que « Afficher mes amis Steam » est activé et que ta liste d'amis Steam est publique."}
          </p>
          <Link to="/settings" className="self-start text-sm font-semibold text-accent hover:underline">
            Ouvrir les Réglages
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="relative isolate flex flex-col gap-8 px-14 pb-16 pt-9">
      {header}
      <section aria-label="Classements" className="flex flex-col gap-4">
        <h2 className="m-0 font-display text-2xl font-extrabold">Classements</h2>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-5">
          {boards.map((b) => (
            <Board key={b.id} board={b} />
          ))}
        </div>
      </section>
      <section aria-label="Activité de tes amis" className="flex flex-col gap-4">
        <h2 className="m-0 font-display text-2xl font-extrabold">Activité de tes amis</h2>
        <FriendActivityList overview={overview} games={games} />
      </section>
      <section aria-label="Tous tes amis" className="flex flex-col gap-4">
        <h2 className="m-0 font-display text-2xl font-extrabold">Tous tes amis ({ordered.length})</h2>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {ordered.map((f) => (
            <FriendCard key={f.presence.steamId} entry={f} />
          ))}
        </div>
      </section>
    </div>
  );
}

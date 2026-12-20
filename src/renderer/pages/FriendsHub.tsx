import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, ChevronUp, UserPlus } from 'lucide-react';
import { formatPlaytime } from '@shared/format';
import { formatInGameFor, formatSeenAgo, groupFriends } from '@shared/friends';
import { linkToSteam, personOfSteam, personOfXbox, platformCounts, sameNameSuggestions } from '@shared/friend-links';
import { buildLeaderboards, recentSummary, type Leaderboard } from '@shared/friends-hub';
import { platformColor, platformName } from '@shared/platforms';
import type { FriendAccountPlatform, FriendOverviewEntry, FriendPresence, FriendsOverview, LinkedFriend, Platform } from '@shared/types';
import { AddFriendForm } from '../components/AddFriendForm';
import { FriendActivityList } from '../components/FriendActivity';
import { PersonInitial, PlatformLogos } from '../components/FriendAccounts';
import { FriendAvatar } from '../components/FriendsButton';
import { FunTitles, GroupPlanner, LiveNow, Moments } from '../components/FriendsShowcase';
import { PlatformIcon } from '../components/PlatformBadge';
import { XboxFriendsSection } from '../components/XboxFriends';
import { friendPath, personPath, useFriendLinks, useFriends, useFriendsOverview, useLibrary, useSetFriendLinks, useSettings, useXboxFriends, useXboxStatus } from '../hooks';
import { emitToast } from '../toast';
import { numberFormat, t } from '@shared/i18n';

/**
 * Page « Tes amis » (spec 2026-11-29-friends-hub-design) : classements, fil d'activité, tous les amis Steam ;
 * et les amis des autres plateformes (spec 2026-12-06-amis-multiplateformes §5.2), même sans Steam configuré.
 */

/** Suggestions « Même personne ? » écartées sur cet ordinateur (`<id de fiche>|<SteamID>`). */
export const IGNORED_SUGGESTIONS_KEY = 'steammm.friendSuggestions.ignored';
const MAX_IGNORED = 200;

function readIgnored(): string[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(IGNORED_SUGGESTIONS_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

const platformsOf = (p: LinkedFriend): FriendAccountPlatform[] => [...new Set(p.accounts.map((a) => a.platform))];

const CARD = 'flex flex-col gap-4 rounded-[22px] border border-fg/[.06] bg-surface p-[22px]';
const MEDALS = ['bg-accent text-on-accent', 'bg-fg/25 text-text', 'bg-accent/35 text-text'];

function formatValue(b: Leaderboard, v: number): string {
  if (b.unit === 'minutes') return formatPlaytime(v);
  if (b.unit === 'percent') return `${Math.round(v * 100)} %`;
  return numberFormat().format(v);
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
            // Ami Xbox seul : lien vers sa fiche s'il en a une, sinon son nom (pas de profil Steam).
            const to = r.id.startsWith('xbox:') ? (r.personId ? personPath(r.personId) : null) : friendPath(r.id);
            const name = r.me ? (
              <span className="truncate font-semibold text-steam">{r.name}</span>
            ) : to ? (
              <Link to={to} className="truncate font-semibold text-text hover:underline">
                {r.name}
              </Link>
            ) : (
              <span className="truncate font-semibold text-text">{r.name}</span>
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

function FriendCard({ entry, others }: { entry: FriendOverviewEntry; others: readonly Platform[] }) {
  const p = entry.presence;
  const recent = recentSummary(entry.recent);
  const now = new Date();
  const status =
    p.status === 'ingame'
      ? [t('En jeu · {game}', { game: p.gameName ?? t('un jeu') }), formatInGameFor(p.inGameSince, now)].filter(Boolean).join(' · ')
      : p.status === 'online'
        ? t('En ligne')
        : p.status === 'busy'
          ? t('Occupé')
          : p.status === 'away'
            ? t('Absent')
            : formatSeenAgo(p.lastSeen, now) || t('Hors ligne');
  const games = Array.isArray(entry.games) ? entry.games : null;
  return (
    <Link to={friendPath(p.steamId)} className={`${CARD} gap-3 transition-colors hover:border-fg/20`}>
      <div className="flex items-center gap-3">
        <FriendAvatar name={p.name} url={p.avatarUrl} size={44} />
        <div className="flex min-w-0 flex-col">
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate font-semibold text-text">
              {p.name}
              {p.personaName && <span className="font-normal text-subtle"> · {p.personaName}</span>}
            </span>
            {others.length > 0 && (
              <span className="flex shrink-0 items-center gap-1.5">
                <PlatformLogos platforms={others} size={13} />
              </span>
            )}
          </span>
          <span className={`truncate text-xs ${p.status === 'ingame' ? 'text-recent' : 'text-subtle'}`}>{status}</span>
        </div>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-subtle">
        {games ? <span>{t('{length} jeux ·', { length: games.length })}{' '} {formatPlaytime(games.reduce((s, [, m]) => s + m, 0))}</span> : <span>{entry.games === 'private' ? t('Profil privé') : t('Jeux en cours de chargement')}</span>}
        {recent && <span>{recent.topGame ? t('2 semaines : {minutes}, surtout {game}', { minutes: formatPlaytime(recent.minutes), game: recent.topGame }) : t('2 semaines : {minutes}', { minutes: formatPlaytime(recent.minutes) })}</span>}
      </div>
    </Link>
  );
}

/** Carte « Tous tes amis » dépliée ou repliée, gardé sur cet ordinateur. */
export const ALL_FRIENDS_OPEN_KEY = 'steammm.friends.allOpen';

/** « Tous tes amis » : une carte qu'on déplie ou replie ; chaque ami mène à son profil. */
function AllFriendsCard({ count, children }: { count: number; children: React.ReactNode }) {
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(ALL_FRIENDS_OPEN_KEY) !== '0';
    } catch {
      return true;
    }
  });
  const toggle = () => {
    setOpen(!open);
    try {
      localStorage.setItem(ALL_FRIENDS_OPEN_KEY, open ? '0' : '1');
    } catch {
      // Stockage indisponible : l'état vaut jusqu'à la fermeture de la page.
    }
  };
  const title = t('Tous tes amis ({length})', { length: count });
  return (
    <section aria-label={t('Tous tes amis')} className="flex flex-col gap-4 rounded-[24px] border border-fg/[.06] bg-surface/60 p-[22px]">
      <h2 className="m-0 font-display text-2xl font-extrabold">
        <button type="button" aria-expanded={open} onClick={toggle} className="group flex w-full cursor-pointer items-center justify-between gap-3 text-left">
          <span>{title}</span>
          {/* L'état est dit par aria-expanded : le mot reste visuel pour garder le titre lisible. */}
          <span aria-hidden className="inline-flex items-center gap-1.5 font-sans text-sm font-semibold text-subtle transition-colors group-hover:text-text">
            {open ? t('Replier') : t('Déplier')}
            {open ? <ChevronUp size={18} aria-hidden /> : <ChevronDown size={18} aria-hidden />}
          </span>
        </button>
      </h2>
      {open && children}
    </section>
  );
}

/** Une fiche d'ami hors liste d'amis Steam : son nom et les logos de ses comptes. */
function PersonTile({ person }: { person: LinkedFriend }) {
  return (
    <Link to={personPath(person.id)} className={`${CARD} gap-3 transition-colors hover:border-fg/20`}>
      <div className="flex items-center gap-3">
        <PersonInitial name={person.name} className="size-11 text-lg" />
        <div className="flex min-w-0 flex-col gap-1">
          <span className="truncate font-semibold text-text">{person.name}</span>
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-subtle">
            {platformsOf(person).map((p) => (
              <span key={p} className="inline-flex items-center gap-1.5">
                <span aria-hidden style={{ color: platformColor(p) }} className="inline-flex">
                  <PlatformIcon platform={p} size={13} />
                </span>
                {platformName(p)}
              </span>
            ))}
          </span>
        </div>
      </div>
    </Link>
  );
}

/** « Tes amis par plateforme » : combien d'amis sur chaque plateforme (Steam : liste d'amis et fiches reliées). */
function PlatformSummary({ counts }: { counts: { platform: FriendAccountPlatform; count: number }[] }) {
  return (
    <section aria-label={t('Tes amis par plateforme')} className="flex flex-col gap-3">
      <h2 className="m-0 text-sm font-semibold text-subtle">{t('Tes amis par plateforme')}</h2>
      <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
        {counts.map(({ platform, count }) => (
          <li key={platform} className="inline-flex items-center gap-2 rounded-full border border-fg/[.06] bg-surface py-1.5 pl-2.5 pr-3.5 text-sm text-text">
            <span aria-hidden style={{ color: platformColor(platform) }} className="inline-flex">
              <PlatformIcon platform={platform} size={15} />
            </span>
            <span>{platformName(platform)}</span>{' '}
            <span className="font-bold tabular-nums">{count}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

type Suggestion = { person: LinkedFriend; friend: FriendPresence; key: string };

/** « Même personne ? » : une fiche hors Steam porte le nom d'un ami Steam ; « Associer » les réunit. */
function SameNameCard({ suggestions, onLink, onIgnore }: { suggestions: Suggestion[]; onLink: (s: Suggestion) => void; onIgnore: (s: Suggestion) => void }) {
  return (
    <section aria-label={t('Même personne ?')} className={CARD}>
      <div className="flex flex-col gap-1">
        <h2 className="m-0 font-display text-xl font-extrabold">{t('Même personne ?')}</h2>
        <p className="m-0 text-sm text-subtle">{t("Ces fiches portent le nom d'un de tes amis Steam. Associe-les pour réunir leurs comptes et retrouver son profil Steam.")}</p>
      </div>
      <ul className="m-0 flex list-none flex-col p-0">
        {suggestions.map((s) => (
          <li key={s.key} className="flex flex-wrap items-center gap-3 border-t border-fg/[.06] py-2.5 first:border-t-0">
            <span className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-sm text-text">
              <span className="font-semibold">{s.person.name}</span>
              <span className="inline-flex items-center gap-1.5">
                <PlatformLogos platforms={platformsOf(s.person)} />
              </span>
              <span className="text-subtle">{t('et ton ami Steam')}</span>
              <FriendAvatar name={s.friend.name} url={s.friend.avatarUrl} size={22} />
              <span className="font-semibold">{s.friend.name}</span>
            </span>
            <span className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                aria-label={t('Associer {name} à {name2} sur Steam', { name: s.person.name, name2: s.friend.name })}
                onClick={() => onLink(s)}
                className="h-9 cursor-pointer rounded-full bg-accent px-4 text-sm font-bold text-on-accent"
              >
                {t('Associer')}
              </button>
              <button
                type="button"
                aria-label={t('Ignorer la suggestion pour {name}', { name: s.person.name })}
                onClick={() => onIgnore(s)}
                className="ghost h-9 cursor-pointer rounded-full border border-fg/15 px-4 text-sm font-semibold text-text"
              >
                {t('Ignorer')}
              </button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export default function FriendsHub() {
  const { data: rawOverview, isLoading } = useFriendsOverview();
  const { data: snap, isLoading: snapLoading } = useFriends();
  const { data: linksData } = useFriendLinks();
  const links = useMemo(() => linksData ?? [], [linksData]);
  const save = useSetFriendLinks();
  const [adding, setAdding] = useState(false);
  const [ignored, setIgnored] = useState<string[]>(readIgnored);
  // Présence en direct (liste Amis) par-dessus l'aperçu, relu plus rarement.
  const overview = useMemo(() => {
    if (!rawOverview || rawOverview.status !== 'ok' || !snap) return rawOverview;
    const live = new Map(snap.friends.map((f) => [f.steamId, f]));
    return { ...rawOverview, friends: rawOverview.friends.map((f) => ({ ...f, presence: live.get(f.presence.steamId) ?? f.presence })) };
  }, [rawOverview, snap]);
  const { data: library } = useLibrary();
  const { data: settings } = useSettings();
  const games = useMemo(() => library?.games ?? [], [library]);
  const ordered = useMemo(() => {
    if (overview?.status !== 'ok') return [];
    const g = groupFriends(overview.friends.map((f) => f.presence));
    const byId = new Map(overview.friends.map((f) => [f.presence.steamId, f]));
    return [...g.ingame, ...g.online, ...g.away, ...g.offline].map((p) => byId.get(p.steamId)!);
  }, [overview]);

  // Amis Steam : la liste en direct et ceux de l'aperçu (jamais un ami dans les deux listes de la page) ;
  // tant que la liste se charge, une fiche reliée à Steam n'est classée nulle part.
  const steamFriends = useMemo(() => snap?.friends ?? [], [snap]);
  const steamIds = useMemo(
    () => [...new Set([...steamFriends.map((f) => f.steamId), ...(overview?.status === 'ok' ? overview.friends.map((f) => f.presence.steamId) : [])])],
    [steamFriends, overview],
  );
  const steamPending = snapLoading || snap?.state === 'loading';
  // Amis Xbox affichés dans leur section (compte Xbox connecté) : leur fiche n'est pas répétée plus bas.
  const { data: xboxStatus } = useXboxStatus();
  const { data: xboxSnap } = useXboxFriends();
  const xboxFriends = useMemo(
    () => (xboxStatus && (xboxStatus.state === 'ok' || xboxStatus.state === 'expired') ? (xboxSnap?.friends ?? []) : []),
    [xboxStatus, xboxSnap],
  );
  // Classements : amis Steam et amis Xbox réunis par fiche. Sans amis Steam, seuls « Heures au total » et
  // « Jeux possédés » s'affichent, dès qu'un ami Xbox a des heures connues.
  const boards = useMemo(() => {
    const me = { name: t('Toi'), ...(settings?.steam.avatarUrl && overview?.status === 'ok' && !overview.demo ? { avatarUrl: settings.steam.avatarUrl } : {}) };
    const xbox = { friends: xboxFriends, links };
    if (overview?.status === 'ok') return buildLeaderboards(overview, games, me, xbox);
    if (!xboxFriends.some((f) => f.totals && f.totals !== 'private')) return [];
    const empty: FriendsOverview = { status: 'ok', friends: [], events: [] };
    return buildLeaderboards(empty, games, me, xbox).filter((b) => b.id === 'total' || b.id === 'owned');
  }, [overview, games, settings, xboxFriends, links]);
  const counts = useMemo(() => platformCounts(links, steamIds, { xbox: xboxFriends }), [links, steamIds, xboxFriends]);
  const others = useMemo(() => {
    const ids = new Set(steamIds);
    const onXbox = new Set(xboxFriends.map((f) => personOfXbox(links, f)?.id).filter(Boolean));
    return links
      .filter((p) => {
        if (onXbox.has(p.id)) return false;
        const steam = p.accounts.find((a) => a.platform === 'steam');
        return !steam || (!steamPending && !ids.has(steam.id));
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  }, [links, steamIds, steamPending, xboxFriends]);
  const suggestions = useMemo(() => {
    const out: Suggestion[] = [];
    for (const s of sameNameSuggestions(links, steamFriends)) {
      const key = `${s.personId}|${s.steamId}`;
      const person = links.find((p) => p.id === s.personId);
      const friend = steamFriends.find((f) => f.steamId === s.steamId);
      if (person && friend && !ignored.includes(key)) out.push({ person, friend, key });
    }
    return out.sort((a, b) => a.person.name.localeCompare(b.person.name, 'fr'));
  }, [links, steamFriends, ignored]);

  /** Les autres plateformes d'un ami Steam, d'après sa fiche. */
  const othersOf = (steamId: string): FriendAccountPlatform[] => {
    const person = personOfSteam(links, steamId);
    return person ? platformsOf(person).filter((p) => p !== 'steam') : [];
  };

  const linkSuggestion = (s: Suggestion) => {
    save((cur) => linkToSteam(cur, s.person.id, s.friend.steamId, s.friend.name, new Date()))
      .then(() => emitToast(t('Fiche de {name} reliée à son compte Steam', { name: s.person.name })))
      .catch(() => emitToast(t('Impossible de relier cette fiche. Réessaie.')));
  };
  const ignoreSuggestion = (s: Suggestion) => {
    const next = [...ignored, s.key].slice(-MAX_IGNORED);
    setIgnored(next);
    try {
      localStorage.setItem(IGNORED_SUGGESTIONS_KEY, JSON.stringify(next));
    } catch {
      // Stockage indisponible : la suggestion reste écartée jusqu'à la fermeture de la page.
    }
  };

  const header = (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="flex flex-col gap-1.5">
        <h1 className="m-0 font-display text-[40px] font-extrabold leading-none tracking-[-0.02em]">{t('Tes amis')}</h1>
        <span className="text-[15px] text-subtle">{t('Ce qui se passe chez tes amis, sur Steam et ailleurs')}</span>
      </div>
      {!adding && (
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-full bg-accent px-5 text-sm font-bold text-on-accent"
        >
          <UserPlus size={16} aria-hidden />
          {t('Ajouter un ami')}
        </button>
      )}
    </div>
  );

  const otherPlatforms = (
    <section aria-label={t('Sur d’autres plateformes')} className="flex flex-col gap-4">
      <h2 className="m-0 font-display text-2xl font-extrabold">{t('Sur d’autres plateformes ({length})', { length: others.length })}</h2>
      {others.length === 0 ? (
        <p className="m-0 text-sm text-subtle">
          {t("Ajoute un ami avec son pseudo Riot, Battle.net, Xbox ou d'une autre plateforme pour le retrouver ici et voir où jouer ensemble.")}
        </p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {others.map((p) => (
            <PersonTile key={p.id} person={p} />
          ))}
        </div>
      )}
    </section>
  );

  const rankings = boards.length > 0 && (
    <section aria-label={t('Classements')} className="flex flex-col gap-4">
      <h2 className="m-0 font-display text-2xl font-extrabold">{t('Classements')}</h2>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-5">
        {boards.map((b) => (
          <Board key={b.id} board={b} />
        ))}
      </div>
    </section>
  );

  const top = (
    <>
      {header}
      {adding && <AddFriendForm onCancel={() => setAdding(false)} />}
      {linksData && counts.length > 0 && <PlatformSummary counts={counts} />}
      {suggestions.length > 0 && <SameNameCard suggestions={suggestions} onLink={linkSuggestion} onIgnore={ignoreSuggestion} />}
    </>
  );

  if (isLoading || !overview || overview.status !== 'ok') {
    return (
      <div className="relative isolate flex flex-col gap-8 px-14 pb-16 pt-9">
        {top}
        {isLoading || !overview ? (
          <p className="m-0 text-sm text-subtle">{t('Chargement…')}</p>
        ) : (
          <div className={CARD}>
            <p className="m-0 text-sm text-soft">
              {overview.status === 'loading'
                ? t('Chargement de tes amis… Ça prend une minute la première fois.')
                : t("Amis indisponibles : vérifie dans les Réglages que Steam est connecté, que « Afficher mes amis Steam » est activé et que ta liste d'amis Steam est publique.")}
            </p>
            <Link to="/settings" className="self-start text-sm font-semibold text-accent-ink hover:underline">
              {t('Ouvrir les Réglages')}
            </Link>
          </div>
        )}
        {!isLoading && overview && rankings}
        <XboxFriendsSection />
        {linksData && otherPlatforms}
      </div>
    );
  }

  return (
    <div className="relative isolate flex flex-col gap-8 px-14 pb-16 pt-9">
      {top}
      <LiveNow overview={overview} games={games} />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <GroupPlanner overview={overview} games={games} />
        <FunTitles overview={overview} />
      </div>
      <Moments overview={overview} games={games} />
      <section aria-label={t('Activité de tes amis')} className="flex flex-col gap-4">
        <h2 className="m-0 font-display text-2xl font-extrabold">{t('Activité de tes amis')}</h2>
        <FriendActivityList overview={overview} games={games} byDay />
      </section>
      {rankings}
      <AllFriendsCard count={ordered.length}>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {ordered.map((f) => (
            <FriendCard
              key={f.presence.steamId}
              entry={f}
              others={othersOf(f.presence.steamId)}
            />
          ))}
        </div>
      </AllFriendsCard>
      <XboxFriendsSection />
      {linksData && otherPlatforms}
    </div>
  );
}

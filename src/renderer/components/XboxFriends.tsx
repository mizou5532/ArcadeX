import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { formatPlaytime } from '@shared/format';
import { personOfXbox } from '@shared/friend-links';
import { t } from '@shared/i18n';
import type { FriendStatus, LinkedFriend, XboxFriend } from '@shared/types';
import { FriendAvatar } from './FriendsButton';
import { personPath, useFriendLinks, useXboxFriends, useXboxStatus } from '../hooks';

/**
 * Page Amis › « Amis Xbox » (spec 2026-12-07-connexion-xbox-riot §5.3) : la liste d'amis du compte Xbox
 * connecté, avec leur statut, et leurs jeux et heures quand leur confidentialité le permet. Rien sans
 * compte Xbox connecté ; une donnée inconnue s'affiche « — ».
 */

const CARD = 'flex flex-col gap-3 rounded-[22px] border border-fg/[.06] bg-surface p-[22px]';
const ORDER: Record<FriendStatus, number> = { ingame: 0, online: 1, busy: 2, away: 2, offline: 3 };

function statusLine(f: XboxFriend): string {
  switch (f.status) {
    case 'ingame':
      return t('En jeu · {game}', { game: f.gameName ?? t('un jeu') });
    case 'online':
      return t('En ligne');
    case 'busy':
      return t('Occupé');
    case 'away':
      return t('Absent');
    default:
      return t('Hors ligne');
  }
}

function totalsLine(f: XboxFriend): string {
  if (f.totals === 'private') return t('Jeux privés sur Xbox');
  if (!f.totals) return '—';
  return `${t('{length} jeux ·', { length: f.totals.owned })} ${formatPlaytime(f.totals.minutes)}`;
}

function XboxFriendCard({ friend, person }: { friend: XboxFriend; person: LinkedFriend | undefined }) {
  const name = person?.name ?? friend.gamertag;
  const tag = friend.uniqueGamertag ?? friend.gamertag;
  const body = (
    <>
      <div className="flex items-center gap-3">
        <FriendAvatar name={name} url={friend.avatarUrl} size={44} />
        <div className="flex min-w-0 flex-col">
          <span className="truncate font-semibold text-text">
            {name}
            {tag !== name && <span className="font-normal text-subtle"> · {tag}</span>}
          </span>
          <span className={`truncate text-xs ${friend.status === 'ingame' ? 'text-recent' : 'text-subtle'}`}>{statusLine(friend)}</span>
        </div>
      </div>
      <span className="text-xs text-subtle">{totalsLine(friend)}</span>
    </>
  );
  return (
    <li aria-label={name} className="list-none">
      {person ? (
        <Link to={personPath(person.id)} className={`${CARD} transition-colors hover:border-fg/20`}>
          {body}
        </Link>
      ) : (
        <div className={CARD}>{body}</div>
      )}
    </li>
  );
}

export function XboxFriendsSection() {
  const { data: status } = useXboxStatus();
  const { data: snap } = useXboxFriends();
  const { data: linksData } = useFriendLinks();
  const links = useMemo(() => linksData ?? [], [linksData]);
  const friends = useMemo(
    () => [...(snap?.friends ?? [])].sort((a, b) => ORDER[a.status] - ORDER[b.status] || a.gamertag.localeCompare(b.gamertag, 'fr')),
    [snap],
  );
  if (!status || (status.state !== 'ok' && status.state !== 'expired') || !snap || snap.state === 'signed-out') return null;
  return (
    <section aria-label={t('Amis Xbox')} className="flex flex-col gap-4">
      <h2 className="m-0 font-display text-2xl font-extrabold">{t('Amis Xbox ({length})', { length: friends.length })}</h2>
      {friends.length === 0 ? (
        <p className="m-0 text-sm text-subtle">
          {snap.state === 'loading'
            ? t('Chargement de tes amis Xbox…')
            : snap.state === 'error'
              ? t('Amis Xbox indisponibles pour le moment. Vérifie la connexion Xbox dans les Réglages.')
              : t('Aucun ami sur ton compte Xbox.')}
        </p>
      ) : (
        <ul className="m-0 grid gap-4 p-0 md:grid-cols-2 xl:grid-cols-3">
          {friends.map((f) => (
            <XboxFriendCard key={f.xuid} friend={f} person={personOfXbox(links, f)} />
          ))}
        </ul>
      )}
    </section>
  );
}

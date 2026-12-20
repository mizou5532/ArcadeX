import { useState } from 'react';
import { Link } from 'react-router-dom';
import { UserPlus } from 'lucide-react';
import { formatPlaytime } from '@shared/format';
import { addPerson, MAX_PEOPLE, personOfXbox } from '@shared/friend-links';
import { t } from '@shared/i18n';
import type { LinkedFriend, XboxFriend } from '@shared/types';
import { FriendAvatar } from './FriendsButton';
import { personPath, useSetFriendLinks } from '../hooks';
import { emitToast } from '../toast';

/**
 * Carte d'un ami Xbox sur la page Amis (spec 2026-12-07-connexion-xbox-riot, tâche 11) : statut, jeux et
 * heures connus ; puce « Fiche : {nom} » vers sa fiche, sinon « Créer sa fiche » qui crée une fiche
 * avec son gamertag. Une donnée inconnue s'affiche « — ».
 */

const CARD = 'flex flex-col gap-3 rounded-[22px] border border-fg/[.06] bg-surface p-[22px]';

export function statusLine(f: XboxFriend): string {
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

export function totalsLine(f: XboxFriend): string {
  if (f.totals === 'private') return t('Jeux privés sur Xbox');
  if (!f.totals) return '—';
  return `${t('{length} jeux ·', { length: f.totals.owned })} ${formatPlaytime(f.totals.minutes)}`;
}

export function PlatformFriendCard({ friend, person }: { friend: XboxFriend; person: LinkedFriend | undefined }) {
  const save = useSetFriendLinks();
  const [busy, setBusy] = useState(false);
  const name = person?.name ?? friend.gamertag;
  const tag = friend.uniqueGamertag ?? friend.gamertag;

  const create = () => {
    setBusy(true);
    let created = '';
    save((cur) => {
      // Fiche déjà créée ailleurs entre-temps (synchro, autre onglet) : rien à refaire.
      if (personOfXbox(cur, friend)) return cur;
      if (cur.length >= MAX_PEOPLE) throw new Error('full');
      created = friend.gamertag;
      return addPerson(cur, friend.gamertag, { platform: 'xbox', id: tag }, new Date()).links;
    })
      .then(() => {
        if (created) emitToast(t('Fiche de {name} créée', { name: created }));
      })
      .catch((e: unknown) =>
        emitToast(
          e instanceof Error && e.message === 'full'
            ? t('Tu as déjà {MAX_PEOPLE} amis enregistrés : retire une fiche pour en ajouter une.', { MAX_PEOPLE })
            : t('Impossible d’enregistrer cet ami. Réessaie.'),
        ),
      )
      .finally(() => setBusy(false));
  };

  return (
    <li aria-label={name} className={`${CARD} list-none`}>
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
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-subtle">{totalsLine(friend)}</span>
        {person ? (
          <Link
            to={personPath(person.id)}
            className="inline-flex h-7 items-center rounded-full border border-fg/10 px-3 text-xs font-semibold text-soft transition-colors hover:border-fg/25 hover:text-text"
          >
            {t('Fiche : {name}', { name: person.name })}
          </Link>
        ) : (
          <button
            type="button"
            onClick={create}
            disabled={busy}
            className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-full border border-fg/10 px-3 text-xs font-semibold text-soft transition-colors hover:border-fg/25 hover:text-text disabled:cursor-default disabled:opacity-60"
          >
            <UserPlus size={13} aria-hidden />
            {t('Créer sa fiche')}
          </button>
        )}
      </div>
    </li>
  );
}

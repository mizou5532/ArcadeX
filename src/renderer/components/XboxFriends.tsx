import { useMemo } from 'react';
import { personOfXbox } from '@shared/friend-links';
import { t } from '@shared/i18n';
import type { FriendStatus } from '@shared/types';
import { PlatformFriendCard } from './PlatformFriendCard';
import { useFriendLinks, useXboxFriends, useXboxStatus } from '../hooks';

/**
 * Page Amis › « Amis Xbox » (spec 2026-12-07-connexion-xbox-riot §5.3) : la liste d'amis du compte Xbox
 * connecté, avec leur statut, et leurs jeux et heures quand leur confidentialité le permet. Rien sans
 * compte Xbox connecté ; une donnée inconnue s'affiche « — ».
 */

const ORDER: Record<FriendStatus, number> = { ingame: 0, online: 1, busy: 2, away: 2, offline: 3 };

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
            <PlatformFriendCard key={f.xuid} friend={f} person={personOfXbox(links, f)} />
          ))}
        </ul>
      )}
    </section>
  );
}

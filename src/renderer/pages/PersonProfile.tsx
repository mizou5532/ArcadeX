import { useMemo, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { linkToSteam, removePerson, sameNameSuggestions } from '@shared/friend-links';
import { platformColor, platformName } from '@shared/platforms';
import type { FriendPresence, LinkedFriend } from '@shared/types';
import { FriendAccountsCard, TogetherCard } from '../components/FriendAccounts';
import { PlatformIcon } from '../components/PlatformBadge';
import { CARD, H2, MUTED, ProfileCard } from '../components/ProfileCard';
import { friendPath, useFriendLinks, useFriends, useSetFriendLinks } from '../hooks';
import { emitToast } from '../toast';

/**
 * Fiche d'un ami hors Steam (spec 2026-12-06-amis-multiplateformes §5.2) : ses comptes, « Ensemble », et
 * « C'est aussi un ami Steam ? ». Une fiche reliée à un ami Steam actuel ouvre son profil Steam, sauf quand on
 * vient de ce profil (`state.noRedirect`) : jamais d'aller-retour entre les deux pages.
 */

/** Navigation vers une fiche sans redirection vers le profil Steam (depuis « Profil introuvable »). */
export const STAY_ON_CARD = { noRedirect: true } as const;

export default function PersonProfile() {
  const { id = '' } = useParams();
  return <PersonBody key={id} id={id} />;
}

function PersonBody({ id }: { id: string }) {
  const navigate = useNavigate();
  const location = useLocation();
  const stay = (location.state as { noRedirect?: boolean } | null)?.noRedirect === true;
  const { data: links, isLoading } = useFriendLinks();
  const { data: snapshot, isLoading: friendsLoading } = useFriends();
  const steamFriends = useMemo(() => snapshot?.friends ?? [], [snapshot]);
  const person = links?.find((p) => p.id === id);
  const steamAccount = person?.accounts.find((a) => a.platform === 'steam');
  const waitingForSteam = !!steamAccount && !stay && (friendsLoading || snapshot?.state === 'loading');

  const back = (
    <button
      type="button"
      onClick={() => navigate(-1)}
      className="ghost inline-flex h-10 w-fit cursor-pointer items-center gap-2 rounded-full border border-fg/15 px-4 text-sm font-semibold text-text"
    >
      <ArrowLeft size={16} aria-hidden />
      Retour
    </button>
  );

  if (isLoading || waitingForSteam) {
    return (
      <div className="flex flex-col gap-6 px-14 pb-16 pt-9">
        {back}
        <p className={MUTED}>Chargement de la fiche…</p>
      </div>
    );
  }
  if (!person) {
    return (
      <div className="flex flex-col gap-6 px-14 pb-16 pt-9">
        {back}
        <div className={CARD}>
          <h1 className={H2}>Ami introuvable</h1>
          <p className={MUTED}>Cette fiche n&apos;existe plus : elle a été retirée, ici ou sur ton autre ordinateur.</p>
          <Link to="/friends" className="w-fit text-sm font-semibold text-accent hover:underline">
            Tes amis
          </Link>
        </div>
      </div>
    );
  }
  if (steamAccount && !stay && steamFriends.some((f) => f.steamId === steamAccount.id)) {
    return <Navigate to={friendPath(steamAccount.id)} replace />;
  }

  return (
    <div className="relative isolate flex flex-col gap-6 px-14 pb-16 pt-9">
      {back}
      <PersonHeader person={person} links={links ?? []} />
      <FriendAccountsCard person={person} />
      <div className="grid gap-6 xl:grid-cols-2">
        <TogetherCard name={person.name} accounts={person.accounts} steamFriend={false} />
        {!steamAccount && steamFriends.length > 0 && <LinkToSteamCard person={person} links={links ?? []} steamFriends={steamFriends} />}
      </div>
    </div>
  );
}

function PersonHeader({ person, links }: { person: LinkedFriend; links: LinkedFriend[] }) {
  const navigate = useNavigate();
  const save = useSetFriendLinks();
  const [confirming, setConfirming] = useState(false);
  const platforms = [...new Set(person.accounts.map((a) => a.platform))];

  const remove = () => {
    save(removePerson(links, person.id))
      .then(() => navigate('/friends'))
      .catch(() => emitToast('Impossible de retirer cet ami. Réessaie.'));
  };

  return (
    <header className="flex flex-wrap items-center gap-5 rounded-[22px] border border-fg/[.06] bg-surface p-[26px]">
      <span aria-hidden className="flex size-16 shrink-0 items-center justify-center rounded-full bg-fg/[.08] font-display text-2xl font-extrabold text-text">
        {[...person.name][0]?.toUpperCase() ?? '?'}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <h1 className="m-0 truncate font-display text-3xl font-extrabold">{person.name}</h1>
        <p className="m-0 flex flex-wrap items-center gap-2 text-sm text-subtle">
          {platforms.map((p) => (
            <span key={p} title={platformName(p)} style={{ color: platformColor(p) }} className="inline-flex">
              <PlatformIcon platform={p} size={15} />
              <span className="sr-only">{platformName(p)}</span>
            </span>
          ))}
          <span>
            Ami sur {platforms.length} plateforme{platforms.length > 1 ? 's' : ''}
          </span>
        </p>
      </div>
      {confirming ? (
        <span className="flex items-center gap-2">
          <button type="button" onClick={remove} className="h-10 cursor-pointer rounded-full bg-accent px-4 text-sm font-bold text-on-accent">
            Confirmer le retrait de {person.name}
          </button>
          <button type="button" onClick={() => setConfirming(false)} className="ghost h-10 cursor-pointer rounded-full border border-fg/15 px-4 text-sm font-semibold text-text">
            Annuler
          </button>
        </span>
      ) : (
        <button type="button" onClick={() => setConfirming(true)} className="ghost h-10 cursor-pointer rounded-full border border-fg/15 px-4 text-sm font-semibold text-text">
          Retirer cet ami
        </button>
      )}
    </header>
  );
}

/** « C'est aussi un ami Steam ? » : relie la fiche à un ami Steam (l'ami au même nom est proposé d'abord). */
function LinkToSteamCard({ person, links, steamFriends }: { person: LinkedFriend; links: LinkedFriend[]; steamFriends: FriendPresence[] }) {
  const save = useSetFriendLinks();
  const sorted = useMemo(() => [...steamFriends].sort((a, b) => a.name.localeCompare(b.name, 'fr')), [steamFriends]);
  const suggested = useMemo(() => sameNameSuggestions(links, steamFriends).find((s) => s.personId === person.id)?.steamId ?? '', [links, steamFriends, person.id]);
  const [steamId, setSteamId] = useState(suggested);
  const [busy, setBusy] = useState(false);

  const link = async () => {
    const friend = sorted.find((f) => f.steamId === steamId);
    if (!friend) return;
    setBusy(true);
    try {
      // La fiche porte maintenant un ami Steam actuel : la page s'ouvre d'elle-même sur son profil Steam.
      await save(linkToSteam(links, person.id, friend.steamId, friend.name, new Date()));
    } catch {
      setBusy(false);
      emitToast('Impossible de relier cette fiche. Réessaie.');
    }
  };

  return (
    <ProfileCard title="C’est aussi un ami Steam ?">
      <p className={MUTED}>
        Relie {person.name} à son compte Steam pour voir ses jeux, ses heures et vos jeux en commun. S&apos;il a déjà une fiche, les deux n&apos;en feront plus qu&apos;une.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex min-w-[14rem] flex-1 flex-col gap-1 text-xs font-semibold text-subtle">
          Ami Steam
          <select value={steamId} onChange={(e) => setSteamId(e.target.value)} className="h-10 rounded-xl border border-fg/15 bg-surface px-3 text-sm text-text">
            <option value="">Choisis un ami Steam…</option>
            {sorted.map((f) => (
              <option key={f.steamId} value={f.steamId}>
                {f.name}
              </option>
            ))}
          </select>
        </label>
        <button type="button" onClick={() => void link()} disabled={!steamId || busy} className="h-10 cursor-pointer rounded-full bg-accent px-5 text-sm font-bold text-on-accent disabled:cursor-default disabled:opacity-60">
          Relier
        </button>
      </div>
    </ProfileCard>
  );
}

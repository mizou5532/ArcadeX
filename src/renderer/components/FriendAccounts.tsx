import { useId, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink, Plus } from 'lucide-react';
import {
  accountOwner,
  accountRule,
  accountUrl,
  addAccount,
  addPerson,
  checkAccount,
  FRIEND_PLATFORMS,
  MAX_ACCOUNTS,
  MAX_NAME,
  personOfSteam,
  platformsInCommon,
  playTogether,
  removeAccount,
  renamePerson,
} from '@shared/friend-links';
import { platformColor, platformName } from '@shared/platforms';
import type { FriendAccount, FriendAccountPlatform, LinkedFriend, Platform } from '@shared/types';
import { gamePath, useFriendLinks, useLibrary, useSetFriendLinks } from '../hooks';
import { emitToast } from '../toast';
import { PlatformIcon } from './PlatformBadge';
import { MUTED, ProfileCard } from './ProfileCard';
import { t } from '@shared/i18n';

/**
 * Amis multi-plateformes (spec 2026-12-06-amis-multiplateformes §5.2) : « Ses comptes » (identifiants à copier,
 * page publique quand elle existe, ajout et retrait) et « Ensemble » (plateformes en commun, jeux à lancer).
 */

/** Plateformes qu'on tape à la main : un compte Steam vient de la liste d'amis Steam, jamais d'un champ. */
const TYPED_PLATFORMS: readonly FriendAccountPlatform[] = FRIEND_PLATFORMS.filter((p) => p !== 'steam');

const what = (a: FriendAccount) => `${accountRule(a.platform).label} ${a.id}`;

/** Copie un identifiant d'ami dans le presse-papiers, avec un message de réussite ou d'échec. */
export function copyId(id: string): void {
  void Promise.resolve()
    .then(() => navigator.clipboard.writeText(id))
    .then(() => emitToast(t('Identifiant copié')))
    .catch(() => emitToast(t('Copie impossible')));
}

function PlatformTile({ platform }: { platform: Platform }) {
  return (
    <span
      className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg"
      style={{ color: platformColor(platform), background: 'color-mix(in srgb, var(--fg) 8%, transparent)' }}
    >
      <PlatformIcon platform={platform} size={16} />
    </span>
  );
}

function AccountRow({ account, onRemove }: { account: FriendAccount; onRemove?: () => void }) {
  const url = accountUrl(account);
  return (
    <li className="flex flex-wrap items-center gap-3 border-t border-fg/[.06] py-2.5 first:border-t-0">
      <PlatformTile platform={account.platform} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-xs text-subtle">{platformName(account.platform)}</span>
        <span className="truncate font-semibold text-text" title={account.id}>
          {account.id}
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-4 text-xs font-semibold">
        <button type="button" aria-label={t('Copier {what}', { what: what(account) })} onClick={() => copyId(account.id)} className="cursor-pointer text-accent-ink hover:underline">
          {t('Copier')}
        </button>
        {url && (
          <a href={url} target="_blank" rel="noreferrer" aria-label={t('Voir le profil {what}', { what: what(account) })} className="inline-flex items-center gap-1 text-accent-ink hover:underline">
            {t('Voir le profil')}
            <ExternalLink size={12} aria-hidden />
          </a>
        )}
        {onRemove && (
          <button type="button" aria-label={t('Retirer {what}', { what: what(account) })} onClick={onRemove} className="cursor-pointer text-subtle hover:text-text hover:underline">
            {t('Retirer')}
          </button>
        )}
      </span>
    </li>
  );
}

/** Avatar d'une fiche d'ami : son initiale (une fiche n'a pas de photo). */
export function PersonInitial({ name, className }: { name: string; className: string }) {
  return (
    <span aria-hidden className={`flex shrink-0 items-center justify-center rounded-full bg-fg/[.08] font-display font-extrabold text-text ${className}`}>
      {[...name][0]?.toUpperCase() ?? '?'}
    </span>
  );
}

/** Logos de plateformes, nommés pour les lecteurs d'écran (cartes d'amis, en-tête d'une fiche). */
export function PlatformLogos({ platforms, size = 14 }: { platforms: readonly Platform[]; size?: number }) {
  return (
    <>
      {platforms.map((p) => (
        <span key={p} title={platformName(p)} style={{ color: platformColor(p) }} className="inline-flex">
          <PlatformIcon platform={p} size={size} />
          <span className="sr-only">{platformName(p)}</span>
        </span>
      ))}
    </>
  );
}

/**
 * Formulaire d'un compte d'ami : plateforme, identifiant (aide et exemple propres à la plateforme), erreur en
 * clair ; avec `withName`, le nom de l'ami d'abord (« Ajouter un ami »). `onSubmit` rend un message d'erreur,
 * ou null si c'est enregistré.
 */
export function AccountForm({
  taken = [],
  withName = false,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  taken?: readonly FriendAccountPlatform[];
  withName?: boolean;
  submitLabel: string;
  onSubmit: (a: FriendAccount, name: string) => Promise<string | null>;
  onCancel: () => void;
}) {
  const [name, setName] = useState('');
  const [platform, setPlatform] = useState<FriendAccountPlatform>(() => TYPED_PLATFORMS.find((p) => !taken.includes(p)) ?? TYPED_PLATFORMS[0]);
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const hintId = useId();
  const rule = accountRule(platform);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (withName && !name.trim()) {
      setError(t('Donne-lui un nom.'));
      return;
    }
    const checked = checkAccount(platform, value);
    if ('error' in checked) {
      setError(checked.error);
      return;
    }
    setBusy(true);
    const problem = await onSubmit({ platform, id: checked.id }, name);
    setBusy(false);
    if (problem) setError(problem);
  };

  const field = 'h-10 rounded-xl border border-fg/15 bg-surface px-3 text-sm text-text';
  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-2 rounded-2xl bg-fg/[.04] p-4">
      <div className="flex flex-wrap items-end gap-3">
        {withName && (
          <label className="flex min-w-[12rem] flex-1 flex-col gap-1 text-xs font-semibold text-subtle">
            {t('Nom')}
            <input
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setError(null);
              }}
              placeholder={t('Son prénom ou son pseudo')}
              maxLength={MAX_NAME}
              autoComplete="off"
              autoFocus
              className={field}
            />
          </label>
        )}
        <label className="flex flex-col gap-1 text-xs font-semibold text-subtle">
          {t('Plateforme')}
          <select
            value={platform}
            onChange={(e) => {
              setPlatform(e.target.value as FriendAccountPlatform);
              setError(null);
            }}
            className={field}
          >
            {TYPED_PLATFORMS.map((p) => (
              <option key={p} value={p}>
                {platformName(p)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex min-w-[14rem] flex-1 flex-col gap-1 text-xs font-semibold text-subtle">
          {rule.label}
          <input
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setError(null);
            }}
            placeholder={rule.placeholder}
            aria-describedby={hintId}
            maxLength={80}
            spellCheck={false}
            autoComplete="off"
            className={field}
          />
        </label>
        <button type="submit" disabled={busy} className="h-10 cursor-pointer rounded-full bg-accent px-5 text-sm font-bold text-on-accent disabled:opacity-60">
          {submitLabel}
        </button>
        <button type="button" onClick={onCancel} className="ghost h-10 cursor-pointer rounded-full border border-fg/15 px-4 text-sm font-semibold text-text">
          {t('Annuler')}
        </button>
      </div>
      <p id={hintId} className="m-0 text-xs text-subtle">
        {rule.hint}
      </p>
      {error && (
        <p role="alert" className="m-0 text-sm font-semibold text-text">
          {error}
        </p>
      )}
    </form>
  );
}

/**
 * Carte « Ses comptes ». `person` : sa fiche (absente tant qu'aucun compte n'est associé à un ami Steam) ;
 * `steam` : l'ami Steam dont c'est le profil (son compte Steam est l'identité de la page : il ne se retire pas ici).
 */
/**
 * « Renommer » (spec 2026-12-06 §8.2) : le nom donné dans ArcadeX, valable pour toutes les plateformes
 * et synchronisé avec la fiche ; 40 caractères au plus, un nom vide est refusé.
 */
export function RenameButton({ current, onRename }: { current: string; onRename: (name: string) => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(current);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputId = useId();
  if (!editing) {
    return (
      <button
        type="button"
        onClick={() => {
          setValue(current);
          setError(null);
          setEditing(true);
        }}
        className="ghost h-10 cursor-pointer rounded-full border border-fg/15 px-4 text-sm font-semibold text-text"
      >
        {t('Renommer')}
      </button>
    );
  }
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!value.trim()) {
      setError(t('Donne-lui un nom.'));
      return;
    }
    setBusy(true);
    try {
      await onRename(value);
      setEditing(false);
    } catch {
      setError(t('Impossible de renommer cet ami. Réessaie.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-wrap items-center gap-2">
      <label htmlFor={inputId} className="sr-only">
        {t('Nouveau nom')}
      </label>
      <input
        id={inputId}
        value={value}
        maxLength={MAX_NAME}
        autoFocus
        onChange={(e) => setValue(e.target.value)}
        className="h-10 min-w-0 rounded-full border border-fg/15 bg-bg px-4 text-sm text-text"
      />
      <button type="submit" disabled={busy} className="h-10 cursor-pointer rounded-full bg-accent px-4 text-sm font-bold text-on-accent disabled:opacity-60">
        {t('Enregistrer')}
      </button>
      <button type="button" onClick={() => setEditing(false)} className="ghost h-10 cursor-pointer rounded-full border border-fg/15 px-4 text-sm font-semibold text-text">
        {t('Annuler')}
      </button>
      {error && (
        <p role="alert" className="m-0 w-full text-sm text-[color:var(--score-low)]">
          {error}
        </p>
      )}
    </form>
  );
}

export function FriendAccountsCard({ person: given, steam }: { person: LinkedFriend | undefined; steam?: { steamId: string; name: string } }) {
  const { data } = useFriendLinks();
  const links = useMemo(() => data ?? [], [data]);
  const save = useSetFriendLinks();
  const [adding, setAdding] = useState(false);
  // La fiche à jour (créée au premier compte d'un ami Steam, changée ailleurs ou par la synchro) ; `given` en attendant.
  const person = !data ? given : steam ? personOfSteam(links, steam.steamId) : links.find((p) => p.id === given?.id);
  const accounts: FriendAccount[] = person?.accounts ?? (steam ? [{ platform: 'steam', id: steam.steamId }] : []);
  const isPageIdentity = (a: FriendAccount) => !!steam && a.platform === 'steam' && a.id === steam.steamId;
  const full = accounts.length >= MAX_ACCOUNTS;

  const add = async (a: FriendAccount): Promise<string | null> => {
    const owner = accountOwner(links, a);
    if (owner && owner.id === person?.id) return t('Ce compte est déjà sur sa fiche.');
    if (owner) return t('Ce compte est déjà associé à {name}.', { name: owner.name });
    const target = person ? { personId: person.id } : steam ? { steamId: steam.steamId, name: steam.name } : null;
    if (!target) return t('Fiche introuvable.');
    try {
      await save((cur) => addAccount(cur, target, a, new Date()));
    } catch {
      return t('Impossible d’enregistrer ce compte. Réessaie.');
    }
    setAdding(false);
    return null;
  };

  const remove = (a: FriendAccount) => {
    if (!person) return;
    const id = person.id;
    save((cur) => removeAccount(cur, id, a)).catch(() => emitToast(t('Impossible de retirer ce compte. Réessaie.')));
  };

  return (
    <ProfileCard
      title={t('Ses comptes')}
      aside={
        !adding && !full ? (
          <button type="button" onClick={() => setAdding(true)} className="inline-flex cursor-pointer items-center gap-1.5 text-sm font-semibold text-accent-ink hover:underline">
            <Plus size={15} aria-hidden />
            {t('Associer un compte')}
          </button>
        ) : undefined
      }
    >
      {accounts.length === 0 ? (
        <p className={MUTED}>{t('Aucun compte associé.')}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col p-0">
          {accounts.map((a) => (
            <AccountRow key={`${a.platform}:${a.id}`} account={a} onRemove={isPageIdentity(a) || !person ? undefined : () => remove(a)} />
          ))}
        </ul>
      )}
      {full && <p className={MUTED}>{t('{MAX_ACCOUNTS} comptes au plus par ami.', { MAX_ACCOUNTS })}</p>}
      {adding && <AccountForm taken={accounts.map((a) => a.platform)} submitLabel={t('Associer')} onSubmit={add} onCancel={() => setAdding(false)} />}
      {!adding && accounts.length <= 1 && (
        <p className={MUTED}>{t('Ajoute ses pseudos des autres plateformes pour les retrouver ici et voir où jouer ensemble.')}</p>
      )}
      {steam && (
        <div className="flex flex-col items-start gap-1.5">
          <p className={MUTED}>{t('Le nom que tu lui donnes ici remplace son surnom Steam dans ArcadeX.')}</p>
          <RenameButton
            current={person?.name ?? steam.name}
            onRename={async (name) => {
              const owner = person?.id;
              await save((cur) =>
                owner ? renamePerson(cur, owner, name) : addPerson(cur, name, { platform: 'steam', id: steam.steamId }, new Date()).links,
              );
            }}
          />
        </div>
      )}
    </ProfileCard>
  );
}

/** Carte « Ensemble » : plateformes où vous êtes tous les deux, et mes jeux à y lancer ensemble. */
export function TogetherCard({ name, accounts, steamFriend }: { name: string; accounts: FriendAccount[]; steamFriend: boolean }) {
  const { data: library } = useLibrary();
  const myGames = useMemo(() => library?.games ?? [], [library]);
  const shared = useMemo(() => platformsInCommon(myGames, accounts, steamFriend), [myGames, accounts, steamFriend]);
  const games = useMemo(() => playTogether(myGames, shared), [myGames, shared]);

  return (
    <ProfileCard title={t('Ensemble')}>
      {!library ? (
        <p className={MUTED}>{t('Chargement de ta bibliothèque…')}</p>
      ) : shared.length === 0 ? (
        <p className={MUTED}>{t('Pas encore de plateforme en commun avec {name} : associe ses comptes pour voir où jouer ensemble.', { name })}</p>
      ) : (
        <>
          <div className="flex flex-col gap-2">
            <p className="m-0 text-sm font-semibold text-text">{t('Vous êtes tous les deux sur')}</p>
            <ul aria-label={t('Plateformes en commun')} className="m-0 flex list-none flex-wrap gap-2 p-0">
              {shared.map((p) => (
                <li key={p} className="inline-flex items-center gap-2 rounded-full bg-fg/[.06] py-1 pl-1 pr-3 text-sm font-semibold text-text">
                  <PlatformTile platform={p} />
                  {platformName(p)}
                </li>
              ))}
            </ul>
          </div>
          {games.length > 0 ? (
            <div className="flex flex-col gap-2">
              <p className="m-0 text-sm font-semibold text-text">{t('À lancer ensemble')}</p>
              <ul aria-label={t('À lancer ensemble')} className="m-0 flex list-none flex-col p-0">
                {games.map((g) => (
                  <li key={g.id} className="flex items-center gap-3 border-t border-fg/[.06] py-2 first:border-t-0">
                    <PlatformTile platform={g.platform} />
                    <Link to={gamePath(g.id)} className="min-w-0 flex-1 truncate font-semibold text-text hover:underline">
                      {g.title}
                    </Link>
                    <span className="shrink-0 text-xs text-subtle">{g.installed ? t('Installé') : t('Pas installé')}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className={MUTED}>{t('Associe ses comptes des autres plateformes pour trouver des jeux à lancer ensemble.')}</p>
          )}
        </>
      )}
    </ProfileCard>
  );
}

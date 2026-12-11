import { useState } from 'react';
import { Link } from 'react-router-dom';
import { formatLastPlayed, formatPlaytime } from '@shared/format';
import { accountRule, friendsOnPlatform, isFriendPlatform } from '@shared/friend-links';
import { PLATFORM_INFO, platformName } from '@shared/platforms';
import type { FriendGameEntry, Game } from '@shared/types';
import { friendPath, personPath, useFriendLinks, useGameFriends, useSettings } from '../hooks';
import { DetailSection } from './DetailSection';
import { copyId, PersonInitial } from './FriendAccounts';
import { FriendAvatar } from './FriendsButton';
import { t } from '@shared/i18n';

const VISIBLE = 8;

function Achievements({ value, loading }: { value: FriendGameEntry['achievements']; loading: boolean }) {
  if (value === undefined && loading) return <span className="text-xs text-subtle">…</span>;
  if (!value || value.total === 0) return <span className="text-xs text-subtle">—</span>;
  const pct = Math.round((value.unlocked / value.total) * 100);
  return (
    <span className="flex items-center gap-2">
      <span className="h-1.5 w-14 overflow-hidden rounded-full bg-fg/10" aria-hidden>
        <span className="block h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
      </span>
      <span className="text-xs font-semibold tabular-nums text-soft">
        {value.unlocked}/{value.total}
      </span>
    </span>
  );
}

function Row({ name, avatarUrl, playtime, lastPlayed, achievements, loadingAch, inGame, me = false, to }: {
  name: string;
  avatarUrl?: string;
  playtime: number | null;
  lastPlayed: string | null;
  achievements: FriendGameEntry['achievements'];
  loadingAch: boolean;
  inGame: boolean;
  me?: boolean;
  to?: string;
}) {
  const never = playtime === 0;
  return (
    <li className={`flex items-center gap-3 rounded-xl px-2 py-2 ${me ? 'bg-fg/[.04]' : ''}`}>
      <FriendAvatar name={name} url={avatarUrl} size={34} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-center gap-2">
          {to ? (
            <Link to={to} className="truncate text-sm font-semibold text-text hover:underline">
              {name}
            </Link>
          ) : (
            <span className="truncate text-sm font-semibold text-text">{name}</span>
          )}
          {inGame && <span className="shrink-0 rounded-full bg-recent/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-recent">{t('En jeu')}</span>}
        </span>
        <span className="truncate text-xs text-subtle">
          {never ? t('Jamais lancé') : `${formatPlaytime(playtime)} · ${formatLastPlayed(lastPlayed, playtime)}`}
        </span>
      </span>
      {!never && <Achievements value={achievements} loading={loadingAch} />}
    </li>
  );
}

/** Carte repliable de la fiche : absente (pas même son bouton « Replier ») quand les amis sont indisponibles. */
export function FriendsDetailCard({ game, collapsed, resetKey }: { game: Game; collapsed: boolean; resetKey: string }) {
  const appId = game.platform === 'steam' ? game.id.replace(/^steam:/, '') : null;
  const { data } = useGameFriends(appId, false);
  if (!appId || !data || data.status === 'unavailable') return null;
  return (
    <DetailSection card title={t('Tes amis')} collapsedByDefault={collapsed} resetKey={resetKey}>
      <FriendsSection game={game} />
    </DetailSection>
  );
}

/**
 * Carte « Tes amis sur <plateforme> » de la fiche d'un jeu hors Steam (spec 2026-12-06-amis-multiplateformes
 * §5.2) : les amis qui ont un compte sur la plateforme du jeu, avec leurs identifiants à copier pour les
 * inviter. Absente pour un jeu ajouté à la main, une plateforme sans fonction d'ami ou sans ami dessus.
 */
export function PlatformFriendsCard({ game, collapsed, resetKey }: { game: Game; collapsed: boolean; resetKey: string }) {
  const { data: links } = useFriendLinks();
  const platform = game.platform;
  if (platform === 'steam' || !isFriendPlatform(platform)) return null;
  const friends = friendsOnPlatform(links ?? [], platform);
  if (friends.length === 0) return null;
  const title = t('Tes amis sur {platformName}', { platformName: platformName(platform) });
  const rule = accountRule(platform);
  const launcher = PLATFORM_INFO[platform].launcher;
  return (
    <DetailSection card title={title} collapsedByDefault={collapsed} resetKey={resetKey}>
      <aside aria-label={title} className="flex flex-col gap-3 rounded-[24px] border border-fg/[.06] bg-surface p-[26px]">
        <h2 className="m-0 font-display text-2xl font-extrabold">{title}</h2>
        {launcher && <p className="m-0 text-sm text-subtle">{t('Copie un identifiant pour ajouter ou inviter ton ami dans {launcher}.', { launcher })}</p>}
        <ul className="-mx-2 m-0 flex list-none flex-col gap-0.5 p-0">
          {friends.map(({ person, ids }) => (
            <li key={person.id} className="flex items-start gap-3 rounded-xl px-2 py-2">
              <PersonInitial name={person.name} className="size-[34px] text-sm" />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <Link to={personPath(person.id)} className="truncate text-sm font-semibold text-text hover:underline">
                  {person.name}
                </Link>
                {ids.map((id) => (
                  <span key={id} className="flex min-w-0 items-center justify-between gap-3">
                    <span className="truncate text-xs text-subtle" title={id}>
                      {id}
                    </span>
                    <button
                      type="button"
                      aria-label={t('Copier {label} {id}', { label: rule.label, id })}
                      onClick={() => copyId(id)}
                      className="shrink-0 cursor-pointer text-xs font-semibold text-accent-ink hover:underline"
                    >
                      {t('Copier')}
                    </button>
                  </span>
                ))}
              </span>
            </li>
          ))}
        </ul>
      </aside>
    </DetailSection>
  );
}

/** Section « Tes amis » de la fiche d'un jeu Steam (spec 2026-11-29-friends-design §5.5). */
export function FriendsSection({ game }: { game: Game }) {
  const appId = game.platform === 'steam' ? game.id.replace(/^steam:/, '') : null;
  const quick = useGameFriends(appId, false);
  const full = useGameFriends(quick.data?.status === 'ok' && quick.data.owners.some((o) => o.playtimeMinutes > 0) ? appId : null, true);
  const { data: settings } = useSettings();
  const [expanded, setExpanded] = useState(false);

  const data = full.data ?? quick.data;
  if (!appId || !data || data.status === 'unavailable') return null;
  const owners = data.owners;
  const shown = expanded ? owners : owners.slice(0, VISIBLE);
  const myAch = game.achievements ? { unlocked: game.achievements.unlocked, total: game.achievements.total } : null;

  return (
    <aside aria-label={t('Tes amis')} className="flex flex-col gap-3 rounded-[24px] border border-fg/[.06] bg-surface p-[26px]">
      <h2 className="m-0 font-display text-2xl font-extrabold">{t('Tes amis')}</h2>
      {data.status === 'loading-games' ? (
        <p className="m-0 text-sm text-subtle">{t('Chargement des jeux de tes amis…')}</p>
      ) : (
        <>
          <ul className="-mx-2 m-0 flex list-none flex-col gap-0.5 p-0">
            <Row
              me
              name={t('Toi')}
              avatarUrl={settings?.steam.avatarUrl}
              playtime={game.playtimeMinutes}
              lastPlayed={game.lastPlayed}
              achievements={myAch}
              loadingAch={false}
              inGame={false}
            />
            {shown.map((o) => (
              <Row
                key={o.steamId}
                name={o.name}
                avatarUrl={o.avatarUrl}
                playtime={o.playtimeMinutes}
                lastPlayed={o.lastPlayed}
                achievements={o.achievements}
                loadingAch={full.isFetching || (!full.data && full.fetchStatus !== 'idle')}
                inGame={o.inGame}
                to={friendPath(o.steamId)}
              />
            ))}
          </ul>
          {owners.length === 0 && <p className="m-0 text-sm text-subtle">{t("Aucun de tes amis (au profil public) n'a ce jeu.")}</p>}
          {!expanded && owners.length > VISIBLE && (
            <button type="button" onClick={() => setExpanded(true)} className="cursor-pointer self-start text-sm font-semibold text-accent-ink hover:underline">
              {t('Voir les {n} autres', { n: owners.length - VISIBLE })}
            </button>
          )}
          {data.privateCount > 0 && (
            <p className="m-0 text-xs text-subtle">
              {data.privateCount === 1 ? t('1 ami au profil privé') : t('{privateCount} amis au profil privé', { privateCount: data.privateCount })} {' '}{t(": impossible de savoir s'ils l'ont.")}
            </p>
          )}
        </>
      )}
    </aside>
  );
}

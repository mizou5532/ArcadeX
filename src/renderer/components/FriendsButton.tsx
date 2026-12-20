import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronDown, Users } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { formatRefreshedAt } from '@shared/format';
import { formatInGameFor, formatSeenAgo, friendsPillLabel, groupFriends } from '@shared/friends';
import type { FriendPresence, FriendsSnapshot, PresenceGroup } from '@shared/types';
import { useReducedMotionPref } from '../appearance';
import { api } from '../bridge';
import { friendPath, gamePath, useFriends, useLibrary } from '../hooks';
import { imageSrc } from '../image-src';
import { t } from '@shared/i18n';

/** Avatar rond d'un ami (initiale si l'image manque). */
export function FriendAvatar({ name, url, size = 32 }: { name: string; url?: string; size?: number }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [url]);
  const style = { width: size, height: size };
  if (url && !failed) return <img src={imageSrc(url)} alt="" style={style} onError={() => setFailed(true)} className="shrink-0 rounded-full object-cover" />;
  return (
    <span style={{ ...style, fontSize: Math.max(12, Math.round(size * 0.4)) }} className="flex shrink-0 items-center justify-center rounded-full bg-surface-3 font-bold text-soft">
      {name.charAt(0).toUpperCase()}
    </span>
  );
}

const GROUP_TITLES: Record<PresenceGroup, string> = { get ingame() { return t('En jeu'); }, get online() { return t('En ligne'); }, get away() { return t('Absent / Occupé'); }, get offline() { return t('Hors ligne'); } };
const DOT: Record<PresenceGroup, string> = { ingame: 'bg-recent', online: 'bg-steam', away: 'bg-accent', offline: 'bg-fg/25' };

function statusLine(f: FriendPresence, now: Date): string {
  switch (f.status) {
    case 'ingame':
      return '';
    case 'online':
      return t('En ligne');
    case 'busy':
      return t('Occupé');
    case 'away':
      return t('Absent');
    default:
      return f.private ? [formatSeenAgo(f.lastSeen, now), t('Profil privé')].filter(Boolean).join(' · ') : formatSeenAgo(f.lastSeen, now) || t('Hors ligne');
  }
}

function FriendRow({ f, group, ownedIds, onOpenGame, onOpenProfile }: { f: FriendPresence; group: PresenceGroup; ownedIds: Set<string>; onOpenGame: (id: string) => void; onOpenProfile: (steamId: string) => void }) {
  const now = new Date();
  const ownedId = f.gameAppId ? `steam:${f.gameAppId}` : null;
  const since = formatInGameFor(f.inGameSince, now);
  return (
    <li className="flex items-center gap-3 rounded-xl px-2 py-1.5 hover:bg-fg/[.05]">
      <button type="button" onClick={() => onOpenProfile(f.steamId)} aria-label={t('Profil de {name}', { name: f.name })} className="relative cursor-pointer">
        <FriendAvatar name={f.name} url={f.avatarUrl} />
        <span className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-popover ${DOT[group]}`} aria-hidden />
      </button>
      <span className="flex min-w-0 flex-col items-start">
        <button
          type="button"
          onClick={() => onOpenProfile(f.steamId)}
          className={`max-w-full cursor-pointer truncate text-left text-sm font-semibold hover:underline ${group === 'offline' ? 'text-soft' : 'text-text'}`}
        >
          {f.name}
          {f.personaName && <span className="font-normal text-subtle"> · {f.personaName}</span>}
        </button>
        {f.status === 'ingame' ? (
          <span className="flex min-w-0 items-center gap-1 text-xs text-recent">
            {ownedId && ownedIds.has(ownedId) ? (
              <button type="button" onClick={() => onOpenGame(ownedId)} className="cursor-pointer truncate font-semibold text-recent underline-offset-2 hover:underline">
                {f.gameName ?? t('Un jeu')}
              </button>
            ) : (
              <span className="truncate font-semibold">{f.gameName ?? t('Un jeu')}</span>
            )}
            {since && <span className="shrink-0 text-subtle">· {since}</span>}
          </span>
        ) : (
          <span className="truncate text-xs text-subtle">{statusLine(f, now)}</span>
        )}
      </span>
    </li>
  );
}

function FriendsPopover({ snap, onClose }: { snap: FriendsSnapshot; onClose: () => void }) {
  const reduced = useReducedMotionPref();
  const navigate = useNavigate();
  const { data } = useLibrary();
  const [offlineOpen, setOfflineOpen] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const ownedIds = new Set((data?.games ?? []).filter((g) => g.platform === 'steam').map((g) => g.id));
  const groups = groupFriends(snap.friends);
  const openGame = (id: string) => {
    onClose();
    navigate(gamePath(id));
  };
  const openProfile = (steamId: string) => {
    onClose();
    navigate(friendPath(steamId));
  };
  const retry = () => {
    setRetrying(true);
    void api.refreshFriends().finally(() => setRetrying(false));
  };

  let body: React.ReactNode;
  if (snap.state === 'private-list') {
    body = (
      <p className="m-0 text-sm leading-relaxed text-soft">
        {t("Ta liste d'amis Steam est privée. Rends-la publique dans Steam › Profil › Modifier › Confidentialité pour voir tes amis ici.")}
      </p>
    );
  } else if (snap.state === 'error') {
    body = (
      <div className="flex flex-col items-start gap-3">
        <p className="m-0 text-sm text-soft">{t("Impossible de charger tes amis pour l'instant.")}</p>
        <button type="button" disabled={retrying} onClick={retry} className="h-9 cursor-pointer rounded-full bg-accent px-4 text-sm font-bold text-on-accent disabled:opacity-60">
          {t('Réessayer')}
        </button>
      </div>
    );
  } else if (snap.state === 'loading') {
    body = <p className="m-0 text-sm text-subtle">{t('Chargement de tes amis…')}</p>;
  } else if (snap.friends.length === 0) {
    body = <p className="m-0 text-sm text-subtle">{t("Aucun ami Steam pour l'instant.")}</p>;
  } else {
    body = (
      <div className="-mx-2 flex max-h-[min(60vh,520px)] flex-col gap-3 overflow-y-auto">
        {(['ingame', 'online', 'away'] as const).map((g) =>
          groups[g].length ? (
            <section key={g} aria-label={GROUP_TITLES[g]}>
              <h3 className="m-0 mb-1 px-2 text-[11px] font-bold uppercase tracking-wider text-subtle">
                {GROUP_TITLES[g]} ({groups[g].length})
              </h3>
              <ul className="m-0 list-none p-0">
                {groups[g].map((f) => (
                  <FriendRow key={f.steamId} f={f} group={g} ownedIds={ownedIds} onOpenGame={openGame} onOpenProfile={openProfile} />
                ))}
              </ul>
            </section>
          ) : null,
        )}
        {groups.offline.length > 0 && (
          <section aria-label={GROUP_TITLES.offline}>
            <button
              type="button"
              aria-expanded={offlineOpen}
              onClick={() => setOfflineOpen((o) => !o)}
              className="flex w-full cursor-pointer items-center gap-1 px-2 text-[11px] font-bold uppercase tracking-wider text-subtle hover:text-soft"
            >
              {t('Hors ligne ({length})', { length: groups.offline.length })}
              <ChevronDown size={14} className={`transition-transform ${offlineOpen ? 'rotate-180' : ''}`} aria-hidden />
            </button>
            {offlineOpen && (
              <ul className="m-0 mt-1 list-none p-0">
                {groups.offline.map((f) => (
                  <FriendRow key={f.steamId} f={f} group="offline" ownedIds={ownedIds} onOpenGame={openGame} onOpenProfile={openProfile} />
                ))}
              </ul>
            )}
          </section>
        )}
      </div>
    );
  }

  return (
    <motion.div
      role="dialog"
      aria-label={t('Amis Steam')}
      initial={reduced ? false : { opacity: 0, y: -6, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={reduced ? undefined : { opacity: 0, y: -6, scale: 0.98 }}
      transition={{ duration: reduced ? 0 : 0.16 }}
      className="no-drag absolute right-0 top-[calc(100%+12px)] z-40 flex w-[320px] max-w-[90vw] flex-col gap-3 rounded-[20px] border border-fg/10 bg-popover/96 p-4 shadow-[0_30px_80px_rgba(0,0,0,.6)] backdrop-blur-xl"
    >
      <div className="font-display text-lg font-extrabold text-text">{t('Amis Steam')}</div>
      {body}
      {snap.state === 'ok' && (
        <button
          type="button"
          onClick={() => {
            onClose();
            navigate('/friends');
          }}
          className="cursor-pointer self-start text-sm font-semibold text-accent-ink hover:underline"
        >
          {t('Tout voir : classements et activité')}
        </button>
      )}
      {snap.updatedAt && !snap.demo && (
        <div className="text-[11px] text-subtle">{formatRefreshedAt(snap.updatedAt).replace(t('Actualisée'), t('Mis à jour'))}</div>
      )}
    </motion.div>
  );
}

/** Bouton « 👥 N en jeu » de la barre du haut et sa liste d'amis (spec 2026-11-29-friends-design §5.4). */
/** Le bouton « Amis Steam » de la barre du haut est affiché (Steam configuré, amis non coupés). */
export function hasSteamFriendsButton(snap: FriendsSnapshot | undefined): snap is FriendsSnapshot {
  return !!snap && snap.state !== 'disabled' && snap.state !== 'unconfigured';
}

export function FriendsButton({ className = '' }: { className?: string }) {
  const { data: snap } = useFriends();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!hasSteamFriendsButton(snap)) return null;
  const label = snap.state === 'ok' ? friendsPillLabel(snap.friends) : null;
  const inGame = snap.friends.some((f) => f.status === 'ingame');
  const count = label ? /^\d+/.exec(label)?.[0] : undefined;

  const toggle = () => {
    setOpen((o) => !o);
    if (!open) {
      const age = snap.updatedAt ? Date.now() - Date.parse(snap.updatedAt) : Infinity;
      if (!(age < 30_000)) void api.refreshFriends().catch(() => undefined);
    }
  };

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        aria-label={label ? t('Amis Steam : {label}', { label }) : t('Amis Steam')}
        aria-expanded={open}
        aria-haspopup="dialog"
        title={t('Amis Steam')}
        onClick={toggle}
        className={`ghost no-drag relative flex h-11 @max-[74rem]:h-10 @max-[62rem]:h-9 cursor-pointer items-center gap-2 @max-[62rem]:gap-1.5 rounded-full border border-border text-sm @max-[62rem]:text-xs font-semibold text-text ${label ? 'px-3.5 @max-[74rem]:px-3 @max-[62rem]:px-2.5' : 'w-11 @max-[74rem]:w-10 @max-[62rem]:w-9 justify-center'} ${className}`}
      >
        <Users size={18} className={inGame ? 'text-recent' : ''} aria-hidden />
        {/* Barre étroite : le nombre seul (« 2 ») au lieu de « 2 en jeu ». */}
        {label && <span className={`whitespace-nowrap ${count ? '@max-[68rem]:hidden' : ''}`}>{label}</span>}
        {count && <span className="hidden whitespace-nowrap @max-[68rem]:inline" aria-hidden>{count}</span>}
      </button>
      <AnimatePresence>{open && <FriendsPopover snap={snap} onClose={close} />}</AnimatePresence>
    </div>
  );
}

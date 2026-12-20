import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Archive, Cake, Compass, Crown, Heart, Medal, Swords, type LucideIcon } from 'lucide-react';
import { formatPlaytime } from '@shared/format';
import { formatInGameFor } from '@shared/friends';
import { anniversaries, defaultPicks, funTitles, groupPicks, liveFriends, mySteamGame, pickableFriends, rivalries, type FunTitle, type GroupPick } from '@shared/friends-fun';
import type { FriendsOverview, Game } from '@shared/types';
import { dateFormat, plural, t } from '@shared/i18n';
import { api } from '../bridge';
import { friendPath, gamePath, useAction } from '../hooks';
import { imageSrc } from '../image-src';
import { emitToast } from '../toast';
import { FriendAvatar } from './FriendsButton';

/**
 * Page « Tes amis », mise en page « Vitrine » (maquette 1 validée le 2026-12-20) : amis en jeu (A),
 * « On joue à quoi ce soir ? » (B), titres du moment (C) et « À ne pas manquer » (E).
 */

const CARD = 'flex flex-col gap-4 rounded-[22px] border border-fg/[.06] bg-surface p-[22px]';
const H2 = 'm-0 font-display text-2xl font-extrabold';
const BTN = 'inline-flex h-9 shrink-0 cursor-pointer items-center rounded-full px-4 text-sm font-bold';
const steamHeader = (appId: string) => imageSrc(`https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/header.jpg`);
const pct = (v: number) => `${Math.round(v * 100)} %`;

/** Image d'en-tête d'un jeu Steam ; en repli, un fond neutre avec son nom. */
export function GameArt({ appId, name, className = '' }: { appId?: string; name: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (!appId || failed) {
    return (
      <span className={`flex items-end bg-gradient-to-br from-surface-3 to-surface-2 p-2.5 font-display text-sm font-extrabold text-soft ${className}`}>
        <span className="line-clamp-2">{name}</span>
      </span>
    );
  }
  return <img src={steamHeader(appId)} alt="" loading="lazy" onError={() => setFailed(true)} className={`object-cover ${className}`} />;
}

// ---- A : en ce moment ---------------------------------------------------------------------------

export function LiveNow({ overview, games }: { overview: FriendsOverview; games: readonly Game[] }) {
  const { play } = useAction();
  const live = liveFriends(overview);
  const now = new Date();
  return (
    <section aria-label={t('En ce moment')} className="flex flex-col gap-4">
      <h2 className={H2}>{t('En ce moment')}</h2>
      {live.length === 0 ? (
        <p className="m-0 rounded-[22px] border border-dashed border-fg/15 p-6 text-center text-sm text-subtle">{t('Aucun ami ne joue en ce moment. Ceux qui lancent un jeu apparaîtront ici.')}</p>
      ) : (
        <ul className="m-0 grid list-none auto-cols-[minmax(260px,340px)] grid-flow-col gap-4 overflow-x-auto p-0 pb-1 [scroll-snap-type:x_mandatory]">
          {live.map((p) => {
            const mine = mySteamGame(games, p.gameAppId);
            const game = p.gameName ?? t('un jeu');
            const since = formatInGameFor(p.inGameSince, now);
            return (
              <li key={p.steamId} className="flex snap-start flex-col overflow-hidden rounded-[20px] border border-fg/[.06] bg-surface">
                <GameArt appId={p.gameAppId} name={game} className="aspect-[460/215] w-full" />
                <div className="flex items-center gap-3 px-4 py-3">
                  <Link to={friendPath(p.steamId)} aria-label={t('Profil de {name}', { name: p.name })}>
                    <FriendAvatar name={p.name} url={p.avatarUrl} size={38} />
                  </Link>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <Link to={friendPath(p.steamId)} className="truncate text-sm font-semibold text-text hover:underline">
                      {p.name}
                    </Link>
                    <span className="truncate text-xs text-subtle">{since ? `${game} · ${since}` : game}</span>
                  </span>
                  {mine ? (
                    mine.installed ? (
                      <button type="button" onClick={() => play(mine.id)} aria-label={t('Lancer {title}', { title: mine.title })} className={`${BTN} bg-accent text-on-accent`}>
                        {t('Lancer')}
                      </button>
                    ) : (
                      <Link to={gamePath(mine.id)} className={`${BTN} bg-fg/10 text-text`}>
                        {t('Voir le jeu')}
                      </Link>
                    )
                  ) : (
                    p.gameAppId && (
                      <button
                        type="button"
                        onClick={() => api.openExternalUrl(`https://store.steampowered.com/app/${p.gameAppId}`).catch(() => emitToast(t('Impossible d’ouvrir la page du jeu.')))}
                        className={`${BTN} bg-fg/10 text-text`}
                      >
                        {t('Voir le jeu')}
                      </button>
                    )
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

// ---- B : on joue à quoi ce soir ? ---------------------------------------------------------------

/** Amis cochés dans « On joue à quoi ce soir ? », gardés sur cet ordinateur. */
export const PLANNER_KEY = 'steammm.friendsPlanner';

function readPicked(): string[] | null {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(PLANNER_KEY) ?? 'null');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : null;
  } catch {
    return null;
  }
}

function PickRow({ pick, onPlay }: { pick: GroupPick; onPlay: (id: string) => void }) {
  return (
    <li className="flex items-center gap-3 rounded-[14px] p-2 transition-colors hover:bg-fg/[.04]">
      <GameArt appId={pick.appId} name={pick.name} className="h-[43px] w-[92px] shrink-0 rounded-[8px]" />
      <span className="flex min-w-0 flex-1 flex-col">
        <Link to={gamePath(pick.gameId)} className="truncate text-sm font-semibold text-text hover:underline">
          {pick.name}
        </Link>
        <span className="truncate text-xs text-subtle">{pick.missing ? t('Il manque à {name}', { name: pick.missing }) : t('Tout le monde l’a')}</span>
      </span>
      {!pick.missing && pick.installed ? (
        <button type="button" onClick={() => onPlay(pick.gameId)} aria-label={t('Lancer {title}', { title: pick.name })} className={`${BTN} bg-accent text-on-accent`}>
          {t('Lancer')}
        </button>
      ) : (
        <Link to={gamePath(pick.gameId)} className={`${BTN} bg-fg/10 text-text`}>
          {t('Voir')}
        </Link>
      )}
    </li>
  );
}

export function GroupPlanner({ overview, games }: { overview: FriendsOverview; games: readonly Game[] }) {
  const { play } = useAction();
  const friends = pickableFriends(overview);
  // Tant que rien n'est coché à la main : quelques amis qui ont un jeu en commun avec toi, recalculés
  // quand les jeux des amis ou ta bibliothèque finissent d'arriver.
  const [picked, setPicked] = useState<string[] | null>(readPicked);
  const fallback = useMemo(() => (picked ? null : defaultPicks(games, overview)), [picked, games, overview]);
  const ids = (picked ?? fallback ?? []).filter((id) => friends.some((f) => f.presence.steamId === id));
  const picks = useMemo(() => groupPicks(games, overview, ids), [games, overview, ids.join('|')]); // eslint-disable-line react-hooks/exhaustive-deps
  // « Voir les N autres » : chaque liste se déplie en entier ; elle se replie quand le groupe change.
  const [showAll, setShowAll] = useState({ all: false, one: false, key: '' });
  const groupKey = ids.join('|');
  const open = showAll.key === groupKey ? showAll : { all: false, one: false, key: groupKey };
  const more = (list: 'all' | 'one', hidden: number, expanded: boolean) =>
    hidden > 0 && (
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setShowAll({ ...open, [list]: !expanded })}
        className="cursor-pointer self-start px-2 py-1 text-sm font-semibold text-accent-ink hover:underline"
      >
        {expanded ? t('Voir moins') : t('Voir les {n} autres', { n: hidden })}
      </button>
    );
  const toggle = (id: string) => {
    const next = ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id];
    setPicked(next);
    try {
      localStorage.setItem(PLANNER_KEY, JSON.stringify(next));
    } catch {
      // Stockage indisponible : le choix vaut jusqu'à la fermeture de la page.
    }
  };
  return (
    <section aria-label={t('On joue à quoi ce soir ?')} className={CARD}>
      <div className="flex flex-col gap-1">
        <h2 className="m-0 font-display text-xl font-extrabold">{t('On joue à quoi ce soir ?')}</h2>
        <p className="m-0 text-sm text-subtle">{t('Coche les amis avec qui tu veux jouer.')}</p>
      </div>
      {friends.length === 0 ? (
        <p className="m-0 text-sm text-subtle">{t('Les jeux de tes amis ne sont pas encore connus (profils privés ou en cours de chargement).')}</p>
      ) : (
        <div className="flex flex-wrap gap-2" role="group" aria-label={t('Amis avec qui jouer')}>
          {friends.map((f) => {
            const on = ids.includes(f.presence.steamId);
            return (
              <button
                key={f.presence.steamId}
                type="button"
                aria-pressed={on}
                onClick={() => toggle(f.presence.steamId)}
                className={`inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-full border py-1 pl-1 pr-3 text-sm font-semibold transition-colors ${on ? 'border-accent bg-accent/15 text-text' : 'border-fg/15 text-soft hover:border-fg/30'}`}
              >
                <FriendAvatar name={f.presence.name} url={f.presence.avatarUrl} size={30} />
                {f.presence.name}
                {on && (
                  <span aria-hidden className="font-extrabold text-accent-ink">
                    ✓
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
      {friends.length > 0 &&
        (ids.length === 0 ? (
          <p className="m-0 text-sm text-subtle">{t('Choisis au moins un ami pour voir vos jeux en commun.')}</p>
        ) : (
          <div className="flex flex-col gap-1">
            <h3 className="m-0 text-sm font-bold text-soft">{t('Vous l’avez tous ({n})', { n: picks.all.length })}</h3>
            {picks.all.length === 0 ? (
              <p className="m-0 py-1 text-sm text-subtle">{t('Aucun de tes jeux Steam n’est commun à tout ce groupe.')}</p>
            ) : (
              <ul className="-mx-2 m-0 flex list-none flex-col p-0">
                {(open.all ? picks.all : picks.all.slice(0, 5)).map((p) => (
                  <PickRow key={p.appId} pick={p} onPlay={play} />
                ))}
              </ul>
            )}
            {more('all', picks.all.length - 5, open.all)}
            {picks.missingOne.length > 0 && (
              <>
                <h3 className="m-0 mt-2 text-sm font-bold text-soft">{t('Il manque à une personne ({n})', { n: picks.missingOne.length })}</h3>
                <ul className="-mx-2 m-0 flex list-none flex-col p-0">
                  {(open.one ? picks.missingOne : picks.missingOne.slice(0, 3)).map((p) => (
                    <PickRow key={p.appId} pick={p} onPlay={play} />
                  ))}
                </ul>
                {more('one', picks.missingOne.length - 3, open.one)}
              </>
            )}
          </div>
        ))}
    </section>
  );
}

// ---- C : titres du moment -----------------------------------------------------------------------

const TITLE_ICON: Record<FunTitle['id'], LucideIcon> = { nolife: Crown, explorer: Compass, loyal: Heart, collector: Archive, veteran: Medal };

function titleText(x: FunTitle): { title: string; detail: string } {
  switch (x.id) {
    case 'nolife':
      return {
        title: t('Le nolife du moment'),
        detail: x.game ? t('{time} en 2 semaines, surtout {game}', { time: formatPlaytime(x.value), game: x.game }) : t('{time} en 2 semaines', { time: formatPlaytime(x.value) }),
      };
    case 'explorer':
      return { title: t('Le découvreur'), detail: plural(x.value, '{n} nouveau jeu essayé en 2 semaines', '{n} nouveaux jeux essayés en 2 semaines') };
    case 'loyal':
      return {
        title: t('Le fidèle'),
        detail: x.game ? t('{pct} de ses heures sur {game}', { pct: pct(x.value), game: x.game }) : t('{pct} de ses heures sur un seul jeu', { pct: pct(x.value) }),
      };
    case 'collector':
      return { title: t('Le collectionneur'), detail: t('{pct} de ses {count} jeux jamais lancés', { pct: pct(x.value), count: x.count ?? 0 }) };
    default:
      return { title: t('Le vétéran'), detail: t('{time} de jeu au total', { time: formatPlaytime(x.value) }) };
  }
}

export function FunTitles({ overview }: { overview: FriendsOverview }) {
  const titles = funTitles(overview);
  return (
    <section aria-label={t('Titres du moment')} className={CARD}>
      <h2 className="m-0 font-display text-xl font-extrabold">{t('Titres du moment')}</h2>
      {titles.length === 0 ? (
        <p className="m-0 text-sm text-subtle">{t('Pas encore assez d’activité chez tes amis pour donner des titres.')}</p>
      ) : (
        <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-3 p-0">
          {titles.map((x) => {
            const Icon = TITLE_ICON[x.id];
            const txt = titleText(x);
            return (
              <li key={x.id} className="flex flex-col gap-2 rounded-[18px] bg-surface-2 p-4">
                <span className="flex items-center gap-2.5">
                  <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent/20 text-accent-ink">
                    <Icon size={18} />
                  </span>
                  <h3 className="m-0 font-display text-[15px] font-extrabold leading-tight">{txt.title}</h3>
                </span>
                <Link to={friendPath(x.friend.steamId)} className="flex items-center gap-2 text-sm font-semibold text-text hover:underline">
                  <FriendAvatar name={x.friend.name} url={x.friend.avatarUrl} size={26} />
                  <span className="truncate">{x.friend.name}</span>
                </Link>
                <p className="m-0 text-[13px] text-subtle">{txt.detail}</p>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

// ---- E : à ne pas manquer -----------------------------------------------------------------------

function Moment({ icon: Icon, tone, children, sub, bar }: { icon: LucideIcon; tone: 'accent' | 'steam'; children: React.ReactNode; sub: string; bar?: [number, number] }) {
  return (
    <li className="flex items-center gap-3.5 rounded-[18px] bg-surface-2 px-4 py-3.5">
      <span aria-hidden className={`flex size-10 shrink-0 items-center justify-center rounded-[14px] ${tone === 'accent' ? 'bg-accent/20 text-accent-ink' : 'bg-steam/20 text-steam'}`}>
        <Icon size={19} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="text-sm leading-snug text-soft">{children}</span>
        <span className="text-xs text-subtle">{sub}</span>
        {bar && (
          <span aria-hidden className="flex h-1.5 overflow-hidden rounded-full bg-fg/10">
            <span className="h-full bg-steam" style={{ width: `${(bar[0] / (bar[0] + bar[1])) * 100}%` }} />
            <span className="h-full flex-1 bg-accent" />
          </span>
        )}
      </span>
    </li>
  );
}

/** Anniversaires d'amitié des 7 prochains jours et courses serrées sur vos jeux en commun. Absent s'il n'y a rien. */
export function Moments({ overview, games }: { overview: FriendsOverview; games: readonly Game[] }) {
  const now = new Date();
  const annivs = anniversaries(overview, now).slice(0, 3);
  const races = rivalries(overview, games, 6 - annivs.length);
  if (annivs.length + races.length === 0) return null;
  const B = ({ children }: { children: React.ReactNode }) => <b className="font-semibold text-text">{children}</b>;
  const day = dateFormat({ weekday: 'short', day: 'numeric', month: 'short' });
  return (
    <section aria-label={t('À ne pas manquer')} className="flex flex-col gap-4">
      <h2 className={H2}>{t('À ne pas manquer')}</h2>
      <ul className="m-0 grid list-none gap-3 p-0 md:grid-cols-2 xl:grid-cols-3">
        {annivs.map((a) => (
          <Moment
            key={`a-${a.friend.steamId}`}
            icon={Cake}
            tone="accent"
            sub={a.inDays === 0 ? t('Aujourd’hui') : a.inDays === 1 ? t('Demain') : t('Dans {n} jours · {date}', { n: a.inDays, date: day.format(new Date(a.date)) })}
          >
            <B>{plural(a.years, '{n} an d’amitié', '{n} ans d’amitié')}</B> {t('avec')} <B>{a.friend.name}</B>
          </Moment>
        ))}
        {races.map((r) => {
          const gap = formatPlaytime(Math.abs(r.hisMinutes - r.myMinutes));
          return (
            <Moment
              key={`r-${r.friend.steamId}-${r.appId}`}
              icon={Swords}
              tone="steam"
              bar={[r.myMinutes, r.hisMinutes]}
              sub={t('{mine} pour toi, {his} pour {name}', { mine: formatPlaytime(r.myMinutes), his: formatPlaytime(r.hisMinutes), name: r.friend.name })}
            >
              {r.kind === 'chase' ? (
                <>
                  {t('Tu es à')} <B>{gap}</B> {t('de dépasser')} <B>{r.friend.name}</B> {t('sur')} <B>{r.name}</B>
                </>
              ) : (
                <>
                  <B>{r.friend.name}</B> {t('est à')} <B>{gap}</B> {t('de te dépasser sur')} <B>{r.name}</B>
                </>
              )}
            </Moment>
          );
        })}
      </ul>
    </section>
  );
}

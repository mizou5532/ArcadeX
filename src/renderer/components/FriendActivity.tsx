import { useState } from 'react';
import { Link } from 'react-router-dom';
import { formatPlaytime } from '@shared/format';
import type { FriendEvent, FriendsOverview, Game } from '@shared/types';
import { friendPath, gamePath } from '../hooks';
import { imageSrc } from '../image-src';
import { daysAgo, eventsByDay } from '@shared/friends-fun';
import { FriendAvatar } from './FriendsButton';
import { GameArt } from './FriendsShowcase';
import { dateFormat, t } from '@shared/i18n';

/** « Il y a 3 h », « Il y a 2 j » ; traduit (avant : « Seen 3 h ago » restait en anglais). */
export function timeAgo(iso: string, now = new Date()): string {
  const ms = now.getTime() - Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const min = Math.max(0, Math.floor(ms / 60_000));
  if (min < 1) return t('À l’instant');
  if (min < 60) return t('Il y a {min} min', { min });
  const h = Math.floor(min / 60);
  if (h < 24) return t('Il y a {h} h', { h });
  return t('Il y a {d} j', { d: Math.floor(h / 24) });
}

function eventText(e: FriendEvent): { before: string; after: string } {
  switch (e.kind) {
    case 'new-game':
      return { before: t('a ajouté'), after: t('à sa bibliothèque') };
    case 'first-play':
      return { before: t('a lancé'), after: t('pour la première fois') };
    default:
      return { before: t('a joué {time} à', { time: formatPlaytime(e.minutes ?? 0) }), after: '' };
  }
}

/** « Aujourd'hui », « Hier », sinon « ven. 18 déc. ». */
export function dayLabel(date: Date, now = new Date()): string {
  const n = daysAgo(date, now);
  if (n === 0) return t('Aujourd’hui');
  if (n === 1) return t('Hier');
  return dateFormat({ weekday: 'short', day: 'numeric', month: 'short' }).format(date);
}

/**
 * Fil d'activité des amis (page « Tes amis » et rangée de l'Accueil). `byDay` (page « Tes amis ») : groupé
 * par jour, avec la grande image de chaque jeu.
 */
export function FriendActivityList({ overview, games, limit, compact = false, byDay = false }: { overview: FriendsOverview; games: readonly Game[]; limit?: number; compact?: boolean; byDay?: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const byId = new Map(overview.friends.map((f) => [f.presence.steamId, f.presence]));
  const owned = new Map(games.filter((g) => g.platform === 'steam').map((g) => [g.platformId, g]));
  const events = overview.events.filter((e) => byId.has(e.friendId));
  const max = limit ?? (expanded ? events.length : 15);
  const shown = events.slice(0, max);
  if (events.length === 0) {
    return <p className="m-0 text-sm text-subtle">{t("Rien de neuf pour l'instant : l'activité apparaît après un jour ou deux, une fois les jeux de tes amis relevés deux fois.")}</p>;
  }
  const more = limit === undefined && !expanded && events.length > max && (
    <button type="button" onClick={() => setExpanded(true)} className="cursor-pointer self-start text-sm font-semibold text-accent-ink hover:underline">
      {t('Voir les {n} autres', { n: events.length - max })}
    </button>
  );
  if (byDay) {
    return (
      <div className="flex flex-col gap-2">
        {eventsByDay(shown).map((d) => (
          <section key={d.key} aria-label={dayLabel(d.date)} className="flex flex-col gap-1">
            <h3 className="m-0 mt-2 text-sm font-bold text-subtle">{dayLabel(d.date)}</h3>
            <ul className="m-0 flex list-none flex-col gap-1 p-0">
              {d.events.map((e, i) => {
                const f = byId.get(e.friendId)!;
                const mine = owned.get(e.appId);
                const ev = eventText(e);
                return (
                  <li key={`${e.friendId}-${e.kind}-${e.appId}-${e.at}-${i}`} className="flex items-center gap-4 rounded-[16px] p-2.5 transition-colors hover:bg-fg/[.04]">
                    <GameArt appId={e.appId} name={e.name} className="h-[56px] w-[120px] shrink-0 rounded-xl sm:h-[70px] sm:w-[150px]" />
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <div className="flex items-center gap-2">
                        <Link to={friendPath(f.steamId)} aria-label={t('Profil de {name}', { name: f.name })} className="inline-flex shrink-0">
                          <FriendAvatar name={f.name} url={f.avatarUrl} size={24} />
                        </Link>
                        <p className="m-0 text-sm leading-snug text-soft">
                          <Link to={friendPath(f.steamId)} className="font-semibold text-text hover:underline">
                            {f.name}
                          </Link>{' '}
                          {ev.before}{' '}
                          {mine ? (
                            <Link to={gamePath(mine.id)} className="font-semibold text-text hover:underline">
                              {e.name}
                            </Link>
                          ) : (
                            <span className="font-semibold text-text">{e.name}</span>
                          )}
                          {ev.after ? ` ${ev.after}` : ''}
                        </p>
                      </div>
                      <span className="text-xs text-subtle">
                        {timeAgo(e.at)}
                        {mine ? ` · ${mine.playtimeMinutes ? t('Tu y as joué {time}', { time: formatPlaytime(mine.playtimeMinutes) }) : t('Tu l’as aussi')}` : ''}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        {more}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <ul className={`m-0 grid list-none gap-2 p-0 ${compact ? 'md:grid-cols-2 xl:grid-cols-3' : ''}`}>
        {shown.map((e, i) => {
          const f = byId.get(e.friendId)!;
          const mine = owned.get(e.appId);
          const ev = eventText(e);
          const game = mine ? (
            <Link to={gamePath(mine.id)} className="font-semibold text-text hover:underline">
              {e.name}
            </Link>
          ) : (
            <span className="font-semibold text-text">{e.name}</span>
          );
          return (
            <li key={`${e.friendId}-${e.kind}-${e.appId}-${e.at}-${i}`} className="flex items-center gap-3 rounded-[16px] border border-fg/[.06] bg-surface p-3">
              <Link to={friendPath(f.steamId)} aria-label={t('Profil de {name}', { name: f.name })}>
                <FriendAvatar name={f.name} url={f.avatarUrl} size={36} />
              </Link>
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <p className="m-0 text-sm leading-snug text-soft">
                  <Link to={friendPath(f.steamId)} className="font-semibold text-text hover:underline">
                    {f.name}
                  </Link>{' '}
                  {ev.before} {game}
                  {ev.after ? ` ${ev.after}` : ''}
                </p>
                <span className="text-xs text-subtle">{timeAgo(e.at)}</span>
              </div>
              <img
                src={imageSrc(`https://cdn.cloudflare.steamstatic.com/steam/apps/${e.appId}/capsule_184x69.jpg`)}
                alt=""
                loading="lazy"
                onError={(ev) => ((ev.currentTarget as HTMLImageElement).style.display = 'none')}
                className="hidden h-[46px] w-[123px] shrink-0 rounded-lg object-cover sm:block"
              />
            </li>
          );
        })}
      </ul>
      {more}
    </div>
  );
}

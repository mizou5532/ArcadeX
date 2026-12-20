import type { FriendEvent, FriendPresence, FriendsOverview, Game, LinkedFriend, XboxFriend } from './types';
import { personOfXbox } from './friend-links';
import { t } from './i18n';

/**
 * Page « Tes amis » (spec 2026-11-29-friends-hub-design) : événements tirés de deux relevés
 * quotidiens des jeux d'un ami, classements et index « jeu → amis » pour la bibliothèque.
 */

/** Session notable entre deux relevés (minutes). */
export const SESSION_MINUTES = 120;
export const MAX_EVENTS = 300;
export const EVENTS_DAYS = 60;

export type GamesMap = Record<string, number>;

/**
 * Compare deux relevés des jeux d'un ami. `prev` absent = premier relevé : point de départ, sans événement.
 */
export function diffFriendGames(
  friendId: string,
  prev: GamesMap | undefined,
  games: readonly { appId: string; name?: string; playtimeMinutes: number }[],
  atIso: string,
): { events: FriendEvent[]; next: GamesMap } {
  const next: GamesMap = {};
  for (const g of games) next[g.appId] = g.playtimeMinutes;
  if (!prev) return { events: [], next };
  const events: FriendEvent[] = [];
  for (const g of games) {
    const name = g.name ?? t('App {appId}', { appId: g.appId });
    const before = prev[g.appId];
    if (before === undefined) {
      events.push({ friendId, kind: 'new-game', appId: g.appId, name, at: atIso });
      if (g.playtimeMinutes > 0) events.push({ friendId, kind: 'first-play', appId: g.appId, name, at: atIso, minutes: g.playtimeMinutes });
    } else if (before === 0 && g.playtimeMinutes > 0) {
      events.push({ friendId, kind: 'first-play', appId: g.appId, name, at: atIso, minutes: g.playtimeMinutes });
    } else if (g.playtimeMinutes - before >= SESSION_MINUTES) {
      events.push({ friendId, kind: 'session', appId: g.appId, name, at: atIso, minutes: g.playtimeMinutes - before });
    }
  }
  return { events, next };
}

/** Plus récents d'abord, 60 jours et 300 événements au plus. */
export function mergeEvents(existing: readonly FriendEvent[], added: readonly FriendEvent[], nowMs: number): FriendEvent[] {
  const limit = nowMs - EVENTS_DAYS * 86_400_000;
  return [...added, ...existing]
    .filter((e) => Date.parse(e.at) >= limit)
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, MAX_EVENTS);
}

export interface FriendOnGame { steamId: string; name: string; avatarUrl?: string; minutes: number }

/** Jeux Steam → amis qui y ont joué (> 0 min), du plus joué au moins joué. */
export function friendsByApp(overview: FriendsOverview | undefined | null): Map<string, FriendOnGame[]> {
  const out = new Map<string, FriendOnGame[]>();
  if (!overview || overview.status !== 'ok') return out;
  for (const f of overview.friends) {
    if (!Array.isArray(f.games)) continue;
    for (const [appId, minutes] of f.games) {
      if (minutes <= 0) continue;
      const entry: FriendOnGame = { steamId: f.presence.steamId, name: f.presence.name, minutes };
      if (f.presence.avatarUrl) entry.avatarUrl = f.presence.avatarUrl;
      const list = out.get(appId);
      if (list) list.push(entry);
      else out.set(appId, [entry]);
    }
  }
  for (const list of out.values()) list.sort((a, b) => b.minutes - a.minutes);
  return out;
}

/** Popularité d'un jeu chez les amis : nombre d'amis qui y ont joué, puis leurs heures (départage). */
export function friendsScore(list: readonly FriendOnGame[] | undefined): number {
  if (!list?.length) return 0;
  return list.length * 1_000_000 + Math.min(999_999, list.reduce((s, f) => s + f.minutes, 0));
}

/** Ligne d'un classement ; `id` : id Steam, « me » ou « xbox:<xuid> » (ami Xbox seul, `personId` : sa fiche). */
export interface LeaderRow { id: string; name: string; avatarUrl?: string; value: number; me?: boolean; personId?: string }
export interface Leaderboard { id: 'recent' | 'total' | 'owned' | 'played' | 'affinity'; title: string; unit: 'minutes' | 'count' | 'percent'; rows: LeaderRow[] }

/**
 * Classements (spec §1.2) ; « Toi » compte partout sauf pour l'affinité. Amis aux jeux inconnus exclus.
 * Avec les amis Xbox (spec 2026-12-07-connexion-xbox-riot, tâche 11) : dans « Heures au total » et
 * « Jeux possédés » seulement, les heures et jeux Xbox connus d'un ami s'ajoutent à la ligne de son ami
 * Steam de la même fiche, sinon forment une ligne `xbox:<xuid>` au nom de sa fiche ou de son gamertag ;
 * « Toi » compte aussi tes jeux du compte Xbox. Jeux privés ou pas encore lus : rien n'est ajouté.
 */
export function buildLeaderboards(
  overview: FriendsOverview,
  myGames: readonly Game[],
  me: { name: string; avatarUrl?: string },
  xbox?: { friends: readonly XboxFriend[]; links: readonly LinkedFriend[] },
): Leaderboard[] {
  const mySteam = myGames.filter((g) => g.platform === 'steam' && !g.hidden);
  // Mes jeux du compte Xbox ne comptent que si les amis Xbox comptent aussi (comparaison juste).
  const myXbox = xbox ? myGames.filter((g) => g.platform !== 'steam' && g.xbox && !g.hidden) : [];
  const myIds = new Set(mySteam.map((g) => g.platformId));
  const meRow = (value: number): LeaderRow => ({ id: 'me', name: me.name, ...(me.avatarUrl ? { avatarUrl: me.avatarUrl } : {}), value, me: true });
  const row = (p: FriendPresence, value: number): LeaderRow => ({ id: p.steamId, name: p.name, ...(p.avatarUrl ? { avatarUrl: p.avatarUrl } : {}), value });
  const known = overview.friends.filter((f) => Array.isArray(f.games));
  const games = (f: (typeof known)[number]) => f.games as [string, number][];
  const sort = (rows: LeaderRow[]) => rows.sort((a, b) => b.value - a.value || a.name.localeCompare(b.name, 'fr'));

  // Heures et jeux Xbox connus, rangés par ligne (id de l'ami Steam de la fiche, sinon xbox:<xuid>).
  const steamById = new Map(overview.friends.map((f) => [f.presence.steamId, f.presence]));
  const extra = new Map<string, { row: Omit<LeaderRow, 'value'>; minutes: number; owned: number }>();
  for (const f of xbox?.friends ?? []) {
    if (!f.totals || f.totals === 'private') continue;
    const person = personOfXbox(xbox!.links, f);
    const steamId = person?.accounts.find((a) => a.platform === 'steam' && steamById.has(a.id))?.id;
    const presence = steamId ? steamById.get(steamId)! : null;
    const id = presence ? presence.steamId : `xbox:${f.xuid}`;
    const base = presence
      ? { id, name: presence.name, ...(presence.avatarUrl ? { avatarUrl: presence.avatarUrl } : {}) }
      : { id, name: person?.name ?? f.gamertag, ...(f.avatarUrl ? { avatarUrl: f.avatarUrl } : {}), ...(person ? { personId: person.id } : {}) };
    // Deux comptes Xbox sur la même fiche : une seule ligne (celle du premier).
    const key = presence ? id : person ? `card:${person.id}` : id;
    const cur = extra.get(key) ?? { row: base, minutes: 0, owned: 0 };
    cur.minutes += f.totals.minutes;
    cur.owned += f.totals.owned;
    extra.set(key, cur);
  }
  const withXbox = (rows: LeaderRow[], pick: (e: { minutes: number; owned: number }) => number): LeaderRow[] => {
    const out = rows.map((r) => {
      const e = extra.get(r.id);
      return e ? { ...r, value: r.value + pick(e) } : r;
    });
    const seen = new Set(rows.map((r) => r.id));
    for (const [key, e] of extra) if (!seen.has(key)) out.push({ ...e.row, value: pick(e) });
    return out;
  };

  const myRecent = mySteam.reduce((s, g) => s + (g.playtime2Weeks ?? 0), 0);
  const recentRows = overview.friends.filter((f) => Array.isArray(f.recent)).map((f) => row(f.presence, (f.recent as { minutes2Weeks: number }[]).reduce((s, r) => s + r.minutes2Weeks, 0)));
  const myMinutes = [...mySteam, ...myXbox].reduce((s, g) => s + (g.playtimeMinutes ?? 0), 0);

  return [
    { id: 'recent', title: t('Heures sur 2 semaines'), unit: 'minutes', rows: sort([...recentRows, meRow(myRecent)]) },
    {
      id: 'total',
      title: t('Heures au total'),
      unit: 'minutes',
      rows: sort([...withXbox(known.map((f) => row(f.presence, games(f).reduce((s, [, m]) => s + m, 0))), (e) => e.minutes), meRow(myMinutes)]),
    },
    {
      id: 'owned',
      title: t('Jeux possédés'),
      unit: 'count',
      rows: sort([...withXbox(known.map((f) => row(f.presence, games(f).length)), (e) => e.owned), meRow(mySteam.length + myXbox.length)]),
    },
    {
      id: 'played',
      title: t('Jeux lancés'),
      unit: 'count',
      rows: sort([...known.map((f) => row(f.presence, games(f).filter(([, m]) => m > 0).length)), meRow(mySteam.filter((g) => (g.playtimeMinutes ?? 0) > 0).length)]),
    },
    {
      id: 'affinity',
      title: t('Affinité avec toi'),
      unit: 'percent',
      rows: sort(
        known.map((f) => {
          const ids = new Set(games(f).map(([a]) => a));
          const common = [...ids].filter((a) => myIds.has(a)).length;
          const union = new Set([...ids, ...myIds]).size;
          return row(f.presence, union ? common / union : 0);
        }),
      ),
    },
  ];
}

/** Résumé des 2 dernières semaines d'un ami : heures et jeu principal. */
export function recentSummary(recent: FriendsOverview['friends'][number]['recent']): { minutes: number; topGame: string | null } | null {
  if (!Array.isArray(recent)) return null;
  const minutes = recent.reduce((s, r) => s + r.minutes2Weeks, 0);
  const top = [...recent].sort((a, b) => b.minutes2Weeks - a.minutes2Weeks)[0];
  return { minutes, topGame: top && top.minutes2Weeks > 0 ? top.name : null };
}

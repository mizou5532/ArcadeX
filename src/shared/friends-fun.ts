import type { FriendEvent, FriendOverviewEntry, FriendPresence, FriendsOverview, Game } from './types';

/**
 * Page « Tes amis », mise en page « Vitrine » (DECISIONS 2026-12-20) : amis en jeu, jeu de groupe,
 * titres du moment, anniversaires d'amitié et courses serrées. Fonctions pures, testées.
 */

const DAY = 86_400_000;

// ---- A : en ce moment ---------------------------------------------------------------------------

/** Amis en jeu, la partie la plus récente d'abord (début inconnu : à la fin). */
export function liveFriends(overview: FriendsOverview): FriendPresence[] {
  return overview.friends
    .map((f) => f.presence)
    .filter((p) => p.status === 'ingame')
    .sort((a, b) => (b.inGameSince ? Date.parse(b.inGameSince) : 0) - (a.inGameSince ? Date.parse(a.inGameSince) : 0) || a.name.localeCompare(b.name, 'fr'));
}

/** Mon jeu Steam pour une appId (pas caché), pour « Lancer ». */
export function mySteamGame(games: readonly Game[], appId: string | undefined): Game | undefined {
  if (!appId) return undefined;
  return games.find((g) => g.platform === 'steam' && g.platformId === appId && !g.hidden);
}

// ---- B : on joue à quoi ce soir ? ---------------------------------------------------------------

export interface GroupPick {
  appId: string; name: string; gameId: string; installed: boolean;
  /** Nom de l'ami à qui il manque (null : tout le monde l'a). */
  missing: string | null;
  /** Heures du groupe sur ce jeu (toi compris), pour trier. */
  minutes: number;
}

/** Amis dont on connaît les jeux (profil public, jeux relevés). */
export function pickableFriends(overview: FriendsOverview): FriendOverviewEntry[] {
  return overview.friends.filter((f) => Array.isArray(f.games));
}

/**
 * Mes jeux Steam que tout le groupe possède, puis ceux qu'il ne manque qu'à un ami.
 * Seuls mes jeux comptent : on ne propose rien que je ne puisse lancer.
 */
export function groupPicks(games: readonly Game[], overview: FriendsOverview, selected: readonly string[]): { all: GroupPick[]; missingOne: GroupPick[] } {
  const chosen = pickableFriends(overview).filter((f) => selected.includes(f.presence.steamId));
  if (chosen.length === 0) return { all: [], missingOne: [] };
  const libs = chosen.map((f) => ({ name: f.presence.name, games: new Map(f.games as [string, number][]) }));
  const all: GroupPick[] = [];
  const missingOne: GroupPick[] = [];
  const seen = new Set<string>();
  for (const g of games) {
    if (g.platform !== 'steam' || g.hidden || seen.has(g.platformId)) continue;
    seen.add(g.platformId);
    const lacking = libs.filter((l) => !l.games.has(g.platformId));
    if (lacking.length > 1) continue;
    const minutes = (g.playtimeMinutes ?? 0) + libs.reduce((s, l) => s + (l.games.get(g.platformId) ?? 0), 0);
    const pick: GroupPick = { appId: g.platformId, name: g.title, gameId: g.id, installed: g.installed, missing: lacking[0]?.name ?? null, minutes };
    (lacking.length === 0 ? all : missingOne).push(pick);
  }
  const sort = (l: GroupPick[]) => l.sort((a, b) => b.minutes - a.minutes || a.name.localeCompare(b.name, 'fr'));
  return { all: sort(all), missingOne: sort(missingOne) };
}

/**
 * Amis cochés au premier passage : en ligne d'abord, ajoutés un à un (3 au plus) tant que le groupe
 * garde au moins un jeu en commun ; personne si aucun ami n'a de jeu en commun avec toi.
 */
export function defaultPicks(games: readonly Game[], overview: FriendsOverview, max = 3): string[] {
  const rank = (f: FriendOverviewEntry) => (f.presence.status === 'ingame' ? 0 : f.presence.status === 'offline' ? 2 : 1);
  const out: string[] = [];
  for (const f of [...pickableFriends(overview)].sort((a, b) => rank(a) - rank(b))) {
    if (out.length >= max) break;
    const next = [...out, f.presence.steamId];
    if (groupPicks(games, overview, next).all.length > 0) out.push(f.presence.steamId);
  }
  return out;
}

// ---- C : titres du moment -----------------------------------------------------------------------

export type FunTitleId = 'nolife' | 'veteran' | 'loyal' | 'collector' | 'explorer';
export interface FunTitle {
  id: FunTitleId; friend: FriendPresence;
  /** Valeur mise en avant : minutes, part (0 à 1) ou nombre. */
  value: number;
  /** Nombre de jeux (collectionneur) ou nom du jeu (nolife, fidèle). */
  count?: number; game?: string;
}

/** Fenêtre du « découvreur » : les jeux ajoutés ou lancés pour la 1re fois ces 14 derniers jours. */
export const EXPLORER_DAYS = 14;

/**
 * Un titre par ami au plus, dans cet ordre ; un titre sans gagnant assez marquant n'apparaît pas.
 * - nolife : le plus d'heures sur 2 semaines (1 h au moins) ;
 * - découvreur : le plus de jeux ajoutés ou lancés pour la 1re fois en 14 jours (2 au moins) ;
 * - fidèle : la plus grosse part de ses heures sur un seul jeu (40 % et 20 h au moins) ;
 * - collectionneur : la plus grosse part de jeux jamais lancés (30 % et 10 jeux au moins) ;
 * - vétéran : le plus d'heures au total.
 */
export function funTitles(overview: FriendsOverview, now: Date = new Date()): FunTitle[] {
  const taken = new Set<string>();
  const out: FunTitle[] = [];
  const known = overview.friends.filter((f) => Array.isArray(f.games));
  const best = <T extends { f: FriendOverviewEntry; v: number }>(rows: T[], min: number): T | undefined =>
    rows
      .filter((r) => !taken.has(r.f.presence.steamId) && r.v >= min)
      .sort((a, b) => b.v - a.v || a.f.presence.name.localeCompare(b.f.presence.name, 'fr'))[0];
  const add = (id: FunTitleId, r: { f: FriendOverviewEntry; v: number; count?: number; game?: string } | undefined) => {
    if (!r) return;
    taken.add(r.f.presence.steamId);
    const t: FunTitle = { id, friend: r.f.presence, value: r.v };
    if (r.count !== undefined) t.count = r.count;
    if (r.game) t.game = r.game;
    out.push(t);
  };

  add(
    'nolife',
    best(
      overview.friends
        .filter((f) => Array.isArray(f.recent))
        .map((f) => {
          const recent = f.recent as { name: string; minutes2Weeks: number }[];
          const top = [...recent].sort((a, b) => b.minutes2Weeks - a.minutes2Weeks)[0];
          return { f, v: recent.reduce((s, r) => s + r.minutes2Weeks, 0), ...(top ? { game: top.name } : {}) };
        }),
      60,
    ),
  );

  const since = now.getTime() - EXPLORER_DAYS * DAY;
  const tried = new Map<string, Set<string>>();
  for (const e of overview.events) {
    if ((e.kind !== 'new-game' && e.kind !== 'first-play') || Date.parse(e.at) < since) continue;
    const set = tried.get(e.friendId) ?? new Set<string>();
    set.add(e.appId);
    tried.set(e.friendId, set);
  }
  add('explorer', best(overview.friends.map((f) => ({ f, v: tried.get(f.presence.steamId)?.size ?? 0 })), 2));

  add(
    'loyal',
    best(
      known
        .map((f) => {
          const games = f.games as [string, number][];
          const total = games.reduce((s, [, m]) => s + m, 0);
          const top = Math.max(0, ...games.map(([, m]) => m));
          return { f, v: total >= 20 * 60 ? top / total : 0, ...(f.topGameName ? { game: f.topGameName } : {}) };
        }),
      0.4,
    ),
  );

  add(
    'collector',
    best(
      known.map((f) => {
        const games = f.games as [string, number][];
        return { f, v: games.length >= 10 ? games.filter(([, m]) => m === 0).length / games.length : 0, count: games.length };
      }),
      0.3,
    ),
  );

  add('veteran', best(known.map((f) => ({ f, v: (f.games as [string, number][]).reduce((s, [, m]) => s + m, 0) })), 60));
  return out;
}

// ---- E : anniversaires et courses serrées --------------------------------------------------------

export interface Anniversary { friend: FriendPresence; years: number; inDays: number; date: string }

/** Anniversaires d'amitié Steam d'aujourd'hui aux `days` prochains jours (1 an au moins), le plus proche d'abord. */
export function anniversaries(overview: FriendsOverview, now: Date = new Date(), days = 7): Anniversary[] {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const out: Anniversary[] = [];
  for (const f of overview.friends) {
    if (!f.friendSince) continue;
    const since = new Date(f.friendSince);
    if (Number.isNaN(since.getTime())) continue;
    for (const year of [today.getFullYear(), today.getFullYear() + 1]) {
      const day = new Date(year, since.getMonth(), since.getDate());
      // 29 février une année non bissextile : fêté le 1er mars (Date avance tout seul).
      const inDays = Math.round((day.getTime() - today.getTime()) / DAY);
      const years = year - since.getFullYear();
      if (inDays >= 0 && inDays <= days && years >= 1) {
        out.push({ friend: f.presence, years, inDays, date: day.toISOString() });
        break;
      }
    }
  }
  return out.sort((a, b) => a.inDays - b.inDays || b.years - a.years);
}

export interface Rivalry {
  friend: FriendPresence; appId: string; name: string;
  myMinutes: number; hisMinutes: number;
  /** chase : il te devance de peu ; threat : il est juste derrière toi. */
  kind: 'chase' | 'threat';
}

/** Écart maximal d'une course serrée, et temps minimal de chacun pour qu'elle compte. */
export const RIVALRY_GAP = 5 * 60;
export const RIVALRY_MIN = 10 * 60;

/** Jeux en commun où l'écart avec un ami est de 5 h au plus (10 h de jeu chacun au moins), le plus serré d'abord. */
export function rivalries(overview: FriendsOverview, games: readonly Game[], max = 4): Rivalry[] {
  const mine = new Map<string, Game>();
  for (const g of games) if (g.platform === 'steam' && !g.hidden && (g.playtimeMinutes ?? 0) >= RIVALRY_MIN) mine.set(g.platformId, g);
  const out: Rivalry[] = [];
  for (const f of overview.friends) {
    if (!Array.isArray(f.games)) continue;
    for (const [appId, his] of f.games) {
      const g = mine.get(appId);
      if (!g || his < RIVALRY_MIN) continue;
      const my = g.playtimeMinutes ?? 0;
      if (my === his || Math.abs(my - his) > RIVALRY_GAP) continue;
      out.push({ friend: f.presence, appId, name: g.title, myMinutes: my, hisMinutes: his, kind: his > my ? 'chase' : 'threat' });
    }
  }
  return out.sort((a, b) => Math.abs(a.myMinutes - a.hisMinutes) - Math.abs(b.myMinutes - b.hisMinutes) || a.name.localeCompare(b.name, 'fr')).slice(0, max);
}

// ---- D : fil d'activité par jour -----------------------------------------------------------------

export interface EventDay { key: string; date: Date; events: FriendEvent[] }

/** Événements groupés par jour (heure locale), dans l'ordre reçu (le plus récent d'abord). */
export function eventsByDay(events: readonly FriendEvent[]): EventDay[] {
  const days: EventDay[] = [];
  for (const e of events) {
    const d = new Date(e.at);
    const date = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const key = `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
    const last = days[days.length - 1];
    if (last?.key === key) last.events.push(e);
    else days.push({ key, date, events: [e] });
  }
  return days;
}

/** Écart en jours entiers entre deux dates locales (0 : aujourd'hui, 1 : hier). */
export function daysAgo(date: Date, now: Date = new Date()): number {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((today.getTime() - new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()) / DAY);
}

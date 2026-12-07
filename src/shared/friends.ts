import type { FriendGameEntry, FriendPresence, FriendStatus, PresenceGroup } from './types';
import { t } from './i18n';

/** Champs utiles d'un joueur renvoyé par `ISteamUser/GetPlayerSummaries/v2`. */
export interface RawSummary {
  steamid: string;
  personaname?: string;
  avatarmedium?: string;
  personastate?: number;
  lastlogoff?: number;
  gameid?: string;
  gameextrainfo?: string;
  communityvisibilitystate?: number;
  avatarfull?: string;
  timecreated?: number;
  loccountrycode?: string;
}

function statusOf(raw: RawSummary): FriendStatus {
  if (raw.gameextrainfo || raw.gameid) return 'ingame';
  switch (raw.personastate) {
    case 1:
    case 5:
    case 6:
      return 'online';
    case 2:
      return 'busy';
    case 3:
    case 4:
      return 'away';
    default:
      return 'offline';
  }
}

/**
 * Présence d'un ami à partir du relevé Steam. `prev` = relevé précédent (même ami) :
 * il sert à dater le début d'une partie, seulement quand l'appli l'a vue commencer.
 */
export function toPresence(raw: RawSummary, prev: FriendPresence | undefined, nowIso: string): FriendPresence {
  const status = statusOf(raw);
  const out: FriendPresence = { steamId: raw.steamid, name: raw.personaname?.trim() || raw.steamid, status, private: raw.communityvisibilitystate !== 3 };
  if (raw.avatarmedium) out.avatarUrl = raw.avatarmedium;
  if (status === 'ingame') {
    if (raw.gameextrainfo) out.gameName = raw.gameextrainfo;
    if (raw.gameid) out.gameAppId = raw.gameid;
    if (prev) {
      const same = prev.status === 'ingame' && (prev.gameAppId ?? prev.gameName) === (out.gameAppId ?? out.gameName);
      if (!same) out.inGameSince = nowIso;
      else if (prev.inGameSince) out.inGameSince = prev.inGameSince;
    }
  }
  if (raw.lastlogoff && raw.lastlogoff > 0) out.lastSeen = new Date(raw.lastlogoff * 1000).toISOString();
  return out;
}

export function presenceGroup(s: FriendStatus): PresenceGroup {
  if (s === 'busy') return 'away';
  return s;
}

const collator = new Intl.Collator('fr', { sensitivity: 'base' });

export function groupFriends(list: readonly FriendPresence[]): Record<PresenceGroup, FriendPresence[]> {
  const out: Record<PresenceGroup, FriendPresence[]> = { ingame: [], online: [], away: [], offline: [] };
  for (const f of list) out[presenceGroup(f.status)].push(f);
  out.ingame.sort((a, b) => collator.compare(a.gameName ?? '', b.gameName ?? '') || collator.compare(a.name, b.name));
  for (const k of ['online', 'away', 'offline'] as const) out[k].sort((a, b) => collator.compare(a.name, b.name));
  return out;
}

/** Libellé du bouton Amis : « 3 en jeu », sinon « 5 en ligne », sinon null (icône seule). */
export function friendsPillLabel(list: readonly FriendPresence[]): string | null {
  const inGame = list.filter((f) => f.status === 'ingame').length;
  if (inGame > 0) return t('{inGame} en jeu', { inGame });
  const online = list.filter((f) => f.status !== 'offline').length;
  return online > 0 ? t('{online} en ligne', { online }) : null;
}

function minutesSince(iso: string | undefined, now: Date): number | null {
  const t = iso ? Date.parse(iso) : NaN;
  if (Number.isNaN(t)) return null;
  return Math.max(0, Math.floor((now.getTime() - t) / 60_000));
}

export function formatSeenAgo(iso: string | undefined, now: Date = new Date()): string {
  const min = minutesSince(iso, now);
  if (min === null) return '';
  if (min < 1) return t("Vu à l'instant");
  if (min < 60) return t('Vu il y a {min} min', { min });
  const h = Math.floor(min / 60);
  if (h < 24) return t('Vu il y a {h} h', { h });
  return t('Vu il y a {d} j', { d: Math.floor(h / 24) });
}

export function formatInGameFor(iso: string | undefined, now: Date = new Date()): string {
  const min = minutesSince(iso, now);
  if (min === null) return '';
  if (min < 60) return t('depuis {min} min', { min });
  return t('depuis {h} h {mm}', { h: Math.floor(min / 60), mm: String(min % 60).padStart(2, '0') });
}

/** Amis qui ont un jeu : temps de jeu décroissant, jamais lancé à la fin, puis par nom. */
export function sortOwners(list: readonly FriendGameEntry[]): FriendGameEntry[] {
  return [...list].sort((a, b) => {
    const za = a.playtimeMinutes > 0 ? 0 : 1;
    const zb = b.playtimeMinutes > 0 ? 0 : 1;
    return za - zb || b.playtimeMinutes - a.playtimeMinutes || collator.compare(a.name, b.name);
  });
}

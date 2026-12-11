import type { FriendStatus, XboxFriend } from '@shared/types';
import { fetchJson, HttpError, RateLimiter } from '../http';

/**
 * API Xbox Live en lecture seule (spec 2026-12-07-connexion-xbox-riot §5.2–5.3) : historique des titres
 * (titlehub), minutes jouées (userstats), amis et présence (peoplehub), image de profil.
 * Les lecteurs acceptent n'importe quelle forme sans lever d'erreur.
 */

export interface XboxTitle {
  titleId: string; name: string; pfn: string | null; productId: string | null; devices: string[]; image?: string;
  lastPlayed: string | null;
  achievements: { unlocked: number; total: number } | null;
  gamerscore: { current: number; total: number } | null;
}

export type XboxPerson = Omit<XboxFriend, 'totals'>;

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** Image Xbox en https : Xbox donne souvent `http://` (et `images-eds`, dont la version https est `images-eds-ssl`). */
export function httpsImage(v: unknown): string | null {
  const s = str(v);
  if (!s) return null;
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  if (u.protocol === 'http:') {
    u.protocol = 'https:';
    if (u.hostname.toLowerCase() === 'images-eds.xboxlive.com') u.hostname = 'images-eds-ssl.xboxlive.com';
  }
  return u.protocol === 'https:' ? u.toString() : null;
}

export function parseTitles(json: unknown): XboxTitle[] {
  const out: XboxTitle[] = [];
  for (const raw of arr(rec(json).titles)) {
    const t = rec(raw);
    const titleId = str(t.titleId);
    const name = str(t.name);
    if (t.type !== 'Game' || !titleId || !/^\d{1,12}$/.test(titleId) || !name) continue;
    const a = rec(t.achievement);
    const unlocked = num(a.currentAchievements);
    const total = num(a.totalAchievements);
    const gs = num(a.currentGamerscore);
    const gsTotal = num(a.totalGamerscore);
    const image = httpsImage(t.displayImage);
    out.push({
      titleId,
      name,
      pfn: str(t.pfn),
      productId: str(rec(t.detail).productId),
      devices: arr(t.devices).filter((d): d is string => typeof d === 'string'),
      ...(image ? { image } : {}),
      lastPlayed: str(rec(t.titleHistory).lastTimePlayed),
      achievements: unlocked !== null && total ? { unlocked, total } : null,
      gamerscore: gs !== null && gsTotal ? { current: gs, total: gsTotal } : null,
    });
  }
  return out;
}

export function parseMinutes(json: unknown): Map<string, number> {
  const out = new Map<string, number>();
  for (const list of arr(rec(json).statlistscollection)) {
    for (const raw of arr(rec(list).stats)) {
      const s = rec(raw);
      const id = str(s.titleid);
      const value = typeof s.value === 'string' || typeof s.value === 'number' ? Number(s.value) : NaN;
      if (s.name === 'MinutesPlayed' && id && Number.isFinite(value) && value >= 0) out.set(id, Math.round(value));
    }
  }
  return out;
}

function statusOf(p: Record<string, unknown>, game: Record<string, unknown> | undefined): FriendStatus {
  const state = String(p.presenceState ?? '').toLowerCase();
  if (state === 'online') return game ? 'ingame' : 'online';
  if (state === 'away') return 'away';
  return 'offline';
}

export function parsePeople(json: unknown): XboxPerson[] {
  const out: XboxPerson[] = [];
  const seen = new Set<string>();
  for (const raw of arr(rec(json).people)) {
    const p = rec(raw);
    const xuid = str(p.xuid);
    const gamertag = str(p.gamertag) ?? str(p.modernGamertag);
    if (!xuid || !/^\d{1,20}$/.test(xuid) || !gamertag || seen.has(xuid)) continue;
    seen.add(xuid);
    const details = arr(p.presenceDetails).map(rec);
    const game = String(p.presenceState ?? '').toLowerCase() === 'online' ? details.find((d) => d.IsGame === true && d.IsPrimary !== false) : undefined;
    const unique = str(p.uniqueModernGamertag);
    const avatarUrl = httpsImage(p.displayPicRaw);
    const top = str(p.presenceText);
    const rich = game ? str(game.PresenceText) : null;
    // En jeu, le texte de présence de la personne est le nom du jeu ; celui du jeu, sa présence enrichie.
    const presenceText = game ? (rich && rich !== top ? rich : undefined) : (top ?? undefined);
    out.push({
      xuid,
      gamertag,
      ...(unique && unique !== gamertag ? { uniqueGamertag: unique } : {}),
      ...(avatarUrl ? { avatarUrl } : {}),
      status: statusOf(p, game),
      ...(game && top ? { gameName: top } : {}),
      ...(presenceText ? { presenceText } : {}),
    });
  }
  return out;
}

export interface XboxApi {
  titles(xuid: string): Promise<XboxTitle[] | 'private'>;
  minutes(xuid: string, titleIds: string[]): Promise<Map<string, number> | 'private'>;
  friends(): Promise<XboxPerson[]>;
  avatar(xuid: string): Promise<string | undefined>;
}

const XUID = /^\d{1,20}$/;
const BATCH = 50;

function checkXuid(xuid: string): void {
  if (!XUID.test(xuid)) throw new Error('Invalid xuid');
}

export function createXboxApi(
  header: () => Promise<string>,
  opts: { fetchImpl?: typeof fetch; language?: () => string; limiter?: RateLimiter } = {},
): XboxApi {
  const limiter = opts.limiter ?? new RateLimiter(250);
  const lang = () => ((opts.language?.() ?? 'en') === 'fr' ? 'fr-FR' : 'en-US');
  const request = async (url: string, contract: string, init: RequestInit = {}): Promise<unknown> => {
    const auth = await header();
    const doFetch = opts.fetchImpl;
    return limiter.schedule(async () => {
      const headers = { Authorization: auth, 'x-xbl-contract-version': contract, Accept: 'application/json', 'Accept-Language': lang(), ...(init.body ? { 'Content-Type': 'application/json' } : {}) };
      if (!doFetch) return fetchJson<unknown>(url, { ...init, headers });
      const res = await doFetch(url, { ...init, headers });
      if (!res.ok) throw new HttpError(res.status, `HTTP ${res.status} for ${new URL(url).origin}`);
      return res.json() as Promise<unknown>;
    });
  };
  const privateOn403 = async <T>(fn: () => Promise<T>): Promise<T | 'private'> => {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof HttpError && e.status === 403) return 'private';
      throw e;
    }
  };
  return {
    async titles(xuid) {
      checkXuid(xuid);
      return privateOn403(async () =>
        parseTitles(await request(`https://titlehub.xboxlive.com/users/xuid(${xuid})/titles/titlehistory/decoration/achievement,image,detail`, '2')),
      );
    },
    async minutes(xuid, titleIds) {
      checkXuid(xuid);
      const ids = titleIds.filter((id) => /^\d{1,12}$/.test(id));
      return privateOn403(async () => {
        const out = new Map<string, number>();
        for (let i = 0; i < ids.length; i += BATCH) {
          const body = { arrangebyfield: 'xuid', xuids: [xuid], groups: [], stats: ids.slice(i, i + BATCH).map((id) => ({ name: 'MinutesPlayed', titleid: id })) };
          for (const [k, v] of parseMinutes(await request('https://userstats.xboxlive.com/batch', '2', { method: 'POST', body: JSON.stringify(body) }))) out.set(k, v);
        }
        return out;
      });
    },
    async friends() {
      return parsePeople(await request('https://peoplehub.xboxlive.com/users/me/people/social/decoration/detail,presenceDetail', '5'));
    },
    async avatar(xuid) {
      checkXuid(xuid);
      const json = await request(`https://profile.xboxlive.com/users/xuid(${xuid})/profile/settings?settings=GameDisplayPicRaw`, '3');
      const users = arr(rec(json).profileUsers);
      const setting = arr(rec(users[0]).settings).map(rec).find((s) => s.id === 'GameDisplayPicRaw');
      return httpsImage(setting?.value) ?? undefined;
    },
  };
}

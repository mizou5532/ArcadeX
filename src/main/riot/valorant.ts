import type { ValorantMatch } from '@shared/types';
import { agentName, mapName } from '@shared/valorant';
import { HttpError } from '../http';

/**
 * Serveurs Valorant pour le compte de l'utilisateur seulement (spec §6.3) : historique de parties,
 * détails d'une partie (une seule fois chacune), rang. Jeton et version lus localement, aucun service tiers.
 */

export const MAX_MATCHES = 2000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHARDS = new Set(['na', 'eu', 'ap', 'kr']);

const REGION_SHARD: Record<string, 'na' | 'eu' | 'ap' | 'kr'> = {
  NA: 'na', NA1: 'na', LATAM: 'na', LA1: 'na', LA2: 'na', LAN: 'na', LAS: 'na', BR: 'na', BR1: 'na',
  EU: 'eu', EUW: 'eu', EUW1: 'eu', EUNE: 'eu', EUN1: 'eu', TR: 'eu', TR1: 'eu', RU: 'eu', ME1: 'eu',
  AP: 'ap', OC1: 'ap', OCE: 'ap', JP: 'ap', JP1: 'ap', SG2: 'ap', PH2: 'ap', TH2: 'ap', TW2: 'ap', VN2: 'ap',
  KR: 'kr',
};

export function shardOf(region: string | null): 'na' | 'eu' | 'ap' | 'kr' | null {
  if (!region) return null;
  const key = region.trim().toUpperCase();
  return Object.prototype.hasOwnProperty.call(REGION_SHARD, key) ? REGION_SHARD[key] : null;
}

export function readShooterLogVersion(text: string): string | null {
  return /CI server version: (release-[\w.-]+)/.exec(text)?.[1] ?? null;
}

export interface PdAuth { accessToken: string; entitlement: string; version: string | null }

const CLIENT_PLATFORM = Buffer.from(
  JSON.stringify({ platformType: 'PC', platformOS: 'Windows', platformOSVersion: '10.0.19042.1.256.64bit', platformChipset: 'Unknown' }),
).toString('base64');

export function pdHeaders(a: PdAuth): Record<string, string> {
  return {
    Authorization: `Bearer ${a.accessToken}`,
    'X-Riot-Entitlements-JWT': a.entitlement,
    'X-Riot-ClientPlatform': CLIENT_PLATFORM,
    ...(a.version ? { 'X-Riot-ClientVersion': a.version } : {}),
  };
}

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export function parseHistory(json: unknown): { id: string; startedAt: string }[] {
  const out: { id: string; startedAt: string }[] = [];
  for (const raw of arr(rec(json).History)) {
    const h = rec(raw);
    const id = str(h.MatchID);
    const t = num(h.GameStartTime);
    if (id && UUID.test(id) && t !== null && t > 0) out.push({ id, startedAt: new Date(t).toISOString() });
  }
  return out;
}

export function summarizeMatch(json: unknown, puuid: string): ValorantMatch | null {
  const d = rec(json);
  const info = rec(d.matchInfo);
  const id = str(info.matchId);
  const length = num(info.gameLengthMillis);
  const start = num(info.gameStartMillis);
  if (!id || info.isCompleted === false || length === null || length <= 0 || start === null) return null;
  const players = arr(d.players).map(rec);
  const me = players.find((p) => p.subject === puuid);
  if (!me) return null;
  const stats = (p: Record<string, unknown>) => {
    const s = rec(p.stats);
    return { kills: num(s.kills) ?? 0, deaths: num(s.deaths) ?? 0, assists: num(s.assists) ?? 0 };
  };
  const mine = stats(me);
  const teams = arr(d.teams).map(rec);
  const myTeam = teams.find((t) => t.teamId === me.teamId);
  let result: ValorantMatch['result'];
  let score: [number, number];
  if (myTeam && teams.length > 1) {
    const others = teams.filter((t) => t !== myTeam);
    const mineRounds = num(myTeam.roundsWon) ?? 0;
    const best = Math.max(...others.map((t) => num(t.roundsWon) ?? 0));
    score = [mineRounds, best];
    result = myTeam.won === true ? 'win' : others.some((t) => t.won === true) || mineRounds < best ? 'loss' : mineRounds === best ? 'draw' : 'win';
  } else {
    // Combat à mort (pas d'équipes) : classement aux éliminations.
    const best = Math.max(0, ...players.filter((p) => p !== me).map((p) => stats(p).kills));
    score = [mine.kills, best];
    result = mine.kills >= best ? 'win' : 'loss';
  }
  const queue = str(info.queueID) ?? (info.isRanked === true ? 'competitive' : 'custom');
  return {
    id,
    startedAt: new Date(start).toISOString(),
    minutes: Math.round(length / 60_000),
    queue,
    map: mapName(str(info.mapId) ?? ''),
    agent: agentName(str(me.characterId) ?? ''),
    result,
    score,
    ...mine,
  };
}

export function parseMmr(json: unknown): { tier: number | null; rr: number | null; bestTier: number | null } {
  const d = rec(json);
  const latest = rec(d.LatestCompetitiveUpdate);
  const seasons = Object.values(rec(rec(rec(d.QueueSkills).competitive).SeasonalInfoBySeasonID)).map(rec);
  let tier = num(latest.TierAfterUpdate);
  let rr = num(latest.RankedRatingAfterUpdate);
  if (!tier && seasons.length) {
    const last = seasons[seasons.length - 1];
    tier = num(last.CompetitiveTier);
    rr = num(last.RankedRating);
  }
  let best = 0;
  for (const s of seasons) {
    best = Math.max(best, num(s.CompetitiveTier) ?? 0);
    for (const k of Object.keys(rec(s.WinsByTier))) best = Math.max(best, Number(k) || 0);
  }
  return { tier: tier || null, rr: tier ? rr : null, bestTier: best || null };
}

/** Parties connues + nouvelles : la plus récente en premier, sans doublon, `max` au plus. */
export function mergeMatches(known: readonly ValorantMatch[], added: readonly ValorantMatch[], max = MAX_MATCHES): ValorantMatch[] {
  const byId = new Map<string, ValorantMatch>();
  for (const m of [...added, ...known]) if (!byId.has(m.id)) byId.set(m.id, m);
  return [...byId.values()].sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt)).slice(0, max);
}

export function createValorantApi(shard: string, auth: PdAuth, fetchImpl: typeof fetch = fetch) {
  if (!SHARDS.has(shard)) throw new Error('Unknown Valorant shard');
  const base = `https://pd.${shard}.a.pvp.net`;
  const get = async (path: string): Promise<unknown> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    try {
      const res = await fetchImpl(base + path, { headers: pdHeaders(auth), signal: controller.signal });
      if (!res.ok) throw new HttpError(res.status, `HTTP ${res.status} for ${base}`);
      return (await res.json()) as unknown;
    } finally {
      clearTimeout(timer);
    }
  };
  const check = (id: string) => {
    if (!UUID.test(id)) throw new Error('Invalid Valorant id');
  };
  return {
    async history(puuid: string) {
      check(puuid);
      return parseHistory(await get(`/match-history/v1/history/${puuid}?startIndex=0&endIndex=20`));
    },
    async details(id: string) {
      check(id);
      return get(`/match-details/v1/matches/${id}`);
    },
    async mmr(puuid: string) {
      check(puuid);
      return get(`/mmr/v1/players/${puuid}`);
    },
  };
}

export type ValorantApi = ReturnType<typeof createValorantApi>;

import type { FriendStatus, RiotFriend, ValorantPresence } from '@shared/types';
import { mapName } from '@shared/valorant';

/**
 * Amis Riot et présence (spec §6.2) : `/chat/v4/friends` + `/chat/v4/presences`. Le champ privé
 * (base64) de la présence Valorant donne l'état de la partie, la file, la carte, le score et le rang.
 */

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);
const int = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null);

const LOOP: Record<string, ValorantPresence['state']> = { MENUS: 'menus', PREGAME: 'pregame', INGAME: 'ingame' };

export function decodeValorantPrivate(b64: string): ValorantPresence | null {
  let raw: unknown;
  try {
    raw = JSON.parse(Buffer.from(b64, 'base64').toString('utf8'));
  } catch {
    return null;
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const flat = rec(raw);
  const match = { ...flat, ...rec(flat.matchPresenceData) };
  const party = { ...flat, ...rec(flat.partyPresenceData) };
  const player = { ...flat, ...rec(flat.playerPresenceData) };
  const state = LOOP[String(match.sessionLoopState ?? '')];
  if (!state) return null;
  const out: ValorantPresence = { state };
  const queue = str(match.queueId);
  const map = str(match.matchMap);
  if (state !== 'menus') {
    if (queue) out.queue = queue;
    if (map) out.map = mapName(map);
    const a = int(party.partyOwnerMatchScoreAllyTeam);
    const b = int(party.partyOwnerMatchScoreEnemyTeam);
    if (state === 'ingame' && a !== null && b !== null) out.score = [a, b];
  }
  const tier = int(player.competitiveTier);
  if (tier) out.tier = tier;
  return out;
}

function statusOf(p: Record<string, unknown> | undefined, valorant: ValorantPresence | undefined): FriendStatus {
  if (!p) return 'offline';
  if (valorant && valorant.state !== 'menus') return 'ingame';
  switch (p.state) {
    case 'chat':
      return 'online';
    case 'away':
      return 'away';
    case 'dnd':
      return 'busy';
    default:
      return 'offline';
  }
}

export function parseFriends(friends: unknown, presences: unknown): RiotFriend[] {
  const byPuuid = new Map<string, Record<string, unknown>>();
  for (const raw of Array.isArray(rec(presences).presences) ? (rec(presences).presences as unknown[]) : []) {
    const p = rec(raw);
    const puuid = str(p.puuid);
    if (puuid) byPuuid.set(puuid, p);
  }
  const out: RiotFriend[] = [];
  const seen = new Set<string>();
  for (const raw of Array.isArray(rec(friends).friends) ? (rec(friends).friends as unknown[]) : []) {
    const f = rec(raw);
    const puuid = str(f.puuid);
    const name = str(f.game_name);
    if (!puuid || !name || seen.has(puuid)) continue;
    seen.add(puuid);
    const tag = str(f.game_tag);
    const p = byPuuid.get(puuid);
    const product = p ? str(p.product) : null;
    const priv = p && product === 'valorant' ? str(p.private) : null;
    const valorant = priv ? (decodeValorantPrivate(priv) ?? undefined) : undefined;
    const status = statusOf(p, valorant);
    out.push({
      puuid,
      riotId: tag ? `${name}#${tag}` : name,
      status,
      ...(product && status !== 'offline' ? { product } : {}),
      ...(valorant && status !== 'offline' ? { valorant } : {}),
    });
  }
  return out;
}

import https from 'node:https';
import type { RiotFriend } from '@shared/types';
import type { Lockfile } from './lockfile';
import { parseFriends } from './presence';

/**
 * API locale du Riot Client (spec §6.1), en lecture seule. Le certificat auto-signé du client n'est
 * accepté que pour https://127.0.0.1:<port du lockfile> : toute autre adresse est refusée avant la requête.
 */

export type LocalGet = (lock: Lockfile, path: string) => Promise<unknown>;

export function localUrl(lock: Lockfile, path: string): string {
  if (!path.startsWith('/') || path.startsWith('//') || path.includes('\\') || path.includes('@')) throw new Error('Riot local path refused');
  const u = new URL(`https://127.0.0.1:${lock.port}${path}`);
  if (u.protocol !== 'https:' || u.hostname !== '127.0.0.1' || u.port !== String(lock.port)) throw new Error('Riot local path refused');
  return u.toString();
}

/** Requête au Riot Client : agent propre (certificat local accepté), authentification basique riot:<mot de passe>. */
export const httpsLocalGet: LocalGet = (lock, path) =>
  new Promise((resolve, reject) => {
    const url = localUrl(lock, path);
    const agent = new https.Agent({ rejectUnauthorized: false, keepAlive: false });
    const req = https.get(
      url,
      { agent, timeout: 5000, headers: { Authorization: `Basic ${Buffer.from(`riot:${lock.password}`).toString('base64')}`, Accept: 'application/json' } },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => {
          if ((res.statusCode ?? 0) >= 400) return reject(new Error(`Riot Client HTTP ${res.statusCode}`));
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown);
          } catch {
            reject(new Error('Riot Client: invalid JSON'));
          }
        });
      },
    );
    req.on('timeout', () => req.destroy(new Error('Riot Client: timeout')));
    req.on('error', (e) => reject(e));
  });

export interface RiotLocal {
  session(): Promise<{ puuid: string; riotId: string } | null>;
  friends(): Promise<RiotFriend[]>;
  token(): Promise<{ accessToken: string; entitlement: string; puuid: string }>;
  region(): Promise<string | null>;
  valorantVersion(): Promise<string | null>;
}

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);

export function createRiotLocal(lock: Lockfile, get: LocalGet = httpsLocalGet): RiotLocal {
  return {
    async session() {
      const s = rec(await get(lock, '/chat/v1/session'));
      const puuid = str(s.puuid);
      const name = str(s.game_name);
      if (!puuid || !name) return null;
      const tag = str(s.game_tag);
      return { puuid, riotId: tag ? `${name}#${tag}` : name };
    },
    async friends() {
      const [friends, presences] = await Promise.all([get(lock, '/chat/v4/friends'), get(lock, '/chat/v4/presences')]);
      return parseFriends(friends, presences);
    },
    async token() {
      const t = rec(await get(lock, '/entitlements/v1/token'));
      const accessToken = str(t.accessToken);
      const entitlement = str(t.token);
      const puuid = str(t.subject);
      if (!accessToken || !entitlement || !puuid) throw new Error('Riot Client: no session token');
      return { accessToken, entitlement, puuid };
    },
    async region() {
      return str(rec(await get(lock, '/riotclient/region-locale')).region);
    },
    async valorantVersion() {
      const sessions = rec(await get(lock, '/product-session/v1/external-sessions'));
      for (const v of Object.values(sessions)) {
        const s = rec(v);
        if (s.productId === 'valorant') return str(s.version);
      }
      return null;
    },
  };
}

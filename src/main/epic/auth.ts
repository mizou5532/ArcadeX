import { fetchJson } from '../http';
import { EPIC_CLIENT_ID, EPIC_CLIENT_SECRET } from './constants';

const TOKEN_URL = 'https://account-public-service-prod03.ol.epicgames.com/account/api/oauth/token';
const REFRESH_MARGIN_MS = 5 * 60 * 1000;

export interface EpicSession {
  accessToken: string; refreshToken: string; expiresAt: string; refreshExpiresAt: string;
  accountId: string; displayName: string;
}

interface TokenResponse {
  access_token: string; refresh_token: string; expires_at: string; refresh_expires_at: string;
  account_id: string; displayName?: string;
}

async function requestToken(params: Record<string, string>): Promise<TokenResponse> {
  return fetchJson<TokenResponse>(TOKEN_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: `basic ${Buffer.from(`${EPIC_CLIENT_ID}:${EPIC_CLIENT_SECRET}`).toString('base64')}`,
    },
    body: new URLSearchParams({ ...params, token_type: 'eg1' }).toString(),
  });
}

const toSession = (t: TokenResponse): EpicSession => ({
  accessToken: t.access_token, refreshToken: t.refresh_token, expiresAt: t.expires_at,
  refreshExpiresAt: t.refresh_expires_at, accountId: t.account_id, displayName: t.displayName ?? '',
});

export async function exchangeAuthCode(code: string): Promise<EpicSession> {
  return toSession(await requestToken({ grant_type: 'authorization_code', code }));
}

export async function refreshSession(s: EpicSession): Promise<EpicSession> {
  const next = toSession(await requestToken({ grant_type: 'refresh_token', refresh_token: s.refreshToken }));
  return { ...next, displayName: next.displayName || s.displayName };
}

export async function ensureFresh(s: EpicSession, now: Date = new Date()): Promise<EpicSession> {
  const exp = Date.parse(s.expiresAt);
  if (Number.isFinite(exp) && exp - now.getTime() >= REFRESH_MARGIN_MS) return s;
  return refreshSession(s);
}

/** Accepts the raw code or the pasted JSON `{"authorizationCode":"…"}`. */
export function extractAuthCode(input: string): string | null {
  const t = input.trim();
  if (!t) return null;
  if (t.startsWith('{')) {
    try {
      const code = (JSON.parse(t) as { authorizationCode?: unknown }).authorizationCode;
      return typeof code === 'string' && code.trim() ? code.trim() : null;
    } catch { return null; }
  }
  const raw = t.replace(/^["']|["']$/g, '');
  return /^[A-Za-z0-9_-]+$/.test(raw) ? raw : null;
}

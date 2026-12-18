import { createHash, randomBytes } from 'node:crypto';

/**
 * Connexion Xbox (spec 2026-12-07-connexion-xbox-riot §5.1) : connexion Microsoft officielle (code + PKCE)
 * dans une fenêtre dédiée, puis jetons Xbox Live (user.auth → XSTS → en-tête « XBL3.0 »).
 * Les messages d'erreur ne contiennent jamais de jeton.
 */

/** Adresse de retour inscrite pour l'identifiant emprunté (page « bureau » de Microsoft, interceptée par la fenêtre). */
export const XBOX_REDIRECT = 'https://login.live.com/oauth20_desktop.srf';
const AUTHORIZE = 'https://login.live.com/oauth20_authorize.srf';
const TOKEN = 'https://login.live.com/oauth20_token.srf';
const SCOPE = 'XboxLive.signin XboxLive.offline_access';
const USER_AUTH = 'https://user.auth.xboxlive.com/user/authenticate';
const XSTS = 'https://xsts.auth.xboxlive.com/xsts/authorize';
const TIMEOUT_MS = 15_000;

export class XboxAuthError extends Error {
  constructor(public kind: 'expired' | 'no-account' | 'child' | 'network', message: string) {
    super(message);
    this.name = 'XboxAuthError';
  }
}

export function pkcePair(rand: (n: number) => Buffer = randomBytes): { verifier: string; challenge: string } {
  const verifier = rand(48).toString('base64url'); // 64 caractères sûrs
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
}

export function authorizeUrl(clientId: string, challenge: string, state: string): string {
  const q = new URLSearchParams({
    client_id: clientId,
    response_type: 'code',
    redirect_uri: XBOX_REDIRECT,
    scope: SCOPE,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state,
  });
  return `${AUTHORIZE}?${q.toString()}`;
}

/** Sites où la fenêtre de connexion peut aller : ceux de Microsoft et de Xbox (suffixe exact). */
const LOGIN_HOST_SUFFIXES = ['live.com', 'microsoft.com', 'microsoftonline.com', 'xboxlive.com', 'xbox.com'];

/** Page qu'on laisse ouvrir dans la fenêtre de connexion : https, port par défaut, hôte de Microsoft ou de Xbox. */
export function isXboxLoginPage(url: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== 'https:' || u.port !== '' || u.username !== '' || u.password !== '') return false;
  const host = u.hostname.toLowerCase();
  return LOGIN_HOST_SUFFIXES.some((s) => host === s || host.endsWith(`.${s}`));
}

/** Résultat de la redirection vers XBOX_REDIRECT ; null : ce n'est pas elle. */
export function redirectResult(url: string, state: string): { code: string } | { error: string } | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const target = new URL(XBOX_REDIRECT);
  if (u.protocol !== target.protocol || u.host !== target.host || u.pathname !== target.pathname) return null;
  const err0 = u.searchParams.get('error');
  const code0 = u.searchParams.get('code');
  // Page de passage sans réponse (ni code, ni erreur) : pas encore la fin de la connexion.
  if (!code0 && !err0) return null;
  if (u.searchParams.get('state') !== state) return { error: 'state' };
  const err = u.searchParams.get('error');
  if (err) return { error: err };
  const code = u.searchParams.get('code');
  return code ? { code } : { error: 'no-code' };
}

export interface MsTokens { accessToken: string; refreshToken: string; expiresAt: number }

async function call(fetchImpl: typeof fetch, url: string, init: RequestInit): Promise<{ status: number; body: unknown }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetchImpl(url, { ...init, signal: controller.signal });
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    return { status: res.status, body };
  } catch {
    throw new XboxAuthError('network', `Network error for ${new URL(url).host}`);
  } finally {
    clearTimeout(timer);
  }
}

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

async function msToken(fetchImpl: typeof fetch, form: Record<string, string>): Promise<MsTokens> {
  const { status, body } = await call(fetchImpl, TOKEN, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ ...form, redirect_uri: XBOX_REDIRECT, scope: SCOPE }).toString(),
  });
  const b = rec(body);
  if (status === 400 || status === 401) throw new XboxAuthError('expired', `Microsoft refused the login (${str(b.error) ?? status})`);
  const accessToken = str(b.access_token);
  const refreshToken = str(b.refresh_token);
  if (status !== 200 || !accessToken || !refreshToken) throw new XboxAuthError('network', `Microsoft token request failed (HTTP ${status})`);
  const expires = typeof b.expires_in === 'number' ? b.expires_in : 3600;
  return { accessToken, refreshToken, expiresAt: Date.now() + expires * 1000 };
}

export function exchangeCode(clientId: string, code: string, verifier: string, fetchImpl: typeof fetch = fetch): Promise<MsTokens> {
  return msToken(fetchImpl, { client_id: clientId, grant_type: 'authorization_code', code, code_verifier: verifier });
}

export function refreshMs(clientId: string, refreshToken: string, fetchImpl: typeof fetch = fetch): Promise<MsTokens> {
  return msToken(fetchImpl, { client_id: clientId, grant_type: 'refresh_token', refresh_token: refreshToken });
}

export interface XblSession { header: string; xuid: string; gamertag: string; expiresAt: number }

function claims(body: unknown): Record<string, unknown> {
  const xui = rec(rec(body).DisplayClaims).xui;
  return Array.isArray(xui) ? rec(xui[0]) : {};
}

export async function xboxLiveSession(msAccessToken: string, fetchImpl: typeof fetch = fetch): Promise<XblSession> {
  const json = { 'Content-Type': 'application/json', Accept: 'application/json' };
  const user = await call(fetchImpl, USER_AUTH, {
    method: 'POST',
    headers: { ...json, 'x-xbl-contract-version': '1' },
    body: JSON.stringify({ RelyingParty: 'http://auth.xboxlive.com', TokenType: 'JWT', Properties: { AuthMethod: 'RPS', SiteName: 'user.auth.xboxlive.com', RpsTicket: `d=${msAccessToken}` } }),
  });
  const userToken = str(rec(user.body).Token);
  if (user.status === 401) throw new XboxAuthError('expired', 'Xbox Live refused the Microsoft login');
  if (user.status !== 200 || !userToken) throw new XboxAuthError('network', `Xbox Live user token failed (HTTP ${user.status})`);

  const xsts = await call(fetchImpl, XSTS, {
    method: 'POST',
    headers: { ...json, 'x-xbl-contract-version': '1' },
    body: JSON.stringify({ RelyingParty: 'http://xboxlive.com', TokenType: 'JWT', Properties: { SandboxId: 'RETAIL', UserTokens: [userToken] } }),
  });
  if (xsts.status === 401) {
    const xerr = rec(xsts.body).XErr;
    if (xerr === 2148916233) throw new XboxAuthError('no-account', 'This Microsoft account has no Xbox profile');
    if (xerr === 2148916238) throw new XboxAuthError('child', 'Child account: an adult must allow it');
    throw new XboxAuthError('expired', 'Xbox Live refused the login');
  }
  const token = str(rec(xsts.body).Token);
  const c = claims(xsts.body);
  const uhs = str(c.uhs);
  const xuid = str(c.xid);
  // Le xuid sert aussi de nom de fichier de cache : des chiffres seulement.
  if (xsts.status !== 200 || !token || !uhs || !xuid || !/^\d{1,20}$/.test(xuid)) throw new XboxAuthError('network', `Xbox Live XSTS failed (HTTP ${xsts.status})`);
  const notAfter = Date.parse(str(rec(xsts.body).NotAfter) ?? '');
  return { header: `XBL3.0 x=${uhs};${token}`, xuid, gamertag: str(c.gtg) ?? '', expiresAt: Number.isFinite(notAfter) ? notAfter : Date.now() + 3600_000 };
}

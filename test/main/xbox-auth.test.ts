import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { XBOX_REDIRECT, XboxAuthError, authorizeUrl, exchangeCode, pkcePair, redirectResult, refreshMs, xboxLiveSession } from '../../src/main/xbox/auth';

type Call = { url: string; init: RequestInit };
function fakeFetch(responses: ((c: Call) => { status?: number; body: unknown })[]) {
  const calls: Call[] = [];
  const impl = (async (url: string, init: RequestInit = {}) => {
    const c = { url: String(url), init };
    calls.push(c);
    const r = responses[calls.length - 1](c);
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: { 'content-type': 'application/json' } });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

describe('connexion Xbox : PKCE et adresse', () => {
  it('vérificateur et défi PKCE', () => {
    const { verifier, challenge } = pkcePair((n) => Buffer.alloc(n, 7));
    expect(verifier).toMatch(/^[A-Za-z0-9\-._~]{43,128}$/);
    expect(challenge).toBe(createHash('sha256').update(verifier).digest('base64url'));
    expect(challenge).not.toContain('=');
  });
  it('adresse de connexion Microsoft', () => {
    const u = new URL(authorizeUrl('cid', 'ch', 'st'));
    expect(u.origin + u.pathname).toBe('https://login.live.com/oauth20_authorize.srf');
    expect(Object.fromEntries(u.searchParams)).toEqual({
      client_id: 'cid', response_type: 'code', redirect_uri: XBOX_REDIRECT, scope: 'XboxLive.signin XboxLive.offline_access',
      code_challenge: 'ch', code_challenge_method: 'S256', state: 'st',
    });
    expect(XBOX_REDIRECT).toBe('http://localhost/arcadex-xbox');
  });
  it('lit la redirection', () => {
    expect(redirectResult('http://localhost/arcadex-xbox?code=abc&state=st', 'st')).toEqual({ code: 'abc' });
    expect(redirectResult('http://localhost/arcadex-xbox?code=abc&state=autre', 'st')).toHaveProperty('error');
    expect(redirectResult('http://localhost/arcadex-xbox?error=access_denied&state=st', 'st')).toHaveProperty('error');
    expect(redirectResult('https://login.live.com/oauth20_authorize.srf?code=abc', 'st')).toBeNull();
    expect(redirectResult('http://localhost.evil.example/arcadex-xbox?code=abc&state=st', 'st')).toBeNull();
  });
});

describe('connexion Xbox : jetons', () => {
  it('échange le code', async () => {
    const f = fakeFetch([() => ({ body: { access_token: 'acc', refresh_token: 'ref', expires_in: 3600 } })]);
    const before = Date.now();
    const tok = await exchangeCode('cid', 'abc', 'ver', f.impl);
    expect(tok.accessToken).toBe('acc');
    expect(tok.refreshToken).toBe('ref');
    expect(tok.expiresAt).toBeGreaterThanOrEqual(before + 3600_000);
    expect(f.calls[0].url).toBe('https://login.live.com/oauth20_token.srf');
    const form = new URLSearchParams(String(f.calls[0].init.body));
    expect(Object.fromEntries(form)).toMatchObject({ client_id: 'cid', grant_type: 'authorization_code', code: 'abc', redirect_uri: XBOX_REDIRECT, code_verifier: 'ver' });
  });
  it('renouvellement refusé : connexion expirée', async () => {
    const f = fakeFetch([() => ({ status: 400, body: { error: 'invalid_grant' } })]);
    const err = await refreshMs('cid', 'old', f.impl).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(XboxAuthError);
    expect((err as XboxAuthError).kind).toBe('expired');
    expect(String((err as Error).message)).not.toContain('old');
    expect(new URLSearchParams(String(f.calls[0].init.body)).get('grant_type')).toBe('refresh_token');
  });
  it('enchaîne user.auth puis XSTS', async () => {
    const f = fakeFetch([
      () => ({ body: { Token: 'USERTOK', DisplayClaims: { xui: [{ uhs: 'UHS' }] } } }),
      () => ({ body: { Token: 'XSTS', NotAfter: '2030-01-01T00:00:00Z', DisplayClaims: { xui: [{ uhs: 'UHS', xid: '2533274800000000', gtg: 'Moi' }] } } }),
    ]);
    const s = await xboxLiveSession('tok', f.impl);
    expect(s).toMatchObject({ header: 'XBL3.0 x=UHS;XSTS', xuid: '2533274800000000', gamertag: 'Moi' });
    expect(s.expiresAt).toBe(Date.parse('2030-01-01T00:00:00Z'));
    expect(f.calls[0].url).toBe('https://user.auth.xboxlive.com/user/authenticate');
    expect(JSON.parse(String(f.calls[0].init.body)).Properties.RpsTicket).toBe('d=tok');
    expect((f.calls[0].init.headers as Record<string, string>)['x-xbl-contract-version']).toBe('1');
    expect(f.calls[1].url).toBe('https://xsts.auth.xboxlive.com/xsts/authorize');
    expect(JSON.parse(String(f.calls[1].init.body)).Properties).toEqual({ SandboxId: 'RETAIL', UserTokens: ['USERTOK'] });
  });
  it('pas de compte Xbox / compte enfant', async () => {
    const user = () => ({ body: { Token: 'U', DisplayClaims: { xui: [{ uhs: 'H' }] } } });
    const noAcc = fakeFetch([user, () => ({ status: 401, body: { XErr: 2148916233 } })]);
    expect(((await xboxLiveSession('t', noAcc.impl).catch((e: unknown) => e)) as XboxAuthError).kind).toBe('no-account');
    const child = fakeFetch([user, () => ({ status: 401, body: { XErr: 2148916238 } })]);
    expect(((await xboxLiveSession('t', child.impl).catch((e: unknown) => e)) as XboxAuthError).kind).toBe('child');
  });
});

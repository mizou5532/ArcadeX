import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchJson, HttpError, RateLimiter } from '../../src/main/http';

afterEach(() => vi.unstubAllGlobals());

async function fail(p: Promise<unknown>): Promise<HttpError> {
  try { await p; } catch (e) { return e as HttpError; }
  throw new Error('expected rejection');
}

describe('fetchJson', () => {
  it('returns parsed json', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"a":1}', { status: 200 })));
    expect(await fetchJson('https://x/y')).toEqual({ a: 1 });
  });
  it('throws HttpError with status and no query string in message', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('no', { status: 403 })));
    const err = await fail(fetchJson('https://x/y?key=SECRET&a=1'));
    expect(err).toBeInstanceOf(HttpError);
    expect(err.status).toBe(403);
    expect(err.message).not.toContain('SECRET');
  });
  it('maps network failures to status 0 without leaking the key', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed https://x/y?key=SECRET'); }));
    const err = await fail(fetchJson('https://x/y?key=SECRET'));
    expect(err).toBeInstanceOf(HttpError);
    expect(err.status).toBe(0);
    expect(err.message).not.toContain('SECRET');
  });
  it('times out with status 0', async () => {
    vi.stubGlobal('fetch', vi.fn((_u: string, init: RequestInit) => new Promise((_r, rej) => {
      init.signal!.addEventListener('abort', () => rej(new Error('aborted')));
    })));
    const err = await fail(fetchJson('https://x/y', { timeoutMs: 20 }));
    expect(err.status).toBe(0);
  });
});

describe('RateLimiter', () => {
  it('spaces 3 calls by at least 200ms in total', async () => {
    const rl = new RateLimiter(100);
    const t0 = Date.now();
    await Promise.all([rl.schedule(async () => 1), rl.schedule(async () => 2), rl.schedule(async () => 3)]);
    expect(Date.now() - t0).toBeGreaterThanOrEqual(190);
  });
  it('lets an urgent call skip a long background queue', async () => {
    const rl = new RateLimiter(200, 2);
    const order: string[] = [];
    const bg = [1, 2, 3, 4, 5].map((i) => rl.schedule(async () => void order.push(`bg${i}`)));
    const t0 = Date.now();
    await rl.schedule(async () => void order.push('urgent'), { urgent: true });
    // Sans passe-droit, l'appel attendrait ~1 s derrière les 5 appels de fond.
    expect(Date.now() - t0).toBeLessThan(150);
    expect(order.indexOf('urgent')).toBeLessThan(2);
    await Promise.all(bg);
  });
  it('falls back to the queue once urgent tokens are spent, and keeps the overall pace', async () => {
    const rl = new RateLimiter(100, 1);
    const t0 = Date.now();
    await rl.schedule(async () => 1, { urgent: true });
    expect(Date.now() - t0).toBeLessThan(50);
    await rl.schedule(async () => 2, { urgent: true });
    await rl.schedule(async () => 3);
    // 1 urgent + 2 en file : la file a rendu la place du passe-droit (≥ 2 intervalles).
    expect(Date.now() - t0).toBeGreaterThanOrEqual(190);
  });
  it('ignores urgent when no burst is configured', async () => {
    const rl = new RateLimiter(100);
    const t0 = Date.now();
    await rl.schedule(async () => 1);
    await rl.schedule(async () => 2, { urgent: true });
    expect(Date.now() - t0).toBeGreaterThanOrEqual(90);
  });
  it('propagates errors and keeps going', async () => {
    const rl = new RateLimiter(1);
    await expect(rl.schedule(async () => { throw new Error('x'); })).rejects.toThrow('x');
    expect(await rl.schedule(async () => 5)).toBe(5);
  });
});

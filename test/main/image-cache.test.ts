import { mkdtemp, readdir, rm, stat, utimes, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { ImageCache, isAllowedImageUrl, manualRedirectFetch, type NetRequestLike } from '../../src/main/image-cache';

const COVER = 'https://cdn.cloudflare.steamstatic.com/steam/apps/367520/library_600x900_2x.jpg';
const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'steammm-img-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const okFetch = () =>
  vi.fn(async () => new Response(jpeg, { status: 200, headers: { 'content-type': 'image/jpeg' } }));

describe('isAllowedImageUrl (n° 9)', () => {
  it('accepte seulement les images https des CDN Steam, Epic et IGDB', () => {
    expect(isAllowedImageUrl(COVER)).toBe(true);
    expect(isAllowedImageUrl('https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1/header.jpg')).toBe(true);
    expect(isAllowedImageUrl('https://steamcdn-a.akamaihd.net/steamcommunity/public/images/apps/367520/abc.jpg')).toBe(true);
    expect(isAllowedImageUrl('https://steamcommunity-a.akamaihd.net/economy/image/xyz')).toBe(true);
    expect(isAllowedImageUrl('https://steamuserimages-a.akamaihd.net/ugc/123/456/')).toBe(true);
    expect(isAllowedImageUrl('https://cdn1.epicgames.com/offer/abc/tall.jpg')).toBe(true);
    expect(isAllowedImageUrl('https://images.igdb.com/igdb/image/upload/t_1080p/x.jpg')).toBe(true);
    expect(isAllowedImageUrl('https://evil.akamaihd.net/x.jpg')).toBe(false);
    expect(isAllowedImageUrl('http://cdn.cloudflare.steamstatic.com/x.jpg')).toBe(false);
    expect(isAllowedImageUrl('http://steamcdn-a.akamaihd.net/steamcommunity/public/images/apps/1/a.jpg')).toBe(false);
    expect(isAllowedImageUrl('https://evil.example.com/steamstatic.com.jpg')).toBe(false);
    expect(isAllowedImageUrl('https://steamstatic.com.evil.net/x.jpg')).toBe(false);
    expect(isAllowedImageUrl('file:///C:/secret.txt')).toBe(false);
  });
  it('accepte les images Xbox (jaquettes du compte, avatars des amis) de Microsoft seulement', () => {
    expect(isAllowedImageUrl('https://store-images.s-microsoft.com/image/apps.123.png')).toBe(true);
    expect(isAllowedImageUrl('https://images-eds-ssl.xboxlive.com/image?url=abc')).toBe(true);
    expect(isAllowedImageUrl('http://store-images.s-microsoft.com/image/apps.123.png')).toBe(false);
    expect(isAllowedImageUrl('https://evil.s-microsoft.com/x.png')).toBe(false);
    expect(isAllowedImageUrl('https://images-eds-ssl.xboxlive.com.evil.net/x.png')).toBe(false);
  });

  it('accepte les images IsThereAnyDeal (jaquettes et bannières de la Boutique)', () => {
    expect(isAllowedImageUrl('https://assets.isthereanydeal.com/018d937f/banner400.jpg')).toBe(true);
    expect(isAllowedImageUrl('http://assets.isthereanydeal.com/018d937f/banner400.jpg')).toBe(false);
    expect(isAllowedImageUrl('https://isthereanydeal.com.evil.example/x.jpg')).toBe(false);
  });

  it('accepte les images CheapShark, GamerPower et boutiques officielles seulement (hôtes exacts)', () => {
    for (const u of [
      'https://www.gamerpower.com/offers/1b/test.jpg',
      'https://www.cheapshark.com/img/stores/banners/0.png',
      'https://cdn.fanatical.com/production/product/400x225/x.jpeg',
      'https://images.greenmangaming.com/abc/cover.jpg',
      'https://sttc.gamersgate.com/images/product/x.jpg',
      'https://hb.imgix.net/abc.jpg',
    ]) expect(isAllowedImageUrl(u), u).toBe(true);

    for (const u of [
      'http://www.gamerpower.com/offers/1b/test.jpg',
      'https://evil.gamerpower.com/x.jpg',
      'https://cdn.fanatical.com.evil.net/x.jpg',
      'https://www.cheapshark.com:8443/x.png',
    ]) expect(isAllowedImageUrl(u), u).toBe(false);
  });
});

describe('ImageCache (n° 9)', () => {
  it('télécharge une seule fois puis sert le fichier gardé sur le disque', async () => {
    const fetch = okFetch();
    const cache = new ImageCache({ dir, fetch });
    const first = await cache.get(COVER);
    expect(first.status).toBe(200);
    expect(first.contentType).toBe('image/jpeg');
    expect(Buffer.from(first.body!)).toEqual(jpeg);

    // Une nouvelle instance (redémarrage de l'appli) relit le disque sans réseau.
    const again = await new ImageCache({ dir, fetch }).get(COVER);
    expect(again.status).toBe(200);
    expect(Buffer.from(again.body!)).toEqual(jpeg);
    expect(again.contentType).toBe('image/jpeg');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('un seul téléchargement pour des demandes simultanées', async () => {
    const fetch = okFetch();
    const cache = new ImageCache({ dir, fetch });
    const results = await Promise.all([cache.get(COVER), cache.get(COVER), cache.get(COVER)]);
    expect(results.every((r) => r.status === 200)).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("retient une image absente (404) pendant la session, sans l'écrire sur le disque", async () => {
    const fetch = vi.fn(async () => new Response('', { status: 404 }));
    const cache = new ImageCache({ dir, fetch });
    expect((await cache.get(COVER)).status).toBe(404);
    expect((await cache.get(COVER)).status).toBe(404);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(await readdir(dir).catch(() => [])).toEqual([]);
  });

  it("une erreur réseau n'est pas mémorisée : on réessaie plus tard", async () => {
    const fetch = vi.fn().mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce(new Error('offline')).mockImplementation(okFetch());
    const cache = new ImageCache({ dir, fetch, retryDelayMs: 0 });
    expect((await cache.get(COVER)).status).toBe(502);
    expect((await cache.get(COVER)).status).toBe(200);
  });

  it('réessaie une fois un échec passager (réseau ou 5xx) avant d’abandonner', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(new Response('', { status: 503 })).mockImplementation(okFetch());
    const cache = new ImageCache({ dir, fetch, retryDelayMs: 0 });
    expect((await cache.get(COVER)).status).toBe(200);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('ne lance pas plus de téléchargements simultanés que la limite', async () => {
    let active = 0;
    let peak = 0;
    const fetch = vi.fn(async () => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
      return new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { 'content-type': 'image/jpeg' } });
    });
    const cache = new ImageCache({ dir, fetch, concurrency: 3 });
    const urls = Array.from({ length: 10 }, (_, i) => `https://cdn.cloudflare.steamstatic.com/steam/apps/${i}/header.jpg`);
    const res = await Promise.all(urls.map((u) => cache.get(u)));
    expect(res.every((r) => r.status === 200)).toBe(true);
    expect(peak).toBe(3);
  });

  it('refuse les adresses non autorisées sans rien télécharger', async () => {
    const fetch = okFetch();
    const cache = new ImageCache({ dir, fetch });
    expect((await cache.get('https://evil.example.com/x.jpg')).status).toBe(403);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("refuse ce qui n'est pas une image", async () => {
    const fetch = vi.fn(async () => new Response('<html>', { status: 200, headers: { 'content-type': 'text/html' } }));
    const cache = new ImageCache({ dir, fetch });
    expect((await cache.get(COVER)).status).toBe(415);
  });

  it('prune garde le cache sous la taille maximale en supprimant les fichiers les plus anciens', async () => {
    const cache = new ImageCache({ dir, fetch: okFetch(), maxBytes: 250 });
    for (const [i, name] of ['a', 'b', 'c'].entries()) {
      const file = path.join(dir, name);
      await writeFile(file, Buffer.alloc(100));
      await writeFile(`${file}.type`, 'image/jpeg');
      const t = new Date(2026, 0, i + 1);
      await utimes(file, t, t);
    }
    await cache.prune();
    const left = (await readdir(dir)).filter((f) => !f.endsWith('.type')).sort();
    expect(left).toEqual(['b', 'c']);
    await expect(stat(path.join(dir, 'a.type'))).rejects.toThrow();
  });

  it('ne suit pas une redirection vers un hôte non autorisé (m-1) mais suit une redirection vers un CDN autorisé', async () => {
    const blockedFetch = vi.fn(async () => new Response(null, { status: 302, headers: { location: 'http://127.0.0.1:8080/secret' } }));
    const blockedCache = new ImageCache({ dir, fetch: blockedFetch });
    expect((await blockedCache.get(COVER)).status).toBe(403);
    expect(blockedFetch).toHaveBeenCalledTimes(1);
    expect(blockedFetch).toHaveBeenCalledWith(COVER, expect.objectContaining({ redirect: 'manual' }));

    const allowedTarget = 'https://shared.akamai.steamstatic.com/steam/apps/367520/final.jpg';
    const okRedirectFetch = vi.fn(async (url: string) =>
      url === COVER
        ? new Response(null, { status: 302, headers: { location: allowedTarget } })
        : new Response(jpeg, { status: 200, headers: { 'content-type': 'image/jpeg' } }),
    );
    const okCache = new ImageCache({ dir, fetch: okRedirectFetch });
    const res = await okCache.get(COVER);
    expect(res.status).toBe(200);
    expect(okRedirectFetch.mock.calls.map((c) => c[0])).toEqual([COVER, allowedTarget]);
  });

  it('borne la taille en mémoire des images 404 (m-2)', async () => {
    const fetch = vi.fn(async () => new Response('', { status: 404 }));
    const cache = new ImageCache({ dir, fetch, maxMissingEntries: 2 });
    const u1 = 'https://cdn.cloudflare.steamstatic.com/steam/apps/1/a.jpg';
    const u2 = 'https://cdn.cloudflare.steamstatic.com/steam/apps/2/a.jpg';
    const u3 = 'https://cdn.cloudflare.steamstatic.com/steam/apps/3/a.jpg';
    await cache.get(u1);
    await cache.get(u2);
    await cache.get(u3); // évince u1
    expect(fetch).toHaveBeenCalledTimes(3);
    // u2 et u3 sont toujours en mémoire (0 appel réseau), u1 a été évincé (1 appel réseau).
    await cache.get(u2);
    await cache.get(u3);
    expect(fetch).toHaveBeenCalledTimes(3);
    await cache.get(u1);
    expect(fetch).toHaveBeenCalledTimes(4);
  });
});

describe('redirections des jaquettes (#14)', () => {
  const ALLOWED = 'https://shared.akamai.steamstatic.com/steam/apps/367520/final.jpg';
  const img = () => new Response(jpeg, { status: 200, headers: { 'content-type': 'image/jpeg' } });
  /** Réponse « opaque » d'un fetch façon navigateur en `redirect: 'manual'` : ni statut ni en-têtes lisibles. */
  const opaque = () => ({ type: 'opaqueredirect', status: 0, ok: false, url: '', headers: new Headers() }) as unknown as Response;
  const followed = (url: string) => Object.defineProperty(img(), 'url', { value: url });

  it('200 normal', async () => {
    const cache = new ImageCache({ dir, fetch: okFetch() });
    expect((await cache.get(COVER)).status).toBe(200);
  });

  it('302 avec Location vers un hôte autorisé : suivie à la main', async () => {
    const fetch = vi.fn(async (url: string, _init?: { redirect?: string }) => (url === COVER ? new Response(null, { status: 302, headers: { location: ALLOWED } }) : img()));
    expect((await new ImageCache({ dir, fetch }).get(COVER)).status).toBe(200);
    expect(fetch.mock.calls.map((c) => c[1]?.redirect)).toEqual(['manual', 'manual']);
  });

  it('302 vers un hôte non autorisé : refusée', async () => {
    const fetch = vi.fn(async () => new Response(null, { status: 302, headers: { location: 'https://evil.example/x.jpg' } }));
    expect((await new ImageCache({ dir, fetch }).get(COVER)).status).toBe(403);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('redirection opaque puis suivie vers un hôte autorisé : acceptée', async () => {
    const fetch = vi.fn(async (_u: string, init?: { redirect?: string }) => (init?.redirect === 'manual' ? opaque() : followed(ALLOWED)));
    expect((await new ImageCache({ dir, fetch }).get(COVER)).status).toBe(200);
    expect(fetch.mock.calls.map((c) => c[1]?.redirect)).toEqual(['manual', 'follow']);
  });

  it('redirection opaque puis suivie vers un hôte non autorisé (ou adresse finale inconnue) : refusée', async () => {
    const evil = vi.fn(async (_u: string, init?: { redirect?: string }) => (init?.redirect === 'manual' ? opaque() : followed('https://evil.example/x.jpg')));
    expect((await new ImageCache({ dir, fetch: evil }).get(COVER)).status).toBe(403);
    const local = vi.fn(async (_u: string, init?: { redirect?: string }) => (init?.redirect === 'manual' ? opaque() : followed('https://127.0.0.1/x.jpg')));
    expect((await new ImageCache({ dir, fetch: local }).get(COVER)).status).toBe(403);
    // Adresse finale illisible (cas de net.fetch d'Electron) : impossible de vérifier, donc refusée.
    const unknown = vi.fn(async (_u: string, init?: { redirect?: string }) => (init?.redirect === 'manual' ? opaque() : img()));
    expect((await new ImageCache({ dir, fetch: unknown }).get(COVER)).status).toBe(403);
  });

  it('302 sans Location lisible : même repli, adresse finale revérifiée', async () => {
    const fetch = vi.fn(async (_u: string, init?: { redirect?: string }) => (init?.redirect === 'manual' ? new Response(null, { status: 302 }) : followed(ALLOWED)));
    expect((await new ImageCache({ dir, fetch }).get(COVER)).status).toBe(200);
  });

  /** Faux `net.request` d'Electron : en mode manuel, il émet « redirect » (sinon il annule la requête). */
  function fakeNet(plan: Record<string, { redirect?: string; status?: number; body?: Buffer }>) {
    const made: { url: string; redirect?: string }[] = [];
    const request = (opts: { url: string; redirect?: 'manual' | 'follow' | 'error' }) => {
      made.push({ url: opts.url, redirect: opts.redirect });
      const req = Object.assign(new EventEmitter(), {
        aborted: false,
        abort() { req.aborted = true; },
        end() {
          queueMicrotask(() => {
            const step = plan[opts.url];
            if (!step) return void req.emit('error', new Error('net::ERR_FAILED'));
            if (step.redirect) {
              req.emit('redirect', 302, 'GET', step.redirect, { location: [step.redirect] });
              if (!req.aborted) req.emit('error', new Error('Redirect was cancelled'));
              return;
            }
            const res = Object.assign(new EventEmitter(), { statusCode: step.status ?? 200, headers: { 'content-type': 'image/jpeg' } });
            req.emit('response', res);
            res.emit('data', step.body ?? jpeg);
            res.emit('end');
          });
        },
      });
      return req as unknown as NetRequestLike;
    };
    return { request, made };
  }

  it("adaptateur Electron : rend le 302 et son Location au lieu d'échouer, puis l'image", async () => {
    const net = fakeNet({ [COVER]: { redirect: ALLOWED }, [ALLOWED]: { status: 200 } });
    const cache = new ImageCache({ dir, fetch: manualRedirectFetch(net.request) });
    const res = await cache.get(COVER);
    expect(res.status).toBe(200);
    expect(Buffer.from(res.body!)).toEqual(jpeg);
    expect(net.made).toEqual([{ url: COVER, redirect: 'manual' }, { url: ALLOWED, redirect: 'manual' }]);
  });

  it('adaptateur Electron : une redirection vers un hôte non autorisé reste refusée', async () => {
    const net = fakeNet({ [COVER]: { redirect: 'http://127.0.0.1:8080/secret' } });
    expect((await new ImageCache({ dir, fetch: manualRedirectFetch(net.request) }).get(COVER)).status).toBe(403);
    expect(net.made).toHaveLength(1);
  });
});

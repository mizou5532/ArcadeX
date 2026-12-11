import { mkdtemp, readdir, rm, stat, utimes, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ImageCache, isAllowedImageUrl } from '../../src/main/image-cache';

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

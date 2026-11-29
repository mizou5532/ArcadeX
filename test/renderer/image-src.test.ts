import { afterEach, describe, expect, it } from 'vitest';
import { IMAGE_SCHEME, imageSrc } from '../../src/renderer/image-src';

const COVER = 'https://cdn.cloudflare.steamstatic.com/steam/apps/367520/header.jpg';

afterEach(() => {
  delete (globalThis as { window?: unknown }).window;
});

describe('imageSrc (n° 9)', () => {
  it("hors de l'appli (aperçu web, tests), l'adresse reste celle du CDN", () => {
    expect(imageSrc(COVER)).toBe(COVER);
  });

  it("dans l'appli, passe par le cache disque du processus principal et passe en https les anciens liens Steam", () => {
    (globalThis as { window?: unknown }).window = { steammm: {} };
    expect(imageSrc(COVER)).toBe(`${IMAGE_SCHEME}://img/?u=${encodeURIComponent(COVER)}`);
    expect(imageSrc('data:image/png;base64,xx')).toBe('data:image/png;base64,xx');
    const legacy = 'http://media.steampowered.com/steamcommunity/public/images/apps/367520/abc.jpg';
    const upgraded = 'https://media.steampowered.com/steamcommunity/public/images/apps/367520/abc.jpg';
    expect(imageSrc(legacy)).toBe(`${IMAGE_SCHEME}://img/?u=${encodeURIComponent(upgraded)}`);
  });
});

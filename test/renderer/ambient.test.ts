import { describe, expect, it } from 'vitest';
import { ambientStyle, pickAmbientColor, toAccent, type Rgb } from '../../src/renderer/ambient';

/** Image factice : `n` pixels de chaque couleur, au format RGBA d'un canvas. */
function pixels(...parts: [Rgb, number][]): Uint8ClampedArray {
  const out: number[] = [];
  for (const [[r, g, b], n] of parts) for (let i = 0; i < n; i++) out.push(r, g, b, 255);
  return new Uint8ClampedArray(out);
}

describe('ambiance aux couleurs du jeu (n° 31)', () => {
  it("retient la couleur vive dominante plutôt que les gris et noirs, même s'ils sont plus nombreux", () => {
    const c = pickAmbientColor(pixels([[20, 20, 22], 600], [[128, 128, 128], 200], [[40, 90, 220], 150], [[220, 60, 40], 40]))!;
    expect(c[2]).toBeGreaterThan(c[0]); // bleu
    expect(c[2]).toBeGreaterThan(150);
  });

  it("renvoie null pour une image sans couleur (gris, noir, blanc) : l'accent du thème reste", () => {
    expect(pickAmbientColor(pixels([[10, 10, 10], 300], [[240, 240, 240], 300], [[120, 122, 125], 300]))).toBeNull();
    expect(pickAmbientColor(new Uint8ClampedArray())).toBeNull();
  });

  it("ignore les pixels transparents", () => {
    const data = pixels([[250, 30, 30], 100]);
    for (let i = 3; i < data.length; i += 4) data[i] = 0;
    expect(pickAmbientColor(data)).toBeNull();
  });

  it('rend la couleur utilisable comme accent : ni trop sombre, ni trop terne', () => {
    const [r, g, b] = toAccent([30, 10, 60]); // violet très sombre
    expect(Math.max(r, g, b)).toBeGreaterThan(140);
    const pale = toAccent([235, 225, 245]); // presque blanc
    expect(Math.min(...pale)).toBeLessThan(200);
  });

  it("donne les variables CSS : halo toujours, accent seulement en mode « Couleur du jeu »", () => {
    const blue: Rgb = [40, 90, 220];
    const halo = ambientStyle(blue, { ambient: true, accent: 'theme' });
    expect(halo['--ambient']).toMatch(/^color\(srgb /);
    expect(halo['--accent']).toBeUndefined();
    const auto = ambientStyle(blue, { ambient: true, accent: 'auto' });
    expect(auto['--accent']).toMatch(/^color\(srgb /);
    expect(auto['--on-accent']).toBeDefined();
    expect(ambientStyle(blue, { ambient: false, accent: 'theme' })).toEqual({});
    expect(ambientStyle(null, { ambient: true, accent: 'auto' })).toEqual({});
  });
});

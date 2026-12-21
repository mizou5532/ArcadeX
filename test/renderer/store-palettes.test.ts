import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { STORE_PALETTES, THEMES, isLightTheme } from '../../src/renderer/appearance';

const css = readFileSync(join(__dirname, '../../src/renderer/styles.css'), 'utf8');

type Rgb = [number, number, number];

function block(selector: string): string {
  const start = css.indexOf(`${selector} {`);
  expect(start, selector).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf('}', start));
}

function prop(body: string, name: string): string {
  const val = body.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6});`))?.[1];
  expect(val, `${name} manquant`).toBeDefined();
  return val!;
}

const hex = (h: string): Rgb => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;
const lin = (c: number) => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const lum = ([r, g, b]: Rgb) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
function contrast(a: string, b: string): number {
  const [x, y] = [lum(hex(a)), lum(hex(b))];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

function blend(fgHex: string, alpha: number, bgHex: string): string {
  const f = hex(fgHex);
  const b = hex(bgHex);
  const mix = f.map((c, i) => Math.round(c * alpha + b[i] * (1 - alpha))) as Rgb;
  return '#' + mix.map((c) => c.toString(16).padStart(2, '0')).join('');
}

describe('palettes de la Boutique : contrastes WCAG AA (au moins 4,5:1)', () => {
  const lightThemes = THEMES.filter((t) => isLightTheme(t.id));
  const darkThemes = THEMES.filter((t) => !isLightTheme(t.id));

  it('chaque palette définit tous ses jetons et respecte 4,5:1 sur la bande, les boutons et les liens', () => {
    for (const p of STORE_PALETTES) {
      const b = block(`[data-store-palette="${p.id}"]`);
      const night = prop(b, '--sp-night');
      const deep = prop(b, '--sp-deep');
      const glow = prop(b, '--sp-glow');
      const ink = prop(b, '--sp-ink');
      const soft = prop(b, '--sp-soft');
      const hi = prop(b, '--sp-hi');
      const accent = prop(b, '--sp-accent');
      const onAccent = prop(b, '--sp-on-accent');
      const linkLight = prop(b, '--sp-link-light');
      const linkDark = prop(b, '--sp-link-dark');

      // Textes de la bande sur ses trois nuances de fond et dans la carte translucide (.store-band-card)
      const cardOnGlow = blend('#ffffff', 0.06, glow);
      for (const bg of [night, deep, glow, cardOnGlow]) {
        for (const fg of [ink, soft, hi]) {
          expect(contrast(fg, bg), `${p.id} ${fg} sur ${bg}`).toBeGreaterThanOrEqual(4.5);
        }
      }
      // Pastilles de rabais et boutons d'accent
      expect(contrast(onAccent, accent), `${p.id} accent`).toBeGreaterThanOrEqual(4.5);
      // Onglet actif dans la bande
      expect(contrast(night, ink), `${p.id} onglet actif`).toBeGreaterThanOrEqual(4.5);

      // Liens et texte d'accent sur tous les thèmes clairs
      for (const th of lightThemes) {
        const tb = block(`[data-theme="${th.id}"]`);
        for (const bgk of ['--bg', '--surface', '--surface-2']) {
          const bg = prop(tb, bgk);
          expect(contrast(linkLight, bg), `${p.id} link-light sur ${th.id} ${bgk}`).toBeGreaterThanOrEqual(4.5);
        }
      }
      // Liens et texte d'accent sur tous les thèmes sombres
      for (const th of darkThemes) {
        const tb = block(`[data-theme="${th.id}"]`);
        for (const bgk of ['--bg', '--surface', '--surface-2']) {
          const bg = prop(tb, bgk);
          expect(contrast(linkDark, bg), `${p.id} link-dark sur ${th.id} ${bgk}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });

  it('la pastille « Plus bas » atteint au moins 4,5:1 et reste jaune quand le flou est désactivé', () => {
    const skin = block('.store-skin');
    const low = prop(skin, '--sp-low');
    const onLow = prop(skin, '--sp-on-low');
    expect(contrast(onLow, low)).toBeGreaterThanOrEqual(4.5);
    expect(css).toContain('[data-blur="off"] .store-chip:not(.store-chip-low)');
  });
});

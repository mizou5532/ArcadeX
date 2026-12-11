import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { toAccent } from '../../src/renderer/ambient';

// N° 18 (audit du 11 déc.) : en thème clair, le texte doré (#f2b705) n'avait qu'un contraste de
// 1,82:1 sur le blanc. Le texte d'accent (classe text-accent-ink) passe donc par un accent assombri
// en thème clair (WCAG AA : au moins 4,5:1), tandis que les fonds (bg-accent) gardent l'or vif.
const ROOT = join(__dirname, '../../src/renderer');
const css = readFileSync(join(ROOT, 'styles.css'), 'utf8');

type Rgb = [number, number, number];

function block(selector: string): string {
  const start = css.indexOf(`${selector} {`);
  expect(start, selector).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf('}', start));
}

function prop(body: string, name: string): string | undefined {
  return body.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1].trim();
}

const hex = (h: string): Rgb => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;
const lin = (c: number) => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
const lum = ([r, g, b]: Rgb) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
function contrast(a: Rgb, b: Rgb): number {
  const [x, y] = [lum(a), lum(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** color-mix(in srgb, accent p%, #000) : chaque canal sRGB est multiplié par p. */
function inkOf(accent: Rgb, mix: string): Rgb {
  const p = parseFloat(mix) / 100;
  return accent.map((c) => c * p) as Rgb;
}

function hsl(h: number, s: number, l: number): Rgb {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [f(0), f(8), f(4)].map((v) => Math.round(v * 255)) as Rgb;
}

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return files(p);
    return /\.(tsx|ts)$/.test(f) ? [p] : [];
  });
}

describe('contraste du texte d’accent en thème clair (n° 18)', () => {
  const clair = block('[data-theme="clair"]');
  const mix = prop(clair, '--accent-ink-mix');

  it('le thème clair assombrit le texte d’accent', () => {
    expect(mix).toMatch(/^\d+(\.\d+)?%$/);
    expect(css).toMatch(/--color-accent-ink:\s*color-mix\(in srgb, var\(--accent\) var\(--accent-ink-mix, 100%\), #000\)/);
  });

  it('l’or du thème clair atteint 4,5:1 sur le blanc et sur le fond #eef0f4', () => {
    const accent = hex(prop(clair, '--accent')!);
    const ink = inkOf(accent, mix!);
    for (const bg of [prop(clair, '--surface')!, prop(clair, '--bg')!, prop(clair, '--surface-2')!]) {
      expect(contrast(ink, hex(bg)), `${bg}`).toBeGreaterThanOrEqual(4.5);
    }
    // Avant la correction : l'or brut restait illisible.
    expect(contrast(accent, hex('#ffffff'))).toBeLessThan(2);
  });

  it('les accents au choix et la couleur du jeu restent lisibles en thème clair', () => {
    const chosen = [...css.matchAll(/\[data-accent="(\w+)"\] \{ --accent: (#[0-9a-f]{6});/g)].map((m) => hex(m[2]));
    expect(chosen.length).toBeGreaterThanOrEqual(7);
    // « Couleur du jeu » (ambient.ts) : n'importe quelle teinte ; toAccent la ramène à une
    // luminosité de 50 à 65 %. On part de teintes très claires pour tester le pire cas (65 %).
    const game: Rgb[] = [];
    for (let h = 0; h < 360; h += 5) game.push(toAccent(hsl(h, 1, 0.85)));
    for (const accent of [...chosen, ...game]) {
      const ink = inkOf(accent, mix!);
      for (const bg of ['#ffffff', '#eef0f4']) expect(contrast(ink, hex(bg)), `${accent} sur ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('les thèmes sombres et les bannières du thème clair gardent l’accent vif', () => {
    for (const theme of ['nuit', 'oled', 'ardoise', 'neon', 'arcade', 'terminal', 'holo']) {
      expect(prop(block(`[data-theme="${theme}"]`), '--accent-ink-mix'), theme).toBeUndefined();
    }
    const scrim = css.slice(css.indexOf('[data-theme="clair"] .on-scrim'));
    expect(prop(scrim.slice(0, scrim.indexOf('}')), '--accent-ink-mix')).toBe('100%');
  });

  it('le texte d’accent passe partout par text-accent-ink (jamais text-accent brut)', () => {
    const found: string[] = [];
    for (const file of files(ROOT)) {
      const src = readFileSync(file, 'utf8');
      for (const m of src.matchAll(/\btext-accent\b(?!-)/g)) found.push(`${relative(ROOT, file)} « ${m[0]} »`);
    }
    expect(found).toEqual([]);
  });
});

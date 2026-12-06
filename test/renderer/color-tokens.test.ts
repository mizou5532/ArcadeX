import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// N° 28 : toutes les couleurs de l'interface passent par les jetons de styles.css (var(--…), classes
// bg-surface, text-subtle…), pour que les thèmes puissent tout changer. Seuls le noir des ombres et
// des voiles, et les dégradés générés (hsl) des images de secours, restent écrits en dur.
const ROOT = join(__dirname, '../../src/renderer');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return files(p);
    return /\.(tsx|ts)$/.test(f) ? [p] : [];
  });
}

const FORBIDDEN: [string, RegExp][] = [
  ['couleur hexadécimale', /#[0-9a-fA-F]{3,8}\b(?![\w-])/g],
  ['rgb()/rgba() hors noir', /rgba?\((?!\s*0\s*,\s*0\s*,\s*0\b)[^)]*\)/g],
  ['classe « white » (utiliser fg)', /\b[a-z:-]*-white\b/g],
];

describe('couleurs centralisées (n° 28)', () => {
  it("aucune couleur écrite en dur dans l'interface", () => {
    const found: string[] = [];
    for (const file of files(ROOT)) {
      const src = readFileSync(file, 'utf8');
      for (const [label, re] of FORBIDDEN) {
        for (const m of src.matchAll(re)) found.push(`${relative(ROOT, file)} : ${label} « ${m[0]} »`);
      }
    }
    expect(found).toEqual([]);
  });

  it('les jetons utilisés par les écrans existent dans styles.css', () => {
    const css = readFileSync(join(ROOT, 'styles.css'), 'utf8');
    for (const token of ['--bg', '--surface', '--surface-2', '--surface-3', '--popover', '--text', '--soft', '--subtle', '--muted', '--fg', '--on-light', '--accent', '--on-accent', '--recent', '--steam', '--epic', '--xbox', '--riot', '--battlenet', '--ubisoft', '--ea', '--gog', '--amazon', '--rockstar', '--manual', '--score-high', '--score-mid', '--score-low']) {
      expect(css, token).toMatch(new RegExp(`${token}:`));
    }
  });
});

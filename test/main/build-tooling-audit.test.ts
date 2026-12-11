import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// N° 23 (audit du 11 déc.) : failles connues dans les outils qui fabriquent l'installeur. La faille
// critique (cross-spawn) est corrigée par la mise à jour d'electron-builder et de ses outils ; ce test
// empêche un retour en arrière du fichier de verrouillage.
const lock = JSON.parse(readFileSync(join(__dirname, '../../package-lock.json'), 'utf8')) as {
  packages: Record<string, { version?: string; resolved?: string }>;
};

const parts = (v: string) => v.split(/[.-]/).slice(0, 3).map(Number);
function atLeast(v: string | undefined, min: string): boolean {
  if (!v) return false;
  const [a, b] = [parts(v), parts(min)];
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return true;
}

describe('outils de construction à jour (n° 23)', () => {
  it('chaque copie de cross-spawn est corrigée (≥ 7.1.1)', () => {
    const copies = Object.entries(lock.packages).filter(([k]) => k.endsWith('node_modules/cross-spawn'));
    expect(copies.length).toBeGreaterThan(0);
    for (const [k, p] of copies) expect(atLeast(p.version, '7.1.1'), `${k} ${p.version}`).toBe(true);
  });

  it('electron-builder et ses outils sont en 26.18.1 ou plus', () => {
    for (const name of ['electron-builder', 'app-builder-lib', 'builder-util', 'dmg-builder', 'electron-publish']) {
      expect(atLeast(lock.packages[`node_modules/${name}`]?.version, '26.18.1'), name).toBe(true);
    }
  });

  it('tous les paquets viennent du registre npm officiel', () => {
    const other = Object.entries(lock.packages).filter(([, p]) => p.resolved && !p.resolved.startsWith('https://registry.npmjs.org/'));
    expect(other.map(([k]) => k)).toEqual([]);
  });
});

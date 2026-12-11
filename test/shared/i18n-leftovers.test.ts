import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { en } from '../../src/shared/i18n/en';

/**
 * Garde-fou : un texte qui a une traduction anglaise ne doit pas apparaître tel quel dans le code,
 * hors de t() / plural() / msg() (sinon il reste en français dans l'interface anglaise).
 */
const ROOTS = ['src/renderer', 'src/shared', 'src/main'];
// Fichiers volontairement en français (rapport de diagnostic) ou dictionnaires de traduction.
// Les données de démo sont stockées en français et traduites par DEMO_EN à l'affichage.
const SKIP = /(i18n[\\/]|[\\/]demo[\w-]*\.ts$|diagnostics\.ts$)/;
// Mots identiques dans les deux langues ou identifiants techniques.
const SAME = new Set(['CAD', 'Options', 'Menu', 'PCGamingWiki', 'Application', 'Logo', 'Sessions', 'Centurion']);

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return files(p);
    return /\.tsx?$/.test(n) && !SKIP.test(p) ? [p] : [];
  });
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

describe('textes non traduits', () => {
  it('aucun texte traduisible hors de t()', () => {
    const keys = Object.keys(en).filter((k) => k.length >= 3 && !SAME.has(k) && /\p{L}/u.test(k));
    const found: string[] = [];
    for (const f of ROOTS.flatMap(files)) {
      const text = readFileSync(f, 'utf8');
      // On ne cherche ligne par ligne que les textes présents dans le fichier (sinon le test est lent sous Windows).
      const inFile = keys.filter((k) => text.includes(k));
      if (!inFile.length) continue;
      const lines = text.split('\n');
      lines.forEach((line, i) => {
        if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
        for (const k of inFile) {
          if (!line.includes(k)) continue;
          const re = new RegExp(`(['"\`])${esc(k)}\\1|>\\s*${esc(k)}\\s*<`, 'g');
          for (const m of line.matchAll(re)) {
            const before = line.slice(0, m.index);
            if (/\b(t|plural|msg)\(\s*$/.test(before) || /\bplural\((?:[^()]|\([^()]*\))*$/.test(before)) continue;
            if (/(===|!==|case)\s*$/.test(before)) continue;
            found.push(`${f}:${i + 1}  ${k}`);
          }
        }
      });
    }
    expect(found).toEqual([]);
    // Ce test lit tout le code source : on lui laisse plus que les 5 s par défaut sur les machines lentes.
  }, 30_000);
});

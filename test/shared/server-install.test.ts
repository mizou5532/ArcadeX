import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// run.sh (écrit par les installeurs) vérifie la nouvelle version du programme avec « node --check » avant de la garder.
// Bogue trouvé sur le vrai serveur : le fichier temporaire finissait en « .mjs.new », que node refuse
// (ERR_UNKNOWN_FILE_EXTENSION) : la mise à jour échouait à chaque passage.
describe.each(['linux', 'mac'])('installeur %s du serveur maison', (os) => {
  const script = readFileSync(path.join('server', os, 'install.sh'), 'utf8');

  it('vérifie la nouvelle version sous un nom que node accepte (.mjs)', () => {
    const checked = [...script.matchAll(/node --check (\S+)/g)].map((m) => m[1]);
    expect(checked.length).toBeGreaterThan(0);
    for (const file of checked) expect(file).toMatch(/\.mjs$/);

    // Et node l'accepte vraiment.
    const dir = mkdtempSync(path.join(tmpdir(), 'arcadex-run-'));
    for (const file of checked) {
      writeFileSync(path.join(dir, file), 'export const ok = 1;\n');
      expect(() => execFileSync(process.execPath, ['--check', file], { cwd: dir, stdio: 'pipe' })).not.toThrow();
    }
  });

  it('remplace le programme seulement par le fichier qui a été vérifié', () => {
    const line = script.split('\n').find((l) => l.includes('node --check'))!;
    const tmp = /node --check (\S+)/.exec(line)![1];
    expect(line).toContain(`mv ${tmp} arcadex-serveur.mjs`);
    expect(script).toContain(`-o ${tmp} "https://github.com/`);
  });
});

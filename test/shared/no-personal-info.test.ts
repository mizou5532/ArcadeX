import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// N° 17 (audit du 11 déc.) : le dépôt est public. Aucun dossier personnel (C:\Users\<prénom>),
// aucun courriel personnel ou scolaire et aucun identifiant de compte personnel dans les fichiers suivis.
const root = join(__dirname, '../..');

function trackedTextFiles(): string[] {
  try {
    return execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' })
      .split('\n')
      .filter((f) => f && f !== 'package-lock.json' && !/\.(png|jpe?g|gif|ico|webp|woff2?|ttf|exe|zip|dmg|icns)$/i.test(f));
  } catch {
    return []; // pas de dépôt git (archive) : rien à vérifier
  }
}

function scan(re: RegExp, allowed: (m: string) => boolean): string[] {
  const found: string[] = [];
  for (const file of trackedTextFiles()) {
    let text: string;
    try {
      text = readFileSync(join(root, file), 'utf8');
    } catch {
      continue;
    }
    for (const m of text.matchAll(re)) if (!allowed(m[0])) found.push(`${file} : ${m[0]}`);
  }
  return found;
}

describe('aucune donnée personnelle dans le dépôt public (n° 17)', () => {
  it('la liste des fichiers suivis n’est pas vide (sinon les scans passeraient à vide)', () => {
    // Audit 16 déc. (m26) : si `git ls-files` échoue ou retourne vide, trackedTextFiles()
    // rend [] et les trois scans ci-dessous « passent » sans rien vérifier. Échec explicite.
    expect(trackedTextFiles().length).toBeGreaterThan(0);
  });

  it('pas de dossier utilisateur Windows nommé (écrire %USERPROFILE%)', () => {
    // Noms d'exemple des tests et des données de démo.
    const PLACEHOLDERS = new Set(['d', 'demo', 'me', 'moi', 'x', 'public', 'default', 'joueur']);
    const found = scan(/[A-Za-z]:(?:\\\\|\\|\/)Users(?:\\\\|\\|\/)([A-Za-z0-9._-]+)/g, (m) => {
      const name = m.split(/\\\\|\\|\//).pop()!.toLowerCase();
      return PLACEHOLDERS.has(name);
    });
    expect(found).toEqual([]);
  });

  it('pas de courriel autre que noreply ou exemple', () => {
    const found = scan(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g, (m) =>
      /noreply|@example\.(com|org|net)$|@users\.noreply\.github\.com$/i.test(m) ||
      // Tests de liens piégés (« identifiant@hôte » dans une adresse), pas des courriels.
      /@([a-z0-9-]+\.)*example$|@(www\.epicgames|steamcommunity|store\.steampowered)\.com$/i.test(m),
    );
    expect(found).toEqual([]);
  });

  it('pas de nom de compte Vercel personnel', () => {
    expect(scan(/[a-z0-9-]+-projects\/[a-z0-9-]+/g, (m) => m.startsWith('<'))).toEqual([]);
  });
});

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// N° 21 (audit du 11 déc.) : l'ancien nom « Steammm » traînait dans le nom de l'installeur Windows,
// le README et les liens vers l'ancien dépôt. Le nom visible devient ArcadeX ; ce qui garde la
// mise à jour automatique et les données des installations existantes ne bouge pas.
const root = join(__dirname, '../..');
// Sous Windows, git peut sortir les fichiers avec des fins de ligne CRLF.
const read = (p: string) => readFileSync(join(root, p), 'utf8').replace(/\r\n/g, '\n');
const builder = read('electron-builder.yml');

describe('nom ArcadeX (n° 21)', () => {
  it("l'installeur Windows s'appelle ArcadeX-Setup-<version>.exe", () => {
    const nsis = builder.slice(builder.indexOf('\nnsis:'));
    expect(nsis).toMatch(/\n {2}artifactName: ArcadeX-Setup-\$\{version\}\.\$\{ext\}/);
    expect(builder).not.toMatch(/Steammm-Setup/);
  });

  it('la mise à jour automatique garde le même identifiant et le même dépôt', () => {
    expect(builder).toMatch(/^appId: com\.steammm\.app$/m);
    expect(builder).toMatch(/publish:\n {2}provider: github\n {2}owner: mizou5532\n {2}repo: ArcadeX\n/);
    expect(JSON.parse(read('package.json')).name).toBe('steammm');
  });

  it('la publication vérifie le nouvel installeur sur la release', () => {
    const release = read('.github/workflows/release.yml');
    expect(release).toContain('"ArcadeX-Setup-$VERSION.exe" "ArcadeX-Setup-$VERSION.exe.blockmap" "latest.yml"');
    expect(release).not.toMatch(/Steammm-Setup/);
    expect(read('.github/workflows/build-windows.yml')).not.toMatch(/Steammm-Windows-Installer/);
  });

  it("le README pointe vers le dépôt ArcadeX et l'installeur ArcadeX", () => {
    const readme = read('README.md');
    expect(readme).not.toMatch(/github\.com\/mizou5532\/steammm/i);
    expect(readme).toContain('https://github.com/mizou5532/ArcadeX/releases');
    expect(readme).toContain('ArcadeX-Setup-X.Y.Z.exe');
    expect(readme.split('\n')[0]).toBe('# ArcadeX');
  });
});

import { describe, expect, it } from 'vitest';
import { buildCsp, shouldApplyAppCsp } from '../../src/shared/csp';

describe('Content-Security-Policy (P-3)', () => {
  it('construit une CSP stricte pour Electron en production (pas de script en ligne, images via steammm-img:)', () => {
    const csp = buildCsp({ target: 'electron', includeFrameAncestors: true });
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toContain('unsafe-eval');
    expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/);
    expect(csp).toContain("img-src 'self' steammm-img: data: blob:");
    expect(csp).toContain("font-src 'self' data:");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
  });

  it('construit une CSP pour l’aperçu web sans frame-ancestors dans la balise meta', () => {
    const csp = buildCsp({ target: 'web' });
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("img-src 'self' https: data: blob:");
    expect(csp).not.toContain('frame-ancestors');
  });

  it('n’applique la CSP HTTP qu’aux documents de l’appli, pas aux pages externes (ex. connexion Epic)', () => {
    expect(shouldApplyAppCsp('file:///C:/Program%20Files/ArcadeX/out/renderer/index.html')).toBe(true);
    expect(shouldApplyAppCsp('http://localhost:5173/#/library', 'http://localhost:5173')).toBe(true);
    expect(shouldApplyAppCsp('https://www.epicgames.com/id/login', 'http://localhost:5173')).toBe(false);
    expect(shouldApplyAppCsp('https://store.steampowered.com/app/367520')).toBe(false);
  });
});

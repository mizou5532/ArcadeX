import { describe, expect, it } from 'vitest';
import { isBotCheckPage } from '../../src/server/serveur';

// Vrai journal du serveur (21 déc.) : « page « Just a moment... » · codes 403/200 · 0 réponses JSON ».
describe('serveur maison : page de vérification anti-robots d’Epic', () => {
  it('la reconnaît, pour arrêter Epic tout de suite au lieu d’attendre 18 s par jeu', () => {
    expect(isBotCheckPage('Just a moment...', new Set([403, 200]))).toBe(true);
    expect(isBotCheckPage('Attention Required! | Cloudflare', new Set([403]))).toBe(true);
    expect(isBotCheckPage('', new Set([403]))).toBe(true);
  });

  it('ne confond pas une vraie page de recherche Epic', () => {
    expect(isBotCheckPage('Browse | Epic Games Store', new Set([200]))).toBe(false);
    expect(isBotCheckPage('Browse | Epic Games Store', new Set([403, 200]))).toBe(false);
  });
});

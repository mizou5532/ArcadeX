import { describe, expect, it } from 'vitest';
import { dedupeEditions, editionKey, normalizeOutlierRegulars, titleMatchesQuery, type StoreOffer } from '../../src/shared/store';

const offer = (shop: string, price: number, regular: number, cut: number): StoreOffer => ({ shopId: 1, shop, price, regular, cut, currency: 'CAD', url: 'https://store.steampowered.com/app/1' });

describe('Boutique : éditions, recherche et prix normal', () => {
  it('regroupe les éditions d’un même jeu', () => {
    expect(editionKey('Suicide Squad: Kill the Justice League - Digital Deluxe Edition')).toBe('suicide squad kill the justice league');
    expect(editionKey('Back 4 Blood Ultimate')).toBe('back 4 blood');
    expect(editionKey('The Witcher 3: Wild Hunt - Game of the Year Edition')).toBe('the witcher 3 wild hunt');
    expect(editionKey('Elite Dangerous')).toBe('elite dangerous');
    expect(editionKey('Deluxe Edition')).toBe('deluxe edition');
    expect(editionKey("Game X Collector's Edition")).toBe('game x');
  });

  it('ne garde qu’une carte par jeu, la moins chère, à la place de la première, et se souvient des pages précédentes', () => {
    const g = (title: string, price: number) => ({ title, best: offer('X', price, 10000, 90) });
    const seen = new Map<string, number>();
    const page1 = dedupeEditions([g('Back 4 Blood: Deluxe Edition', 1072), g('Hades', 500), g('Back 4 Blood', 900)], seen);
    expect(page1.map((x) => x.title)).toEqual(['Back 4 Blood', 'Hades']);
    const page2 = dedupeEditions([g('Back 4 Blood Ultimate', 100), g('Celeste', 300)], seen);
    expect(page2.map((x) => x.title)).toEqual(['Celeste']);
  });

  it('la recherche demande que chaque mot tapé commence un mot du titre', () => {
    expect(titleMatchesQuery('Hades II', 'hades')).toBe(true);
    expect(titleMatchesQuery('Cool Shades', 'hades')).toBe(false);
    expect(titleMatchesQuery('Baldurs Gate 3', 'Baldur’s Gate')).toBe(true);
    expect(titleMatchesQuery('The Witcher 3: Wild Hunt', 'witcher 3')).toBe(true);
  });

  it('recalcule le rabais quand une seule boutique annonce un vieux prix normal', () => {
    const out = normalizeOutlierRegulars([offer('GameBillet', 234, 7212, 97), offer('GMG', 239, 2884, 92), offer('Fanatical', 273, 2884, 91), offer('Epic', 287, 2884, 90)]);
    expect(out[0]).toMatchObject({ regular: 2884, cut: 92 });
    expect(out[1]).toMatchObject({ regular: 2884, cut: 92 });
    // Moins de 3 boutiques : on ne touche à rien.
    expect(normalizeOutlierRegulars([offer('A', 234, 7212, 97), offer('B', 239, 2884, 92)])[0].regular).toBe(7212);
  });
});

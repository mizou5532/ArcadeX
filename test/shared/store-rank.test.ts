import { describe, expect, it } from 'vitest';
import {
  dealScore,
  favoriteGenres,
  hiddenGameKey,
  hiddenReason,
  isAdultGame,
  isBigTitle,
  isExtraContent,
  matchesGenres,
} from '../../src/shared/store-rank';
import type { StoreGameSummary } from '../../src/shared/store';

const game = (over: Partial<StoreGameSummary> = {}): StoreGameSummary => ({
  id: 'cs:1',
  title: 'Portal 2',
  best: { shopId: 1, shop: 'Steam', price: 299, regular: 1499, cut: 80, currency: 'CAD', url: 'https://store.steampowered.com/app/620' },
  ...over,
});

describe('Soldes : ménage (choix du 20 déc.)', () => {
  it('jeux pour adultes : classement Steam adulte, ou contenu sexuel en étiquette principale', () => {
    // The Serena Villa Files : descripteurs 1 et 5, « Contenu à caractère sexuel » en 1re étiquette
    expect(isAdultGame([1, 5], [12095, 4486, 9204, 3799])).toBe(true);
    expect(isAdultGame([3], [19])).toBe(true);
    expect(isAdultGame([4], [])).toBe(true);
    // The Witcher 3, Cyberpunk 2077, Baldur's Gate 3 : ces étiquettes plus loin dans la liste → gardés
    expect(isAdultGame([1, 5], [1695, 122, 1742, 4166, 1684, 21, 4182, 6650])).toBe(false);
    expect(isAdultGame([1, 2, 5], [4115, 1695, 6650, 4182])).toBe(false);
    expect(isAdultGame([1, 2, 5], [122, 4747, 6426, 4325, 1742, 12095])).toBe(false);
    expect(isAdultGame(undefined, undefined)).toBe(false);
  });

  it('extensions, packs de pièces, bandes-son et cosmétiques', () => {
    for (const t of ['Hades Original Soundtrack', 'Dying Light 2: Stay Human Digital Extras', 'Battlefield 2042 - 1000 BFC Coins', 'Destiny 2: Season Pass', 'Hogwarts Legacy Deluxe Upgrade', 'Apex Legends Coin Pack', 'Cuphead OST'])
      expect(isExtraContent(t), t).toBe(true);
    for (const t of ['Portal 2', 'Middle-earth: The Shadow Bundle', 'Assassins Creed Valhalla Ragnark Edition', 'Coin Operated', 'Points of Interest', 'Need for Speed Heat Deluxe Edition'])
      expect(isExtraContent(t), t).toBe(false);
    expect(isExtraContent('Un jeu', 4)).toBe(true);
    expect(isExtraContent('Un jeu', 0)).toBe(false);
  });

  it('moins de 500 avis Steam : caché ; avis inconnus : gardé (une donnée inconnue ne vaut pas 0)', () => {
    expect(hiddenReason(game({ reviews: { count: 139, percent: 70 } }))).toBe('few-reviews');
    expect(hiddenReason(game({ reviews: { count: 500, percent: 70 } }))).toBeNull();
    expect(hiddenReason(game())).toBeNull();
    expect(hiddenReason(game({ adult: true, reviews: { count: 9000, percent: 96 } }))).toBe('adult');
    expect(hiddenReason(game({ steamType: 4 }))).toBe('extra');
  });
});

describe('Soldes : connus et bien notés d’abord', () => {
  it('un classique très aimé passe devant un petit jeu au gros rabais', () => {
    const portal = game({ reviews: { count: 394119, percent: 98 }, best: { ...game().best!, cut: 80 } });
    const waltz = game({ title: 'Waltz and Jam', reviews: { count: 509, percent: 93 }, best: { ...game().best!, cut: 44 } });
    const meh = game({ title: 'Jeu tiède', reviews: { count: 50000, percent: 55 }, best: { ...game().best!, cut: 95 } });
    expect(dealScore(portal)).toBeGreaterThan(dealScore(waltz));
    expect(dealScore(portal)).toBeGreaterThan(dealScore(meh));
  });

  it('sans avis connus : une note moyenne, ni en tête ni au fond', () => {
    const unknown = dealScore(game({ reviews: null }));
    expect(unknown).toBeGreaterThan(dealScore(game({ reviews: { count: 800, percent: 60 } })));
    expect(unknown).toBeLessThan(dealScore(game({ reviews: { count: 200000, percent: 95 } })));
  });

  it('gros titres : beaucoup d’avis et bien notés, ou très bonne note de la presse', () => {
    expect(isBigTitle(game({ reviews: { count: 120000, percent: 90 } }))).toBe(true);
    expect(isBigTitle(game({ reviews: { count: 120000, percent: 55 } }))).toBe(false);
    expect(isBigTitle(game({ reviews: { count: 3000, percent: 98 } }))).toBe(false);
    expect(isBigTitle(game({ metacritic: 88 }))).toBe(true);
    expect(isBigTitle(game())).toBe(false);
  });
});

describe('Pour toi : genres de la bibliothèque', () => {
  it('genres français ou anglais, les plus joués d’abord, sans les genres trop larges', () => {
    const lib = [
      { genres: ['Metroidvania', 'Action', 'Indépendant'], playtime: 3120 },
      { genres: ['Roguelite', 'Action', 'Indépendant'], playtime: 5840 },
      { genres: ['RPG', 'Stratégie'], playtime: 4210 },
      { genres: ['Racing'], playtime: 5 },
    ];
    expect(favoriteGenres(lib)).toEqual(['roguelike', 'rpg', 'strategy']);
    expect(favoriteGenres([{ genres: ['Action', 'Aventure'], playtime: 100 }])).toEqual(['action', 'adventure']);
    expect(favoriteGenres([])).toEqual([]);
  });

  it('une solde touche un genre par ses étiquettes Steam', () => {
    expect(matchesGenres(game({ tagIds: [1716, 19] }), ['roguelike'])).toBe(true);
    expect(matchesGenres(game({ tagIds: [699] }), ['roguelike'])).toBe(false);
    expect(matchesGenres(game(), ['roguelike'])).toBe(false);
  });
});

describe('Ne plus me montrer', () => {
  it('toutes les éditions du même jeu partagent la même clé', () => {
    expect(hiddenGameKey('The Serena Villa Files')).toBe(hiddenGameKey('The Serena Villa Files Deluxe Edition'));
    expect(hiddenGameKey('Far Cry 5')).not.toBe(hiddenGameKey('Far Cry 4'));
  });
});

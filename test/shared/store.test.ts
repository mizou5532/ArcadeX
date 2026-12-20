import { describe, expect, it } from 'vitest';
import {
  bestOffer,
  bundleGames,
  bundleWishlistMatches,
  compareOffers,
  computeReminderTime,
  hideOwned,
  isAtHistoryLow,
  isNearHistoryLow,
  normalizeStoreTitle,
  steamFallbackAppId,
  timeLeft,
  type StoreBundle,
  type StoreOffer,
} from '@shared/store';

const offer = (overrides: Partial<StoreOffer> = {}): StoreOffer => ({
  shopId: 61,
  shop: 'Steam',
  price: 2999,
  regular: 5999,
  cut: 50,
  currency: 'CAD',
  url: 'https://store.steampowered.com/app/1',
  ...overrides,
});

describe('logique pure de la Boutique (shared/store)', () => {
  it('normalise les titres sans casse, accents, symboles ni ponctuation', () => {
    expect(normalizeStoreTitle('Baldur’s Gate 3™ — Édition')).toBe('baldur s gate 3 edition');
    expect(normalizeStoreTitle('HADES® II')).toBe('hades ii');
    expect(normalizeStoreTitle('  Hollow   Knight  ')).toBe('hollow knight');
  });

  it('compare et choisit la meilleure offre (moins chère, puis plus gros rabais, puis nom)', () => {
    const a = offer({ shopId: 35, shop: 'GOG', price: 2499, cut: 58 });
    const b = offer({ shopId: 16, shop: 'Fanatical', price: 2499, cut: 60 });
    const c = offer({ shopId: 61, shop: 'Steam', price: 2999, cut: 50 });
    expect([c, a, b].sort(compareOffers).map((o) => o.shop)).toEqual(['Fanatical', 'GOG', 'Steam']);
    expect(bestOffer([c, a, b])?.shop).toBe('Fanatical');
    expect(bestOffer([])).toBeNull();

    // En panne de taux de change : une offre USD ne passe pas faussement devant une offre CAD
    const usdOffer = offer({ shopId: 7, shop: 'GOG', price: 1799, currency: 'USD' });
    const cadSteam = offer({ shopId: 61, shop: 'Steam', price: 2399, currency: 'CAD' });
    expect(bestOffer([usdOffer, cadSteam])?.shop).toBe('Steam');
  });

  it('détecte le plus bas prix historique et la proximité du plus bas (<= 10 %)', () => {
    expect(isAtHistoryLow(1999, 1999)).toBe(true);
    expect(isAtHistoryLow(2040, 1999)).toBe(true); // tolérance de 50 cents
    expect(isAtHistoryLow(2200, 1999)).toBe(false);
    expect(isAtHistoryLow(1999, null)).toBe(false);
    expect(isAtHistoryLow(1999, 0)).toBe(false);

    expect(isNearHistoryLow(2150, 1999)).toBe(true); // ~7,5 % au-dessus
    expect(isNearHistoryLow(1999, 1999)).toBe(false); // déjà au plus bas
    expect(isNearHistoryLow(2500, 1999)).toBe(false); // > 10 %
  });

  it('masque les jeux déjà possédés sur titre normalisé', () => {
    const owned = new Set([normalizeStoreTitle('Hollow Knight™')]);
    const list = [
      { id: '1', title: 'Hollow Knight' },
      { id: '2', title: 'Hades II' },
    ];
    expect(hideOwned(list, owned).map((g) => g.id)).toEqual(['2']);
  });

  it('calcule le temps restant et retourne null si expiré ou invalide', () => {
    const now = Date.parse('2026-12-20T12:00:00Z');
    expect(timeLeft('2026-12-24T20:30:00Z', now)).toEqual({ days: 4, hours: 8, minutes: 30 });
    expect(timeLeft('2026-12-20T11:59:00Z', now)).toBeNull();
    expect(timeLeft('invalide', now)).toBeNull();
    expect(timeLeft(null, now)).toBeNull();
  });

  it('calcule la date de rappel selon la préférence (veille 19:00, 24 h, 6 h, à venir)', () => {
    const now = Date.parse('2026-12-20T10:00:00Z');
    const endsAt = '2026-12-25T16:00:00Z';

    const r24 = computeReminderTime({ endsAt }, '24h', now);
    expect(r24).toBe('2026-12-24T16:00:00.000Z');

    const r6 = computeReminderTime({ endsAt }, '6h', now);
    expect(r6).toBe('2026-12-25T10:00:00.000Z');

    const rEve = computeReminderTime({ endsAt }, 'eve-19', now);
    expect(rEve).not.toBeNull();
    const eveDate = new Date(rEve!);
    expect(eveDate.getHours()).toBe(19);
    expect(eveDate.getMinutes()).toBe(0);

    // Offre qui finit dans 3 h : rappel ramené à 1 h avant la fin
    const soonEnd = new Date(now + 3 * 3600_000).toISOString();
    const rSoon = computeReminderTime({ endsAt: soonEnd }, '24h', now);
    expect(Date.parse(rSoon!)).toBe(Date.parse(soonEnd) - 3600_000);

    // Offre déjà finie → null
    expect(computeReminderTime({ endsAt: '2026-12-19T12:00:00Z' }, '24h', now)).toBeNull();

    // Jeu à venir : alerte à l'ouverture
    expect(computeReminderTime({ startsAt: '2026-12-24T16:00:00Z', upcoming: true }, 'eve-19', now)).toBe(
      '2026-12-24T16:00:00.000Z',
    );
  });

  it('liste les jeux uniques d’un bundle et repère les correspondances de liste de souhaits', () => {
    const b: StoreBundle = {
      id: 'b1',
      title: 'Humble Cozy',
      shop: 'Humble Bundle',
      url: 'https://www.humblebundle.com/games/cozy',
      expiry: null,
      gameCount: 3,
      tiers: [
        { price: 1000, currency: 'CAD', games: [{ id: 'g1', title: 'Stardew Valley' }] },
        {
          price: 1800,
          currency: 'CAD',
          games: [
            { id: 'g1', title: 'Stardew Valley' },
            { id: 'g2', title: 'Dave the Diver' },
            { id: 'g3', title: 'Spiritfarer®' },
          ],
        },
      ],
    };
    expect(bundleGames(b).map((g) => g.id)).toEqual(['g1', 'g2', 'g3']);
    const matches = bundleWishlistMatches(b, [
      { id: 'steam:1', title: 'Spiritfarer' },
      { id: 'steam:2', title: 'Autre jeu', itadId: 'g2' },
    ]);
    expect(matches.map((m) => m.id)).toEqual(['steam:1', 'steam:2']);
  });

  it('reconnaît les identifiants de repli Steam', () => {
    expect(steamFallbackAppId('steam:367520')).toBe('367520');
    expect(steamFallbackAppId('018d937f-5b3a-7383-b044')).toBeNull();
    expect(steamFallbackAppId('steam:abc')).toBeNull();
  });
});

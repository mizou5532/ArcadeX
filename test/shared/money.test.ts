import { describe, expect, it } from 'vitest';
import type { Game } from '../../src/shared/types';
import { computeMoney, formatPrice } from '../../src/shared/money';

const g = (id: string, minutes: number, final: number | null): Game => ({
  id, platform: 'steam', platformId: id, title: id, installed: false, playtimeMinutes: minutes, lastPlayed: null, achievements: null, art: {},
  meta: { genres: [], tags: [], screenshots: [], fetchedAt: '', ...(final === null ? {} : { price: { currency: 'EUR', initial: final, final, discount: 0, ...(final === 0 ? { free: true } : {}) } }) },
  collections: [], favorite: false, update: null,
});

describe('argent (n° 66)', () => {
  it('formate les prix en euros et en dollars canadiens', () => {
    expect(formatPrice({ currency: 'EUR', initial: 1479, final: 1479, discount: 0 }).replace(/\s/g, ' ')).toBe('14,79 €');
    expect(formatPrice({ currency: 'CAD', initial: 1979, final: 1979, discount: 0 }).replace(/\s/g, ' ')).toContain('19,79');
    expect(formatPrice({ currency: 'CAD', initial: 1979, final: 1979, discount: 0 })).toContain('$');
    expect(formatPrice({ currency: 'EUR', initial: 0, final: 0, discount: 0, free: true })).toBe('Gratuit');
    expect(formatPrice(null)).toBe('—');
  });

  it('calcule valeur, coût par heure, jeux qui dorment et meilleurs investissements', () => {
    const m = computeMoney([g('a', 600, 2000), g('b', 60, 3000), g('c', 0, 1000), g('d', 300, 0), g('e', 100, null)]);
    expect(m).toMatchObject({ value: 6000, priced: 3, free: 1, unknown: 1, sleeping: 1000, perHour: 545 });
    expect(m.best.map((x) => x.game.id)).toEqual(['a', 'b']);
    expect(m.worst[0].game.id).toBe('b');
  });

  it('distingue valeur actuelle et total réellement dépensé avec paidPrice (n° 80)', () => {
    const discounted = { ...g('a', 600, 6000), paidPrice: 1500, purchasedAt: '2025-11-28' };
    const gifted = { ...g('b', 120, 4000), paidPrice: 0 };
    const fallback = g('c', 60, 2000);
    const m = computeMoney([discounted, gifted, fallback]);
    expect(m.value).toBe(12000);
    expect(m.spent).toBe(3500);
    expect(m.customPaidCount).toBe(2);
    expect(m.free).toBe(1);
    expect(m.perHour).toBe(Math.round(3500 / 11));
  });
});

describe('prix en anglais', () => {
  it('écrit les prix à l’anglaise et « Free »', async () => {
    const { setLanguage } = await import('@shared/i18n');
    setLanguage('en');
    try {
      expect(formatPrice({ currency: 'CAD', initial: 1979, final: 1979, discount: 0 })).toBe('$19.79');
      expect(formatPrice({ currency: 'EUR', initial: 1479, final: 1479, discount: 0 })).toBe('€14.79');
      expect(formatPrice({ currency: 'CAD', initial: 0, final: 0, discount: 0, free: true })).toBe('Free');
    } finally {
      setLanguage('fr');
    }
  });
});

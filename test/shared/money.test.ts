import { describe, expect, it } from 'vitest';
import type { Game } from '../../src/shared/types';
import { computeMoney, formatPrice } from '../../src/shared/money';

const g = (id: string, minutes: number, final: number | null): Game => ({
  id, platform: 'steam', platformId: id, title: id, installed: false, playtimeMinutes: minutes, lastPlayed: null, achievements: null, art: {},
  meta: { genres: [], tags: [], screenshots: [], fetchedAt: '', ...(final === null ? {} : { price: { currency: 'EUR', initial: final, final, discount: 0, ...(final === 0 ? { free: true } : {}) } }) },
  collections: [], favorite: false, update: null,
});

describe('argent (n° 66)', () => {
  it('formate les prix en euros', () => {
    expect(formatPrice({ currency: 'EUR', initial: 1479, final: 1479, discount: 0 }).replace(/\s/g, ' ')).toBe('14,79 €');
    expect(formatPrice({ currency: 'EUR', initial: 0, final: 0, discount: 0, free: true })).toBe('Gratuit');
    expect(formatPrice(null)).toBe('—');
  });

  it('calcule valeur, coût par heure, jeux qui dorment et meilleurs investissements', () => {
    const m = computeMoney([g('a', 600, 2000), g('b', 60, 3000), g('c', 0, 1000), g('d', 300, 0), g('e', 100, null)]);
    expect(m).toMatchObject({ value: 6000, priced: 3, free: 1, unknown: 1, sleeping: 1000, perHour: 545 });
    expect(m.best.map((x) => x.game.id)).toEqual(['a', 'b']);
    expect(m.worst[0].game.id).toBe('b');
  });
});

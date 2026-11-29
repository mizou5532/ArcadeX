import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getSteamSpecials, parseSteamSpecials, resetSteamSpecialsCache } from '../../../src/main/steam/specials';

beforeEach(() => resetSteamSpecialsCache());

describe('offres spéciales Steam en CAD (n° 82)', () => {
  it('extrait, déduplique et trie les offres par rabais décroissant en CAD', () => {
    const raw = {
      specials: {
        items: [
          { id: 10, name: 'Jeu A', discount_percent: 50, original_price: 4000, final_price: 2000, currency: 'CAD', header_image: 'https://cdn.example/a.jpg' },
          { id: 20, name: 'Jeu B', discount_percent: 80, original_price: 5000, final_price: 1000, currency: 'CAD' },
          { id: 20, name: 'Jeu B doublon', discount_percent: 80, original_price: 5000, final_price: 1000, currency: 'CAD' },
          { id: 30, name: 'Pas en promo', discount_percent: 0, original_price: 3000, final_price: 3000, currency: 'CAD' },
        ],
      },
    };
    const deals = parseSteamSpecials(raw);
    expect(deals.map((d) => ({ id: d.id, discount: d.price.discount, currency: d.price.currency }))).toEqual([
      { id: '20', discount: 80, currency: 'CAD' },
      { id: '10', discount: 50, currency: 'CAD' },
    ]);
  });

  it('met en cache 6 h (rafraîchi au lancement seulement)', async () => {
    const fetchFn = vi.fn(async () => ({
      specials: {
        items: [{ id: 10, name: 'Jeu A', discount_percent: 75, original_price: 4000, final_price: 1000, currency: 'CAD' }],
      },
    }));
    const t0 = Date.parse('2026-11-29T12:00:00Z');
    const r1 = await getSteamSpecials(t0, fetchFn as never);
    const r2 = await getSteamSpecials(t0 + 60_000, fetchFn as never);
    expect(r1).toEqual(r2);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
});

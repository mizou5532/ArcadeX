import { describe, expect, it } from 'vitest';
import { parseEpicFreeGames } from '../../../src/main/epic/free-games';

describe('parseEpicFreeGames (n° 48 et 84)', () => {
  const now = Date.parse('2026-11-28T12:00:00Z');

  it('extrait les jeux gratuits actifs puis les prochains jeux gratuits triés par date de début', () => {
    const raw = {
      data: {
        Catalog: {
          searchStore: {
            elements: [
              {
                id: 'g3',
                title: 'Offre plus lointaine',
                productSlug: 'far-future',
                price: { totalPrice: { discountPrice: 2499, originalPrice: 2499 } },
                promotions: {
                  upcomingPromotionalOffers: [
                    {
                      promotionalOffers: [
                        {
                          startDate: '2026-12-10T16:00:00Z',
                          endDate: '2026-12-17T16:00:00Z',
                          discountSetting: { discountPercentage: 0 },
                        },
                      ],
                    },
                  ],
                },
              },
              {
                id: 'g1',
                title: 'Control',
                productSlug: 'control/home',
                keyImages: [
                  { type: 'Thumbnail', url: 'https://cdn.example/thumb.jpg' },
                  { type: 'OfferImageWide', url: 'https://cdn.example/wide.jpg' },
                ],
                price: { totalPrice: { discountPrice: 0, originalPrice: 2999 } },
                promotions: {
                  promotionalOffers: [
                    {
                      promotionalOffers: [
                        {
                          startDate: '2026-11-26T16:00:00Z',
                          endDate: '2026-12-03T16:00:00Z',
                          discountSetting: { discountPercentage: 0 },
                        },
                      ],
                    },
                  ],
                },
              },
              {
                id: 'g2',
                title: 'Offre future',
                productSlug: 'future',
                price: { totalPrice: { discountPrice: 1999, originalPrice: 1999 } },
                promotions: {
                  upcomingPromotionalOffers: [
                    {
                      promotionalOffers: [
                        {
                          startDate: '2026-12-03T16:00:00Z',
                          endDate: '2026-12-10T16:00:00Z',
                          discountSetting: { discountPercentage: 0 },
                        },
                      ],
                    },
                  ],
                },
              },
              {
                id: 'g-not-free',
                title: 'Simple promo -50%',
                productSlug: 'half-off',
                price: { totalPrice: { discountPrice: 999, originalPrice: 1999 } },
                promotions: {
                  upcomingPromotionalOffers: [
                    {
                      promotionalOffers: [
                        {
                          startDate: '2026-12-03T16:00:00Z',
                          endDate: '2026-12-10T16:00:00Z',
                          discountSetting: { discountPercentage: 50 },
                        },
                      ],
                    },
                  ],
                },
              },
            ],
          },
        },
      },
    };

    expect(parseEpicFreeGames(raw, now)).toEqual([
      {
        id: 'g1',
        title: 'Control',
        image: 'https://cdn.example/wide.jpg',
        url: 'https://store.epicgames.com/fr/p/control',
        startsAt: '2026-11-26T16:00:00Z',
        endsAt: '2026-12-03T16:00:00Z',
      },
      {
        id: 'g2',
        title: 'Offre future',
        url: 'https://store.epicgames.com/fr/p/future',
        startsAt: '2026-12-03T16:00:00Z',
        endsAt: '2026-12-10T16:00:00Z',
        upcoming: true,
      },
      {
        id: 'g3',
        title: 'Offre plus lointaine',
        url: 'https://store.epicgames.com/fr/p/far-future',
        startsAt: '2026-12-10T16:00:00Z',
        endsAt: '2026-12-17T16:00:00Z',
        upcoming: true,
      },
    ]);
  });
});

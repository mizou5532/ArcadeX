import { describe, expect, it } from 'vitest';
import { parseEpicFreeGames } from '../../../src/main/epic/free-games';

describe('parseEpicFreeGames (n° 48)', () => {
  const now = Date.parse('2026-11-28T12:00:00Z');

  it('extrait uniquement les jeux gratuits actifs cette semaine avec image et lien Epic', () => {
    const raw = {
      data: {
        Catalog: {
          searchStore: {
            elements: [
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
                  promotionalOffers: [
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
        endsAt: '2026-12-03T16:00:00Z',
      },
    ]);
  });
});

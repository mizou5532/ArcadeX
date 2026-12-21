import { describe, expect, it } from 'vitest';
import { applyEpicPrices, epicCurrencies, epicSearchKeywords, isFreshFeed, matchEpicPrice, parseEpicSearch, type FeedEpicPrices } from '../../src/shared/store-feed';
import type { StoreOffer } from '../../src/shared/store';

// Forme d'une réponse « searchStore » de la boutique Epic (abrégée).
const epicResponse = (currency = 'CAD') => ({
  data: {
    Catalog: {
      searchStore: {
        elements: [
          {
            title: 'Need for Speed™ Heat Deluxe Edition',
            productSlug: null,
            urlSlug: 'nfs-heat-deluxe-1a2b3c',
            catalogNs: { mappings: [{ pageSlug: 'need-for-speed-heat', pageType: 'productHome' }] },
            price: { totalPrice: { discountPrice: 449, originalPrice: 8999, currencyCode: currency } },
          },
          {
            title: 'Need for Speed™ Heat',
            catalogNs: { mappings: [] },
            offerMappings: [{ pageSlug: 'need-for-speed-heat-standard', pageType: 'offer' }],
            price: { totalPrice: { discountPrice: 349, originalPrice: 6999, currencyCode: currency } },
          },
          { title: 'Sans prix', urlSlug: 'x', price: null },
          { title: 'Lien piégé', productSlug: '../../evil', price: { totalPrice: { discountPrice: 1, originalPrice: 2, currencyCode: currency } } },
        ],
      },
    },
  },
});

describe('Serveur maison : prix Epic lus dans la page de recherche', () => {
  it('trouve aussi les jeux dans les données que la page embarque (autre forme que la réponse GraphQL)', () => {
    const embedded = { queries: [{ state: { data: { Catalog: { searchStore: epicResponse().data.Catalog.searchStore } } } }] };
    expect(parseEpicSearch(embedded).map((p) => p.title)).toEqual(['Need for Speed™ Heat Deluxe Edition', 'Need for Speed™ Heat']);
    expect(parseEpicSearch(JSON.parse(JSON.stringify([embedded, embedded])))).toHaveLength(4);
  });

  it('dit quelles monnaies Epic a renvoyées (pour comprendre un passage sans prix)', () => {
    expect(epicCurrencies(epicResponse('USD'))).toEqual(['USD']);
    expect(epicCurrencies({ nothing: true })).toEqual([]);
  });

  it('garde le titre, le prix en solde, le prix normal et le lien de la fiche Epic', () => {
    const list = parseEpicSearch(epicResponse());
    expect(list).toHaveLength(2);
    expect(list[0]).toEqual({
      title: 'Need for Speed™ Heat Deluxe Edition',
      price: 449,
      regular: 8999,
      cut: 95,
      currency: 'CAD',
      url: 'https://store.epicgames.com/en-CA/p/need-for-speed-heat',
    });
    expect(list[1].url).toBe('https://store.epicgames.com/en-CA/p/need-for-speed-heat-standard');
  });

  it('un autre pays que le Canada ne donne aucun prix ; réponse vide ou cassée : rien', () => {
    expect(parseEpicSearch(epicResponse('USD'))).toEqual([]);
    expect(parseEpicSearch(null)).toEqual([]);
    expect(parseEpicSearch({ data: {} })).toEqual([]);
  });

  it('associe la bonne édition, jamais une autre', () => {
    const list = parseEpicSearch(epicResponse());
    expect(matchEpicPrice(list, 'Need for Speed Heat Deluxe Edition')?.price).toBe(449);
    expect(matchEpicPrice(list, 'Need for Speed Heat')?.price).toBe(349);
    expect(matchEpicPrice(list, 'Need for Speed Unbound')).toBeNull();
    expect(epicSearchKeywords('Need for Speed Heat Deluxe Edition')).toBe('need for speed heat');
  });
});

describe('Appli : vrais prix Epic du serveur maison', () => {
  const prices: FeedEpicPrices = {
    format: 1,
    updatedAt: new Date().toISOString(),
    prices: { 'need for speed heat deluxe edition': { title: 'Need for Speed™ Heat Deluxe Edition', price: 449, regular: 8999, cut: 95, currency: 'CAD', url: 'https://store.epicgames.com/en-CA/p/need-for-speed-heat' } },
  };
  const epic: StoreOffer = { shopId: 25, shop: 'Epic Games Store', price: 490, regular: 9798, cut: 95, currency: 'CAD', url: 'https://www.cheapshark.com/redirect?dealID=x', estimated: true };
  const steam: StoreOffer = { shopId: 1, shop: 'Steam', price: 899, regular: 8999, cut: 90, currency: 'CAD', url: 'https://store.steampowered.com/app/1222680' };

  it('remplace l’offre Epic estimée par le vrai prix, qui passe devant s’il est moins cher', () => {
    const out = applyEpicPrices([steam, epic], 'Need for Speed Heat Deluxe Edition', prices);
    expect(out[0]).toEqual({ shopId: 25, shop: 'Epic Games Store', price: 449, regular: 8999, cut: 95, currency: 'CAD', url: 'https://store.epicgames.com/en-CA/p/need-for-speed-heat' });
    expect(out[1]).toBe(steam);
  });

  it('sans serveur, ou pour un autre jeu : toujours « Voir le prix », qui mène à la recherche Epic', () => {
    // Le lien CheapShark menait parfois à une fiche Epic disparue (« Page not found », EA SPORTS FC 26, 21 déc.).
    const search = (q: string) => `https://store.epicgames.com/en-CA/browse?q=${encodeURIComponent(q)}&sortBy=relevancy&sortDir=DESC`;
    expect(applyEpicPrices([epic], 'Need for Speed Heat Deluxe Edition', null)).toEqual([{ ...epic, url: search('Need for Speed Heat Deluxe Edition') }]);
    expect(applyEpicPrices([epic], 'Need for Speed Unbound', prices)).toEqual([{ ...epic, url: search('Need for Speed Unbound') }]);
    expect(applyEpicPrices([{ ...epic, edition: 'EA SPORTS FC™ 26 Standard Edition' }], 'EA SPORTS FC 26', null)[0].url).toBe(search('EA SPORTS FC 26 Standard Edition'));
    // Un prix exact (pas estimé) garde son lien.
    expect(applyEpicPrices([steam], 'X', null)).toEqual([steam]);
  });

  it('un serveur arrêté depuis plus de 8 h n’est plus suivi', () => {
    const now = Date.parse('2026-12-20T20:00:00Z');
    expect(isFreshFeed('2026-12-20T17:00:00Z', now)).toBe(true);
    expect(isFreshFeed('2026-12-20T11:00:00Z', now)).toBe(false);
    expect(isFreshFeed('2026-12-21T20:00:00Z', now)).toBe(false);
    expect(isFreshFeed(undefined, now)).toBe(false);
  });
});

import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StoreService, type StoreServiceDeps } from '../../src/main/store-service';
import {
  matchMicrosoftProduct,
  microsoftProductUrl,
  microsoftProductsUrl,
  microsoftSearchUrl,
  parseMicrosoftProducts,
  parseMicrosoftSearch,
} from '../../src/main/store-public';
import type { GameMeta } from '../../src/shared/types';

/**
 * Microsoft Store PC : vrais prix canadiens (catalogue public displaycatalog, sans clé).
 * Réponses réelles du 21 déc. 2026, raccourcies : Forza Horizon 5 (vendu sur PC) et Battlefield V
 * (Definitive Edition vendue pour la console seulement au Canada).
 */
const fixture = (name: string): unknown => JSON.parse(readFileSync(path.join(__dirname, '../fixtures/store', name), 'utf8'));
const searchFh5 = fixture('microsoft-search-forza-horizon-5.json');
const productsFh5 = fixture('microsoft-products-forza-horizon-5.json');
const searchBf5 = fixture('microsoft-search-battlefield-v.json');
const productsBf5 = fixture('microsoft-products-battlefield-v.json');
/** 21 déc. 2026 : les soldes des fixtures (13 nov. → 7 janv.) sont en cours. */
const NOW = Date.parse('2026-12-21T12:00:00Z');

describe('Microsoft Store : lecture du catalogue public', () => {
  it('adresses : recherche et détails au Canada, page produit Xbox seulement pour un vrai identifiant', () => {
    expect(microsoftSearchUrl('Forza Horizon 5')).toBe(
      'https://displaycatalog.mp.microsoft.com/v7.0/productFamilies/autosuggest?market=CA&languages=en-CA&query=Forza%20Horizon%205&productFamilyNames=Games&mediaType=games',
    );
    expect(microsoftProductsUrl(['9NKX70BBCDRN', 'pas-un-id', '9P1HX37NMJLT'])).toBe(
      'https://displaycatalog.mp.microsoft.com/v7.0/products?bigIds=9NKX70BBCDRN,9P1HX37NMJLT&market=CA&languages=en-CA',
    );
    expect(microsoftProductUrl('9NKX70BBCDRN')).toBe('https://www.xbox.com/en-CA/games/store/p/9NKX70BBCDRN');
    expect(microsoftProductUrl('../evil')).toBeNull();
  });

  it('recherche : garde les éditions du jeu, écarte extensions, objets, lots et autres jeux', () => {
    const hits = parseMicrosoftSearch(searchFh5, ['Forza Horizon 5']).map((h) => h.title);
    expect(hits).toEqual(['Forza Horizon 5 Premium Edition', 'Forza Horizon 5 Deluxe Edition', 'Forza Horizon 5 Standard Edition', 'Forza Horizon 5']);
    // Durable (« Starter Pack ») et Consumable écartés : seule la Definitive Edition reste
    expect(parseMicrosoftSearch(searchBf5, ['Battlefield V']).map((h) => h.id)).toEqual(['9N442DM2MD6F']);
    // Suite ou autre jeu : rien
    expect(parseMicrosoftSearch(searchFh5, ['Forza Horizon 4'])).toEqual([]);
    expect(parseMicrosoftSearch(null, ['Forza Horizon 5'])).toEqual([]);
  });

  it('jeu achetable sur PC : prix public en CAD, sans les prix réservés aux abonnés ni les offres à 0 $', () => {
    const prods = parseMicrosoftProducts(productsFh5, NOW);
    expect(prods).toEqual([
      { id: '9NKX70BBCDRN', title: 'Forza Horizon 5 Standard Edition', price: 3199, regular: 7999, url: 'https://www.xbox.com/en-CA/games/store/p/9NKX70BBCDRN' },
      { id: '9P1HX37NMJLT', title: 'Forza Horizon 5 Deluxe Edition', price: 3999, regular: 9999, url: 'https://www.xbox.com/en-CA/games/store/p/9P1HX37NMJLT' },
    ]);
    // « Forza Horizon 5 » tout court n'est pas achetable (aucun « Purchase ») : absent
  });

  it('jeu vendu pour la console seulement : aucun prix PC', () => {
    expect(parseMicrosoftProducts(productsBf5, NOW)).toEqual([]);
  });

  it('solde terminée : l’offre n’est plus comptée', () => {
    expect(parseMicrosoftProducts(productsFh5, Date.parse('2027-02-01T00:00:00Z'))).toEqual([]);
  });

  it('vrai jeu gratuit (prix normal 0 $) gardé ; extension « Durable » jamais demandée', () => {
    const free = {
      Products: [
        {
          ProductId: '9NBLGGH4R315',
          LocalizedProperties: [{ ProductTitle: 'Jeu Gratuit' }],
          DisplaySkuAvailabilities: [
            {
              Sku: { Properties: { IsTrial: false } },
              Availabilities: [
                {
                  Actions: ['Details', 'Purchase'],
                  Conditions: { ClientConditions: { AllowedPlatforms: [{ PlatformName: 'Windows.Desktop' }] } },
                  OrderManagementData: { Price: { CurrencyCode: 'CAD', ListPrice: 0, MSRP: 0 } },
                },
              ],
            },
          ],
        },
      ],
    };
    expect(parseMicrosoftProducts(free, NOW)).toMatchObject([{ price: 0, regular: 0 }]);
    const addon = { Results: [{ Products: [{ ProductId: 'C5FD2W60G362', Title: 'Jeu Gratuit Starter Pack', Type: 'Durable' }] }] };
    expect(parseMicrosoftSearch(addon, ['Jeu Gratuit Starter Pack'])).toEqual([]);
  });

  it('correspondance : « Standard Edition » vaut le jeu, autre édition nommée, jamais une suite', () => {
    const prods = parseMicrosoftProducts(productsFh5, NOW);
    expect(matchMicrosoftProduct(prods, 'Forza Horizon 5')).toEqual({
      price: 3199,
      regular: 7999,
      cut: 60,
      currency: 'CAD',
      url: 'https://www.xbox.com/en-CA/games/store/p/9NKX70BBCDRN',
      title: 'Forza Horizon 5',
    });
    expect(matchMicrosoftProduct(prods, 'Forza Horizon 5 Deluxe Edition')).toMatchObject({ price: 3999, title: 'Forza Horizon 5 Deluxe Edition' });
    // Premium pas achetable dans la fixture : l'édition la moins chère du même jeu, avec son nom
    expect(matchMicrosoftProduct(prods, 'Forza Horizon 5 Ultimate Edition')).toMatchObject({ price: 3199, title: 'Forza Horizon 5 Standard Edition' });
    expect(matchMicrosoftProduct(prods, 'Forza Horizon 4')).toBeNull();
    expect(matchMicrosoftProduct(prods, 'Forza Horizon')).toBeNull();
  });
});

// ---- Service : la fiche ajoute Microsoft Store au vrai prix PC --------------------------------------

const dirs: string[] = [];
afterEach(async () => {
  for (const d of dirs.splice(0)) await rm(d, { recursive: true, force: true });
});

const STORES = [
  { storeID: '1', storeName: 'Steam', isActive: 1 },
  { storeID: '25', storeName: 'Epic Games Store', isActive: 1 },
];

const steamMeta = (name: string, final: number): GameMeta => ({
  name,
  genres: [],
  tags: [],
  screenshots: [],
  price: { currency: 'CAD', initial: 7999, final, discount: 0 },
  fetchedAt: '2026-12-21T12:00:00Z',
});

async function makeService(o: { title: string; microsoft: (url: string) => Promise<unknown> }) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'arcadex-store-ms-'));
  dirs.push(dir);
  const get = vi.fn(async (url: string) => {
    if (url.includes('/api/1.0/stores')) return STORES;
    if (url.includes('/api/1.0/games?ids=')) {
      return { '70': { info: { title: o.title, steamAppID: '1551360' }, deals: [{ storeID: '1', dealID: 'steamFh5Deal', price: '30.00', retailPrice: '60.00', savings: '50' }] } };
    }
    if (url.startsWith('https://displaycatalog.mp.microsoft.com/')) return o.microsoft(url);
    return [];
  });
  const deps: StoreServiceDeps = {
    cacheFile: path.join(dir, 'store.json'),
    apiKey: async () => undefined,
    usdToCad: async () => 1.4,
    ownedTitles: async () => [],
    ownedAppIds: async () => [],
    friends: async () => null,
    epicFree: async () => [],
    steamSpecials: async () => [],
    steamPrices: async () => new Map(),
    steamDetails: async () => steamMeta(o.title, 3599),
    get: get as never,
    now: () => NOW,
  };
  return { svc: new StoreService(deps), get };
}

describe('Boutique : fiche express', () => {
  it('répond sans attendre les autres boutiques (Microsoft qui ne répond jamais) : prix Steam seulement, marquée partielle', async () => {
    const { svc, get } = await makeService({ title: 'Forza Horizon 5', microsoft: () => new Promise(() => {}) });
    const t0 = Date.now();
    const quick = await svc.details('cs:70', { quick: true });
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(quick).toMatchObject({ status: 'ok', title: 'Forza Horizon 5', partial: true, appId: '1551360' });
    expect(quick.offers.map((o) => [o.shop, o.price])).toEqual([['Steam', 3599]]);
    expect(get.mock.calls.some((c) => (c[0] as string).includes('displaycatalog'))).toBe(false);
  });

  it('la fiche complète, elle, n’est pas marquée partielle', async () => {
    const { svc } = await makeService({ title: 'Forza Horizon 5', microsoft: async (url) => (url.includes('/autosuggest') ? searchFh5 : productsFh5) });
    const full = await svc.details('cs:70');
    expect(full.partial).toBeUndefined();
    expect(full.offers.map((o) => o.shop)).toContain('Microsoft Store');
  });
});

describe('Boutique : fiche avec le prix Microsoft Store PC', () => {
  it('jeu vendu sur PC : ajoute Microsoft Store au vrai prix CAD (1 recherche + 1 appel de détails)', async () => {
    const { svc, get } = await makeService({
      title: 'Forza Horizon 5',
      microsoft: async (url) => (url.includes('/autosuggest') ? searchFh5 : productsFh5),
    });
    const detail = await svc.details('cs:70');
    expect(detail.offers.map((o) => [o.shop, o.price])).toEqual([
      ['Microsoft Store', 3199],
      ['Steam', 3599],
    ]);
    expect(detail.offers[0]).toMatchObject({ shopId: 48, regular: 7999, cut: 60, currency: 'CAD', url: 'https://www.xbox.com/en-CA/games/store/p/9NKX70BBCDRN' });
    expect(detail.offers[0].edition).toBeUndefined();
    expect(detail.offers[0].estimated).toBeUndefined();
    const msCalls = get.mock.calls.map((c) => c[0] as string).filter((u) => u.includes('displaycatalog'));
    expect(msCalls).toHaveLength(2);
    // Gardé en cache : une 2e ouverture ne redemande rien à Microsoft
    await svc.details('cs:70');
    expect(get.mock.calls.filter((c) => (c[0] as string).includes('displaycatalog'))).toHaveLength(2);
  });

  it('autre édition seulement : gardée avec son nom', async () => {
    const { svc } = await makeService({
      title: 'Forza Horizon 5 Ultimate Edition',
      microsoft: async (url) => (url.includes('/autosuggest') ? searchFh5 : productsFh5),
    });
    const detail = await svc.details('cs:70');
    expect(detail.offers.find((o) => o.shop === 'Microsoft Store')).toMatchObject({ price: 3199, edition: 'Forza Horizon 5 Standard Edition' });
  });

  it('jeu vendu pour la console seulement (Battlefield V) : pas de ligne Microsoft', async () => {
    const { svc } = await makeService({
      title: 'Battlefield V',
      microsoft: async (url) => (url.includes('/autosuggest') ? searchBf5 : productsBf5),
    });
    const detail = await svc.details('cs:70');
    expect(detail.offers.map((o) => o.shop)).toEqual(['Steam']);
  });

  it('Microsoft en panne ou trop lent : la fiche s’affiche quand même, sans Microsoft', async () => {
    const { svc } = await makeService({
      title: 'Forza Horizon 5',
      microsoft: async () => {
        throw new Error('réseau coupé');
      },
    });
    const detail = await svc.details('cs:70');
    expect(detail.status).toBe('ok');
    expect(detail.offers.map((o) => o.shop)).toEqual(['Steam']);

    // Microsoft ne répond jamais : la fiche arrive quand même (limite de 4 s)
    const slow = await makeService({ title: 'Forza Horizon 5', microsoft: () => new Promise(() => {}) });
    const t0 = Date.now();
    const late = await slow.svc.details('cs:70');
    expect(Date.now() - t0).toBeLessThan(6000);
    expect(late.offers.map((o) => o.shop)).toEqual(['Steam']);
  }, 10_000);
});

import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  betterStoreArt,
  msArtProductsUrl,
  msArtSearchUrl,
  parseMsArtProducts,
  parseMsArtSearch,
  storeArtScore,
  upgradeStoreImage,
} from '../../src/main/store-art';
import { parseCheapSharkDeals, parseSteamItems, steamItemsUrl } from '../../src/main/store-public';
import { StoreService, type StoreServiceDeps } from '../../src/main/store-service';
import { WishlistService } from '../../src/main/wishlist-service';
import type { Price } from '../../src/shared/types';

const dirs: string[] = [];
afterEach(async () => {
  for (const d of dirs.splice(0)) await rm(d, { recursive: true, force: true });
});

// Vraies adresses vues chez CheapShark le 21 déc. 2026.
const STEAM_OLD = 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/550/capsule_231x87.jpg?t=1772742214';
const STEAM_HASHED = 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/620/bd23943dcd0280aa2cdc066e2f86d2185cfd4cce/capsule_231x87.jpg?t=1790187113';
const GOG_TILE = 'https://images.gog-statics.com/3835cdf37b0927a05d44a7a7972d6828345afbc04f270914ab361350cbc2ad2d_product_tile_117h.webp';
const UBI = 'https://store.ubisoft.com/dw/image/v2/ABBS_PRD/on/demandware.static/-/Sites-masterCatalog/default/dw8a5d2786/images/large/659ea86929c01c38968dce15.jpg?sw=197&sh=261&sm=fit';
const GMG = 'https://images.greenmangaming.com/42a903dfb6c94863b08bdf5e8379f949/ccab16f42c1c438b856751d5489bec61.jpg';
const GAMERSGATE = 'https://sttc.gamersgate.com/images/product/remnant-ii-ultimate-edition/cover-180-7b7111.jpg';
const EPIC_TALL = 'https://cdn2.unrealengine.com/egs-battlefield2042eliteedition-dice-editions-s2-1200x1600-ba446511ada9.jpg';
const EPIC_WIDE = 'https://cdn1.epicgames.com/offer/abc/EGS_Game_Studio_S1_2560x1440-1234';
const MS_ART = 'https://store-images.s-microsoft.com/image/apps.50837.14335040691238971.69596c0b-00e0-49eb-a6ce-2535ef602b5e.87a90dd1-e52d-4335-9d9b-f8837efca002';

describe('Images de la Boutique : vignettes agrandies', () => {
  it('vieille capsule Steam 231 × 87 → en-tête 460 × 215 du même dossier', () => {
    expect(upgradeStoreImage(STEAM_OLD)).toBe('https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/550/header.jpg');
  });

  it('capsule Steam dans un dossier « haché » : laissée telle quelle (l’en-tête a une autre empreinte)', () => {
    expect(upgradeStoreImage(STEAM_HASHED)).toBe(STEAM_HASHED);
  });

  it('tuile GOG 117 px → image GOG de 639 px', () => {
    expect(upgradeStoreImage(GOG_TILE)).toBe(
      'https://images.gog-statics.com/3835cdf37b0927a05d44a7a7972d6828345afbc04f270914ab361350cbc2ad2d_product_card_v2_mobile_slider_639.jpg',
    );
    const big = 'https://images.gog-statics.com/3835cdf37b0927a05d44a7a7972d6828345afbc04f270914ab361350cbc2ad2d.jpg';
    expect(upgradeStoreImage(big)).toBe(big);
  });

  it('jaquette Ubisoft 197 px → 600 px, même proportion', () => {
    const up = new URL(upgradeStoreImage(UBI));
    expect(up.searchParams.get('sw')).toBe('600');
    expect(up.searchParams.get('sh')).toBe('795');
    expect(up.searchParams.get('sm')).toBe('fit');
    expect(up.pathname).toBe(new URL(UBI).pathname);
  });

  it('autres adresses : inchangées', () => {
    expect(upgradeStoreImage(GMG)).toBe(GMG);
    expect(upgradeStoreImage('https://example.com/a_product_tile_117h.webp')).toBe('https://example.com/a_product_tile_117h.webp');
  });
});

describe('Images de la Boutique : note d’une image', () => {
  it('petites vignettes = 1, portrait = 2, grande en paysage = 3, rien ou hôte refusé = 0', () => {
    expect(storeArtScore(undefined)).toBe(0);
    expect(storeArtScore('https://evil.example.com/x.jpg')).toBe(0);
    expect(storeArtScore(STEAM_HASHED)).toBe(1);
    expect(storeArtScore('https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/391220/d811b86e2960ea42903774f4ec447d79494e8ef4/capsule_231x87_alt_assets_0.jpg?t=1792675385')).toBe(1);
    expect(storeArtScore(GMG)).toBe(1);
    expect(storeArtScore(GAMERSGATE)).toBe(1);
    expect(storeArtScore(GOG_TILE)).toBe(1);
    expect(storeArtScore(UBI)).toBe(1);
    expect(storeArtScore(upgradeStoreImage(UBI))).toBe(2);
    expect(storeArtScore(EPIC_TALL)).toBe(2);
    expect(storeArtScore(EPIC_WIDE)).toBe(3);
    expect(storeArtScore(upgradeStoreImage(GOG_TILE))).toBe(3);
    expect(storeArtScore('https://cdn.cloudflare.steamstatic.com/steam/apps/620/header.jpg')).toBe(3);
    expect(storeArtScore(`${MS_ART}?w=640`)).toBe(3);
  });

  it('garde la meilleure des deux (la première si égalité)', () => {
    expect(betterStoreArt(GMG, EPIC_TALL)).toBe(EPIC_TALL);
    expect(betterStoreArt(EPIC_WIDE, EPIC_TALL)).toBe(EPIC_WIDE);
    expect(betterStoreArt(undefined, GMG)).toBe(GMG);
    expect(betterStoreArt(GMG, 'https://evil.example.com/x.jpg')).toBe(GMG);
  });
});

describe('Images de la Boutique : catalogue Microsoft', () => {
  const search = {
    Results: [
      { Products: [{ ProductId: '9NP42RG7LBGL', Type: 'Game', Title: 'Alan Wake 2 Deluxe Edition' }] },
      { Products: [{ ProductId: '9PNZH065X7PV', Type: 'Game', Title: 'Alan Wake 2' }] },
      { Products: [{ ProductId: '9MTH1ZT0GK9H', Type: 'Durable', Title: 'Alan Wake 2 Deluxe Upgrade' }] },
      { Products: [{ ProductId: '9NBLGGH4R315', Type: 'Game', Title: 'Alan Wake Remastered' }] },
    ],
  };

  it('trouve le jeu cherché (l’édition standard d’abord), jamais une extension ni un autre jeu', () => {
    expect(parseMsArtSearch(search, 'Alan Wake 2')).toBe('9PNZH065X7PV');
    expect(parseMsArtSearch(search, 'alan wake 2')).toBe('9PNZH065X7PV');
    expect(parseMsArtSearch({ Results: [search.Results[0]] }, 'Alan Wake 2')).toBe('9NP42RG7LBGL');
    expect(parseMsArtSearch({ Results: [search.Results[2], search.Results[3]] }, 'Alan Wake 2')).toBeNull();
    expect(parseMsArtSearch(null, 'Alan Wake 2')).toBeNull();
    expect(parseMsArtSearch({ Results: [{ Products: [{ ProductId: 'bad id', Type: 'Game', Title: 'Alan Wake 2' }] }] }, 'Alan Wake 2')).toBeNull();
  });

  it('prend la grande image en paysage avec le titre, réduite à 640 px', () => {
    const raw = {
      Products: [
        {
          ProductId: '9PNZH065X7PV',
          LocalizedProperties: [
            {
              Images: [
                { ImagePurpose: 'Logo', Uri: '//store-images.s-microsoft.com/image/apps.1.logo' },
                { ImagePurpose: 'BoxArt', Uri: '//store-images.s-microsoft.com/image/apps.2.box' },
                { ImagePurpose: 'TitledHeroArt', Uri: MS_ART.replace('https:', '') },
              ],
            },
          ],
        },
        { ProductId: '9NP42RG7LBGL', LocalizedProperties: [{ Images: [{ ImagePurpose: 'BoxArt', Uri: '//store-images.s-microsoft.com/image/apps.3.box' }] }] },
        // Hôte inconnu : refusé.
        { ProductId: '9NBLGGH4R315', LocalizedProperties: [{ Images: [{ ImagePurpose: 'TitledHeroArt', Uri: 'https://evil.example.com/image/x' }] }] },
      ],
    };
    const map = parseMsArtProducts(raw);
    expect(map.get('9PNZH065X7PV')).toBe(`${MS_ART}?w=640`);
    expect(map.get('9NP42RG7LBGL')).toBe('https://store-images.s-microsoft.com/image/apps.3.box?w=640');
    expect(map.has('9NBLGGH4R315')).toBe(false);
    expect(parseMsArtProducts(undefined).size).toBe(0);
  });

  it('adresses : marché canadien, identifiants valides seulement', () => {
    expect(msArtSearchUrl('Alan Wake 2')).toContain('market=CA');
    expect(msArtSearchUrl('Alan Wake 2')).toContain('query=Alan%20Wake%202');
    expect(msArtProductsUrl(['9PNZH065X7PV', 'x&y=1'])).toBe('https://displaycatalog.mp.microsoft.com/v7.0/products?bigIds=9PNZH065X7PV&market=CA&languages=en-CA');
  });
});

describe('Images de la Boutique : Steam et CheapShark', () => {
  it('Steam donne la vraie adresse de l’en-tête (dossier haché)', () => {
    expect(decodeURIComponent(steamItemsUrl(['620']))).toContain('"include_assets":true');
    const map = parseSteamItems({
      response: {
        store_items: [
          { appid: 620, success: 1, assets: { asset_url_format: 'steam/apps/620/abc123/${FILENAME}', header: 'header.jpg' } },
          { appid: 621, success: 1, assets: { asset_url_format: 'steam/apps/621/${FILENAME}', header: '../../x"y.jpg' } },
          { appid: 622, success: 1 },
          // Vraie forme renvoyée par Steam (déc. 2026) : version de l'image en ?t=.
          { appid: 292030, success: 1, assets: { asset_url_format: 'steam/apps/292030/${FILENAME}?t=1797005586', header: '4b5b1ba5061b8a992cc69ac58b4245434edb4296/header.jpg' } },
          { appid: 623, success: 1, assets: { asset_url_format: 'steam/apps/623/${FILENAME}?x=<script>', header: 'header.jpg' } },
        ],
      },
    });
    expect(map.get('620')?.header).toBe('https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/620/abc123/header.jpg');
    expect(map.get('621')?.header).toBeUndefined();
    expect(map.get('622')?.header).toBeUndefined();
    expect(map.get('292030')?.header).toBe(
      'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/292030/4b5b1ba5061b8a992cc69ac58b4245434edb4296/header.jpg?t=1797005586',
    );
    expect(map.get('623')?.header).toBeUndefined();
  });

  it('soldes : la meilleure vignette parmi les offres du même jeu, même si ce n’est pas la moins chère', () => {
    const names = new Map([
      [25, 'Epic Games Store'],
      [13, 'Ubisoft Connect'],
    ]);
    const base = { gameID: '9', title: 'Remnant II', isOnSale: '1', normalPrice: '49.99', steamAppID: null };
    const games = parseCheapSharkDeals(
      [
        { ...base, storeID: '13', dealID: 'dealUBIabcdef', salePrice: '19.99', thumb: GAMERSGATE },
        { ...base, storeID: '25', dealID: 'dealEPICabcdef', salePrice: '24.99', thumb: EPIC_TALL },
      ],
      names,
      1.4,
    );
    expect(games).toHaveLength(1);
    expect(games[0].best?.shop).toBe('Ubisoft Connect');
    expect(games[0].image).toBe(EPIC_TALL);
  });
});

// ---- Service : recherches bornées et gardées en cache ------------------------------------------

const price = (final: number): Price => ({ currency: 'CAD', initial: 1999, final, discount: Math.round((1 - final / 1999) * 100) });

async function makeService(get: (url: string) => Promise<unknown>) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'arcadex-store-art-'));
  dirs.push(dir);
  const getMock = vi.fn(get);
  const deps: StoreServiceDeps = {
    cacheFile: path.join(dir, 'store.json'),
    apiKey: async () => undefined,
    usdToCad: async () => 1.4,
    ownedTitles: async () => [],
    ownedAppIds: async () => [],
    friends: async () => null,
    epicFree: async () => [],
    steamSpecials: async () => [],
    steamPrices: async (ids) => new Map(ids.map((id) => [id, price(499)])),
    steamDetails: async () => null,
    get: getMock as never,
  };
  return { svc: new StoreService(deps), getMock };
}

const STORES = [
  { storeID: '1', storeName: 'Steam', isActive: 1 },
  { storeID: '25', storeName: 'Epic Games Store', isActive: 1 },
];
const deal = (gameID: string, title: string, appId: string | null, over: Record<string, string> = {}) => ({
  gameID,
  title,
  storeID: '1',
  dealID: `deal${gameID}abcdef`,
  salePrice: '4.99',
  normalPrice: '19.99',
  savings: '75',
  isOnSale: '1',
  steamAppID: appId,
  ...over,
});
const steamItem = (appid: number, hash: string) => ({
  appid,
  success: 1,
  type: 0,
  tagids: [19],
  reviews: { summary_filtered: { review_count: 50000, percent_positive: 95 } },
  assets: { asset_url_format: `steam/apps/${appid}/${hash}/\${FILENAME}`, header: 'header.jpg' },
});

describe('Soldes : images nettes pour les jeux hors Steam', () => {
  const msSearch = { Results: [{ Products: [{ ProductId: '9PNZH065X7PV', Type: 'Game', Title: 'Alan Wake 2' }] }] };
  const msProducts = { Products: [{ ProductId: '9PNZH065X7PV', LocalizedProperties: [{ Images: [{ ImagePurpose: 'TitledHeroArt', Uri: MS_ART.replace('https:', '') }] }] }] };
  const get = async (url: string) => {
    if (url.includes('/api/1.0/stores')) return STORES;
    if (url.includes('/api/1.0/deals') && url.includes('pageNumber=0')) {
      return [
        deal('1', 'Portal 2', '620', { thumb: STEAM_HASHED }),
        deal('2', 'Alan Wake 2', null, { storeID: '25', thumb: GMG }),
        deal('3', 'Need for Speed Heat Deluxe Edition', null, { storeID: '25', thumb: EPIC_TALL }),
      ];
    }
    if (url.includes('/api/1.0/deals')) return [];
    if (url.includes('IStoreBrowseService/GetItems')) return { response: { store_items: [steamItem(620, 'aaa'), steamItem(1222680, 'bbb')] } };
    if (url.includes('store.steampowered.com/api/storesearch')) {
      if (url.includes('need%20for%20speed')) return { items: [{ id: 1222680, name: 'Need for Speed™ Heat', type: 'app' }] };
      return { items: [] };
    }
    if (url.includes('displaycatalog') && url.includes('autosuggest')) return msSearch;
    if (url.includes('displaycatalog') && url.includes('products?bigIds=')) return msProducts;
    return {};
  };

  it('Steam : vrai en-tête ; Epic sans Steam : image Microsoft ; édition Epic : en-tête du même jeu sur Steam', async () => {
    const { svc, getMock } = await makeService(get);
    const page = await svc.deals();
    const byTitle = new Map(page.games.map((g) => [g.title, g.image]));
    expect(byTitle.get('Portal 2')).toBe('https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/620/aaa/header.jpg');
    expect(byTitle.get('Alan Wake 2')).toBe(`${MS_ART}?w=640`);
    expect(byTitle.get('Need for Speed Heat Deluxe Edition')).toBe('https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1222680/bbb/header.jpg');
    // Une seule recherche Microsoft (Alan Wake 2) et un seul appel de détails.
    const msCalls = getMock.mock.calls.filter(([u]) => String(u).includes('displaycatalog'));
    expect(msCalls).toHaveLength(2);

    // Réaffichage : tout vient du cache, aucune nouvelle recherche.
    const again = await svc.deals();
    expect(new Map(again.games.map((g) => [g.title, g.image])).get('Alan Wake 2')).toBe(`${MS_ART}?w=640`);
    expect(getMock.mock.calls.filter(([u]) => String(u).includes('displaycatalog'))).toHaveLength(2);
  });

  it('Microsoft trop lent : la page s’affiche quand même en 1,5 s environ, avec la vignette d’origine', async () => {
    const slow = async (url: string) => {
      if (url.includes('displaycatalog')) return new Promise(() => undefined);
      return get(url);
    };
    const { svc } = await makeService(slow);
    const t0 = Date.now();
    const page = await svc.deals();
    expect(Date.now() - t0).toBeLessThan(4000);
    expect(page.games.find((g) => g.title === 'Alan Wake 2')?.image).toBe(GMG);
  });

  it('Microsoft en panne : rien de noté « introuvable », pause de 10 min avant de réessayer', async () => {
    let msCalls = 0;
    const failing = async (url: string) => {
      if (url.includes('displaycatalog')) {
        msCalls++;
        throw new Error('503');
      }
      return get(url);
    };
    const { svc } = await makeService(failing);
    await svc.deals();
    const first = msCalls;
    expect(first).toBeGreaterThan(0);
    await svc.deals();
    expect(msCalls).toBe(first);
  });
});

describe('Liste de souhaits : image d’un jeu hors Steam', () => {
  it('un jeu Epic ajouté sans image reçoit celle trouvée par la Boutique, une seule fois', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'arcadex-wl-art-'));
    dirs.push(dir);
    const artFor = vi.fn(async (items: { title: string }[]) => new Map(items.filter((i) => i.title === 'Alan Wake 2').map((i) => [i.title, `${MS_ART}?w=640`])));
    const svc = new WishlistService({
      dir,
      getSteamId: async () => null,
      isDemo: async () => false,
      fetch: (async () => ({})) as never,
      steamPrices: async () => new Map(),
      store: {
        idsForSteamApps: async () => new Map(),
        priceDetailsForIds: async () => new Map(),
        bundles: async () => ({ status: 'ok', bundles: [] }),
        artFor,
      },
      isStoreEnabled: () => true,
      shouldEnrichStoreOnGet: () => true,
    });
    const snap = await svc.addItem({ title: 'Alan Wake 2', platform: 'epic', platformId: 'alan-wake-2' });
    expect(snap.items.find((i) => i.title === 'Alan Wake 2')?.image).toBe(`${MS_ART}?w=640`);
    await svc.get();
    expect(artFor).toHaveBeenCalledTimes(1);
  });

  it('petite tuile GOG déjà enregistrée : agrandie sans aucune requête', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'arcadex-wl-art-'));
    dirs.push(dir);
    const svc = new WishlistService({
      dir,
      getSteamId: async () => null,
      isDemo: async () => false,
      fetch: (async () => ({})) as never,
      steamPrices: async () => new Map(),
      isStoreEnabled: () => false,
    });
    const snap = await svc.addItem({ title: 'Neverwinter Nights', platform: 'gog', platformId: 'nwn', image: GOG_TILE });
    expect(snap.items[0].image).toBe(upgradeStoreImage(GOG_TILE));
  });
});

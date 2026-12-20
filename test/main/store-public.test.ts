import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ExchangeRateService,
  cheapSharkDealUrl,
  parseBankOfCanadaRate,
  parseCheapSharkDeals,
  parseCheapSharkGameDetail,
  parseCheapSharkSearch,
  parseCheapSharkStores,
  parseGamerPowerGiveaways,
  parseItadBundlesRss,
} from '../../src/main/store-public';

const dirs: string[] = [];
afterEach(async () => {
  for (const d of dirs.splice(0)) await rm(d, { recursive: true, force: true });
});

describe('Banque du Canada — taux USD → CAD (ExchangeRateService)', () => {
  it('parseBankOfCanadaRate lit le dernier taux valide et rejette les valeurs absurdes', () => {
    expect(
      parseBankOfCanadaRate({
        observations: [{ d: '2026-12-18', FXUSDCAD: { v: '1.4426' } }],
      }),
    ).toEqual({ rate: 1.4426, date: '2026-12-18' });

    expect(parseBankOfCanadaRate({ observations: [] })).toBeNull();
    expect(parseBankOfCanadaRate({ observations: [{ d: '2026-12-18', FXUSDCAD: { v: '99' } }] })).toBeNull();
    expect(parseBankOfCanadaRate({ observations: [{ d: '2026-12-18', FXUSDCAD: { v: 'abc' } }] })).toBeNull();
    expect(parseBankOfCanadaRate(null)).toBeNull();
  });

  it('met en cache 24 h sur disque et se replie sur le dernier taux connu en cas de panne réseau', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'arcadex-fx-'));
    dirs.push(dir);
    const cacheFile = path.join(dir, 'fx-usdcad.json');
    let clock = Date.parse('2026-12-20T12:00:00Z');
    const get = vi
      .fn()
      .mockResolvedValueOnce({ observations: [{ d: '2026-12-18', FXUSDCAD: { v: '1.44' } }] })
      .mockRejectedValueOnce(new Error('network down'));

    const fx = new ExchangeRateService({ cacheFile, get, now: () => clock });
    expect(await fx.getUsdToCad()).toBe(1.44);
    expect(get).toHaveBeenCalledTimes(1);

    // Nouvelle instance dans les 24 h → lit le disque, 0 requête réseau
    clock += 6 * 3600_000;
    const fx2 = new ExchangeRateService({ cacheFile, get, now: () => clock });
    expect(await fx2.getUsdToCad()).toBe(1.44);
    expect(get).toHaveBeenCalledTimes(1);

    // Après 25 h + panne réseau → conserve le dernier taux connu au lieu d'échouer
    clock += 20 * 3600_000;
    expect(await fx2.getUsdToCad()).toBe(1.44);
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('renvoie null si jamais chargé et hors ligne, attend 5 min avant réessai et se réinitialise sur clearCache', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'arcadex-fx-'));
    dirs.push(dir);
    let clock = Date.parse('2026-12-20T12:00:00Z');
    const get = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ observations: [{ d: '2026-12-20', FXUSDCAD: { v: '1.42' } }] });
    const fx = new ExchangeRateService({
      cacheFile: path.join(dir, 'fx-usdcad.json'),
      get,
      now: () => clock,
    });
    expect(await fx.getUsdToCad()).toBeNull();
    // Dans la fenêtre de 5 min : pas de nouvel appel bloquant
    clock += 60_000;
    expect(await fx.getUsdToCad()).toBeNull();
    expect(get).toHaveBeenCalledTimes(1);

    // clearCache réinitialise la pause et recharge le taux
    await fx.clearCache();
    expect(await fx.getUsdToCad()).toBe(1.42);
    expect(get).toHaveBeenCalledTimes(2);
  });
});

describe('CheapShark — liens, boutiques, soldes et fiches', () => {
  it('cheapSharkDealUrl valide le dealID sans double-encodage et refuse toute injection', () => {
    expect(cheapSharkDealUrl('%2FQxRH5BHPt6qahAr1o9be5IlmAMePjUmniWTDTAU81U%3D')).toBe(
      'https://www.cheapshark.com/redirect?dealID=%2FQxRH5BHPt6qahAr1o9be5IlmAMePjUmniWTDTAU81U%3D',
    );
    expect(cheapSharkDealUrl('abc&evil=1')).toBeNull();
    expect(cheapSharkDealUrl('abc?foo=1')).toBeNull();
    expect(cheapSharkDealUrl('abc#frag')).toBeNull();
    expect(cheapSharkDealUrl('a b c d')).toBeNull();
    expect(cheapSharkDealUrl('')).toBeNull();
  });

  it('parseCheapSharkStores garde les boutiques officielles actives et renomme Uplay', () => {
    const shops = parseCheapSharkStores([
      { storeID: '2', storeName: 'GamersGate', isActive: 1 },
      { storeID: '4', storeName: 'Amazon', isActive: 0 },
      { storeID: '13', storeName: 'Uplay', isActive: 1 },
      { storeID: '1', storeName: 'Steam', isActive: 1 },
      { storeID: '7', storeName: 'GOG', isActive: 1 },
      { storeID: '999', storeName: 'GreyMarketFake', isActive: 1 },
    ]);
    expect(shops.map((s) => `${s.id}:${s.title}`)).toEqual([
      '1:Steam',
      '7:GOG',
      '13:Ubisoft Connect',
    ]);
    // Revendeurs de clés (GamersGate…) retirés : boutiques des lanceurs seulement (choix du 20 déc. 2026).
  });

  it('parseCheapSharkDeals déduplique par jeu, convertit en CAD estimé et garde USD si taux absent', () => {
    const stores = new Map([
      [1, 'Steam'],
      [7, 'GOG'],
      [25, 'Epic Games Store'],
      [15, 'Fanatical'],
    ]);
    const raw = [
      {
        gameID: '285827',
        title: 'Hades II',
        storeID: '1',
        dealID: 'dealSteam1234',
        salePrice: '17.99',
        normalPrice: '29.99',
        isOnSale: '1',
        savings: '40.01',
        steamAppID: '1145350',
        thumb: 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/1145350/hash/capsule_231x87.jpg',
      },
      {
        gameID: '285827',
        title: 'Hades II',
        storeID: '25',
        dealID: 'dealFanat1234',
        salePrice: '15.00',
        normalPrice: '29.99',
        isOnSale: '1',
        savings: '49.98',
        steamAppID: '1145350',
        thumb: 'https://cdn.fanatical.com/production/product/hades2.jpg',
      },
      {
        gameID: '999',
        title: 'Pas en rabais',
        storeID: '7',
        dealID: 'dealNoSale123',
        salePrice: '19.99',
        normalPrice: '19.99',
        isOnSale: '0',
        savings: '0.00',
        steamAppID: null,
      },
    ];

    const cad = parseCheapSharkDeals(raw, stores, 1.4);
    expect(cad).toHaveLength(1);
    expect(cad[0]).toMatchObject({
      id: 'cs:285827',
      appId: '1145350',
      title: 'Hades II',
      best: {
        shopId: 25,
        shop: 'Epic Games Store',
        price: 2100, // 15.00 * 1.40
        regular: 4199, // round(2999 * 1.4)
        cut: 50,
        currency: 'CAD',
        estimated: true,
        url: 'https://www.cheapshark.com/redirect?dealID=dealFanat1234',
      },
    });

    const usd = parseCheapSharkDeals(raw, stores, null);
    expect(usd[0].best).toMatchObject({ price: 1500, currency: 'USD' });
    expect(usd[0].best?.estimated).toBeUndefined();
  });

  it('parseCheapSharkSearch et parseCheapSharkGameDetail gèrent les offres multi-boutiques et le plus bas historique', () => {
    const search = parseCheapSharkSearch(
      [
        {
          gameID: '196149',
          steamAppID: '1145360',
          external: 'Hades',
          cheapest: '6.24',
          cheapestDealID: 'dealHades1234',
          thumb: 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/1145360/capsule_231x87.jpg',
        },
      ],
      1.4,
    );
    expect(search).toHaveLength(1);
    expect(search[0]).toMatchObject({ id: 'cs:196149', gameId: '196149', appId: '1145360', title: 'Hades' });

    const stores = new Map([
      [1, 'Steam'],
      [7, 'GOG'],
      [25, 'Epic Games Store'],
      [15, 'Fanatical'],
    ]);
    const detail = parseCheapSharkGameDetail(
      '196149',
      {
        info: {
          title: 'Hades',
          steamAppID: '1145360',
          thumb: 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/1145360/capsule_231x87.jpg',
        },
        cheapestPriceEver: { price: '6.24', date: 1759177295 },
        deals: [
          { storeID: '1', dealID: 'steamDeal1234', price: '9.99', retailPrice: '24.99', savings: '60.02' },
          { storeID: '7', dealID: 'gogDeal123456', price: '7.49', retailPrice: '24.99', savings: '70.03' },
          { storeID: '25', dealID: 'epicDeal12345', price: '8.00', retailPrice: '24.99', savings: '67.99' },
          { storeID: '15', dealID: 'fanDeal123456', price: '1.00', retailPrice: '24.99', savings: '96' },
        ],
      },
      stores,
      1.4,
    );
    expect(detail).not.toBeNull();
    expect(detail!.offers.map((o) => o.shop)).toEqual(['GOG', 'Epic Games Store', 'Steam']) // le revendeur (Fanatical) est ignoré;
    expect(detail!.offers[0]).toMatchObject({ price: 1049, currency: 'CAD', estimated: true });
    expect(detail!.historyLow).toMatchObject({ price: 874, currency: 'CAD', estimated: true });
  });
});

describe('GamerPower — jeux gratuits PC officiels', () => {
  it('nettoie les titres, filtre les tirages de clés/expirés et convertit la valeur en CAD estimé', () => {
    const now = Date.parse('2026-12-20T12:00:00Z');
    const games = parseGamerPowerGiveaways(
      [
        {
          id: 3894,
          title: 'Circle Empires (GOG) Giveaway',
          worth: '$8.99',
          platforms: 'PC, GOG',
          type: 'Game',
          status: 'Active',
          end_date: '2026-12-21 23:59:00',
          open_giveaway_url: 'https://www.gamerpower.com/open/circle-empires-gog-giveaway',
          image: 'https://www.gamerpower.com/offers/1b/gog.jpg',
        },
        {
          id: 3896,
          title: 'Vampire Party (Steam) Giveaway',
          worth: '$1.99',
          platforms: 'PC, Steam',
          type: 'Game',
          status: 'Active',
          end_date: 'N/A',
          open_giveaway_url: 'https://www.gamerpower.com/open/vampire-party-steam-giveaway',
          image: 'https://www.gamerpower.com/offers/1b/steam.jpg',
        },
        {
          id: 3716,
          title: 'Dwarven Realms (Steam) Key Giveaway',
          worth: '$9.99',
          platforms: 'PC, Steam',
          type: 'Game',
          status: 'Active',
          end_date: 'N/A',
          open_giveaway_url: 'https://www.gamerpower.com/open/dwarven-realms-steam-key-giveaway',
        },
        {
          id: 3878,
          title: 'TTPK (Stove) Giveaway',
          worth: '$2.99',
          platforms: 'PC',
          type: 'Game',
          status: 'Active',
          end_date: '2026-12-22 23:59:00',
          open_giveaway_url: 'https://www.gamerpower.com/open/ttpk-stove-giveaway',
        },
        {
          id: 1001,
          title: 'Expired Game (GOG) Giveaway',
          worth: '$9.99',
          platforms: 'PC, GOG',
          type: 'Game',
          status: 'Active',
          end_date: '2026-12-19 10:00:00',
          open_giveaway_url: 'https://www.gamerpower.com/open/expired',
        },
      ],
      1.4,
      now,
    );

    expect(games).toHaveLength(2);
    expect(games[0]).toMatchObject({
      id: 'gp:3894',
      title: 'Circle Empires',
      shop: 'GOG',
      regular: 1259,
      currency: 'CAD',
      regularEstimated: true,
      endsAt: '2026-12-21T23:59:00.000Z',
      url: 'https://www.gamerpower.com/open/circle-empires-gog-giveaway',
    });
    expect(games[1]).toMatchObject({
      id: 'gp:3896',
      title: 'Vampire Party',
      shop: 'Steam',
      endsAt: null,
    });
  });
});

describe('IsThereAnyDeal RSS public — bundles en CAD sans clé', () => {
  const SAMPLE_RSS = `<?xml version="1.0" encoding="UTF-8" ?>
<rss version="2.0">
  <channel>
    <item>
      <guid>https://isthereanydeal.com/bundles/16988/</guid>
      <title>Chocotopus&#039; Peril &amp; Fun Bundle by Humble Bundle</title>
      <link>https://isthereanydeal.com/bundles/16988/</link>
      <description><![CDATA[
        <b>Tier 1</b><br />
        <div style="color:#999999;font-size:11px;">Price: $7.22</div>
        <a href="https://isthereanydeal.com/game/hot-brass/info/">Hot Brass</a><br />
        <a href="https://isthereanydeal.com/game/shardpunk/info/">Shardpunk &amp; Co</a><br />
        <br />
        <b>Tier 2</b><br />
        <div style="color:#999999;font-size:11px;">Price: $14.43</div>
        <a href="https://isthereanydeal.com/game/men-of-war-ii/info/">Men of War II</a><br />
        <br />
        expires on Sat, 09 Jan 2027 06:00:36 +0100 | <a href=https://www.humblebundle.com/games/chocotopus>go to bundle</a>
      ]]></description>
    </item>
    <item>
      <guid>https://isthereanydeal.com/bundles/16982/</guid>
      <title>Build Your Own Zenith Bundle by Fanatical</title>
      <link>https://isthereanydeal.com/bundles/16982/</link>
      <description><![CDATA[
        <b>Tier 1</b><br />
        <a href="https://isthereanydeal.com/game/rain-world/info/">Rain World</a><br />
        <a href="https://isthereanydeal.com/game/everspace/info/">EVERSPACE</a><br />
        <br />
        expires on Thu, 21 Jan 2027 16:00:00 +0100 | <a href=https://www.fanatical.com/en/pick-and-mix/zenith>go to bundle</a>
      ]]></description>
    </item>
    <item>
      <guid>https://isthereanydeal.com/bundles/16000/</guid>
      <title>Old Expired Bundle by Humble Bundle</title>
      <link>https://isthereanydeal.com/bundles/16000/</link>
      <description><![CDATA[
        <b>Tier 1</b><br />
        <div style="color:#999999;font-size:11px;">Price: $5.00</div>
        <a href="https://isthereanydeal.com/game/old-game/info/">Old Game</a><br />
        expires on Mon, 01 Dec 2025 06:00:00 +0100 | <a href=https://www.humblebundle.com/games/old>go to bundle</a>
      ]]></description>
    </item>
  </channel>
</rss>`;

  it('extrait paliers, prix exacts en CAD, bundles Fanatical sans prix fixe, entités HTML et date de fin', () => {
    const now = Date.parse('2026-12-20T12:00:00Z');
    const bundles = parseItadBundlesRss(SAMPLE_RSS, now);
    expect(bundles).toHaveLength(2);

    expect(bundles[0]).toMatchObject({
      id: 'itad-rss:16988',
      title: "Chocotopus' Peril & Fun Bundle",
      shop: 'Humble Bundle',
      url: 'https://www.humblebundle.com/games/chocotopus',
      gameCount: 3,
    });
    expect(bundles[0].tiers).toEqual([
      {
        price: 722,
        currency: 'CAD',
        games: [
          { id: 'itad-slug:hot-brass', title: 'Hot Brass' },
          { id: 'itad-slug:shardpunk', title: 'Shardpunk & Co' },
        ],
      },
      {
        price: 1443,
        currency: 'CAD',
        games: [{ id: 'itad-slug:men-of-war-ii', title: 'Men of War II' }],
      },
    ]);

    expect(bundles[1]).toMatchObject({
      id: 'itad-rss:16982',
      title: 'Build Your Own Zenith Bundle',
      shop: 'Fanatical',
      url: 'https://www.fanatical.com/en/pick-and-mix/zenith',
      gameCount: 2,
    });
    expect(bundles[1].tiers[0].price).toBeNull();
    expect(bundles[1].tiers[0].games.map((g) => g.title)).toEqual(['Rain World', 'EVERSPACE']);
  });
});

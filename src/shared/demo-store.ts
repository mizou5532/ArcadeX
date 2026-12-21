import {
  bestOffer,
  isOfficialShop,
  computeReminderTime,
  normalizeStoreTitle,
  type StoreBundle,
  type StoreBundles,
  type StoreClaimInput,
  type StoreDealsPage,
  type StoreDealsQuery,
  type StoreFreeGame,
  type StoreFreeGames,
  type StoreFreeState,
  type StoreFriendDeal,
  type StoreFriendDeals,
  type StoreGameDetail,
  type StoreGameSummary,
  type StoreOffer,
  type StoreReminderInput,
  type StoreReminderLead,
  type StoreSearchResult,
  type StoreShop,
} from './store';
import { STEAM_GENRE_TAGS } from './store-rank';

/**
 * Données de démonstration réalistes pour la Boutique comparateur de prix (maquette Vitrine).
 * Utilisées hors Electron (`dev:web`, tests QA) et dans l'appli lorsque le Mode démo est actif.
 */

const steamHeader = (appId: string) => `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${appId}/header.jpg`;

const DEMO_STORE_SHOPS_ALL: StoreShop[] = [
  { id: 61, title: 'Steam', deals: 812 },
  { id: 35, title: 'GOG', deals: 388 },
  { id: 6, title: 'Fanatical', deals: 520 },
  { id: 36, title: 'Green Man Gaming', deals: 301 },
  { id: 37, title: 'Humble Store', deals: 240 },
  { id: 16, title: 'Epic Games Store', deals: 140 },
  { id: 48, title: 'Microsoft Store', deals: 96 },
  { id: 62, title: 'Ubisoft Store', deals: 74 },
];

export const DEMO_STORE_SHOPS: StoreShop[] = DEMO_STORE_SHOPS_ALL.filter((sh) => isOfficialShop(sh.title));

interface DemoStoreEntry {
  id: string;
  title: string;
  appId?: string;
  image?: string;
  description: string;
  tags: string[];
  releaseDate: string;
  developers: string[];
  publishers: string[];
  reviews: { source: string; score: number; count?: number }[];
  offers: StoreOffer[];
  historyLow: { price: number; currency: string };
  friendIds?: string[];
  bundles?: { id: string; title: string; shop: string; url: string }[];
  /** Fin de la solde, en jours à partir de maintenant (pastille « Finit … » des cartes). */
  endsInDays?: number;
}

const offer = (shopId: number, shop: string, price: number, regular: number, url: string, storeLow?: number): StoreOffer => ({
  shopId,
  shop,
  price,
  regular,
  cut: regular > 0 ? Math.max(0, Math.round((1 - price / regular) * 100)) : 0,
  currency: 'CAD',
  url,
  ...(storeLow != null ? { storeLow } : {}),
});

const DEMO_CATALOG_ALL: DemoStoreEntry[] = [
  {
    id: 'demo-itad-rdr2',
    title: 'Red Dead Redemption 2',
    appId: '1174180',
    image: steamHeader('1174180'),
    description: 'Amérique, 1899. Arthur Morgan et la bande de Van der Linde doivent fuir à travers le pays alors que la fin de l’ère des hors-la-loi approche.',
    tags: ['Action', 'Aventure', 'Monde ouvert', 'Western'],
    releaseDate: '2019-12-05',
    developers: ['Rockstar Games'],
    publishers: ['Rockstar Games'],
    reviews: [{ source: 'Steam', score: 91, count: 612400 }],
    offers: [
      offer(61, 'Steam', 1979, 7999, 'https://store.steampowered.com/app/1174180', 1979),
      offer(16, 'Epic Games Store', 2639, 7999, 'https://store.epicgames.com/fr/p/red-dead-redemption-2', 2639),
      offer(36, 'Green Man Gaming', 2799, 7999, 'https://www.greenmangaming.com/games/red-dead-redemption-2-pc/'),
      offer(37, 'Humble Store', 2999, 7999, 'https://www.humblebundle.com/store/red-dead-redemption-2'),
    ],
    historyLow: { price: 1979, currency: 'CAD' },
    friendIds: ['demo-karim', 'demo-sarah', 'demo-lucas'],
    bundles: [{ id: 'demo-bundle-choice', title: 'Humble Choice du mois', shop: 'Humble', url: 'https://www.humblebundle.com/membership' }],
  },
  {
    id: 'demo-itad-cp2077',
    endsInDays: 3,
    title: 'Cyberpunk 2077',
    appId: '1091500',
    image: steamHeader('1091500'),
    description: 'Un jeu d’action-aventure et de rôle en monde ouvert dans Night City, une mégalopole obsédée par le pouvoir, le glamour et les modifications corporelles.',
    tags: ['RPG', 'Monde ouvert', 'Cyberpunk', 'Science-fiction'],
    releaseDate: '2020-12-10',
    developers: ['CD PROJEKT RED'],
    publishers: ['CD PROJEKT RED'],
    reviews: [{ source: 'Steam', score: 85, count: 718000 }],
    offers: [
      offer(35, 'GOG', 2799, 7999, 'https://www.gog.com/en/game/cyberpunk_2077', 2799),
      offer(61, 'Steam', 3199, 7999, 'https://store.steampowered.com/app/1091500', 3199),
      offer(16, 'Epic Games Store', 3599, 7999, 'https://store.epicgames.com/fr/p/cyberpunk-2077'),
      offer(37, 'Humble Store', 3999, 7999, 'https://www.humblebundle.com/store/cyberpunk-2077'),
    ],
    historyLow: { price: 2799, currency: 'CAD' },
    friendIds: ['demo-karim', 'demo-sarah', 'demo-lucas', 'demo-yanis'],
    bundles: [{ id: 'demo-bundle-choice', title: 'Humble Choice du mois', shop: 'Humble', url: 'https://www.humblebundle.com/membership' }],
  },
  {
    id: 'demo-itad-itt',
    endsInDays: 5,
    title: 'It Takes Two',
    appId: '1426210',
    image: steamHeader('1426210'),
    description: 'Embarque pour le voyage le plus fou de ta vie dans une aventure purement coopérative pensée à deux, pleine de surprises.',
    tags: ['Coopération', 'Aventure', 'Plateforme', 'Écran partagé'],
    releaseDate: '2021-03-26',
    developers: ['Hazelight Studios'],
    publishers: ['Electronic Arts'],
    reviews: [{ source: 'Steam', score: 95, count: 184200 }],
    offers: [
      offer(61, 'Steam', 1249, 4999, 'https://store.steampowered.com/app/1426210', 1249),
      offer(16, 'Epic Games Store', 1499, 4999, 'https://store.epicgames.com/fr/p/it-takes-two'),
      offer(37, 'Humble Store', 1749, 4999, 'https://www.humblebundle.com/store/it-takes-two'),
    ],
    historyLow: { price: 1249, currency: 'CAD' },
    friendIds: ['demo-sarah', 'demo-lucas', 'demo-nora'],
    bundles: [
      { id: 'demo-bundle-indie', title: 'Bundle indie de l’hiver', shop: 'Humble', url: 'https://www.humblebundle.com/games' },
      { id: 'demo-bundle-choice', title: 'Humble Choice du mois', shop: 'Humble', url: 'https://www.humblebundle.com/membership' },
    ],
  },
  {
    id: 'demo-itad-sekiro',
    title: 'Sekiro™: Shadows Die Twice',
    appId: '814380',
    image: steamHeader('814380'),
    description: 'Trace ton propre chemin vers la vengeance dans le Japon de la fin du XVIe siècle, entre combats d’épée précis et infiltration.',
    tags: ['Action', 'Souls-like', 'Infiltration', 'Solo'],
    releaseDate: '2019-03-22',
    developers: ['FromSoftware'],
    publishers: ['Activision'],
    reviews: [{ source: 'Steam', score: 95, count: 245000 }],
    offers: [
      offer(6, 'Fanatical', 3599, 7999, 'https://www.fanatical.com/en/game/sekiro-shadows-die-twice', 3599),
      offer(61, 'Steam', 3999, 7999, 'https://store.steampowered.com/app/814380', 3999),
      offer(37, 'Humble Store', 4399, 7999, 'https://www.humblebundle.com/store/sekiro-shadows-die-twice'),
    ],
    historyLow: { price: 3599, currency: 'CAD' },
    friendIds: ['demo-yanis'],
    bundles: [{ id: 'demo-bundle-fan', title: 'Choisis ton bundle : 3 jeux', shop: 'Fanatical', url: 'https://www.fanatical.com/en/bundle' }],
  },
  {
    id: 'demo-itad-got',
    title: 'Ghost of Tsushima DIRECTOR’S CUT',
    appId: '2215430',
    image: steamHeader('2215430'),
    description: 'Au XIIIe siècle, Jin Sakai doit forger une nouvelle voie, celle du Fantôme, pour défendre l’île de Tsushima contre l’invasion mongole.',
    tags: ['Action', 'Aventure', 'Monde ouvert', 'Samouraï'],
    releaseDate: '2024-05-16',
    developers: ['Sucker Punch Productions'],
    publishers: ['PlayStation Publishing LLC'],
    reviews: [{ source: 'Steam', score: 93, count: 48600 }],
    offers: [
      offer(6, 'Fanatical', 3899, 7999, 'https://www.fanatical.com/en/game/ghost-of-tsushima-directors-cut', 3899),
      offer(36, 'Green Man Gaming', 4199, 7999, 'https://www.greenmangaming.com/games/ghost-of-tsushima-directors-cut-pc/'),
      offer(61, 'Steam', 4799, 7999, 'https://store.steampowered.com/app/2215430'),
      offer(16, 'Epic Games Store', 4799, 7999, 'https://store.epicgames.com/fr/p/ghost-of-tsushima'),
    ],
    historyLow: { price: 3899, currency: 'CAD' },
    friendIds: ['demo-lucas'],
    bundles: [{ id: 'demo-bundle-indie', title: 'Bundle indie de l’hiver', shop: 'Humble', url: 'https://www.humblebundle.com/games' }],
  },
  {
    id: 'demo-itad-bg3',
    endsInDays: 2,
    title: 'Baldur’s Gate 3',
    appId: '1086940',
    image: steamHeader('1086940'),
    description: 'Rassemble ton groupe et retourne aux Royaumes Oubliés dans une histoire d’amitié, de trahison, de survie et de pouvoir absolu.',
    tags: ['RPG', 'Stratégie', 'Coopération', 'Tour par tour'],
    releaseDate: '2023-08-03',
    developers: ['Larian Studios'],
    publishers: ['Larian Studios'],
    reviews: [{ source: 'Steam', score: 96, count: 658000 }],
    offers: [
      offer(35, 'GOG', 6399, 7999, 'https://www.gog.com/en/game/baldurs_gate_iii', 6399),
      offer(61, 'Steam', 6399, 7999, 'https://store.steampowered.com/app/1086940', 6399),
    ],
    historyLow: { price: 6399, currency: 'CAD' },
    friendIds: ['demo-sarah', 'demo-lucas', 'demo-ines'],
  },
  {
    id: 'demo-itad-elden',
    endsInDays: 7,
    title: 'ELDEN RING',
    appId: '1245620',
    image: steamHeader('1245620'),
    description: 'Lève-toi, Sans-éclat, et laisse la grâce te guider dans l’Entre-terre pour brandir la puissance du Cercle d’Elden.',
    tags: ['Action', 'RPG', 'Souls-like', 'Monde ouvert'],
    releaseDate: '2022-02-25',
    developers: ['FromSoftware'],
    publishers: ['Bandai Namco Entertainment'],
    reviews: [{ source: 'Steam', score: 92, count: 745000 }],
    offers: [
      offer(36, 'Green Man Gaming', 4199, 7999, 'https://www.greenmangaming.com/games/elden-ring-pc/', 4199),
      offer(6, 'Fanatical', 4399, 7999, 'https://www.fanatical.com/en/game/elden-ring'),
      offer(61, 'Steam', 4799, 7999, 'https://store.steampowered.com/app/1245620'),
    ],
    historyLow: { price: 4199, currency: 'CAD' },
    friendIds: ['demo-karim', 'demo-yanis'],
  },
  {
    id: 'demo-itad-ac',
    title: 'Assassin’s Creed Mirage',
    appId: '3035570',
    image: steamHeader('3035570'),
    description: 'Incarne Basim, voleur rusé aux visions troublantes, dans les rues animées du Bagdad du IXe siècle.',
    tags: ['Action', 'Aventure', 'Infiltration', 'Historique'],
    releaseDate: '2024-10-17',
    developers: ['Ubisoft Bordeaux'],
    publishers: ['Ubisoft'],
    reviews: [{ source: 'Steam', score: 78, count: 14200 }],
    offers: [
      offer(62, 'Ubisoft Store', 2399, 5999, 'https://store.ubisoft.com/ca/assassins-creed-mirage', 2399),
      offer(61, 'Steam', 2999, 5999, 'https://store.steampowered.com/app/3035570'),
      offer(16, 'Epic Games Store', 2999, 5999, 'https://store.epicgames.com/fr/p/assassins-creed-mirage'),
    ],
    historyLow: { price: 2399, currency: 'CAD' },
    bundles: [{ id: 'demo-bundle-fan', title: 'Choisis ton bundle : 3 jeux', shop: 'Fanatical', url: 'https://www.fanatical.com/en/bundle' }],
  },
  {
    id: 'demo-itad-sos',
    title: 'Sea of Stars',
    appId: '1244090',
    image: steamHeader('1244090'),
    description: 'Un RPG au tour par tour inspiré des grands classiques, signé Sabotage Studio (Québec), mêlant magie de l’éclipse et exploration.',
    tags: ['RPG', 'Indépendant', 'Tour par tour', 'Pixel art'],
    releaseDate: '2023-08-29',
    developers: ['Sabotage Studio'],
    publishers: ['Sabotage Studio'],
    reviews: [{ source: 'Steam', score: 89, count: 14800 }],
    offers: [
      offer(48, 'Microsoft Store', 2249, 4499, 'https://www.xbox.com/en-ca/games/store/sea-of-stars', 2249),
      offer(61, 'Steam', 2699, 4499, 'https://store.steampowered.com/app/1244090'),
      offer(35, 'GOG', 2999, 4499, 'https://www.gog.com/en/game/sea_of_stars'),
    ],
    historyLow: { price: 2249, currency: 'CAD' },
    friendIds: ['demo-nora'],
    bundles: [{ id: 'demo-bundle-indie', title: 'Bundle indie de l’hiver', shop: 'Humble', url: 'https://www.humblebundle.com/games' }],
  },
  {
    id: 'demo-itad-mhw',
    title: 'Monster Hunter Wilds',
    appId: '2246340',
    image: steamHeader('2246340'),
    description: 'La force déchaînée de la nature évolue sans cesse dans les Terres interdites. Chasse en solo ou en escouade des monstres colossaux.',
    tags: ['Action', 'RPG', 'Coopération', 'Chasse'],
    releaseDate: '2025-02-28',
    developers: ['CAPCOM Co., Ltd.'],
    publishers: ['CAPCOM Co., Ltd.'],
    reviews: [{ source: 'Steam', score: 82, count: 126500 }],
    offers: [
      offer(36, 'Green Man Gaming', 6299, 8999, 'https://www.greenmangaming.com/games/monster-hunter-wilds-pc/', 5999),
      offer(6, 'Fanatical', 6499, 8999, 'https://www.fanatical.com/en/game/monster-hunter-wilds'),
      offer(61, 'Steam', 7199, 8999, 'https://store.steampowered.com/app/2246340'),
    ],
    historyLow: { price: 5999, currency: 'CAD' },
    friendIds: ['demo-karim', 'demo-sarah'],
  },
  {
    id: 'demo-itad-expedition33',
    endsInDays: 4,
    title: 'Clair Obscur: Expedition 33',
    appId: '1903340',
    image: steamHeader('1903340'),
    description: 'Mène l’Expédition 33 dans un RPG au tour par tour aux mécaniques temps réel pour briser le cycle de la Peintresse.',
    tags: ['RPG', 'Tour par tour', 'Histoire riche', 'Solo'],
    releaseDate: '2025-04-24',
    developers: ['Sandfall Interactive'],
    publishers: ['Kepler Interactive'],
    reviews: [{ source: 'Steam', score: 95, count: 94200 }],
    offers: [
      offer(6, 'Fanatical', 4549, 6499, 'https://www.fanatical.com/en/game/clair-obscur-expedition-33', 4549),
      offer(37, 'Humble Store', 4874, 6499, 'https://www.humblebundle.com/store/clair-obscur-expedition-33'),
      offer(61, 'Steam', 5199, 6499, 'https://store.steampowered.com/app/1903340'),
      offer(48, 'Microsoft Store', 5199, 6499, 'https://www.xbox.com/en-ca/games/store/clair-obscur-expedition-33'),
    ],
    historyLow: { price: 4549, currency: 'CAD' },
    friendIds: ['demo-karim', 'demo-sarah'],
  },
  {
    id: 'demo-itad-splitfiction',
    title: 'Split Fiction',
    appId: '2001120',
    image: steamHeader('2001120'),
    description: 'Navigue entre des mondes de science-fiction et de fantasy dans une aventure coopérative débordante d’idées.',
    tags: ['Coopération', 'Action', 'Aventure', 'Écran partagé'],
    releaseDate: '2025-03-06',
    developers: ['Hazelight Studios'],
    publishers: ['Electronic Arts'],
    reviews: [{ source: 'Steam', score: 97, count: 68400 }],
    offers: [
      offer(61, 'Steam', 4874, 6499, 'https://store.steampowered.com/app/2001120', 4874),
      offer(16, 'Epic Games Store', 5199, 6499, 'https://store.epicgames.com/fr/p/split-fiction'),
    ],
    historyLow: { price: 4874, currency: 'CAD' },
    friendIds: ['demo-sarah', 'demo-lucas'],
  },
  {
    id: 'demo-itad-alanwake2',
    title: 'Alan Wake 2',
    image: 'https://store-images.s-microsoft.com/image/apps.50837.14335040691238971.69596c0b-00e0-49eb-a6ce-2535ef602b5e.87a90dd1-e52d-4335-9d9b-f8837efca002?w=640',
    description: 'Une série de meurtres rituels menace Bright Falls. Deux histoires entremêlées entre enquête paranormale et cauchemar littéraire.',
    tags: ['Horreur', 'Action', 'Histoire riche', 'Solo'],
    releaseDate: '2023-10-27',
    developers: ['Remedy Entertainment'],
    publishers: ['Epic Games Publishing'],
    reviews: [{ source: 'OpenCritic', score: 89, count: 165 }],
    offers: [
      offer(16, 'Epic Games Store', 2999, 6699, 'https://store.epicgames.com/fr/p/alan-wake-2', 2999),
    ],
    historyLow: { price: 2999, currency: 'CAD' },
  },
];

/** Même règle que la vraie Boutique : boutiques des lanceurs seulement. */
const DEMO_CATALOG: DemoStoreEntry[] = DEMO_CATALOG_ALL.map((e) => ({ ...e, offers: e.offers.filter((o) => isOfficialShop(o.shop)) })).filter(
  (e) => e.offers.length > 0,
);

function withDemoExpiry(best: StoreOffer | null, endsInDays?: number): StoreOffer | null {
  return best && endsInDays ? { ...best, expiry: new Date(Date.now() + endsInDays * 24 * 60 * 60_000).toISOString() } : best;
}

function toSummary(e: DemoStoreEntry): StoreGameSummary {
  const best = withDemoExpiry(bestOffer(e.offers), e.endsInDays);
  return {
    id: e.id,
    title: e.title,
    ...(e.image ? { image: e.image } : {}),
    ...(e.appId ? { appId: e.appId } : {}),
    best,
    offerCount: e.offers.length,
    historyLow: e.historyLow.price,
    ...(e.friendIds?.length ? { friendIds: e.friendIds } : {}),
    ...demoRanking(e),
  };
}

/** Avis Steam et étiquettes de genre de la démo (tri « Meilleurs choix », rangées « Pour toi » et « Gros titres »). */
function demoRanking(e: DemoStoreEntry): Pick<StoreGameSummary, 'reviews' | 'tagIds'> {
  const steam = e.reviews.find((r) => r.source === 'Steam' && r.count);
  const norm = (x: string) => x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const tagIds = [
    ...new Set(
      e.tags.flatMap((tag) => Object.values(STEAM_GENRE_TAGS).filter((g) => g.names.some((n) => norm(n) === norm(tag))).map((g) => g.ids[0])),
    ),
  ];
  return {
    ...(steam?.count ? { reviews: { count: steam.count, percent: steam.score } } : {}),
    ...(tagIds.length ? { tagIds } : {}),
  };
}

export function demoStoreSearch(query: string): StoreSearchResult {
  const q = normalizeStoreTitle(query);
  if (q.length < 2) return { status: 'ok', games: [] };
  const games = DEMO_CATALOG.filter(
    (e) => normalizeStoreTitle(e.title).includes(q) || e.tags.some((tag) => normalizeStoreTitle(tag).includes(q)),
  )
    .slice(0, 6)
    .map(toSummary);
  return { status: 'ok', games };
}

export function demoStoreDetails(id: string): StoreGameDetail {
  const entry =
    DEMO_CATALOG.find((e) => e.id === id) ??
    DEMO_CATALOG.find((e) => e.appId && `steam:${e.appId}` === id);
  if (!entry) {
    return {
      status: 'ok',
      id,
      title: '',
      screenshots: [],
      tags: [],
      developers: [],
      publishers: [],
      reviews: [],
      offers: [],
      bundles: [],
    };
  }
  const screenshots = entry.appId
    ? [
        `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${entry.appId}/library_hero.jpg`,
        `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${entry.appId}/header.jpg`,
      ]
    : [];
  return {
    status: 'ok',
    id: entry.id,
    title: entry.title,
    ...(entry.image ? { image: entry.image } : {}),
    ...(entry.appId ? { appId: entry.appId } : {}),
    description: entry.description,
    screenshots,
    tags: entry.tags,
    releaseDate: entry.releaseDate,
    developers: entry.developers,
    publishers: entry.publishers,
    reviews: entry.reviews,
    offers: [...entry.offers].sort((a, b) => a.price - b.price),
    historyLow: entry.historyLow,
    bundles: entry.bundles ?? [],
    checkedAt: new Date(Date.now() - 2 * 60 * 60_000).toISOString(),
  };
}

export function demoStoreDeals(query: StoreDealsQuery = {}): StoreDealsPage {
  const minCut = Math.max(0, query.minCut ?? 0);
  const shopFilter = query.shops?.length ? new Set(query.shops) : null;
  const offset = Math.max(0, query.offset ?? 0);
  const list = DEMO_CATALOG.map<StoreGameSummary | null>((e) => {
    const offers = shopFilter ? e.offers.filter((o) => shopFilter.has(o.shopId)) : e.offers;
    const best = withDemoExpiry(bestOffer(offers), e.endsInDays);
    if (!best || best.cut < minCut) return null;
    const s = toSummary(e);
    return { ...s, best };
  })
    .filter((g): g is StoreGameSummary => g !== null)
    .sort((a, b) => (b.best?.cut ?? 0) - (a.best?.cut ?? 0) || (a.best?.price ?? 0) - (b.best?.price ?? 0));

  const pageSize = 8;
  const slice = list.slice(offset, offset + pageSize);
  return {
    status: 'ok',
    games: slice,
    nextOffset: offset + pageSize < list.length ? offset + pageSize : null,
  };
}

export function demoStoreFriendDeals(): StoreFriendDeals {
  const games: StoreFriendDeal[] = DEMO_CATALOG.filter((e) => e.appId && e.friendIds?.length)
    .map((e) => ({
      ...toSummary(e),
      appId: e.appId!,
      friendIds: e.friendIds!,
    }))
    .filter((g) => (g.best?.cut ?? 0) > 0)
    .sort((a, b) => b.friendIds.length - a.friendIds.length);
  return { status: 'ok', games };
}

export function demoStoreFreeGames(nowMs = Date.now()): StoreFreeGames {
  const inHours = (h: number) => new Date(nowMs + h * 60 * 60_000).toISOString();
  const games: StoreFreeGame[] = [
    {
      id: 'epic:demo-sos',
      title: 'Sea of Stars',
      appId: '1244090',
      image: steamHeader('1244090'),
      shop: 'Epic Games Store',
      url: 'https://store.epicgames.com/fr/free-games',
      endsAt: inHours(104), // 4 j 8 h
      regular: 4499,
      currency: 'CAD',
      kind: 'keep',
      owned: false,
      friendIds: ['demo-nora'],
    },
    {
      id: 'gog:demo-celeste',
      title: 'Celeste',
      appId: '504230',
      image: steamHeader('504230'),
      shop: 'GOG',
      url: 'https://www.gog.com/en/game/celeste',
      endsAt: inHours(29), // 1 j 5 h
      regular: 2499,
      currency: 'CAD',
      kind: 'keep',
      owned: true,
      friendIds: ['demo-karim', 'demo-sarah'],
    },
    {
      id: 'steam:demo-mhw-weekend',
      title: 'Monster Hunter Wilds',
      appId: '2246340',
      image: steamHeader('2246340'),
      shop: 'Steam',
      url: 'https://store.steampowered.com/app/2246340',
      endsAt: inHours(10),
      regular: 8999,
      currency: 'CAD',
      kind: 'try',
      owned: false,
      friendIds: ['demo-karim', 'demo-sarah'],
    },
    {
      id: 'epic:demo-mystery',
      title: 'Jeu mystère des fêtes',
      shop: 'Epic Games Store',
      url: 'https://store.epicgames.com/fr/free-games',
      startsAt: inHours(104),
      endsAt: inHours(128),
      upcoming: true,
      kind: 'keep',
    },
  ];
  return { status: 'ok', games };
}

export function demoStoreBundles(nowMs = Date.now()): StoreBundles {
  const inDays = (d: number) => new Date(nowMs + d * 24 * 60 * 60_000).toISOString();
  const bundles: StoreBundle[] = [
    {
      id: 'demo-bundle-indie',
      title: 'Bundle indie de l’hiver',
      shop: 'Humble',
      url: 'https://www.humblebundle.com/games',
      expiry: inDays(9),
      gameCount: 6,
      tiers: [
        {
          price: 999,
          currency: 'CAD',
          games: [
            { id: 'demo-b-celeste', title: 'Celeste' },
            { id: 'demo-b-dredge', title: 'DREDGE' },
            { id: 'demo-itad-sos', title: 'Sea of Stars' },
          ],
        },
        {
          price: 1650,
          currency: 'CAD',
          games: [
            { id: 'demo-b-stardew', title: 'Stardew Valley' },
            { id: 'demo-itad-itt', title: 'It Takes Two' },
            { id: 'demo-itad-got', title: 'Ghost of Tsushima DIRECTOR’S CUT' },
          ],
        },
      ],
    },
    {
      id: 'demo-bundle-fan',
      title: 'Choisis ton bundle : 3 jeux',
      shop: 'Fanatical',
      url: 'https://www.fanatical.com/en/bundle',
      expiry: inDays(3),
      gameCount: 3,
      tiers: [
        {
          price: 1399,
          currency: 'CAD',
          games: [
            { id: 'demo-b-control', title: 'Control' },
            { id: 'demo-itad-ac', title: 'Assassin’s Creed Mirage' },
            { id: 'demo-itad-sekiro', title: 'Sekiro™: Shadows Die Twice' },
          ],
        },
      ],
    },
    {
      id: 'demo-bundle-choice',
      title: 'Humble Choice du mois',
      shop: 'Humble',
      url: 'https://www.humblebundle.com/membership',
      expiry: inDays(14),
      gameCount: 4,
      tiers: [
        {
          price: 1799,
          currency: 'CAD',
          games: [
            { id: 'demo-itad-rdr2', title: 'Red Dead Redemption 2' },
            { id: 'demo-itad-cp2077', title: 'Cyberpunk 2077' },
            { id: 'demo-itad-itt', title: 'It Takes Two' },
            { id: 'demo-b-balatro', title: 'Balatro' },
          ],
        },
      ],
    },
  ];
  return { status: 'ok', bundles };
}

/** Crée un état en mémoire pour les rappels et les jeux gratuits récupérés en mode démo. */
export function createDemoFreeState(nowMs = Date.now()) {
  let state: StoreFreeState = {
    lead: 'eve-19',
    reminders: [],
    claimed: [
      { id: 'epic:prev-1', title: 'Control', shop: 'Epic Games Store', regular: 4499, currency: 'CAD', claimedAt: '2026-11-14T16:00:00Z' },
      { id: 'epic:prev-2', title: 'Death Stranding', shop: 'Epic Games Store', regular: 5499, currency: 'CAD', claimedAt: '2026-10-03T16:00:00Z' },
      { id: 'epic:prev-3', title: 'Sifu', shop: 'Epic Games Store', regular: 4999, currency: 'CAD', claimedAt: '2026-08-22T16:00:00Z' },
    ],
  };

  const snap = (): StoreFreeState => ({
    lead: state.lead,
    reminders: [...state.reminders],
    claimed: [...state.claimed],
  });

  return {
    get: async () => snap(),
    setLead: async (lead: StoreReminderLead) => {
      state = {
        ...state,
        lead,
        reminders: state.reminders.map((r) => {
          if (r.upcoming) return r;
          const nextAt = computeReminderTime({ endsAt: r.endsAt }, lead, nowMs);
          return nextAt ? { ...r, notifyAt: nextAt } : r;
        }),
      };
      return snap();
    },
    toggleReminder: async (input: StoreReminderInput) => {
      if (state.reminders.some((r) => r.id === input.id)) {
        state = { ...state, reminders: state.reminders.filter((r) => r.id !== input.id) };
      } else {
        const notifyAt = computeReminderTime({ endsAt: input.endsAt, startsAt: input.startsAt, upcoming: input.upcoming }, state.lead, Date.now());
        if (notifyAt) {
          state = {
            ...state,
            reminders: [
              ...state.reminders,
              { id: input.id, title: input.title, shop: input.shop, url: input.url, endsAt: input.endsAt ?? null, notifyAt, ...(input.upcoming ? { upcoming: true } : {}) },
            ],
          };
        }
      }
      return snap();
    },
    markClaimed: async (input: StoreClaimInput) => {
      const reminders = state.reminders.filter((r) => r.id !== input.id);
      const claimed = state.claimed.some((c) => c.id === input.id)
        ? state.claimed
        : [{ id: input.id, title: input.title, shop: input.shop, regular: input.regular ?? null, currency: input.currency ?? 'CAD', claimedAt: new Date().toISOString() }, ...state.claimed];
      state = { ...state, reminders, claimed };
      return snap();
    },
    unmarkClaimed: async (id: string) => {
      state = { ...state, claimed: state.claimed.filter((c) => c.id !== id) };
      return snap();
    },
  };
}

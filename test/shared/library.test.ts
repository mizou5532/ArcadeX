import { describe, expect, it } from 'vitest';
import type { Game } from '@shared/types';
import { allCategories, almostFinished, autoCategories, bestUnplayed, dedupeGames, EMPTY_QUERY, filterGames, groupGames, hasUpdate, isEmptyQuery, isTechnicalCategory, libraryStats, longTimeNoPlay, queryGames, searchGames, similarGames, sortGames, type LibraryQuery } from '@shared/library';

function g(p: Partial<Game> & { id: string; title: string }): Game {
  return {
    platform: 'steam', platformId: p.id, installed: false, playtimeMinutes: null, lastPlayed: null,
    achievements: null, art: {}, meta: null, collections: [], favorite: false, update: null, ...p,
  };
}
const meta = (o: Partial<NonNullable<Game['meta']>> = {}) => ({ genres: [], tags: [], screenshots: [], fetchedAt: '2026-01-01', ...o });

describe('sortGames', () => {
  it('puts null critic scores last and ties by name', () => {
    const games = [
      g({ id: '1', title: 'B', meta: meta({ criticScore: 80 }) }),
      g({ id: '2', title: 'A' }),
      g({ id: '3', title: 'C', meta: meta({ criticScore: 90 }) }),
      g({ id: '4', title: 'A2', meta: meta({ criticScore: 80 }) }),
    ];
    expect(sortGames(games, 'critic').map((x) => x.id)).toEqual(['3', '4', '1', '2']);
  });
  it('sorts by playtime desc, nulls last, without mutating', () => {
    const games = [g({ id: '1', title: 'A' }), g({ id: '2', title: 'B', playtimeMinutes: 10 }), g({ id: '3', title: 'C', playtimeMinutes: 99 })];
    expect(sortGames(games, 'playtime').map((x) => x.id)).toEqual(['3', '2', '1']);
    expect(games[0].id).toBe('1');
  });
  it('sorts by recent, name, release and achievements ratio', () => {
    const games = [
      g({ id: '1', title: 'b', lastPlayed: '2026-01-01', meta: meta({ releaseYear: 2020 }), achievements: { unlocked: 1, total: 10, recent: [] } }),
      g({ id: '2', title: 'a', lastPlayed: '2026-05-01', meta: meta({ releaseYear: 2023 }), achievements: { unlocked: 5, total: 10, recent: [] } }),
      g({ id: '3', title: 'c', achievements: { unlocked: 0, total: 0, recent: [] } }),
    ];
    expect(sortGames(games, 'recent').map((x) => x.id)).toEqual(['2', '1', '3']);
    expect(sortGames(games, 'name').map((x) => x.id)).toEqual(['2', '1', '3']);
    expect(sortGames(games, 'release').map((x) => x.id)).toEqual(['2', '1', '3']);
    expect(sortGames(games, 'achievements').map((x) => x.id)).toEqual(['2', '1', '3']);
  });
  it('treats an unparsable lastPlayed as unknown when sorting by recent', () => {
    const games = [
      g({ id: '1', title: 'A', lastPlayed: 'garbage' }),
      g({ id: '2', title: 'B', lastPlayed: '2026-01-01' }),
      g({ id: '3', title: 'C' }),
    ];
    expect(sortGames(games, 'recent').map((x) => x.id)).toEqual(['2', '1', '3']);
  });
});

describe('filterGames', () => {
  const games = [
    g({ id: '1', title: 'A', installed: true, favorite: true, update: { status: 'downloading' } }),
    g({ id: '2', title: 'B', platform: 'epic', update: { status: 'up-to-date' }, collections: ['RPG'], meta: meta({ genres: ['Action'] }) }),
  ];
  it('filters by kind', () => {
    expect(filterGames(games, { kind: 'all' })).toHaveLength(2);
    expect(filterGames(games, { kind: 'installed' }).map((x) => x.id)).toEqual(['1']);
    expect(filterGames(games, { kind: 'epic' }).map((x) => x.id)).toEqual(['2']);
    expect(filterGames(games, { kind: 'steam' }).map((x) => x.id)).toEqual(['1']);
    expect(filterGames(games, { kind: 'favorites' }).map((x) => x.id)).toEqual(['1']);
    expect(filterGames(games, { kind: 'updates' }).map((x) => x.id)).toEqual(['1']);
    expect(filterGames(games, { kind: 'collection', value: 'RPG' }).map((x) => x.id)).toEqual(['2']);
    expect(filterGames(games, { kind: 'category', value: 'Action' }).map((x) => x.id)).toEqual(['2']);
  });
  it('hasUpdate', () => {
    expect(hasUpdate(games[0])).toBe(true);
    expect(hasUpdate(games[1])).toBe(false);
  });
});

describe('searchGames', () => {
  const games = [
    g({ id: '1', title: 'Hollow Knight: Silksong' }),
    g({ id: '2', title: 'Pokémon™ Legends' }),
    g({ id: '3', title: 'Super Silk' }),
    g({ id: '4', title: 'Unsilky' }),
  ];
  it('is case/accent/symbol insensitive', () => {
    expect(searchGames(games, 'pokemon').map((x) => x.id)).toEqual(['2']);
    expect(searchGames(games, 'POKÉMON').map((x) => x.id)).toEqual(['2']);
  });
  it('ranks prefix > word prefix > substring', () => {
    expect(searchGames(games, 'silk').map((x) => x.id)).toEqual(['1', '3', '4']);
    expect(searchGames([games[3], games[2], games[0]], 'silk').map((x) => x.id)).toEqual(['3', '1', '4']);
    expect(searchGames([games[2], g({ id: '5', title: 'Silk Song' })], 'silk').map((x) => x.id)).toEqual(['5', '3']);
  });
  it('returns all for empty query', () => {
    expect(searchGames(games, '  ')).toHaveLength(4);
  });
});

describe('autoCategories', () => {
  it('keeps categories on >= 2 games by frequency, ignoring singletons', () => {
    const games = [
      g({ id: '1', title: 'a', meta: meta({ genres: ['RPG', 'Solo'], tags: ['Indie'] }) }),
      g({ id: '2', title: 'b', meta: meta({ genres: ['RPG'], tags: ['Indie'] }) }),
      g({ id: '3', title: 'c', meta: meta({ genres: ['RPG'], tags: ['Indie'] }) }),
      g({ id: '4', title: 'd', meta: meta({ genres: ['Action'], tags: ['Indie'] }) }),
      g({ id: '5', title: 'e' }),
    ];
    expect(autoCategories(games)).toEqual(['Indie', 'RPG']);
    expect(autoCategories(games, 1)).toEqual(['Indie']);
  });
});

describe('libraryStats', () => {
  it('aggregates and ignores null playtime', () => {
    const games = [
      g({ id: '1', title: 'A', installed: true, playtimeMinutes: 120, lastPlayed: '2024-05-01', achievements: { unlocked: 2, total: 10, recent: [] }, meta: meta({ genres: ['RPG'], criticScore: 90 }) }),
      g({ id: '2', title: 'B', platform: 'epic', playtimeMinutes: 60, lastPlayed: '2025-05-01', achievements: { unlocked: 3, total: 5, recent: [] }, meta: meta({ genres: ['RPG'] }) }),
      g({ id: '3', title: 'C', playtimeMinutes: null, lastPlayed: 'garbage' }),
    ];
    const s = libraryStats(games);
    expect(s.totalGames).toBe(3);
    expect(s.totalMinutes).toBe(180);
    expect(s.installedCount).toBe(1);
    expect(s.achievements).toEqual({ unlocked: 5, total: 15 });
    expect(s.byPlatform.find((p) => p.platform === 'steam')).toEqual({ platform: 'steam', minutes: 120, games: 2 });
    expect(s.byPlatform.find((p) => p.platform === 'epic')).toEqual({ platform: 'epic', minutes: 60, games: 1 });
    expect(s.byGenre).toEqual([{ genre: 'RPG', minutes: 180 }]);
    expect(s.topGames.map((t) => t.id)).toEqual(['1', '2']);
    expect(s.byLastPlayedYear).toEqual([{ year: 2024, games: 1 }, { year: 2025, games: 1 }]);
    expect(s.criticVsPlaytime).toEqual([{ id: '1', title: 'A', critic: 90, hours: 2 }]);
  });
  it('groups genres beyond the top 8 under Autres', () => {
    const games = Array.from({ length: 10 }, (_, i) =>
      g({ id: String(i), title: `G${i}`, playtimeMinutes: 100 - i, meta: meta({ genres: [`Genre${i}`] }) }));
    const s = libraryStats(games);
    expect(s.byGenre).toHaveLength(9);
    expect(s.byGenre[8]).toEqual({ genre: 'Autres', minutes: 91 + 92 });
  });
  it('répartit les heures sur tous les genres non techniques et compte jamais lancés / temps inconnu / 2 semaines (n° 27)', () => {
    const games = [
      g({ id: '1', title: 'A', playtimeMinutes: 120, playtime2Weeks: 45, meta: meta({ genres: ['RPG', 'Action', 'Succès Steam'] }) }),
      g({ id: '2', title: 'B', playtimeMinutes: 0, meta: meta({ genres: ['RPG'] }) }),
      g({ id: '3', title: 'C', platform: 'epic', playtimeMinutes: null }),
    ];
    const s = libraryStats(games);
    expect(s.byGenre).toEqual([
      { genre: 'RPG', minutes: 60 },
      { genre: 'Action', minutes: 60 },
    ]);
    expect(s.neverPlayedCount).toBe(1);
    expect(s.unknownPlaytimeCount).toBe(1);
    expect(s.twoWeeksMinutes).toBe(45);
  });
});

describe('performance', () => {
  it('searches, filters and sorts 2000 games in < 50 ms', () => {
    const games = Array.from({ length: 2000 }, (_, i) =>
      g({ id: String(i), title: `Jeu Numéro ${i} Silk`, playtimeMinutes: i % 7 ? i : null, installed: i % 2 === 0, meta: meta({ criticScore: i % 100 }) }));
    const t = performance.now();
    sortGames(filterGames(searchGames(games, 'silk'), { kind: 'installed' }), 'critic');
    expect(performance.now() - t).toBeLessThan(50);
  });
});

describe('bestUnplayed (n° 6)', () => {
  const make = (i: number, critic: number | undefined, playtime: number | null): Game => ({
    id: `steam:${i}`, platform: 'steam', platformId: String(i), title: `Jeu ${i}`, installed: false,
    playtimeMinutes: playtime, lastPlayed: null, achievements: null, art: {},
    meta: { genres: [], tags: [], screenshots: [], fetchedAt: '2026-11-28T00:00:00Z', criticScore: critic },
    collections: [], favorite: false, update: null,
  });

  it('garde les jeux jamais lancés notés au moins 80, du mieux noté au moins bien noté, limités', () => {
    const games = [
      ...Array.from({ length: 30 }, (_, i) => make(i, 80 + (i % 15), 0)),
      make(100, 99, 120), // déjà joué
      make(101, 79, 0), // note trop basse
      make(102, 95, null), // temps inconnu (Epic) : exclu
      make(103, undefined, 0),
    ];
    const { list, total } = bestUnplayed(games, 15);
    expect(total).toBe(30);
    expect(list).toHaveLength(15);
    expect(list[0].meta?.criticScore).toBe(94);
    expect(list.every((g) => g.playtimeMinutes === 0 && (g.meta?.criticScore ?? 0) >= 80)).toBe(true);
    const scores = list.map((g) => g.meta!.criticScore!);
    expect([...scores].sort((a, b) => b - a)).toEqual(scores);
  });
});

describe('queryGames (n° 13)', () => {
  const games = [
    g({ id: 'steam:1', title: 'Hades', installed: true, platform: 'steam', playtimeMinutes: 600, meta: meta({ genres: ['Roguelite', 'Action'], developer: 'Supergiant' }) }),
    g({ id: 'epic:2', title: 'Dead Cells', installed: true, platform: 'epic', playtimeMinutes: 0, meta: meta({ genres: ['Roguelite'] }), collections: ['À finir'] }),
    g({ id: 'epic:3', title: 'Control', installed: false, platform: 'epic', playtimeMinutes: 0, meta: meta({ genres: ['Action'] }) }),
    g({ id: 'steam:4', title: 'Celeste', installed: true, platform: 'steam', favorite: true, playtimeMinutes: 90, meta: meta({ genres: ['Plateformes'] }) }),
  ];
  const ids = (q: Partial<LibraryQuery>) => queryGames(games, { ...EMPTY_QUERY, ...q }).map((x) => x.id);

  it('combine les critères : Installés + Epic + Roguelite', () => {
    expect(ids({ states: ['installed'], platforms: ['epic'], categories: ['Roguelite'] })).toEqual(['epic:2']);
  });

  it('plateformes au choix (ou), états et catégories cumulés (et)', () => {
    expect(ids({ platforms: ['steam', 'epic'] })).toHaveLength(4);
    expect(ids({ categories: ['Roguelite', 'Action'] })).toEqual(['steam:1']);
    expect(ids({ states: ['installed', 'favorites'] })).toEqual(['steam:4']);
    expect(ids({ states: ['neverPlayed'] })).toEqual(['epic:2', 'epic:3']);
    expect(ids({ collections: ['À finir'] })).toEqual(['epic:2']);
  });

  it('le texte cherche dans le titre, le studio, les genres et les collections', () => {
    expect(ids({ text: 'super' })).toEqual(['steam:1']);
    expect(ids({ text: 'plateforme' })).toEqual(['steam:4']);
    expect(ids({ text: 'a finir' })).toEqual(['epic:2']);
    expect(ids({ text: 'CELESTE' })).toEqual(['steam:4']);
  });

  it('une requête vide garde tout, et isEmptyQuery le dit', () => {
    expect(ids({})).toHaveLength(4);
    expect(isEmptyQuery(EMPTY_QUERY)).toBe(true);
    expect(isEmptyQuery({ ...EMPTY_QUERY, text: '  ' })).toBe(true);
    expect(isEmptyQuery({ ...EMPTY_QUERY, platforms: ['epic'] })).toBe(false);
  });
});

describe('sortGames étendu et groupGames (n° 17)', () => {
  const games = [
    g({ id: 'steam:1', title: 'Élite', platform: 'steam', installed: true, sizeOnDisk: 20_000, meta: meta({ genres: ['Action'], releaseYear: 2023 }) }),
    g({ id: 'epic:2', title: 'Balatro', platform: 'epic', installed: true, sizeOnDisk: 500, update: { status: 'available' }, meta: meta({ genres: ['Roguelite'], releaseYear: 2024 }) }),
    g({ id: 'steam:3', title: '1001 Spikes', platform: 'steam', installed: false, meta: meta({ genres: ['Action'], releaseYear: 2023 }) }),
    g({ id: 'epic:4', title: 'Abzû', platform: 'epic', installed: false, sizeOnDisk: 8_000 }),
  ];

  it('trie par taille sur le disque et gère asc / desc en laissant les inconnus à la fin', () => {
    expect(sortGames(games, 'size').map((x) => x.id)).toEqual(['steam:1', 'epic:4', 'epic:2', 'steam:3']);
    expect(sortGames(games, 'size', 'asc').map((x) => x.id)).toEqual(['epic:2', 'epic:4', 'steam:1', 'steam:3']);
    expect(sortGames(games, 'name', 'desc').map((x) => x.id)).toEqual(['steam:1', 'epic:2', 'epic:4', 'steam:3']);
  });

  it('regroupe par plateforme, genre, statut, année et A–Z', () => {
    expect(groupGames(games, 'platform').map((gr) => [gr.label, gr.games.length])).toEqual([
      ['Steam', 2],
      ['Epic Games', 2],
    ]);
    expect(groupGames(games, 'genre').map((gr) => [gr.label, gr.games.length])).toEqual([
      ['Action', 2],
      ['Roguelite', 1],
      ['Sans genre', 1],
    ]);
    expect(groupGames(games, 'status').map((gr) => [gr.label, gr.games.length])).toEqual([
      ['Mises à jour disponibles', 1],
      ['Installés', 1],
      ['Non installés', 2],
    ]);
    expect(groupGames(games, 'year').map((gr) => [gr.label, gr.games.length])).toEqual([
      ['2024', 1],
      ['2023', 2],
      ['Année inconnue', 1],
    ]);
    expect(groupGames(games, 'alpha').map((gr) => [gr.label, gr.games.map((x) => x.id)])).toEqual([
      ['A', ['epic:4']],
      ['B', ['epic:2']],
      ['E', ['steam:1']],
      ['#', ['steam:3']],
    ]);
  });
});

describe('catégories automatiques pertinentes (n° 18)', () => {
  it('exclut les catégories techniques Steam et garde les genres et tags utiles', () => {
    expect(isTechnicalCategory('Succès Steam')).toBe(true);
    expect(isTechnicalCategory('Steam Cloud')).toBe(true);
    expect(isTechnicalCategory('Cartes à échanger Steam')).toBe(true);
    expect(isTechnicalCategory('Partage familial')).toBe(true);
    expect(isTechnicalCategory('Prise en charge complète des manettes')).toBe(true);
    expect(isTechnicalCategory('Remote Play Together')).toBe(true);
    expect(isTechnicalCategory('Roguelite')).toBe(false);
    expect(isTechnicalCategory('Action')).toBe(false);
    expect(isTechnicalCategory('Solo')).toBe(false);

    const games = [
      g({ id: '1', title: 'A', meta: meta({ genres: ['Roguelite'], tags: ['Succès Steam', 'Steam Cloud', 'Solo'] }) }),
      g({ id: '2', title: 'B', meta: meta({ genres: ['Roguelite', 'Action'], tags: ['Succès Steam', 'Steam Cloud', 'Partage familial'] }) }),
      g({ id: '3', title: 'C', meta: meta({ genres: ['Action'], tags: ['Succès Steam', 'Solo'] }) }),
    ];
    expect(autoCategories(games)).toEqual(['Action', 'Roguelite', 'Solo']);
    expect(allCategories(games)).toEqual(['Action', 'Roguelite', 'Solo']);
  });
});

describe('regroupement des doublons Steam / Epic (n° 46)', () => {
  it('fusionne Steam + Epic de même titre (installé > temps > Steam) sans toucher aux jeux uniques', () => {
    const steamCtrl = g({ id: 'steam:1', title: 'Control', platform: 'steam', installed: false, playtimeMinutes: 120 });
    const epicCtrl = g({ id: 'epic:1', title: 'Control™', platform: 'epic', installed: true, playtimeMinutes: 10 });
    const steamHades = g({ id: 'steam:2', title: 'Hades', platform: 'steam', installed: false, playtimeMinutes: 0 });
    const epicHades = g({ id: 'epic:2', title: 'Hades', platform: 'epic', installed: false, playtimeMinutes: 0 });
    const solo = g({ id: 'steam:3', title: 'Celeste', platform: 'steam', installed: true });

    const { games, alternates } = dedupeGames([steamCtrl, epicCtrl, steamHades, epicHades, solo]);
    // Control : Epic est installé donc prioritaire ; Hades : égalité donc Steam prioritaire
    expect(games.map((x) => x.id)).toEqual(['epic:1', 'steam:2', 'steam:3']);
    expect(alternates.get('epic:1')?.map((x) => x.id)).toEqual(['steam:1']);
    expect(alternates.get('steam:2')?.map((x) => x.id)).toEqual(['epic:2']);
    expect(alternates.has('steam:3')).toBe(false);
  });
});

describe('jeux proches similarGames (n° 20)', () => {
  it('classe les jeux proches par genres communs et studio, sans inclure le jeu lui-même ni les masqués', () => {
    const base = g({ id: 'steam:1', title: 'Silksong', meta: meta({ genres: ['Metroidvania', 'Action'], developer: 'Team Cherry' }) });
    const hk = g({ id: 'steam:2', title: 'Hollow Knight', meta: meta({ genres: ['Metroidvania', 'Action'], developer: 'Team Cherry', criticScore: 90 }) });
    const action = g({ id: 'steam:3', title: 'Hades', meta: meta({ genres: ['Action', 'Roguelite'], criticScore: 93 }) });
    const hidden = g({ id: 'steam:4', title: 'Hidden MV', hidden: true, meta: meta({ genres: ['Metroidvania', 'Action'] }) });
    const unrelated = g({ id: 'steam:5', title: 'Chess', meta: meta({ genres: ['Stratégie'] }) });

    expect(similarGames(base, [base, hk, action, hidden, unrelated], 6).map((x) => x.id)).toEqual(['steam:2', 'steam:3']);
  });
});

describe('rangées accueil almostFinished et longTimeNoPlay (n° 25)', () => {
  it('sélectionne les jeux entre 70 % et 99 % de succès', () => {
    const games = [
      g({ id: '1', title: 'A', achievements: { unlocked: 8, total: 10, recent: [] } }),
      g({ id: '2', title: 'B', achievements: { unlocked: 10, total: 10, recent: [] } }),
      g({ id: '3', title: 'C', achievements: { unlocked: 9, total: 10, recent: [] } }),
      g({ id: '4', title: 'D', achievements: { unlocked: 5, total: 10, recent: [] } }),
    ];
    expect(almostFinished(games).map((x) => x.id)).toEqual(['3', '1']);
  });

  it('sélectionne les jeux joués ≥ 1 h mais pas lancés depuis > 60 jours', () => {
    const now = new Date('2026-11-28T12:00:00.000Z');
    const games = [
      g({ id: '1', title: 'Old big', playtimeMinutes: 300, lastPlayed: '2026-01-10T12:00:00.000Z' }),
      g({ id: '2', title: 'Old small', playtimeMinutes: 90, lastPlayed: '2026-05-10T12:00:00.000Z' }),
      g({ id: '3', title: 'Recent', playtimeMinutes: 500, lastPlayed: '2026-11-20T12:00:00.000Z' }),
      g({ id: '4', title: 'Barely', playtimeMinutes: 20, lastPlayed: '2026-01-10T12:00:00.000Z' }),
    ];
    expect(longTimeNoPlay(games, now).map((x) => x.id)).toEqual(['1', '2']);
  });
});

describe('filtre « Soirée entre amis » (n° 79)', () => {
  it('repère coop locale, écran partagé et même écran sans inclure le multijoueur en ligne seul', () => {
    const games = [
      g({ id: '1', title: 'It Takes Two', meta: meta({ tags: ['Coop en écran partagé'] }) }),
      g({ id: '2', title: 'Overcooked', meta: meta({ tags: ['Coop locale'] }) }),
      g({ id: '3', title: 'Rocket League', meta: meta({ tags: ['Shared/Split Screen PvP'] }) }),
      g({ id: '4', title: 'CS2', meta: meta({ tags: ['Multijoueur', 'Coop en ligne'] }) }),
      g({ id: '5', title: 'Hollow Knight', meta: meta({ tags: ['Solo'] }) }),
    ];
    expect(queryGames(games, { ...EMPTY_QUERY, states: ['localCoop'] }).map((x) => x.id)).toEqual(['1', '2', '3']);
  });
});

describe('plateformes au-delà de Steam et Epic (connecteurs)', () => {
  it('regroupe par plateforme dans l’ordre du registre, chacune sous son nom', () => {
    const games = [
      g({ id: 'riot:valorant', title: 'VALORANT', platform: 'riot' }),
      g({ id: 'epic:1', title: 'Fortnite', platform: 'epic' }),
      g({ id: 'xbox:Forza', title: 'Forza Horizon 5', platform: 'xbox' }),
      g({ id: 'steam:1', title: 'Hades' }),
      g({ id: 'manual:0a1b2c3d4e5f', title: 'Mon jeu', platform: 'manual' }),
    ];
    expect(groupGames(games, 'platform').map((gr) => [gr.key, gr.label, gr.games.length])).toEqual([
      ['steam', 'Steam', 1],
      ['epic', 'Epic Games', 1],
      ['xbox', 'Xbox', 1],
      ['riot', 'Riot Games', 1],
      ['manual', 'Ajout manuel', 1],
    ]);
  });

  it('garde la même copie principale d’un doublon Riot / Xbox, quel que soit l’ordre', () => {
    const riot = g({ id: 'riot:x', title: 'Même Jeu', platform: 'riot', playtimeMinutes: 10 });
    const xbox = g({ id: 'xbox:x', title: 'Même Jeu', platform: 'xbox', playtimeMinutes: 10 });
    expect(dedupeGames([riot, xbox]).games.map((x) => x.id)).toEqual(['xbox:x']);
    expect(dedupeGames([xbox, riot]).games.map((x) => x.id)).toEqual(['xbox:x']);
  });
});

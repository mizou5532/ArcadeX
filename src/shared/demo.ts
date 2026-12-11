import { DEMO_EN } from './demo-en';
import { getLanguage } from './i18n';
import type { GameHistory, GameLaunch, PlaySession, Achievement, AchievementSummary, Game, GameDetails, NewsItem, Platform, UpdateState, XboxGameInfo } from './types';

// Demo dataset: real Steam appids (art from the Steam CDN), dates relative to 2026-11-28.
// Epic entries carry fake launcher ids but borrow the Steam CDN art of the same game.
// Connector entries (Xbox, Riot…) look like what their detector reads on a PC: install folder and
// launch commands, no update state, achievements or size; Riot games have no Steam art at all.

const CDN = 'https://cdn.cloudflare.steamstatic.com/steam/apps';
const GB = 1024 ** 3;
const DAY_MS = 86_400_000;

interface Row {
  platform: Platform;
  id: string; // Steam appid, fake Epic appName or connector id
  art: string | null; // Steam appid whose CDN art is used (null: not on Steam, no art)
  title: string;
  genres: string[];
  tags: string[];
  developer: string;
  year: number;
  critic: number | null;
  sizeGb: number | null; // null = not installed
  playtime: number | null;
  lastPlayed: string | null;
  ach: [number, number] | null;
  update?: UpdateState;
  description: string;
  /** Connecteurs : dossier (absent = plus installé) et commandes, comme les lit le PC ; `sizeGb` reste null. */
  store?: { installPath?: string; launch: GameLaunch };
  /** Jeux du compte Xbox (connexion Xbox) : titre, Gamerscore, joué sur console seulement. */
  xbox?: XboxGameInfo;
}

const UP: UpdateState = { status: 'up-to-date' };

/** Riot Client : jouer, installer et désinstaller passent tous par lui (comme le lit le connecteur Riot). */
function riotLaunch(product: string): GameLaunch {
  const exe = 'C:\\Riot Games\\Riot Client\\RiotClientServices.exe';
  const play = { exe, args: [`--launch-product=${product}`, '--launch-patchline=live'] };
  return { play, install: play, uninstall: { exe, args: [`--uninstall-product=${product}`, '--uninstall-patchline=live'] } };
}

const ROWS: Row[] = [
  { platform: 'steam', id: '367520', art: '367520', title: 'Hollow Knight', genres: ['Metroidvania', 'Action', 'Indépendant'], tags: ['Solo'], developer: 'Team Cherry', year: 2017, critic: 87, sizeGb: 9.1, playtime: 3120, lastPlayed: '2026-10-14T21:05:00', ach: [41, 63], update: UP, description: "Explore un royaume d'insectes en ruine, affronte des créatures corrompues et perce les mystères d'Hallownest." },
  { platform: 'steam', id: '1030300', art: '1030300', title: 'Hollow Knight: Silksong', genres: ['Metroidvania', 'Action', 'Aventure', 'Indépendant'], tags: ['Solo'], developer: 'Team Cherry', year: 2025, critic: 91, sizeGb: 7.6, playtime: 2406, lastPlayed: '2026-11-28T09:40:00', ach: [16, 52], update: UP, description: 'Incarne Hornet, princesse protectrice, et grimpe jusqu’au sommet d’un royaume gouverné par la soie et le chant.' },
  { platform: 'steam', id: '1145360', art: '1145360', title: 'Hades', genres: ['Roguelite', 'Action', 'Indépendant'], tags: ['Solo'], developer: 'Supergiant Games', year: 2020, critic: 93, sizeGb: 15, playtime: 5840, lastPlayed: '2026-11-25T22:30:00', ach: [38, 49], update: { status: 'downloading', phase: 'downloading', bytesDone: 186_000_000, bytesTotal: 465_000_000, bytesPerSecond: 18_400_000 }, description: "Défie le dieu des morts et taille-toi un chemin hors des Enfers dans ce rogue-like d'action." },
  { platform: 'steam', id: '1145350', art: '1145350', title: 'Hades II', genres: ['Roguelite', 'Action', 'Indépendant'], tags: ['Solo'], developer: 'Supergiant Games', year: 2025, critic: 94, sizeGb: 10.2, playtime: 0, lastPlayed: null, ach: [0, 49], update: UP, description: 'Princesse des Enfers, Melinoë part affronter le Titan du Temps avec la magie de la sorcellerie.' },
  { platform: 'steam', id: '262060', art: '262060', title: 'Darkest Dungeon', genres: ['Roguelite', 'RPG', 'Stratégie', 'Indépendant'], tags: ['Solo'], developer: 'Red Hook Studios', year: 2016, critic: 84, sizeGb: 3, playtime: 4210, lastPlayed: '2026-09-02T20:10:00', ach: [22, 41], update: UP, description: 'Recrute, entraîne et mène une équipe de héros imparfaits dans des donjons qui mettent leur santé mentale à rude épreuve.' },
  { platform: 'steam', id: '1562430', art: '1562430', title: 'DREDGE', genres: ['Aventure', 'Indépendant'], tags: ['Solo'], developer: 'Black Salt Games', year: 2023, critic: 80, sizeGb: 1.4, playtime: 780, lastPlayed: '2026-11-22T19:15:00', ach: [18, 34], update: { status: 'available' }, description: 'Capitaine d’un chalutier, pêche dans un archipel isolé… et découvre pourquoi personne ne sort la nuit.' },
  { platform: 'steam', id: '632470', art: '632470', title: 'Disco Elysium - The Final Cut', genres: ['RPG', 'Aventure'], tags: ['Solo'], developer: 'ZA/UM', year: 2019, critic: 97, sizeGb: null, playtime: 2290, lastPlayed: '2025-03-11T23:00:00', ach: [30, 45], description: 'Un policier amnésique enquête sur un meurtre dans un jeu de rôle sans combat à la narration foisonnante.' },
  { platform: 'steam', id: '1794680', art: '1794680', title: 'Vampire Survivors', genres: ['Roguelite', 'Action', 'Indépendant'], tags: ['Solo', 'Coopération', 'Coop en écran partagé'], developer: 'poncle', year: 2022, critic: 86, sizeGb: 0.6, playtime: 1650, lastPlayed: '2026-11-20T18:45:00', ach: [140, 235], update: UP, description: 'Survis aux hordes de créatures nocturnes jusqu’à l’aube dans ce shoot’em up minimaliste et addictif.' },
  { platform: 'steam', id: '1868140', art: '1868140', title: 'DAVE THE DIVER', genres: ['Aventure', 'RPG', 'Indépendant'], tags: ['Solo'], developer: 'MINTROCKET', year: 2023, critic: 90, sizeGb: 4.8, playtime: 1980, lastPlayed: '2026-08-17T16:20:00', ach: [25, 43], update: { status: 'paused', bytesDone: 920_000_000, bytesTotal: 2_300_000_000 }, description: 'Plongeur le jour, gérant de restaurant de sushis le soir : explore le Trou Bleu et ses secrets.' },
  { platform: 'steam', id: '1092790', art: '1092790', title: 'Inscryption', genres: ['Stratégie', 'Aventure', 'Indépendant'], tags: ['Solo'], developer: 'Daniel Mullins Games', year: 2021, critic: 85, sizeGb: 2.1, playtime: 1120, lastPlayed: '2026-06-05T22:00:00', ach: [12, 18], update: UP, description: 'Un jeu de cartes rogue-like teinté d’horreur psychologique, d’énigmes et de surprises.' },
  { platform: 'steam', id: '1282730', art: '1282730', title: 'Loop Hero', genres: ['Roguelite', 'Stratégie', 'RPG', 'Indépendant'], tags: ['Solo'], developer: 'Four Quarters', year: 2021, critic: null, sizeGb: null, playtime: 1430, lastPlayed: '2024-12-28T15:30:00', ach: [31, 54], description: 'Place des cartes pour reconstruire le monde autour de la boucle que parcourt ton héros.' },
  { platform: 'steam', id: '391540', art: '391540', title: 'Undertale', genres: ['RPG', 'Indépendant'], tags: ['Solo'], developer: 'tobyfox', year: 2015, critic: 92, sizeGb: 0.2, playtime: 640, lastPlayed: '2023-10-31T20:00:00', ach: null, update: UP, description: 'Un RPG où personne n’est obligé de mourir : épargne ou affronte les monstres du monde souterrain.' },
  { platform: 'steam', id: '413150', art: '413150', title: 'Stardew Valley', genres: ['RPG', 'Indépendant'], tags: ['Solo', 'Coopération', 'Multijoueur', 'Coop en écran partagé'], developer: 'ConcernedApe', year: 2016, critic: 89, sizeGb: 0.7, playtime: 9240, lastPlayed: '2026-11-10T21:40:00', ach: [27, 49], update: UP, description: 'Hérite de la vieille ferme de ton grand-père et construis une nouvelle vie à Pélican Ville.' },
  { platform: 'steam', id: '504230', art: '504230', title: 'Celeste', genres: ['Action', 'Indépendant'], tags: ['Solo'], developer: 'Maddy Makes Games', year: 2018, critic: 88, sizeGb: 1.2, playtime: 1260, lastPlayed: '2025-07-19T14:10:00', ach: [20, 32], update: UP, description: 'Aide Madeline à affronter ses démons intérieurs dans son ascension du mont Celeste.' },
  { platform: 'steam', id: '646570', art: '646570', title: 'Slay the Spire', genres: ['Roguelite', 'Stratégie', 'Indépendant'], tags: ['Solo'], developer: 'Mega Crit', year: 2019, critic: 89, sizeGb: 1, playtime: 6120, lastPlayed: '2026-11-26T21:00:00', ach: [35, 46], update: UP, description: 'Construis ton deck et gravis la Flèche dans ce mélange de jeu de cartes et de rogue-like.' },
  { platform: 'steam', id: '588650', art: '588650', title: 'Dead Cells', genres: ['Roguelite', 'Metroidvania', 'Action', 'Indépendant'], tags: ['Solo'], developer: 'Motion Twin', year: 2018, critic: 89, sizeGb: null, playtime: 3480, lastPlayed: '2025-11-02T19:00:00', ach: [60, 122], description: 'Explore un château en perpétuel changement dans ce rogue-lite metroidvania nerveux.' },
  { platform: 'steam', id: '753640', art: '753640', title: 'Outer Wilds', genres: ['Aventure', 'Indépendant'], tags: ['Solo'], developer: 'Mobius Digital', year: 2020, critic: 85, sizeGb: null, playtime: 0, lastPlayed: null, ach: [0, 31], description: 'Un système solaire piégé dans une boucle temporelle de 22 minutes : à toi d’en percer le secret.' },
  { platform: 'steam', id: '1313140', art: '1313140', title: 'Cult of the Lamb', genres: ['Roguelite', 'Action', 'Aventure', 'Indépendant'], tags: ['Solo', 'Coopération', 'Coop locale'], developer: 'Massive Monster', year: 2022, critic: null, sizeGb: 1.9, playtime: 1320, lastPlayed: '2026-10-30T20:30:00', ach: [26, 56], update: UP, description: 'Fonde ta secte, rassemble des fidèles et purge les terres des faux prophètes.' },
  { platform: 'steam', id: '2379780', art: '2379780', title: 'Balatro', genres: ['Roguelite', 'Stratégie', 'Indépendant'], tags: ['Solo'], developer: 'LocalThunk', year: 2024, critic: 90, sizeGb: 0.2, playtime: 3950, lastPlayed: '2026-11-27T23:10:00', ach: [18, 30], update: UP, description: 'Un deck-builder rogue-like inspiré du poker, où les jokers changent toutes les règles.' },
  { platform: 'steam', id: '374320', art: '374320', title: 'DARK SOULS™ III', genres: ['Action', 'RPG'], tags: ['Solo', 'Multijoueur'], developer: 'FromSoftware', year: 2016, critic: 89, sizeGb: null, playtime: 4870, lastPlayed: '2024-05-14T22:45:00', ach: [33, 43], description: 'Le feu s’éteint et le monde sombre dans les ténèbres : relève le défi de Lothric.' },
  { platform: 'steam', id: '105600', art: '105600', title: 'Terraria', genres: ['Action', 'Aventure', 'Indépendant'], tags: ['Solo', 'Coopération', 'Multijoueur'], developer: 'Re-Logic', year: 2011, critic: 83, sizeGb: 0.5, playtime: 7210, lastPlayed: '2026-07-22T17:00:00', ach: [54, 115], update: UP, description: 'Creuse, combats, explore et construis : le monde est à toi de façonner.' },
  { platform: 'steam', id: '892970', art: '892970', title: 'Valheim', genres: ['Aventure', 'Action', 'Indépendant'], tags: ['Coopération', 'Multijoueur'], developer: 'Iron Gate AB', year: 2021, critic: null, sizeGb: null, playtime: 2640, lastPlayed: '2025-02-20T21:15:00', ach: [17, 43], description: 'Guerrier viking tombé au combat, prouve ta valeur dans un purgatoire nordique à survivre entre amis.' },
  { platform: 'steam', id: '250900', art: '250900', title: 'The Binding of Isaac: Rebirth', genres: ['Roguelite', 'Action', 'Indépendant'], tags: ['Solo', 'Coopération'], developer: 'Nicalis', year: 2014, critic: 86, sizeGb: null, playtime: 4400, lastPlayed: '2023-08-12T23:30:00', ach: [210, 637], description: 'Isaac fuit dans la cave pour échapper à sa mère : un rogue-like d’action aux milliers d’objets.' },
  { platform: 'steam', id: '268910', art: '268910', title: 'Cuphead', genres: ['Action', 'Indépendant'], tags: ['Solo', 'Coopération'], developer: 'Studio MDHR', year: 2017, critic: 88, sizeGb: 4, playtime: 0, lastPlayed: null, ach: [0, 28], update: UP, description: 'Un run & gun aux boss redoutables, dessiné à la main dans le style des dessins animés des années 30.' },
  { platform: 'epic', id: 'Calluna', art: '870780', title: 'Control', genres: ['Action', 'Aventure'], tags: ['Solo'], developer: 'Remedy Entertainment', year: 2019, critic: 85, sizeGb: 42.6, playtime: null, lastPlayed: null, ach: null, update: UP, description: 'Directrice du Bureau Fédéral du Contrôle, reprends un bâtiment envahi par une force surnaturelle.' },
  { platform: 'epic', id: 'Mallow', art: '1190460', title: 'Death Stranding', genres: ['Aventure', 'Action'], tags: ['Solo'], developer: 'Kojima Productions', year: 2019, critic: 82, sizeGb: null, playtime: null, lastPlayed: null, ach: null, description: 'Reconnecte une Amérique fracturée, colis après colis, dans l’œuvre singulière de Hideo Kojima.' },
  { platform: 'epic', id: 'Sparrow', art: '1954200', title: 'Kena: Bridge of Spirits', genres: ['Aventure', 'Action'], tags: ['Solo'], developer: 'Ember Lab', year: 2021, critic: null, sizeGb: 24.8, playtime: 540, lastPlayed: null, ach: null, update: UP, description: 'Guide des esprits, Kena aide les âmes égarées à trouver la paix dans un village abandonné.' },
  { platform: 'epic', id: 'Bramble', art: '2138710', title: 'Sifu', genres: ['Action', 'Indépendant'], tags: ['Solo'], developer: 'Sloclap', year: 2022, critic: 81, sizeGb: 11.2, playtime: 1210, lastPlayed: null, ach: null, update: UP, description: 'Maîtrise le kung-fu Pak Mei et venge ta famille : chaque défaite te fait vieillir.' },
  { platform: 'epic', id: 'Lantana', art: '990080', title: 'Hogwarts Legacy', genres: ['RPG', 'Aventure', 'Action'], tags: ['Solo'], developer: 'Avalanche Software', year: 2023, critic: 84, sizeGb: null, playtime: null, lastPlayed: null, ach: null, description: 'Vis ta propre aventure à Poudlard dans le monde des sorciers des années 1800.' },
  { platform: 'epic', id: 'Oriole', art: '1286680', title: "Tiny Tina's Wonderlands", genres: ['Action', 'RPG'], tags: ['Coopération', 'Multijoueur'], developer: 'Gearbox Software', year: 2022, critic: null, sizeGb: 60.4, playtime: 0, lastPlayed: null, ach: null, update: UP, description: 'Un looter-shooter fantastique où Tiny Tina est la maîtresse du jeu de rôle.' },
  { platform: 'riot', id: 'valorant', art: null, title: 'VALORANT', genres: ['Action', 'Free-to-play'], tags: ['Multijoueur'], developer: 'Riot Games', year: 2020, critic: 80, sizeGb: null, playtime: 4380, lastPlayed: '2026-11-27T21:30:00', ach: null, description: 'Un jeu de tir tactique en 5 contre 5 où chaque agent apporte ses propres capacités.',
    store: { installPath: 'C:\\Riot Games\\VALORANT\\live', launch: { ...riotLaunch('valorant'), processNames: ['VALORANT-Win64-Shipping'] } } },
  { platform: 'riot', id: 'league_of_legends', art: null, title: 'League of Legends', genres: ['Stratégie', 'Free-to-play'], tags: ['Multijoueur'], developer: 'Riot Games', year: 2009, critic: 78, sizeGb: null, playtime: 12600, lastPlayed: '2026-10-02T22:15:00', ach: null, description: 'Deux équipes de cinq champions s’affrontent pour détruire le Nexus adverse.',
    store: { installPath: 'C:\\Riot Games\\League of Legends', launch: { ...riotLaunch('league_of_legends'), processNames: ['League of Legends'] } } },
  { platform: 'xbox', id: 'Microsoft.624F8B84B80', art: '1551360', xbox: { titleId: '2030093255', gamerscore: { current: 1240, total: 5000 } }, title: 'Forza Horizon 5', genres: ['Course', 'Sport'], tags: ['Solo', 'Multijoueur', 'Coopération'], developer: 'Playground Games', year: 2021, critic: 92, sizeGb: null, playtime: 2150, lastPlayed: '2026-11-16T20:00:00', ach: null, description: 'Explore les paysages du Mexique au volant de centaines de voitures, dans un monde ouvert vivant.',
    store: { installPath: 'C:\\XboxGames\\Forza Horizon 5\\Content', launch: {
      play: { exe: 'C:\\Windows\\explorer.exe', args: ['shell:AppsFolder\\Microsoft.624F8B84B80_8wekyb3d8bbwe!Game'] },
      install: { url: 'msxbox://game/?productId=9NKX70BBCDRN' },
      uninstall: { url: 'ms-settings:appsfeatures' },
      store: 'https://www.xbox.com/fr-CA/games/store/-/9NKX70BBCDRN',
    } } },
  { platform: 'xbox', id: 't2043073184', art: '1240440', xbox: { titleId: '2043073184', gamerscore: { current: 820, total: 1600 } }, title: 'Halo Infinite', genres: ['Action'], tags: ['Multijoueur', 'Solo', 'Coopération'], developer: '343 Industries', year: 2021, critic: 87, sizeGb: null, playtime: 1630, lastPlayed: '2026-11-22T21:10:00', ach: [62, 119], description: 'Master Chief revient sur l’anneau Zeta Halo pour affronter les Parias dans un monde ouvert.',
    store: { launch: { install: { url: 'msxbox://game/?productId=9PP5G1F0C2B6' }, store: 'https://www.xbox.com/games/store/-/9PP5G1F0C2B6' } } },
  { platform: 'xbox', id: 't1717113201', art: '1172620', xbox: { titleId: '1717113201', gamerscore: { current: 1560, total: 5000 } }, title: 'Sea of Thieves', genres: ['Aventure', 'Action'], tags: ['Multijoueur', 'Coopération'], developer: 'Rare', year: 2018, critic: 69, sizeGb: null, playtime: 3420, lastPlayed: '2026-11-25T22:40:00', ach: [74, 250], description: 'Forme un équipage de pirates, pars à l’aventure sur les mers et pille des trésors entre amis.',
    store: { launch: { install: { url: 'msxbox://game/?productId=9P2N57MC619K' }, store: 'https://www.xbox.com/games/store/-/9P2N57MC619K' } } },
  { platform: 'xbox', id: 't1977390186', art: '1250410', xbox: { titleId: '1977390186', gamerscore: { current: 310, total: 1000 } }, title: 'Microsoft Flight Simulator', genres: ['Simulation'], tags: ['Solo', 'Multijoueur'], developer: 'Asobo Studio', year: 2020, critic: 91, sizeGb: null, playtime: 940, lastPlayed: '2026-10-30T19:00:00', ach: [21, 95], description: 'Pilote des avions détaillés au-dessus d’une planète entière, avec la météo en temps réel.',
    store: { launch: { install: { url: 'msxbox://game/?productId=9NXN8GF8N9ZF' }, store: 'https://www.xbox.com/games/store/-/9NXN8GF8N9ZF' } } },
  { platform: 'xbox', id: 't1958430201', art: '1716740', xbox: { titleId: '1958430201', gamerscore: { current: 540, total: 1000 } }, title: 'Starfield', genres: ['RPG', 'Action'], tags: ['Solo'], developer: 'Bethesda Game Studios', year: 2023, critic: 83, sizeGb: null, playtime: 2710, lastPlayed: '2026-11-12T23:05:00', ach: [27, 50], description: 'Explore la galaxie à bord de ton vaisseau et perce le plus grand mystère de l’humanité.',
    store: { launch: { install: { url: 'msxbox://game/?productId=9NCJSXWZTP88' }, store: 'https://www.xbox.com/games/store/-/9NCJSXWZTP88' } } },
  { platform: 'xbox', id: 't1890613342', art: '1817230', xbox: { titleId: '1890613342', gamerscore: { current: 780, total: 1000 } }, title: 'Hi-Fi Rush', genres: ['Action'], tags: ['Solo'], developer: 'Tango Gameworks', year: 2023, critic: 89, sizeGb: null, playtime: 610, lastPlayed: '2026-09-14T18:20:00', ach: [41, 54], description: 'Un jeu d’action où chaque coup frappe au rythme de la musique.',
    store: { launch: { install: { url: 'msxbox://game/?productId=9N3FD3SDWJ7W' }, store: 'https://www.xbox.com/games/store/-/9N3FD3SDWJ7W' } } },
  { platform: 'xbox', id: 't1297287142', art: null, xbox: { titleId: '1297287142', gamerscore: { current: 720, total: 1250 }, consoleOnly: true }, title: 'Gears of War 2', genres: ['Action'], tags: ['Solo', 'Coopération', 'Multijoueur'], developer: 'Epic Games', year: 2008, critic: 93, sizeGb: null, playtime: 1880, lastPlayed: '2025-12-28T20:00:00', ach: [39, 60], description: 'Marcus Fenix et l’escouade Delta repoussent la Horde des Locustes sur Sera.',
    store: { launch: {} } },
  { platform: 'xbox', id: 't1297287249', art: null, xbox: { titleId: '1297287249', gamerscore: { current: 640, total: 1250 }, consoleOnly: true }, title: 'Fable II', genres: ['RPG', 'Aventure'], tags: ['Solo', 'Coopération'], developer: 'Lionhead Studios', year: 2008, critic: 89, sizeGb: null, playtime: 2240, lastPlayed: '2025-08-03T15:30:00', ach: [33, 50], description: 'Grandis à Albion : chacun de tes choix change ton héros et le monde autour de lui.',
    store: { launch: {} } },
  { platform: 'battlenet', id: 'prometheus', art: '2357570', title: 'Overwatch 2', genres: ['Action', 'Free-to-play'], tags: ['Multijoueur'], developer: 'Blizzard Entertainment', year: 2022, critic: 79, sizeGb: null, playtime: 1860, lastPlayed: '2026-11-08T21:45:00', ach: null, description: 'Des héros aux pouvoirs variés s’affrontent en équipes de cinq dans ce jeu de tir gratuit.',
    store: { installPath: 'C:\\Program Files (x86)\\Overwatch', launch: {
      play: { exe: 'C:\\Program Files (x86)\\Battle.net\\Battle.net.exe', args: ['--exec=launch Pro'] },
      install: { exe: 'C:\\Program Files (x86)\\Battle.net\\Battle.net.exe', args: ['--game=Pro'] },
      uninstall: { exe: 'C:\\ProgramData\\Battle.net\\Agent\\Blizzard Uninstaller.exe', args: ['--lang=frFR', '--uid=prometheus', '--displayname=Overwatch'] },
    } } },
  { platform: 'ubisoft', id: '13504', art: '2208920', title: "Assassin's Creed Valhalla", genres: ['Action', 'Aventure', 'RPG'], tags: ['Solo'], developer: 'Ubisoft Montréal', year: 2020, critic: 80, sizeGb: null, playtime: 3320, lastPlayed: '2026-07-04T15:20:00', ach: null, description: 'Incarne Eivor, guerrier viking, et mène ton clan de la Norvège jusqu’à l’Angleterre du IXe siècle.',
    store: { installPath: "C:\\Program Files (x86)\\Ubisoft\\Ubisoft Game Launcher\\games\\Assassin's Creed Valhalla", launch: {
      play: { url: 'uplay://launch/13504/0' },
      install: { url: 'uplay://install/13504' },
      uninstall: { url: 'uplay://uninstall/13504' },
    } } },
  { platform: 'gog', id: '1207664643', art: '292030', title: 'The Witcher 3: Wild Hunt', genres: ['RPG', 'Aventure', 'Action'], tags: ['Solo'], developer: 'CD PROJEKT RED', year: 2015, critic: 93, sizeGb: null, playtime: 7460, lastPlayed: '2026-03-21T22:40:00', ach: null, description: 'Geralt de Riv, chasseur de monstres, recherche Ciri dans un monde ouvert ravagé par la guerre.',
    store: { installPath: 'C:\\Program Files (x86)\\GOG Galaxy\\Games\\The Witcher 3 Wild Hunt', launch: {
      play: { exe: 'C:\\Program Files (x86)\\GOG Galaxy\\Games\\The Witcher 3 Wild Hunt\\bin\\x64_dx12\\witcher3.exe', cwd: 'C:\\Program Files (x86)\\GOG Galaxy\\Games\\The Witcher 3 Wild Hunt\\bin\\x64_dx12' },
      install: { url: 'goggalaxy://openGameView/1207664643' },
      uninstall: { exe: 'C:\\Program Files (x86)\\GOG Galaxy\\Games\\The Witcher 3 Wild Hunt\\unins000.exe' },
    } } },
  { platform: 'ea', id: '1035052', art: '1172470', title: 'Apex Legends', genres: ['Action', 'Free-to-play'], tags: ['Multijoueur', 'Coopération'], developer: 'Respawn Entertainment', year: 2019, critic: 88, sizeGb: null, playtime: 960, lastPlayed: '2026-09-14T20:30:00', ach: null, description: 'Un battle royale en escouades de trois où chaque légende possède ses propres capacités.',
    store: { installPath: 'C:\\Program Files\\EA Games\\Apex', launch: {
      play: { exe: 'C:\\Program Files\\EA Games\\Apex\\r5apex.exe', cwd: 'C:\\Program Files\\EA Games\\Apex' },
      uninstall: { exe: 'C:\\Program Files\\Common Files\\EAInstaller\\Apex\\Cleanup.exe', args: ['uninstall_game', '-autologging'] },
    } } },
  { platform: 'amazon', id: 'amzn1.adg.product.5b1c5b5e-1f1b-4f0f-9d7e-0a1b2c3d4e5f', art: '1151340', title: 'Fallout 76', genres: ['RPG', 'Action'], tags: ['Multijoueur', 'Coopération'], developer: 'Bethesda Game Studios', year: 2018, critic: 52, sizeGb: null, playtime: null, lastPlayed: null, ach: null, description: 'Survis dans les Appalaches dévastées par les bombes, seul ou avec d’autres habitants de l’Abri 76.',
    store: { launch: { play: { url: 'amazon-games://play/amzn1.adg.product.5b1c5b5e-1f1b-4f0f-9d7e-0a1b2c3d4e5f' } } } },
  { platform: 'rockstar', id: 'rdr2', art: '1174180', title: 'Red Dead Redemption 2', genres: ['Action', 'Aventure'], tags: ['Solo', 'Multijoueur'], developer: 'Rockstar Games', year: 2019, critic: 93, sizeGb: null, playtime: 5230, lastPlayed: '2026-05-30T23:20:00', ach: null, description: 'Arthur Morgan et la bande de Dutch van der Linde fuient la loi dans l’Amérique sauvage de 1899.',
    store: { installPath: 'C:\\Program Files\\Rockstar Games\\Red Dead Redemption 2', launch: {
      play: { exe: 'C:\\Program Files\\Rockstar Games\\Red Dead Redemption 2\\PlayRDR2.exe', cwd: 'C:\\Program Files\\Rockstar Games\\Red Dead Redemption 2' },
      uninstall: { exe: 'C:\\Program Files\\Rockstar Games\\Launcher\\uninstall.exe', args: ['-uninstall=rdr2'] },
    } } },
  { platform: 'manual', id: '7f3a9c21b04e', art: '238960', title: 'Path of Exile', genres: ['Action', 'RPG', 'Free-to-play'], tags: ['Solo', 'Multijoueur', 'Coopération'], developer: 'Grinding Gear Games', year: 2013, critic: 86, sizeGb: null, playtime: 2780, lastPlayed: '2026-11-03T22:50:00', ach: null, description: 'Un action-RPG sombre et exigeant aux possibilités de personnalisation presque infinies.',
    store: { installPath: 'D:\\Jeux\\Grinding Gear Games\\Path of Exile', launch: {
      play: { exe: 'D:\\Jeux\\Grinding Gear Games\\Path of Exile\\PathOfExile.exe', cwd: 'D:\\Jeux\\Grinding Gear Games\\Path of Exile' },
    } } },
];

const ACHIEVEMENT_NAMES = [
  'Premiers pas', 'Explorateur', 'Sans une égratignure', 'Collectionneur', 'Maître d’armes', 'Infatigable',
  'Chasseur de secrets', 'Cartographe', 'Survivant', 'Légende', 'Perfectionniste', 'Pacifiste', 'Marathonien',
  'Fortuné', 'Stratège', 'Intrépide', 'Éclaireur', 'Artisan', 'Gardien', 'Conquérant',
];

/** Texte de démo dans la langue de l'appli (le français est la langue des données). */
function demoText(fr: string): string {
  return getLanguage() === 'en' ? (DEMO_EN[fr] ?? fr) : fr;
}

/** Nom de succès de démo, éventuellement suivi d'un numéro (« Légende 2 »). */
function achievementName(name: string): string {
  const m = /^(.*?)( \d+)?$/.exec(name)!;
  return demoText(m[1]) + (m[2] ?? '');
}

/** Jeu de démo dans la langue de l'appli : description, genres, tags, avis et succès récents. */
export function localizeDemoGame(g: Game): Game {
  if (getLanguage() !== 'en' || !g.meta) return g;
  const meta = { ...g.meta, description: g.meta.description && demoText(g.meta.description), genres: g.meta.genres.map(demoText), tags: g.meta.tags.map(demoText) };
  if (meta.steamReviews) meta.steamReviews = { ...meta.steamReviews, label: demoText(meta.steamReviews.label) };
  const achievements = g.achievements && { ...g.achievements, recent: g.achievements.recent.map(localizeAchievement) };
  return { ...g, meta, achievements };
}

function localizeAchievement(a: Achievement): Achievement {
  if (getLanguage() !== 'en') return a;
  const n = /^Succès n° (\d+) de (.*)\.$/.exec(a.description ?? '');
  return { ...a, name: achievementName(a.name), ...(n ? { description: `Achievement #${n[1]} of ${n[2]}.` } : {}) };
}

function art(appId: string | null): Game['art'] {
  if (!appId) return {};
  return {
    hero: `${CDN}/${appId}/library_hero.jpg`,
    logo: `${CDN}/${appId}/logo.png`,
    cover: `${CDN}/${appId}/library_600x900_2x.jpg`,
    header: `${CDN}/${appId}/header.jpg`,
  };
}

/** Deterministic list: the first `unlocked` are unlocked, 3 days apart, the last one on lastPlayed. */
function achievementList(r: Row): Achievement[] | null {
  if (!r.ach) return null;
  const [unlocked, total] = r.ach;
  const end = r.lastPlayed ? new Date(r.lastPlayed).getTime() : 0;
  return Array.from({ length: total }, (_, i) => {
    const n = ACHIEVEMENT_NAMES.length;
    const name = ACHIEVEMENT_NAMES[i % n] + (i >= n ? ` ${Math.floor(i / n) + 1}` : '');
    // Rareté déterministe : de ~84 % (premiers succès) à ~1,8 % (succès rares), avec quelques rares débloqués.
    const ratio = total > 1 ? i / (total - 1) : 0;
    const rawPct = i === unlocked - 1 && unlocked > 2 ? 3.4 : Math.max(1.8, 84 * Math.pow(1 - ratio, 1.8) + 1.8);
    const a: Achievement = {
      id: `ACH_${String(i + 1).padStart(3, '0')}`,
      name,
      description: `Succès n° ${i + 1} de ${r.title}.`,
      unlocked: i < unlocked,
      globalPercent: Math.round(rawPct * 10) / 10,
    };
    if (a.unlocked) a.unlockedAt = new Date(end - (unlocked - 1 - i) * 3 * DAY_MS).toISOString();
    else if (i >= total - 4) a.hidden = true;
    return a;
  });
}

function summary(list: Achievement[] | null): AchievementSummary | null {
  if (!list) return null;
  const unlocked = list.filter((a) => a.unlocked);
  const recent = [...unlocked].sort((a, b) => Date.parse(b.unlockedAt!) - Date.parse(a.unlockedAt!)).slice(0, 3);
  return { unlocked: unlocked.length, total: list.length, recent };
}

function toGame(r: Row): Game {
  const installed = r.store ? r.store.installPath !== undefined : r.sizeGb !== null;
  const shots = art(r.art);
  const game: Game = {
    id: `${r.platform}:${r.id}`, platform: r.platform, platformId: r.id, title: r.title,
    installed, playtimeMinutes: r.playtime, lastPlayed: r.lastPlayed,
    achievements: summary(achievementList(r)),
    art: shots,
    meta: {
      description: r.description, genres: r.genres, tags: r.tags, developer: r.developer, releaseYear: r.year,
      screenshots: r.art ? [shots.hero!, `${CDN}/${r.art}/capsule_616x353.jpg`, shots.header!] : [],
      fetchedAt: '2026-11-28T08:00:00.000Z',
    },
    collections: [], favorite: false,
    // Les connecteurs ne savent rien des mises à jour : leur lanceur s'en charge.
    update: installed && !r.store ? (r.update ?? UP) : null,
  };
  // N° 64 : durées pour finir d'exemple (quelques jeux sans durée connue).
  const h = [...r.id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 3);
  if (h % 5 !== 0) {
    const main = 360 + (h % 40) * 60;
    game.meta!.timeToBeat = { source: 'igdb', main, extra: Math.round(main * 1.6), completionist: Math.round(main * 2.8) };
  } else {
    game.meta!.timeToBeat = null;
  }
  // N° 66 : prix d'exemple (jeux Steam ; Epic sans prix connu).
  if (r.platform === 'steam') {
    const initial = [999, 1479, 1999, 2499, 2999, 3999, 5999][h % 7];
    const discount = h % 4 === 0 ? 50 : 0;
    game.meta!.price = { currency: 'CAD', initial, final: Math.round((initial * (100 - discount)) / 100), discount };
  }
  if (r.critic !== null) {
    game.meta!.criticScore = r.critic;
    game.meta!.criticSource = r.platform === 'steam' ? 'metacritic' : 'igdb';
  }
  if (r.platform === 'steam') {
    const score = r.critic !== null ? Math.min(98, Math.max(68, r.critic + 4)) : 88;
    const label = score >= 95 ? 'Extrêmement positives' : score >= 80 ? 'Très positives' : 'Plutôt positives';
    game.meta!.steamReviews = { score, label, total: 12400 + (Number(r.id) % 90) * 1300 };
  }
  if (r.store) {
    if (r.store.installPath) game.installPath = r.store.installPath;
    game.launch = r.store.launch;
  } else if (installed) {
    game.sizeOnDisk = Math.round(r.sizeGb! * GB);
    game.installPath = r.platform === 'steam'
      ? `C:\\Program Files (x86)\\Steam\\steamapps\\common\\${r.title.replace(/[^\p{L}\p{N} ]/gu, '')}`
      : `C:\\Program Files\\Epic Games\\${r.id}`;
    // N° 51 : dates et build d'exemple, stables (dérivés de l'année de sortie).
    const y = Math.max(2019, r.year ?? 2022);
    game.install = { installedAt: `${y}-06-12T19:30:00.000Z`, updatedAt: '2026-11-20T08:15:00.000Z' };
    if (r.platform === 'steam') game.install.buildId = String(10_000_000 + (Number(r.id) % 9_000_000));
  }
  game.addedAt = `${Math.max(2016, (r.year ?? 2020) - 0)}-03-04T10:00:00.000Z`;
  if (r.xbox) game.xbox = r.xbox;
  if (r.platform === 'epic') {
    game.epic = { namespace: `demo${r.id.toLowerCase()}ns`, catalogItemId: `demo${r.id.toLowerCase()}item`, appName: r.id };
  }
  if (game.id === 'steam:1030300') {
    game.status = 'playing';
    game.userRating = 5;
  } else if (game.id === 'steam:2379780') {
    game.status = 'playing';
  } else if (game.id === 'steam:367520') {
    game.workshopModCount = 3;
  }
  return game;
}

export const DEMO_GAMES: Game[] = ROWS.map(toGame);

function demoNews(g: Game): NewsItem[] {
  if (getLanguage() === 'en') return demoNewsEn(g);
  const url = `https://store.steampowered.com/news/app/${g.platformId}`;
  const image = g.art.header;
  return [
    { id: `${g.platformId}-3`, title: 'Patch 1.0.3 : corrections et équilibrage', url, date: '2026-11-26T17:00:00.000Z', kind: 'patch', image,
      excerpt: `Cette mise à jour de ${g.title} corrige plusieurs plantages, améliore les performances et ajuste l’équilibrage de certains affrontements.` },
    { id: `${g.platformId}-2`, title: 'Feuille de route de l’hiver', url, date: '2026-11-12T15:00:00.000Z', kind: 'news', image,
      excerpt: `L’équipe de ${g.title} dévoile ses projets pour les prochains mois : nouveaux contenus, options d’accessibilité et surprises.` },
    { id: `${g.platformId}-1`, title: 'La communauté à l’honneur', url, date: '2026-10-30T12:00:00.000Z', kind: 'news', image,
      excerpt: `Fan arts, speedruns et créations : retour sur un mois de partages autour de ${g.title}.` },
  ];
}

function demoNewsEn(g: Game): NewsItem[] {
  const url = `https://store.steampowered.com/news/app/${g.platformId}`;
  const image = g.art.header;
  return [
    { id: `${g.platformId}-3`, title: 'Patch 1.0.3: fixes and balancing', url, date: '2026-11-26T17:00:00.000Z', kind: 'patch', image,
      excerpt: `This ${g.title} update fixes several crashes, improves performance and rebalances some fights.` },
    { id: `${g.platformId}-2`, title: 'Winter roadmap', url, date: '2026-11-12T15:00:00.000Z', kind: 'news', image,
      excerpt: `The ${g.title} team shares its plans for the coming months: new content, accessibility options and surprises.` },
    { id: `${g.platformId}-1`, title: 'Community spotlight', url, date: '2026-10-30T12:00:00.000Z', kind: 'news', image,
      excerpt: `Fan art, speedruns and creations: a look back at a month of sharing around ${g.title}.` },
  ];
}

/**
 * N° 54 : historique d'exemple déterministe : sessions réparties sur les 120 jours précédant la
 * dernière partie (aucune si le jeu n'a jamais été lancé).
 */
function demoHistory(g: Game): GameHistory | undefined {
  if (!g.lastPlayed || !g.playtimeMinutes) return undefined;
  const end = Date.parse(g.lastPlayed);
  if (Number.isNaN(end)) return undefined;
  let seed = [...g.id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
  const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) % 1000) / 1000;
  const sessions: PlaySession[] = [];
  for (let t = end, n = 0; n < 28 && t > end - 120 * 86_400_000; n++) {
    const minutes = 20 + Math.round(rnd() * 160);
    sessions.unshift({ start: new Date(t - minutes * 60_000).toISOString(), minutes, ...(rnd() > 0.3 ? { live: true } : {}) });
    t -= (1 + Math.round(rnd() * 7)) * 86_400_000;
  }
  const perDay = new Map<string, number>();
  for (const x of sessions) {
    const d = x.start.slice(0, 10);
    perDay.set(d, (perDay.get(d) ?? 0) + x.minutes);
  }
  return { days: [...perDay].map(([date, minutes]) => ({ date, minutes })).sort((a, b) => a.date.localeCompare(b.date)), sessions };
}

/** N° 58 : sessions d'exemple de toute la bibliothèque de démo. */
export function demoSessions(): (PlaySession & { gameId: string })[] {
  return DEMO_GAMES.flatMap((g) => (demoHistory(g)?.sessions ?? []).map((s) => ({ ...s, gameId: g.id }))).sort((a, b) => a.start.localeCompare(b.start));
}

/** N° 58 : activité quotidienne d'exemple déduite des sessions de démo. */
export function demoActivity(): { date: string; minutes: number; games: string[] }[] {
  const days = new Map<string, { minutes: number; games: Set<string> }>();
  for (const s of demoSessions()) {
    const d = s.start.slice(0, 10);
    const e = days.get(d) ?? { minutes: 0, games: new Set<string>() };
    e.minutes += s.minutes;
    e.games.add(s.gameId);
    days.set(d, e);
  }
  return [...days].map(([date, e]) => ({ date, minutes: e.minutes, games: [...e.games] })).sort((a, b) => a.date.localeCompare(b.date));
}

export function demoDetails(id: string): GameDetails {
  const i = DEMO_GAMES.findIndex((g) => g.id === id);
  if (i < 0) throw new Error(`Jeu introuvable : ${id}`);
  const game = localizeDemoGame(DEMO_GAMES[i]);
  const history = demoHistory(game);
  if (game.platform !== 'steam') return { game, achievements: null, news: null, ...(history ? { history } : {}) };
  const details: GameDetails = { game, achievements: achievementList(ROWS[i])?.map(localizeAchievement) ?? null, news: demoNews(game), ...(history ? { history } : {}) };
  // N° 66 : DLC d'exemple.
  details.dlc = game.id === 'steam:367520'
    ? [
        { id: '598190', name: `${game.title} - Official Soundtrack`, price: { currency: 'CAD', initial: 999, final: 999, discount: 0 } },
        { id: '916000', name: `${game.title} - Gods & Nightmares`, price: { currency: 'CAD', initial: 0, final: 0, discount: 0, free: true } },
      ]
    : [];
  if (game.id === 'steam:1030300' && game.art.hero && game.art.header) {
    details.localScreenshots = [game.art.header, game.art.hero];
  }
  if (game.id === 'steam:367520') {
    details.workshopMods = [
      { id: '2980142101', title: 'Custom Knight (Textures HD)', size: 48_200_000, updatedAt: '2026-10-12T18:00:00Z', url: 'https://steamcommunity.com/sharedfiles/filedetails/?id=2980142101' },
      { id: '2980142102', title: demoText('Benchwarp & Raccourcis'), size: 3_400_000, updatedAt: '2026-09-25T14:30:00Z', url: 'https://steamcommunity.com/sharedfiles/filedetails/?id=2980142102' },
      { id: '2980142103', title: demoText('Pack Musiques Orchestrales'), size: 142_000_000, updatedAt: '2026-08-03T09:15:00Z', url: 'https://steamcommunity.com/sharedfiles/filedetails/?id=2980142103' },
    ];
  }
  return details;
}

/** N° 85 : DLC en promo d'exemple pour des jeux Steam de la bibliothèque démo. */
export function demoDiscountedDlcs(): import('./types').DiscountedDlc[] {
  return [
    {
      id: '2138330',
      name: 'Cyberpunk 2077: Phantom Liberty',
      image: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2138330/header.jpg',
      price: { currency: 'CAD', initial: 2999, final: 1949, discount: 35 },
      gameId: 'steam:1091500',
      gameTitle: 'Cyberpunk 2077',
      url: 'https://store.steampowered.com/app/2138330',
    },
    {
      id: '2778580',
      name: 'ELDEN RING Shadow of the Erdtree',
      image: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2778580/header.jpg',
      price: { currency: 'CAD', initial: 3999, final: 2799, discount: 30 },
      gameId: 'steam:1245620',
      gameTitle: 'ELDEN RING',
      url: 'https://store.steampowered.com/app/2778580',
    },
    {
      id: '598190',
      name: 'Hollow Knight - Official Soundtrack',
      image: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/598190/header.jpg',
      price: { currency: 'CAD', initial: 999, final: 499, discount: 50 },
      gameId: 'steam:367520',
      gameTitle: 'Hollow Knight',
      url: 'https://store.steampowered.com/app/598190',
    },
  ].sort((a, b) => b.price.discount - a.price.discount || a.price.final - b.price.final);
}

import type { ReleaseNoteSection } from './release-notes';
import type {
  StoreBundles,
  StoreClaimInput,
  StoreDealsPage,
  StoreDealsQuery,
  StoreFreeGames,
  StoreFreeState,
  StoreFriendDeals,
  StoreGameDetail,
  StoreOffer,
  StoreReminderInput,
  StoreReminderLead,
  StoreSearchResult,
  StoreShop,
} from './store';
export type Platform = 'steam' | 'epic' | 'xbox' | 'riot' | 'battlenet' | 'ubisoft' | 'ea' | 'gog' | 'amazon' | 'rockstar' | 'manual';
/** Plateformes dont les jeux sont trouvés sur ce PC (fichiers des lanceurs, registre Windows, ajout manuel). */
export type StorePlatform = Exclude<Platform, 'steam' | 'epic'>;
/**
 * Commande de lancement d'un jeu hors Steam / Epic, exécutée par le processus principal après
 * vérification : adresse d'un lanceur (`uplay://…`), programme au chemin absolu, ou fichier à ouvrir.
 */
export type LaunchCommand = { url: string } | { exe: string; args?: string[]; cwd?: string } | { open: string };
export interface GameLaunch {
  play?: LaunchCommand;
  install?: LaunchCommand;
  uninstall?: LaunchCommand;
  /** Page du jeu dans la boutique de la plateforme (https). */
  store?: string;
  /** Noms des programmes du jeu (sans .exe), pour reconnaître une partie en cours. */
  processNames?: string[];
}
/** État d'un connecteur dans les réglages (« Autres plateformes »). */
export interface StoreStatus { platform: StorePlatform; enabled: boolean; detected: boolean; games: number; error?: string }
export interface Achievement {
  id: string; name: string; description?: string; icon?: string; unlocked: boolean; unlockedAt?: string;
  /** N° 22 : pourcentage mondial de joueurs ayant débloqué ce succès (0–100). */
  globalPercent?: number;
  /** N° 22 : succès caché (masqué par défaut tant qu'il est verrouillé). */
  hidden?: boolean;
}
export interface AchievementSummary { unlocked: number; total: number; recent: Achievement[] }
/** N° 68 : étape d'une mise à jour Steam (d'après les StateFlags / journal / CEF). */
export type UpdatePhase = 'starting' | 'verifying' | 'preallocating' | 'downloading' | 'installing' | 'finishing';
export interface UpdateState {
  status: 'up-to-date' | 'available' | 'queued' | 'downloading' | 'paused';
  bytesDone?: number;
  bytesTotal?: number;
  phase?: UpdatePhase;
  /** N° 68 : vitesse lissée (octets/s) pendant le téléchargement. */
  bytesPerSecond?: number;
  /** Vitesse de pointe atteinte pour cette mise à jour (octets/s). */
  peakBytesPerSecond?: number;
  /** Activité disque actuelle (lecture/écriture, octets/s). */
  diskBytesPerSecond?: number;
  /** Octets installés sur disque (staging) et total à installer. */
  stagedBytes?: number;
  stageTotal?: number;
  /** Temps restant estimé en secondes. */
  etaSeconds?: number;
  /** Position 0-indexée dans la file d'attente (0 = en cours, 1 = suivant…). */
  queuePosition?: number;
  /** Date planifiée par Steam pour cette mise à jour (ISO, lue depuis ScheduledAutoUpdate). */
  scheduledAt?: string;
  /** Heure de début de la mise à jour en cours (ISO). */
  startedAt?: string;
  /** Lancer automatiquement le jeu à la fin de la mise à jour (contrôle direct Steam). */
  launchOnComplete?: boolean;
  /** Message d'erreur lisible si Steam a refusé ou n'a pas réagi. */
  error?: string;
  /**
   * Steam n'a pas lancé la mise à jour : ArcadeX peut lui demander de vérifier les fichiers du jeu
   * (`steam://validate`, long), seulement sur un clic explicite (« Vérifier les fichiers du jeu »).
   */
  verifyNeeded?: boolean;
  /** Source des statistiques en direct. */
  source?: 'cef' | 'log' | 'acf' | 'epic';
  /** Mise à jour de shaders ou Workshop. */
  isShader?: boolean;
  isWorkshop?: boolean;
  /** Transfert réseau local (LAN) depuis un autre PC Steam. */
  lanPeer?: string;
  /** Mise à jour terminée récemment (ISO), affichée « Terminée » un moment dans le panneau. */
  finishedAt?: string;
}
/** Résultat vérifié d'une demande de mise à jour Steam (jamais déduit de la seule expédition CEF). */
export type SteamUpdateOutcomeStatus =
  | 'started'
  | 'queued-verified'
  | 'fallback-started'
  | 'cef-lost'
  | 'refused-scheduled'
  | 'refused-paused'
  | 'refused-game-running'
  | 'refused-only-on-launch'
  | 'refused-steam-not-ready'
  | 'refused'
  /** Steam n'a pas lancé la mise à jour : la vérification des fichiers (longue) attend un clic. */
  | 'needs-verify'
  /** Vérification des fichiers demandée à Steam sur un clic (pas encore confirmée par Steam). */
  | 'verify-sent';
export interface UpdateRequestResult {
  gameId: string;
  status: SteamUpdateOutcomeStatus;
  /** Échelon ayant confirmé ou tenté la demande (1 : CEF, 2 : priorisation, 3 : diagnostic / vérification demandée). */
  tier?: 1 | 2 | 3;
  error?: string;
  scheduledAt?: string;
}
/** Relevé horodaté des débits réseau et disque pour le graphique en direct. */
export interface DownloadSpeedSample {
  t: number;
  net: number;
  disk: number;
}
/** État global en direct du gestionnaire de téléchargements et mises à jour. */
export interface DownloadMonitorState {
  /** 'cef' = contrôle direct Steam connecté, 'fallback' = mode standard (journal + commandes). */
  mode: 'cef' | 'fallback';
  /** Le fichier `.cef-enable-remote-debugging` est présent dans le dossier Steam. */
  cefMarkerPresent: boolean;
  /** Toutes les mises à jour sont en pause. */
  allPaused: boolean;
  /** Limitation de bande passante Steam temporairement levée (mode direct). */
  throttlingSuspended: boolean;
  /** Jeu actuellement en téléchargement (`steam:xxx` ou `epic:xxx`). */
  activeGameId?: string;
  /** Débit réseau total actuel (octets/s). */
  networkBytesPerSecond: number;
  /** Débit réseau de pointe sur la session (octets/s). */
  peakNetworkBytesPerSecond: number;
  /** Débit disque actuel (octets/s). */
  diskBytesPerSecond: number;
  /** Volume total téléchargé durant la session (octets). */
  sessionDownloadedBytes: number;
  /** Historique glissant (≤ 60 points) pour le graphique temps réel réseau + disque. */
  history: DownloadSpeedSample[];
}
export interface SteamReviews { score: number; label: string; total: number }
/** N° 66 : prix actuel (centimes) dans la boutique ; `free` = jeu gratuit ; `estimated` = converti USD → CAD. */
export interface Price { currency: string; initial: number; final: number; discount: number; free?: boolean; estimated?: boolean }
/** N° 66 : un DLC du jeu dans la boutique Steam. */
export interface Dlc { id: string; name: string; image?: string; price?: Price; releaseDate?: string }
export interface TimeToBeat { main?: number; extra?: number; completionist?: number; source: 'igdb' }
export interface GameMeta {
  name?: string;
  description?: string; genres: string[]; tags: string[]; developer?: string; publisher?: string;
  releaseYear?: number; criticScore?: number; criticSource?: 'metacritic' | 'igdb'; screenshots: string[];
  steamReviews?: SteamReviews;
  /** Langue dans laquelle ces données ont été récupérées (absente : français, caches d'avant 0.3.63). */
  lang?: 'en' | 'fr';
  trailerUrl?: string;
  /** N° 64 : durées pour finir (minutes) : histoire, + extras, 100 %. null = cherché, introuvable. */
  timeToBeat?: TimeToBeat | null;
  /** N° 66 : prix actuel (null = plus en vente / inconnu). */
  price?: Price | null;
  /** N° 85 : identifiants Steam des DLC connus pour ce jeu (renvoyés gratuitement par appdetails). */
  dlcIds?: string[];
  /** Systèmes pris en charge (boutique Steam) : compatibilité Mac. */
  platforms?: { windows: boolean; mac: boolean; linux: boolean };
  /** Espace disque demandé par la boutique Steam (« configurations requises »), en octets, par système. */
  diskRequirement?: { windows?: number; mac?: number };
  fetchedAt: string;
}
/** N° 51 : informations d'installation lues dans les manifestes locaux (dates ISO). */
export interface InstallInfo { installedAt?: string; updatedAt?: string; buildId?: string; branch?: string }
/** N° 52 : lien perso ajouté sur la fiche d'un jeu (https seulement). */
export interface GameLink { title: string; url: string }
/** N° 54 : une session de jeu (début ISO, durée en minutes ; `live` = chronométrée en direct). */
export interface PlaySession { start: string; minutes: number; live?: boolean }
/** N° 54 : historique d'un jeu. */
export interface GameHistory { days: { date: string; minutes: number }[]; sessions: PlaySession[] }
/** N° 55 : une entrée du journal de partie. */
export interface JournalEntry { id: string; date: string; title?: string; text: string }
/** N° 56 : un objectif de la liste « À faire » d'un jeu. */
export interface TodoItem { id: string; text: string; done: boolean }
export interface EpicIds {
  namespace: string; catalogItemId: string; appName: string;
  /** Installé par le nouveau lanceur Epic (2026) : mises à jour confiées à ce lanceur, pas à Legendary. */
  newLauncher?: true;
}
export type GameStatus = 'backlog' | 'playing' | 'completed' | '100%' | 'abandoned';
export interface GameUserNote { status?: GameStatus | null; rating?: number | null; note?: string | null }
/** N° 35 : images remplaçables par jeu. */
export type ArtKind = 'cover' | 'hero' | 'logo';
export type CustomArt = Partial<Record<ArtKind, string>>;
/** N° 35 : image proposée par SteamGridDB. */
export interface ArtCandidate { url: string; thumb: string; width?: number; height?: number }
export interface ArtSearchResult { candidates: ArtCandidate[]; error?: 'no-key' | 'bad-key' | 'not-found' | 'network' }
export interface Game {
  id: string; platform: Platform; platformId: string; title: string;
  installed: boolean; installPath?: string; sizeOnDisk?: number; version?: string;
  playtimeMinutes: number | null; playtime2Weeks?: number; lastPlayed: string | null;
  achievements: AchievementSummary | null;
  art: { hero?: string; logo?: string; cover?: string; header?: string };
  meta: GameMeta | null; collections: string[]; favorite: boolean; hidden?: boolean;
  /** N° 40 : suivi personnel (omis si non renseigné). */
  status?: GameStatus; userRating?: number; userNote?: string;
  /** N° 47 : jeu nouvellement détecté dans la bibliothèque (< 7 jours). */
  isNew?: boolean;
  /** N° 51 : date de première détection du jeu par Steammm (ISO). */
  addedAt?: string;
  /** N° 51 : dates et build de l'installation (jeux installés). */
  install?: InstallInfo;
  /** N° 52 : liens perso. */
  links?: GameLink[];
  /** N° 55 : journal de partie (plus récent en premier). */
  journal?: JournalEntry[];
  /** N° 56 : liste « À faire ». */
  todos?: TodoItem[];
  /** N° 35 : images remplacées par l'utilisateur (déjà appliquées dans `art`). */
  customArt?: ArtKind[];
  update: UpdateState | null; epic?: EpicIds;
  /** Connecteurs : comment lancer, installer, désinstaller le jeu (plateformes hors Steam / Epic). */
  launch?: GameLaunch;
  /** Compatibilité Mac connue par la plateforme elle-même (catalogue Epic, installation sur ce Mac). */
  macSupport?: boolean;
  /** N° 80 : prix réellement payé (centimes, 0 = gratuit/offert) et date d'achat (YYYY-MM-DD). */
  paidPrice?: number;
  purchasedAt?: string;
  /** N° 81 : nombre de mods Steam Workshop souscrits localement pour ce jeu. */
  workshopModCount?: number;
  /** Compte Xbox connecté : titre, gamerscore, jeu joué seulement sur console. */
  xbox?: XboxGameInfo;
}
/** Données du compte Xbox pour un jeu (spec 2026-12-07-connexion-xbox-riot §5.2). */
export interface XboxGameInfo { titleId: string; gamerscore?: { current: number; total: number }; consoleOnly?: boolean }
/** N° 80 : prix payé et date d'achat saisis par l'utilisateur. */
export interface GamePurchase {
  paidPrice?: number | null;
  purchasedAt?: string | null;
}
/** N° 81 : mod Steam Workshop installé / souscrit (lu depuis appworkshop_<appId>.acf). */
export interface WorkshopMod {
  id: string;
  title: string;
  size?: number;
  updatedAt?: string;
  url: string;
}
export interface NewsItem { id: string; title: string; url: string; date: string; excerpt: string; kind: 'news' | 'patch'; image?: string }
export interface GameDetails { game: Game; achievements: Achievement[] | null; news: NewsItem[] | null; localScreenshots?: string[]; history?: GameHistory; dlc?: Dlc[] | null; workshopMods?: WorkshopMod[] }
export interface SourceError { source: Platform | 'igdb'; code: 'private-profile' | 'auth' | 'network' | 'bad-key' | 'unknown'; message: string }
/** N° 41 : activité enregistrée pour une journée (YYYY-MM-DD). */
export interface ActivityDay { date: string; minutes: number; games: string[] }
/** N° 42 : jeu actuellement lancé en direct. */
export interface LiveSession { gameId: string; startedAt: string }
export interface LibrarySnapshot {
  games: Game[]; refreshedAt: string | null; refreshing: boolean; errors: SourceError[]; steamRunning: boolean; demo: boolean;
  /** N° 10 : récupération des infos des jeux en cours (genres, notes, captures), sinon null / absent. */
  enrichment?: { done: number; total: number } | null;
  /** N° 14 : collections dans l'ordre choisi, avec leur nombre de jeux et leur couleur. */
  collections?: CollectionInfo[];
  /** N° 88 : définitions des collections intelligentes. */
  smartCollections?: SmartCollection[];
  /** N° 41 : historique quotidien de jeu enregistré. */
  activity?: ActivityDay[];
  /** N° 42 : session de jeu en cours en direct. */
  activeSession?: LiveSession | null;
  /** N° 58 : sessions récentes de toute la bibliothèque (2 000 au plus). */
  sessions?: (PlaySession & { gameId: string })[];
  /** Télémétrie et contrôle en direct des téléchargements / mises à jour. */
  downloads?: DownloadMonitorState;
}
/** N° 14 : une collection perso ; `color` = identifiant d'une couleur d'accent (« cyan »…). */
export interface CollectionInfo { name: string; count: number; color?: string; smart?: boolean; smartId?: string }
/** N° 88 : règles d'une collection intelligente (toutes les règles définies doivent correspondre). */
export interface SmartCollectionRules {
  platform?: Platform;
  genre?: string;
  installed?: boolean;
  neverPlayed?: boolean;
  maxHoursToBeat?: number;
  status?: GameStatus;
  minRating?: number;
  localCoop?: boolean;
  completedAchievements?: boolean;
}
export interface SmartCollection { id: string; name: string; rules: SmartCollectionRules }
export type CollectionStyles = Record<string, { color?: string }>;
export interface SettingsView { steam: { configured: boolean; steamId?: string; personaName?: string; avatarUrl?: string; detectedSteamId?: string }; epic: { loggedIn: boolean; displayName?: string }; igdb: { configured: boolean }; steamgriddb?: { configured: boolean }; itad?: { configured: boolean }; demo: boolean }
/** État de la mise à jour de Steammm lui-même (GitHub Releases, appli installée seulement). */
export interface AppUpdateState {
  status: 'unsupported' | 'idle' | 'checking' | 'available' | 'not-available' | 'downloading' | 'downloaded' | 'error';
  currentVersion: string; version?: string; notes?: string; percent?: number; error?: string;
  /** Notes en sections et en points, pour la fenêtre « Nouvelle version » (notes : le même contenu en texte simple). */
  notesDetail?: ReleaseNoteSection[];
  /** Avec 'error' : l'opération à relancer (« Réessayer »). */
  failedAction?: 'check' | 'download';
  /** Mac sans certificat : pas d'installation automatique, « Télécharger » ouvre la page de la release. */
  manual?: boolean;
}
/** N° 38 : intégration Windows (zone de notification, démarrage, notifications). */
export interface SystemPrefs {
  launchAtStartup: boolean; closeToTray: boolean; notifications: boolean; supported: boolean;
  /** N° 68 : « Mettre à jour » un jeu Steam : déclencher directement, ou ouvrir les Téléchargements de Steam. */
  steamUpdateMode?: 'direct' | 'downloads';
  /** N° 69 : « Mettre à jour » un jeu Epic : par le lanceur Epic (qui lance aussi le jeu) ou par Steammm (Legendary). */
  epicUpdateMode?: 'launcher' | 'steammm';
  /** N° 69 : Legendary est présent (appli installée). */
  epicUpdaterAvailable?: boolean;
  /** Amis Steam : présence et section « Tes amis » (activé par défaut). */
  showFriends?: boolean;
  /** Boutique comparateur de prix dans la barre du haut et la recherche (activée par défaut). */
  showStore?: boolean;
  /** N° 76 : afficher le jeu en cours dans Discord Rich Presence local (désactivé par défaut). */
  discordRpc?: boolean;
  /** N° 89 : met en pause les mises à jour gérées par ArcadeX pendant qu'un jeu tourne. */
  autoPauseUpdates?: boolean;
  /** Dossier de synchronisation PC ↔ Mac (null = pas de synchro). Changé par chooseSyncFolder / stopSync. */
  syncFolder?: string | null;
  /** N° 75 : dossier racine de sauvegarde des parties (disque local, cloud ou partage réseau). */
  backupFolder?: string | null;
  /** Bascule automatiquement en Mode salon plein écran lorsqu'une session Moonlight (Sunshine) démarre. */
  autoSalonOnMoonlight?: boolean;
  /** Connecteurs : plateformes coupées dans les réglages (absente = activée). */
  stores?: Partial<Record<StorePlatform, boolean>>;
  /** Langue de l'interface (absente = anglais). Propre à cet ordinateur, jamais synchronisée. */
  language?: 'en' | 'fr';
}
export interface GameBarGuideStatus {
  supported: boolean;
  disabled: boolean;
}
export interface EpicFreeGame { id: string; title: string; image?: string; url: string; startsAt?: string; endsAt?: string; upcoming?: boolean }
/** N° 85 : DLC en rabais d'un jeu Steam possédé par l'utilisateur. */
export interface DiscountedDlc { id: string; name: string; image?: string; price: Price; gameId: string; gameTitle: string; url: string }
/** N° 72 : jeu suivi dans la wishlist multi-boutiques (Steam, Epic et toutes les boutiques officielles via IsThereAnyDeal). */
export interface WishlistItem {
  id: string;
  title: string;
  platform: Platform;
  platformId: string;
  image?: string;
  steamPrice?: Price | null;
  epicPrice?: Price | null;
  /** Identifiant IsThereAnyDeal (UUID), pour suivre le prix sur toutes les boutiques officielles. */
  itadId?: string;
  /** Meilleure offre parmi toutes les boutiques officielles (IsThereAnyDeal). */
  bestStoreOffer?: StoreOffer | null;
  /** Offres suivantes (autres boutiques), pour comparer d'un coup d'œil. */
  otherOffers?: StoreOffer[];
  /** Nombre de boutiques officielles qui vendent ce jeu. */
  offerCount?: number;
  /** Plus bas prix historique toutes boutiques (IsThereAnyDeal ou CheapShark). */
  historyLow?: { price: number; currency: string; estimated?: boolean } | null;
  /** Bundles en cours qui contiennent ce jeu. */
  inBundles?: { id: string; title: string; shop: string; url: string }[];
  targetPrice?: number;
  targetDiscount?: number;
  steamUrl?: string;
  epicUrl?: string;
  addedAt?: string;
  manual?: boolean;
}
export interface WishlistSettings {
  /** Seuil par défaut en % de réduction déclenchant une alerte (ex. 50 pour −50 %). */
  defaultDiscountThreshold: number;
}
export interface WishlistSnapshot {
  items: WishlistItem[];
  settings: WishlistSettings;
  updatedAt: string | null;
  alertCount: number;
}
export interface WishlistAddInput {
  title: string;
  platform: Platform;
  platformId?: string;
  itadId?: string;
  image?: string;
  bestStoreOffer?: StoreOffer | null;
  otherOffers?: StoreOffer[];
  offerCount?: number;
  historyLow?: { price: number; currency: string; estimated?: boolean } | null;
  steamUrl?: string;
  epicUrl?: string;
  targetPrice?: number;
}
/** N° 82 : offre spéciale Steam en cours (prix en CAD). */
export interface SteamSpecialDeal {
  id: string;
  title: string;
  image?: string;
  price: Price;
  url: string;
}
/** N° 86 : plus bas prix historique (IsThereAnyDeal ou CheapShark). */
export interface HistoricalLow {
  amount: number;
  currency: string;
  cut: number;
  at?: string;
  isCurrentLow: boolean;
  estimated?: boolean;
}
/** N° 77 : état de Sunshine et commande de lancement pour le mode salon. */
export interface SalonInfo {
  sunshineInstalled: boolean;
  sunshinePath?: string;
  launchCommand: string;
  platform: string;
}
/** N° 75 : une sauvegarde horodatée d'un jeu. */
export interface SaveBackupEntry {
  id: string;
  createdAt: string;
  sizeBytes: number;
  fileCount: number;
  sourcePath?: string;
  note?: string;
  /** Copie coupée en cours de route (pas de meta.json) : à restaurer seulement après un avertissement. */
  incomplete?: boolean;
}
/** N° 75 : état des sauvegardes pour un jeu (dossier source + liste des backups). */
export interface GameSaveInfo {
  gameId: string;
  backupRoot: string | null;
  savePath: string | null;
  detectedPath: string | null;
  customPath: string | null;
  sourceExists: boolean;
  backups: SaveBackupEntry[];
}
/** Une bibliothèque Steam où installer un jeu, avec l'espace libre de son disque. */
export interface InstallLibrary { path: string; freeBytes: number | null; totalBytes: number | null; isSteamFolder: boolean }
/** Ce qu'il faut pour installer un jeu depuis ArcadeX (fenêtre « Installer »). */
export interface InstallOptions {
  /** Espace disque demandé par la boutique pour ce système (octets), si connu. */
  requiredBytes: number | null;
  /** Steam : bibliothèques possibles (vide : installation par le lanceur seulement). */
  libraries: InstallLibrary[];
  /** ArcadeX sait installer ce jeu lui-même (sans la fenêtre du lanceur). */
  canInstallInApp: boolean;
  /** Steam est ouvert : il sera redémarré discrètement. */
  steamRunning: boolean;
  /** Un jeu Steam est en cours : Steam ne peut pas être redémarré maintenant. */
  gameRunning: boolean;
}

export interface SteammmApi {
  getLibrary(): Promise<LibrarySnapshot>; refresh(): Promise<LibrarySnapshot>;
  getGameDetails(id: string): Promise<GameDetails>;
  getEpicFreeGames(): Promise<EpicFreeGame[]>;
  getDiscountedDlcs(): Promise<DiscountedDlc[]>;
  getSteamSpecials(): Promise<SteamSpecialDeal[]>;
  getHistoricalLows(steamAppIds: string[]): Promise<Record<string, HistoricalLow>>;
  getWishlist(): Promise<WishlistSnapshot>;
  refreshWishlist(): Promise<WishlistSnapshot>;
  addWishlistItem(input: WishlistAddInput): Promise<WishlistSnapshot>;
  removeWishlistItem(id: string): Promise<WishlistSnapshot>;
  updateWishlistTarget(id: string, targetPrice: number | null, targetDiscount?: number | null): Promise<WishlistSnapshot>;
  setWishlistSettings(patch: Partial<WishlistSettings>): Promise<WishlistSnapshot>;
  openExternalUrl(url: string): Promise<void>;
  play(id: string): Promise<void>; install(id: string): Promise<void>;
  /** Fenêtre « Installer » : bibliothèques, espace libre, espace demandé. */
  getInstallOptions(id: string): Promise<InstallOptions>;
  /** Installe un jeu Steam dans la bibliothèque choisie, sans la fenêtre de Steam. */
  installInApp(id: string, libraryPath: string): Promise<void>;
  update(id: string): Promise<UpdateRequestResult | void>; uninstall(id: string): Promise<void>;
  startSteam(): Promise<void>;
  openSteamDownloads(): Promise<void>; openStorePage(id: string): Promise<void>; openFolder(id: string): Promise<void>;
  /** N° 74 : connecteurs (« Autres plateformes ») : état de chaque plateforme, activation, jeux ajoutés à la main. */
  getStoreStatus(): Promise<StoreStatus[]>;
  setStoreEnabled(platform: StorePlatform, enabled: boolean): Promise<StoreStatus[]>;
  /** Boîte « Ajouter un jeu… » : fichier choisi et titre proposé (null : annulé). */
  chooseManualGame(): Promise<{ path: string; title: string } | null>;
  /** N'accepte qu'un fichier choisi par `chooseManualGame` (« manual-path-refused » sinon). */
  addManualGame(input: { title: string; path: string }): Promise<void>;
  removeManualGame(id: string): Promise<void>;
  setFavorite(id: string, favorite: boolean): Promise<void>; setHidden(id: string, hidden: boolean): Promise<void>; setCollections(id: string, collections: string[]): Promise<void>;
  /** N° 40 : statut personnel, note sur 5 et notes libres par jeu. */
  setGameNote(id: string, patch: GameUserNote): Promise<void>;
  /** N° 80 : prix réellement payé et date d'achat d'un jeu. */
  setGamePurchase(id: string, purchase: GamePurchase | null): Promise<void>;
  /** N° 52 : liens perso d'un jeu (remplace la liste). */
  setGameLinks(id: string, links: GameLink[]): Promise<void>;
  /** N° 55 et 56 : journal et liste « À faire » d'un jeu (remplacent la liste). */
  setGameJournal(id: string, entries: JournalEntry[]): Promise<void>;
  setGameTodos(id: string, todos: TodoItem[]): Promise<void>;
  /** N° 35 : images personnalisées (url null = image d'origine). */
  setCustomArt(id: string, kind: ArtKind, url: string | null): Promise<void>;
  /** N° 35 : image choisie sur le PC, envoyée en data URL (png, jpeg, webp, gif). */
  uploadCustomArt(id: string, kind: ArtKind, dataUrl: string): Promise<void>;
  searchCustomArt(id: string, kind: ArtKind): Promise<ArtSearchResult>;
  /** Images introuvables (toutes les adresses ont échoué) : l'appli cherche une image de remplacement. */
  reportMissingArt(id: string, kind: 'cover' | 'hero'): Promise<void>;
  /** N° 14 : gestion des collections. */
  renameCollection(from: string, to: string): Promise<void>; deleteCollection(name: string): Promise<void>;
  editCollection(ids: string[], name: string, add: boolean): Promise<void>;
  setCollectionLayout(order: string[], styles: CollectionStyles): Promise<void>;
  /** N° 88 : collections intelligentes (créer / modifier / supprimer). */
  saveSmartCollection(col: SmartCollection): Promise<void>;
  deleteSmartCollection(id: string): Promise<void>;
  /** N° 77 : mode salon (plein écran + infos Sunshine / Moonlight). */
  setFullScreen(on: boolean): Promise<boolean>;
  getSalonInfo(): Promise<SalonInfo>;
  onEnterSalon(cb: () => void): () => void;
  /** Empêche le bouton PS / Xbox d'ouvrir la Xbox Game Bar de Windows (registre utilisateur HKCU). */
  getGameBarStatus(): Promise<GameBarGuideStatus>;
  setGameBarDisabled(disabled: boolean): Promise<GameBarGuideStatus>;
  /** Télémétrie live (FPS/résolution/CPU/GPU/latence/Sunshine) et rapports de diagnostic d'incident. */
  getTelemetry(): Promise<TelemetrySnapshot>;
  getDiagnosticState(): Promise<DiagnosticRecordingState>;
  startDiagnosticRecording(category: DiagnosticCategory, clientSample?: ClientMetricsSample): Promise<DiagnosticRecordingState>;
  pushDiagnosticSample(sample: ClientMetricsSample): Promise<void>;
  stopDiagnosticRecording(note?: string): Promise<DiagnosticReportSummary>;
  captureDiagnosticReport(input: DiagnosticReportInput): Promise<DiagnosticReportSummary>;
  listDiagnosticReports(): Promise<DiagnosticReportSummary[]>;
  deleteDiagnosticReport(id: string): Promise<DiagnosticReportSummary[]>;
  openDiagnosticsFolder(): Promise<void>;
  /** N° 75 : sauvegarde et restauration des parties (backups horodatés). */
  chooseBackupFolder(): Promise<SystemPrefs | null>;
  getGameSaves(id: string): Promise<GameSaveInfo>;
  chooseGameSavePath(id: string): Promise<GameSaveInfo | null>;
  clearGameSavePath(id: string): Promise<GameSaveInfo>;
  backupGameSaves(id: string): Promise<GameSaveInfo>;
  restoreGameSaves(id: string, backupId: string, options?: { allowIncomplete?: boolean }): Promise<GameSaveInfo>;
  deleteGameSaveBackup(id: string, backupId: string): Promise<GameSaveInfo>;
  openGameSaveFolder(id: string): Promise<void>;
  getSettings(): Promise<SettingsView>;
  saveSteam(input: { apiKey: string; profile: string }): Promise<SettingsView>;
  epicLogin(): Promise<SettingsView>; epicLoginWithCode(code: string): Promise<SettingsView>; epicLogout(): Promise<SettingsView>;
  saveIgdb(input: { clientId: string; clientSecret: string }): Promise<SettingsView>;
  /** N° 35 : clé API SteamGridDB (vide = supprimer). */
  saveSteamGridDb(apiKey: string): Promise<SettingsView>;
  /** Boutique : clé API IsThereAnyDeal (vide = supprimer). */
  saveItadKey(apiKey: string): Promise<SettingsView>;
  /** Boutique comparateur de prix (IsThereAnyDeal + repli Steam/Epic). */
  storeSearch(query: string): Promise<StoreSearchResult>;
  storeDetails(id: string, opts?: { quick?: boolean }): Promise<StoreGameDetail>;
  storeShops(): Promise<StoreShop[]>;
  storeDeals(query?: StoreDealsQuery): Promise<StoreDealsPage>;
  storeFriendDeals(): Promise<StoreFriendDeals>;
  storeFreeGames(): Promise<StoreFreeGames>;
  storeBundles(): Promise<StoreBundles>;
  /** Rappels avant la fin d'un jeu gratuit et bilan des jeux gratuits récupérés. */
  getStoreFreeState(): Promise<StoreFreeState>;
  setStoreReminderLead(lead: StoreReminderLead): Promise<StoreFreeState>;
  toggleStoreReminder(input: StoreReminderInput): Promise<StoreFreeState>;
  markStoreFreeClaimed(input: StoreClaimInput): Promise<StoreFreeState>;
  unmarkStoreFreeClaimed(id: string): Promise<StoreFreeState>;
  setDemo(on: boolean): Promise<SettingsView>; clearCache(): Promise<void>;
  /** N° 38 : préférences système. */
  getSystemPrefs(): Promise<SystemPrefs>;
  /** N° 69 : annule une mise à jour Epic faite par Steammm. */
  cancelUpdate(id: string): Promise<void>;
  /** Met en pause la mise à jour d'un jeu (Steam ou Epic). */
  pauseUpdate(id: string): Promise<void>;
  /** Reprend une mise à jour en pause (ou lance la mise à jour). */
  resumeUpdate(id: string): Promise<void>;
  /** Passe un jeu en tête de file immédiatement (met le jeu en cours en attente). */
  prioritizeUpdate(id: string): Promise<void>;
  /** Jeu Steam : demande à Steam de vérifier les fichiers du jeu (long), seulement sur un clic explicite. */
  verifySteamFiles(id: string): Promise<UpdateRequestResult | void>;
  /** Déplace un jeu dans la file d'attente (monter / descendre). */
  moveUpdateInQueue(id: string, direction: 'up' | 'down'): Promise<void>;
  /** Retire un jeu de la file d'attente (Steam ou Epic). */
  removeUpdateFromQueue(id: string): Promise<void>;
  /** Met en pause toutes les mises à jour (Steam + Epic). */
  pauseAllUpdates(): Promise<void>;
  /** Reprend toutes les mises à jour en pause. */
  resumeAllUpdates(): Promise<void>;
  /** Suspend ou rétablit la limite de bande passante Steam (contrôle direct). */
  setDownloadThrottling(suspended: boolean): Promise<void>;
  /** Lance automatiquement le jeu une fois sa mise à jour terminée (contrôle direct). */
  setLaunchOnUpdateComplete(id: string): Promise<void>;
  /** Efface la section des mises à jour récemment terminées. */
  clearFinishedUpdates(): Promise<void>;
  /** Active ou désactive le contrôle direct de Steam (.cef-enable-remote-debugging) et redémarre Steam discrètement si demandé. */
  setSteamDirectControl(enabled: boolean, restartSteam: boolean): Promise<{ cefMarkerPresent: boolean; connected: boolean }>;
  setSystemPrefs(patch: Partial<Omit<SystemPrefs, 'supported'>>): Promise<SystemPrefs>;
  getAppUpdate(): Promise<AppUpdateState>; checkAppUpdate(): Promise<AppUpdateState>;
  downloadAppUpdate(): Promise<void>; installAppUpdate(): Promise<void>;
  onAppUpdate(cb: (s: AppUpdateState) => void): () => void;
  onLibraryChanged(cb: (s: LibrarySnapshot) => void): () => void;
  /** Amis Steam : présence (bouton de la barre du haut). */
  getFriends(): Promise<FriendsSnapshot>;
  /** Recharge la présence maintenant (ouverture de la liste, « Réessayer »). */
  refreshFriends(): Promise<FriendsSnapshot>;
  /** Amis qui ont un jeu Steam (appId) ; avec leurs succès si `withAchievements`. */
  getFriendsForGame(appId: string, withAchievements: boolean): Promise<GameFriends>;
  onFriendsChanged(cb: (s: FriendsSnapshot) => void): () => void;
  /** Synchronisation PC ↔ Mac. */
  getSync(): Promise<SyncState>;
  /** Ouvre le sélecteur de dossier du système ; null = annulé. */
  chooseSyncFolder(): Promise<SyncState | null>;
  syncNow(): Promise<SyncState>;
  stopSync(): Promise<SyncState>;
  onSyncChanged(cb: (s: SyncState) => void): () => void;
  /** Tous les amis (jeux, 2 dernières semaines) et le fil d'activité. */
  getFriendsOverview(): Promise<FriendsOverview>;
  /** Profil d'un ami (null : pas un ami, amis désactivés ou Steam non configuré). */
  getFriendProfile(steamId: string): Promise<FriendProfile | null>;
  /** Genres (boutique) et succès de ses jeux les plus joués : plus lent, en arrière-plan. */
  getFriendProfileExtras(steamId: string, myAppIds: string[], part: 'achievements' | 'genres'): Promise<FriendProfileExtras>;
  /** Amis multi-plateformes : fiches (une par personne, avec ses comptes), synchronisées PC ↔ Mac. */
  getFriendLinks(): Promise<LinkedFriend[]>;
  /** Remplace les fiches ; la liste est revérifiée et rendue telle qu'enregistrée. */
  setFriendLinks(list: LinkedFriend[]): Promise<LinkedFriend[]>;
  /** Compte Xbox (spec 2026-12-07-connexion-xbox-riot) : état, connexion (fenêtre Microsoft), amis, profil d'un ami. */
  getXboxStatus(): Promise<XboxStatus>;
  xboxLogin(): Promise<XboxStatus>;
  xboxLogout(): Promise<XboxStatus>;
  getXboxFriends(): Promise<XboxFriendsSnapshot>;
  getXboxFriendProfile(xuid: string): Promise<XboxFriendProfile | null>;
  /** Messages courts du processus principal à afficher en toast (ex. échec d'une mise à jour Epic). */
  onNotice(cb: (message: string) => void): () => void;
  windowControl(action: 'minimize' | 'maximize' | 'close'): void;
  /** N° 36 : boutons de fenêtre natifs (Windows) : l'appli ne dessine pas les siens. */
  nativeWindowControls(): boolean;
  /** Système de l'ordinateur ('web' dans l'aperçu navigateur) : adaptations Mac (feux tricolores, compatibilité). */
  platform(): 'win32' | 'darwin' | 'linux' | 'web';
  /** N° 36 : couleur des symboles des boutons natifs (texte du thème). */
  setTitleBarSymbolColor(color: string): void;
  /** N° 36 : fenêtre agrandie ou non (boutons dessinés par l'appli). */
  getWindowState(): Promise<{ maximized: boolean; fullScreen?: boolean }>;
  /** N° 39 : Mica / Acrylic disponibles (Windows 11 22H2+). */
  windowMaterialSupported(): boolean;
  /** N° 39 : matière de fond de la fenêtre ; `dark` = teinte sombre (thème). */
  setWindowMaterial(material: 'off' | 'mica' | 'acrylic', dark: boolean): void;
  onWindowState(cb: (s: { maximized: boolean }) => void): () => void;
  /** N° 34 : zoom de toute l'interface (1 = 100 %). */
  setZoom(factor: number): void;
}

/** Amis Steam (spec 2026-11-29-friends-design). */
export type FriendStatus = 'ingame' | 'online' | 'busy' | 'away' | 'offline';
/** Groupes de la liste : `away` réunit absent et occupé. */
export type PresenceGroup = 'ingame' | 'online' | 'away' | 'offline';
export interface FriendPresence {
  /** `name` : nom affiché (nom donné dans ArcadeX, sinon surnom Steam, sinon pseudo). */
  steamId: string; name: string; avatarUrl?: string; status: FriendStatus;
  /** Pseudo Steam, seulement quand `name` est un surnom ou un nom donné (affiché en petit à côté). */
  personaName?: string;
  gameName?: string; gameAppId?: string;
  /** Début de la partie, seulement si l'appli l'a vu commencer. */
  inGameSince?: string;
  /** Dernière déconnexion (si Steam la donne). */
  lastSeen?: string;
  /** Profil (détails de jeu) privé. */
  private: boolean;
}
export interface FriendsSnapshot {
  state: 'disabled' | 'unconfigured' | 'loading' | 'ok' | 'private-list' | 'error';
  friends: FriendPresence[]; updatedAt: string | null; demo?: boolean;
  /** Dernière fois que des jeux d'amis ont été chargés : la fiche se met alors à jour. */
  gamesAt?: string;
  /** Surnoms Steam trouvés au dernier relevé (absent : jamais lus, Contrôle direct inactif). */
  nicknamesFound?: number;
}
export interface FriendGameEntry {
  steamId: string; name: string; avatarUrl?: string; playtimeMinutes: number; lastPlayed: string | null; inGame: boolean;
  /** Pseudo Steam quand `name` est un surnom ou un nom donné. */
  personaName?: string;
  /** Absent = non demandé ; null = inconnu ou privé. */
  achievements?: { unlocked: number; total: number } | null;
}
export interface GameFriends { status: 'ok' | 'loading-games' | 'unavailable'; owners: FriendGameEntry[]; privateCount: number }

/** Profil d'un ami (spec 2026-11-29-friend-profile-design). `null` = inconnu (échec réseau). */
export interface FriendOwnedGame { appId: string; name: string; playtimeMinutes: number; lastPlayed: string | null }
export interface FriendRecentGame { appId: string; name: string; minutes2Weeks: number; playtimeMinutes: number }
export interface FriendProfile {
  presence: FriendPresence;
  avatarFull?: string;
  createdAt?: string;
  country?: string;
  friendSince?: string;
  level: number | null;
  badges: number | null;
  xp: number | null;
  recent: FriendRecentGame[] | 'private' | null;
  games: FriendOwnedGame[] | 'private' | null;
  commonFriends: FriendPresence[] | 'private' | null;
}
export interface FriendProfileExtras {
  /** Genres (boutique) de ses jeux les plus joués que l'utilisateur n'a pas. */
  genres: Record<string, string[]>;
  /** Succès de ses jeux les plus joués (null = inconnu ou privé). */
  achievements: Record<string, { unlocked: number; total: number } | null>;
}

/** Page « Tes amis » (spec 2026-11-29-friends-hub-design). */
export type FriendEventKind = 'new-game' | 'first-play' | 'session';
export interface FriendEvent { friendId: string; kind: FriendEventKind; appId: string; name: string; at: string; minutes?: number }
export interface FriendOverviewEntry {
  presence: FriendPresence;
  /** [appId, minutes] de tous ses jeux. */
  games: [string, number][] | 'private' | null;
  recent: FriendRecentGame[] | 'private' | null;
  /** Date où vous êtes devenus amis sur Steam (si Steam la donne). */
  friendSince?: string;
  /** Nom de son jeu le plus joué (si connu), pour le titre « Le fidèle ». */
  topGameName?: string;
}
export interface FriendsOverview { status: 'ok' | 'loading' | 'unavailable'; friends: FriendOverviewEntry[]; events: FriendEvent[]; demo?: boolean }

/** Amis multi-plateformes (spec 2026-12-06-amis-multiplateformes-design) : plateformes où un ami peut avoir un compte. */
export type FriendAccountPlatform = Extract<Platform, 'steam' | 'epic' | 'xbox' | 'riot' | 'battlenet' | 'ubisoft' | 'ea' | 'gog' | 'rockstar'>;
/** Un compte d'ami : SteamID, Riot ID « Pseudo#TAG », BattleTag « Pseudo#1234 » ou pseudo. */
export interface FriendAccount { platform: FriendAccountPlatform; id: string }
/** Une personne et ses comptes sur plusieurs plateformes (au plus un compte Steam). */
export interface LinkedFriend { id: string; name: string; accounts: FriendAccount[]; createdAt: string }

/** Compte Xbox (spec 2026-12-07-connexion-xbox-riot-design). */
export interface XboxStatus {
  /** unavailable : connexion pas encore activée dans cette version ; expired : à reconnecter. */
  state: 'unavailable' | 'signed-out' | 'ok' | 'expired' | 'error';
  gamertag?: string; avatarUrl?: string; updatedAt: string | null; error?: string; demo?: boolean;
}
export interface XboxFriendGame {
  titleId: string; name: string; minutes: number | null; lastPlayed: string | null;
  achievements: { unlocked: number; total: number } | null;
  gamerscore: { current: number; total: number } | null;
  image?: string;
}
export interface XboxFriend {
  xuid: string; gamertag: string;
  /** Gamertag moderne avec son suffixe (« Noa#123 »). */
  uniqueGamertag?: string;
  avatarUrl?: string; status: FriendStatus; gameName?: string; presenceText?: string;
  /** Heures et jeux connus ; 'private' : jeux privés ; null : pas encore lus. */
  totals: { minutes: number; owned: number } | 'private' | null;
}
export interface XboxFriendsSnapshot { state: 'signed-out' | 'loading' | 'ok' | 'error'; friends: XboxFriend[]; updatedAt: string | null; demo?: boolean }
export interface XboxFriendProfile { friend: XboxFriend; games: XboxFriendGame[] | 'private' | null; gamerscore: number | null }

/** Synchronisation PC ↔ Mac par un dossier cloud (spec 2026-11-29-macos-sync-design §6). */
export interface SyncState {
  status: 'off' | 'idle' | 'syncing' | 'ok' | 'error';
  folder?: string;
  lastSyncAt?: string;
  /** Nom de l'autre ordinateur vu dans le fichier de synchro. */
  otherDevice?: string;
  error?: string;
  /** Synchro faite, mais avec une précaution à signaler (données récupérées, suppressions massives ignorées…). */
  warning?: string;
}

/** Télémétrie temps réel (Mode salon / HUD TV) et rapports de diagnostic d'incident. */
export type DiagnosticCategory = 'lag' | 'controller' | 'display_audio' | 'launch' | 'network' | 'other';

export interface TelemetrySnapshot {
  ts: string;
  display: {
    width: number;
    height: number;
    scaleFactor: number;
    refreshRateHz: number | null;
    fullScreen: boolean;
  };
  system: {
    cpuPercent: number | null;
    ramUsedBytes: number;
    ramTotalBytes: number;
    ramPercent: number;
    gpu?: {
      name: string;
      utilizationPercent: number | null;
      temperatureC: number | null;
      vramUsedMb: number | null;
      vramTotalMb: number | null;
    };
  };
  streaming: {
    sunshineInstalled: boolean;
    sunshineRunning: boolean;
    sunshineSessionActive: boolean;
    localLatencyMs: number | null;
    networkType?: 'ethernet' | 'wifi' | 'other';
  };
  activeGameTitle?: string;
}

export interface ClientGamepadSample {
  id: string;
  mapping: string;
  buttons: number;
  axes: number;
  maxDrift?: number;
  pollHz?: number;
  lastInputLatencyMs?: number;
}

export interface ClientMetricsSample {
  ts: string;
  fps: number | null;
  frameTimeMs: number | null;
  worstFrameTimeMs?: number | null;
  route: string;
  gamepads: ClientGamepadSample[];
}

export interface DiagnosticRecordingState {
  recording: boolean;
  startedAt: string | null;
  category: DiagnosticCategory;
  sampleCount: number;
}

export interface DiagnosticReportSummary {
  id: string;
  fileName: string;
  createdAt: string;
  category: DiagnosticCategory;
  note?: string;
  durationSec: number;
  sampleCount: number;
  summaryText: string;
}

export interface DiagnosticReportInput {
  category: DiagnosticCategory;
  note?: string;
  clientSample?: ClientMetricsSample;
  samples?: ClientMetricsSample[];
}

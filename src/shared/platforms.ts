import type { Game, Platform, StorePlatform, StoreStatus } from './types';
import { getLanguage, t } from './i18n';

/**
 * Registre partagé des plateformes (connecteurs) : un seul endroit pour les noms, couleurs,
 * lanceurs et l'ordre d'affichage, au lieu de « Steam, sinon Epic » dispersé dans l'appli.
 */
export interface PlatformInfo {
  /** Nom affiché (badge, fiche, stats, Discord). */
  name: string;
  /** Nom court des puces de filtre et de l'espace disque. */
  short: string;
  /** Lanceur à ouvrir (« Ouvrir … ») ; null pour un jeu ajouté à la main. */
  launcher: string | null;
  /** Libellé de l'identifiant sur la fiche du jeu. */
  idLabel: string;
  /** Jeton CSS de la couleur de la plateforme (défini dans styles.css). */
  color: string;
  /** `account` : bibliothèque lue par le compte ; `local` : jeux trouvés sur ce PC. */
  source: 'account' | 'local';
}

/** Ordre d'affichage : Steam, Epic, puis les lanceurs les plus courants. */
export const PLATFORMS: readonly Platform[] = ['steam', 'epic', 'xbox', 'riot', 'battlenet', 'ubisoft', 'ea', 'gog', 'amazon', 'rockstar', 'manual'];

/** Plateformes lues sur ce PC (activables une à une dans les réglages). */
export const STORE_PLATFORMS: readonly StorePlatform[] = ['xbox', 'riot', 'battlenet', 'ubisoft', 'ea', 'gog', 'amazon', 'rockstar', 'manual'];

const local = (name: string | (() => string), launcher: string | null, idLabel: () => string, p: StorePlatform): PlatformInfo => ({
  get name() { return typeof name === 'string' ? name : name(); },
  get short() { return this.name; },
  launcher,
  get idLabel() { return idLabel(); },
  color: `var(--${p})`,
  source: 'local',
});

export const PLATFORM_INFO: Readonly<Record<Platform, PlatformInfo>> = {
  steam: { name: 'Steam', short: 'Steam', launcher: 'Steam', get idLabel() { return t('AppID Steam'); }, color: 'var(--steam)', source: 'account' },
  epic: { name: 'Epic Games', short: 'Epic', launcher: 'Epic Games Launcher', get idLabel() { return t('ID Epic'); }, color: 'var(--epic)', source: 'account' },
  xbox: { ...local('Xbox', null, () => t('Paquet Xbox'), 'xbox'), get launcher() { return t('l’appli Xbox'); } },
  riot: local('Riot Games', 'Riot Client', () => t('Produit Riot'), 'riot'),
  battlenet: local('Battle.net', 'Battle.net', () => t('Code Battle.net'), 'battlenet'),
  ubisoft: local('Ubisoft Connect', 'Ubisoft Connect', () => t('ID Ubisoft'), 'ubisoft'),
  ea: local('EA app', 'EA app', () => t('ID EA'), 'ea'),
  gog: local('GOG', 'GOG Galaxy', () => t('ID GOG'), 'gog'),
  amazon: local('Amazon Games', 'Amazon Games', () => t('ID Amazon'), 'amazon'),
  rockstar: local('Rockstar Games', 'Rockstar Games Launcher', () => t('ID Rockstar'), 'rockstar'),
  manual: local(() => t('Ajout manuel'), null, () => t('ID local'), 'manual'),
};

export function isPlatform(v: unknown): v is Platform {
  return typeof v === 'string' && (PLATFORMS as readonly string[]).includes(v);
}

export function isStorePlatform(v: unknown): v is StorePlatform {
  return typeof v === 'string' && (STORE_PLATFORMS as readonly string[]).includes(v);
}

/** Nom affiché ; « Autre » pour une valeur inconnue (cache abîmé ou plus ancien). */
export function platformName(p: Platform): string {
  return isPlatform(p) ? PLATFORM_INFO[p].name : t('Autre');
}

export function platformColor(p: Platform): string {
  return isPlatform(p) ? PLATFORM_INFO[p].color : 'var(--manual)';
}

/** Position dans l'ordre d'affichage (une valeur inconnue passe en dernier). */
export function platformRank(p: Platform): number {
  const i = PLATFORMS.indexOf(p);
  return i < 0 ? PLATFORMS.length : i;
}

/** Bouton qui ouvre le lanceur du jeu (installation, page du jeu) ; null pour un jeu ajouté à la main. */
export function openLauncherLabel(p: Platform): string | null {
  if (p === 'epic') return t('Ouvrir le lanceur Epic');
  const launcher = isPlatform(p) ? PLATFORM_INFO[p].launcher : null;
  return launcher ? t('Ouvrir {launcher}', { launcher }) : null;
}

/** Phrase de la fenêtre « Installer » quand l'installation passe par le lanceur de la plateforme. */
export function installHint(p: Platform): string {
  if (p === 'steam') return t('Steam est introuvable ici : la fenêtre d’installation de Steam va s’ouvrir.');
  if (p === 'epic') return t('Le lanceur Epic va s’ouvrir pour choisir le dossier et lancer le téléchargement.');
  const launcher = (isPlatform(p) && PLATFORM_INFO[p].launcher) || t('Le lanceur');
  const s = t('{launcher} va s’ouvrir pour installer le jeu.', { launcher });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Comparateur stable et symétrique entre deux plateformes. */
export function comparePlatforms(a: Platform, b: Platform): number {
  return platformRank(a) - platformRank(b);
}

/** État des connecteurs déduit d'une liste de jeux (mode démo) : chaque plateforme activée. */
export function storeStatusFromGames(games: readonly Pick<Game, 'platform'>[]): StoreStatus[] {
  return STORE_PLATFORMS.map((platform) => {
    const n = games.filter((g) => g.platform === platform).length;
    return { platform, enabled: true, detected: n > 0, games: n };
  });
}

/**
 * Page du jeu dans sa boutique : Steam, Epic, sinon l'adresse https donnée par son connecteur (Xbox) ;
 * null pour un jeu sans page (Riot, ajout manuel…) ou une adresse douteuse. Le bouton « Boutique »
 * n'est montré que si elle existe ; le processus principal la recalcule avant de l'ouvrir.
 */
export function storeUrl(g: Pick<Game, 'platform' | 'platformId' | 'title' | 'launch'>): string | null {
  if (g.platform === 'steam') return `https://store.steampowered.com/app/${g.platformId}/`;
  if (g.platform === 'epic') return `https://store.epicgames.com/${getLanguage() === 'en' ? 'en-US' : 'fr'}/browse?q=${encodeURIComponent(g.title)}`;
  const page = g.launch?.store;
  return typeof page === 'string' && /^https:\/\/[^\s"<>]+$/.test(page) && page.length <= 2048 ? page : null;
}

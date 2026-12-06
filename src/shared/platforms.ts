import type { Platform, StorePlatform } from './types';

/**
 * Registre partagé des plateformes (connecteurs) : un seul endroit pour les noms, couleurs,
 * lanceurs et l'ordre d'affichage, au lieu de « Steam, sinon Epic » dispersé dans l'appli.
 */
export interface PlatformInfo {
  /** Nom affiché (badge, filtres, fiche, Discord). */
  name: string;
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

const local = (name: string, launcher: string | null, idLabel: string, p: StorePlatform): PlatformInfo => ({
  name,
  launcher,
  idLabel,
  color: `var(--${p})`,
  source: 'local',
});

export const PLATFORM_INFO: Readonly<Record<Platform, PlatformInfo>> = {
  steam: { name: 'Steam', launcher: 'Steam', idLabel: 'AppID Steam', color: 'var(--steam)', source: 'account' },
  epic: { name: 'Epic Games', launcher: 'Epic Games Launcher', idLabel: 'ID Epic', color: 'var(--epic)', source: 'account' },
  xbox: local('Xbox', 'l’appli Xbox', 'Paquet Xbox', 'xbox'),
  riot: local('Riot Games', 'Riot Client', 'Produit Riot', 'riot'),
  battlenet: local('Battle.net', 'Battle.net', 'Code Battle.net', 'battlenet'),
  ubisoft: local('Ubisoft Connect', 'Ubisoft Connect', 'ID Ubisoft', 'ubisoft'),
  ea: local('EA app', 'EA app', 'ID EA', 'ea'),
  gog: local('GOG', 'GOG Galaxy', 'ID GOG', 'gog'),
  amazon: local('Amazon Games', 'Amazon Games', 'ID Amazon', 'amazon'),
  rockstar: local('Rockstar Games', 'Rockstar Games Launcher', 'ID Rockstar', 'rockstar'),
  manual: local('Ajout manuel', null, 'ID local', 'manual'),
};

export function isPlatform(v: unknown): v is Platform {
  return typeof v === 'string' && (PLATFORMS as readonly string[]).includes(v);
}

export function isStorePlatform(v: unknown): v is StorePlatform {
  return typeof v === 'string' && (STORE_PLATFORMS as readonly string[]).includes(v);
}

/** Nom affiché ; « Autre » pour une valeur inconnue (cache abîmé ou plus ancien). */
export function platformName(p: Platform): string {
  return isPlatform(p) ? PLATFORM_INFO[p].name : 'Autre';
}

export function platformColor(p: Platform): string {
  return isPlatform(p) ? PLATFORM_INFO[p].color : 'var(--manual)';
}

/** Position dans l'ordre d'affichage (une valeur inconnue passe en dernier). */
export function platformRank(p: Platform): number {
  const i = PLATFORMS.indexOf(p);
  return i < 0 ? PLATFORMS.length : i;
}

/** Comparateur stable et symétrique entre deux plateformes. */
export function comparePlatforms(a: Platform, b: Platform): number {
  return platformRank(a) - platformRank(b);
}

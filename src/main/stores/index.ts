import { platformName, STORE_PLATFORMS } from '@shared/platforms';
import type { Game, SourceError, StorePlatform, StoreStatus } from '@shared/types';
import { detectAmazon } from './amazon';
import { detectBattleNet } from './battlenet';
import { detectEa } from './ea';
import type { StoreEnv } from './env';
import type { StoreDetector, StoreScan } from './game';
import { detectGog } from './gog';
import { detectRiot } from './riot';
import { detectRockstar } from './rockstar';
import { detectUbisoft } from './ubisoft';
import { detectXbox } from './xbox';
import { t } from '@shared/i18n';

/** Plateformes lues sur le PC (les jeux manuels viennent de leur propre liste). */
export type DetectedPlatform = Exclude<StorePlatform, 'manual'>;

export const DETECTORS: Readonly<Record<DetectedPlatform, StoreDetector>> = {
  xbox: detectXbox,
  riot: detectRiot,
  battlenet: detectBattleNet,
  ubisoft: detectUbisoft,
  ea: detectEa,
  gog: detectGog,
  amazon: detectAmazon,
  rockstar: detectRockstar,
};

export interface StoreLoadOptions {
  /** Plateforme activée dans les Réglages (une plateforme coupée n'est pas lue du tout). */
  enabled(p: StorePlatform): boolean;
  /** Jeux ajoutés à la main, déjà prêts pour la bibliothèque. */
  manual(): Promise<Game[]>;
  /** Pour les tests : remplace certains connecteurs. */
  detectors?: Partial<Record<DetectedPlatform, StoreDetector>>;
}

export interface StoreLoadResult {
  games: Game[];
  errors: SourceError[];
  /** État de chaque plateforme, dans l'ordre d'affichage (carte « Autres plateformes » des Réglages). */
  status: StoreStatus[];
  /** Compte Xbox : true = ses jeux sont inclus ; false = déconnecté (ses données quittent la bibliothèque). */
  xboxAccount?: boolean;
}

const failure = (p: StorePlatform) => (p === 'manual' ? t('Impossible de lire les jeux ajoutés à la main.') : t('Impossible de lire les jeux {platformName}.', { platformName: platformName(p) }));

/** Lit toutes les plateformes en parallèle ; un connecteur en échec ne touche que lui-même. */
export async function loadStoreGames(env: StoreEnv, opts: StoreLoadOptions): Promise<StoreLoadResult> {
  const detectors = { ...DETECTORS, ...opts.detectors };
  const scans = await Promise.all(
    STORE_PLATFORMS.map(async (platform): Promise<{ platform: StorePlatform; enabled: boolean; scan: StoreScan }> => {
      if (!opts.enabled(platform)) return { platform, enabled: false, scan: { games: [], detected: false } };
      try {
        const scan = platform === 'manual' ? { games: await opts.manual(), detected: true } : await detectors[platform](env);
        return { platform, enabled: true, scan };
      } catch (err) {
        console.warn(`[connecteurs] ${platform} illisible :`, err instanceof Error ? err.message : err);
        return { platform, enabled: true, scan: { games: [], detected: true, error: failure(platform) } };
      }
    }),
  );
  return {
    games: scans.flatMap((s) => s.scan.games),
    errors: scans.flatMap(({ platform, scan }) => (scan.error ? [{ source: platform, code: 'unknown' as const, message: scan.error }] : [])),
    status: scans.map(({ platform, enabled, scan }) => ({
      platform,
      enabled,
      detected: scan.detected,
      games: scan.games.length,
      ...(scan.error ? { error: scan.error } : {}),
    })),
  };
}

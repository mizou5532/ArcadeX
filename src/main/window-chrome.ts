import type { BrowserWindowConstructorOptions } from 'electron';

/**
 * N° 36 : sous Windows, vrais boutons de fenêtre (Réduire / Agrandir-Restaurer / Fermer) dessinés par
 * le système par-dessus la barre du haut (`titleBarOverlay`) : disposition Snap au survol
 * d'« Agrandir », info-bulles et comportement natifs. Ailleurs (dev Linux / macOS) : fenêtre sans
 * cadre et boutons dessinés par l'appli.
 */

export const TITLE_BAR_OVERLAY_HEIGHT = 40;
const DEFAULT_SYMBOL_COLOR = '#f4f5f7';

export function usesNativeWindowControls(platform: NodeJS.Platform): boolean {
  return platform === 'win32';
}

export function windowChromeOptions(platform: NodeJS.Platform): BrowserWindowConstructorOptions {
  if (!usesNativeWindowControls(platform)) return { frame: false };
  return {
    titleBarStyle: 'hidden',
    // Fond transparent : la barre du haut (flottante sur les bannières) reste visible dessous.
    titleBarOverlay: { color: '#00000000', symbolColor: DEFAULT_SYMBOL_COLOR, height: TITLE_BAR_OVERLAY_HEIGHT },
  };
}

/** Couleur des symboles envoyée par le rendu (couleur du texte du thème) : #rgb, #rrggbb ou #rrggbbaa. */
export function sanitizeSymbolColor(v: unknown): string | null {
  return typeof v === 'string' && /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(v.trim()) ? v.trim() : null;
}

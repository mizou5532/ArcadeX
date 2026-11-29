import { release } from 'node:os';
import type { BrowserWindowConstructorOptions } from 'electron';
import { GLASS_MATERIALS, supportsBackgroundMaterial, type GlassMaterial } from '@shared/window';

/**
 * N° 36 : sous Windows, vrais boutons de fenêtre (Réduire / Agrandir-Restaurer / Fermer) dessinés par
 * le système par-dessus la barre du haut (`titleBarOverlay`) : disposition Snap au survol
 * d'« Agrandir », info-bulles et comportement natifs. Ailleurs (dev Linux / macOS) : fenêtre sans
 * cadre et boutons dessinés par l'appli.
 */

export const TITLE_BAR_OVERLAY_HEIGHT = 40;
const DEFAULT_SYMBOL_COLOR = '#f4f5f7';

export function usesNativeWindowControls(platform: NodeJS.Platform): boolean {
  return platform === 'win32' || platform === 'darwin';
}

export function windowChromeOptions(platform: NodeJS.Platform): BrowserWindowConstructorOptions {
  // Mac : feux tricolores natifs par-dessus la barre du haut (place réservée à gauche par le rendu).
  if (platform === 'darwin') return { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 16, y: 18 } };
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

/** Fond opaque d'origine de la fenêtre (thème « Nuit »), rétabli quand l'effet de verre est coupé. */
export const OPAQUE_BACKGROUND = '#07080c';

interface MaterialWindow {
  setBackgroundMaterial(m: 'none' | 'mica' | 'acrylic'): void;
  setBackgroundColor(c: string): void;
}

/**
 * N° 39 : Mica / Acrylic (Windows 11 22H2+). Le fond de la fenêtre devient transparent pour laisser
 * voir la matière ; sa teinte claire ou sombre suit le thème (`nativeTheme.themeSource`).
 */
export function applyWindowMaterial(
  win: MaterialWindow,
  material: unknown,
  dark: boolean,
  theme: { themeSource: 'system' | 'light' | 'dark' },
  platform: NodeJS.Platform = process.platform,
  osRelease: string = release(),
): GlassMaterial {
  const m: GlassMaterial = GLASS_MATERIALS.includes(material as GlassMaterial) ? (material as GlassMaterial) : 'off';
  if (!supportsBackgroundMaterial(platform, osRelease)) return 'off';
  try {
    if (m === 'off') {
      win.setBackgroundMaterial('none');
      win.setBackgroundColor(OPAQUE_BACKGROUND);
      theme.themeSource = 'system';
    } else {
      theme.themeSource = dark ? 'dark' : 'light';
      win.setBackgroundColor('#00000000');
      win.setBackgroundMaterial(m);
    }
  } catch {
    return 'off';
  }
  return m;
}

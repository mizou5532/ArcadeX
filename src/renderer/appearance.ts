// Apparence de l'appli (n° 30, puis 29, 33, 34) : réglages purement visuels, gardés sur ce PC
// (localStorage de l'appli) et appliqués avant le premier rendu (main.tsx).

export type ThemeId = 'nuit' | 'oled' | 'ardoise' | 'neon' | 'clair';

export interface ThemeInfo {
  id: ThemeId;
  label: string;
  description: string;
}

/** L'ordre est celui de la section Apparence. Les couleurs sont dans styles.css ([data-theme="…"]). */
export const THEMES: ThemeInfo[] = [
  { id: 'nuit', label: 'Nuit', description: 'Le thème d’origine : sombre et doré' },
  { id: 'oled', label: 'OLED', description: 'Noir pur, idéal pour les écrans OLED' },
  { id: 'ardoise', label: 'Ardoise', description: 'Bleu-gris plus doux, accent bleu ciel' },
  { id: 'neon', label: 'Néon', description: 'Violet profond et rose néon' },
  { id: 'clair', label: 'Clair', description: 'Fond clair pour jouer en journée' },
];

export type AccentId = 'theme' | 'or' | 'cyan' | 'violet' | 'menthe' | 'corail' | 'rouge' | 'rose';

/** N° 29 : « Celle du thème » garde l'accent du thème ; les autres sont dans styles.css ([data-accent="…"]). */
export const ACCENTS: { id: AccentId; label: string }[] = [
  { id: 'theme', label: 'Celle du thème' },
  { id: 'or', label: 'Or' },
  { id: 'cyan', label: 'Cyan' },
  { id: 'violet', label: 'Violet' },
  { id: 'menthe', label: 'Menthe' },
  { id: 'corail', label: 'Corail' },
  { id: 'rouge', label: 'Rouge' },
  { id: 'rose', label: 'Rose' },
];

/** N° 34 : zoom de toute l'interface (utile en 1440p / 4K). */
export const ZOOMS = [0.9, 1, 1.1, 1.25] as const;
export type Zoom = (typeof ZOOMS)[number];

/** N° 34 : largeur minimale d'une jaquette dans la grille de la bibliothèque. */
export type Density = 'compact' | 'normal' | 'large';
export const DENSITIES: { id: Density; label: string; minWidth: number }[] = [
  { id: 'compact', label: 'Compacte', minWidth: 160 },
  { id: 'normal', label: 'Normale', minWidth: 200 },
  { id: 'large', label: 'Grande', minWidth: 260 },
];

/** Nombre de colonnes de la grille (au moins 2) pour une largeur et une densité. */
export function gridColumns(width: number, density: Density): number {
  const min = DENSITIES.find((d) => d.id === density)?.minWidth ?? 200;
  return Math.max(2, Math.floor(width / min));
}

export interface Appearance {
  theme: ThemeId;
  accent: AccentId;
  zoom: Zoom;
  density: Density;
}

export const APPEARANCE_KEY = 'steammm.appearance';
export const DEFAULT_APPEARANCE: Appearance = { theme: 'nuit', accent: 'theme', zoom: 1, density: 'normal' };

const isTheme = (v: unknown): v is ThemeId => THEMES.some((t) => t.id === v);
const isAccent = (v: unknown): v is AccentId => ACCENTS.some((a) => a.id === v);
const isZoom = (v: unknown): v is Zoom => ZOOMS.includes(v as Zoom);
const isDensity = (v: unknown): v is Density => DENSITIES.some((d) => d.id === v);

export function loadAppearance(): Appearance {
  try {
    const raw = localStorage.getItem(APPEARANCE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<Appearance>) : {};
    return {
      theme: isTheme(parsed.theme) ? parsed.theme : DEFAULT_APPEARANCE.theme,
      accent: isAccent(parsed.accent) ? parsed.accent : DEFAULT_APPEARANCE.accent,
      zoom: isZoom(parsed.zoom) ? parsed.zoom : DEFAULT_APPEARANCE.zoom,
      density: isDensity(parsed.density) ? parsed.density : DEFAULT_APPEARANCE.density,
    };
  } catch {
    return { ...DEFAULT_APPEARANCE };
  }
}

export function saveAppearance(a: Appearance): void {
  try {
    localStorage.setItem(APPEARANCE_KEY, JSON.stringify(a));
  } catch {
    // stockage indisponible : le réglage vaut pour cette session
  }
}

export function applyAppearance(a: Appearance, root: HTMLElement = document.documentElement): void {
  root.dataset.theme = a.theme;
  if (a.accent === 'theme') delete root.dataset.accent;
  else root.dataset.accent = a.accent;
  // Dans l'appli : zoom natif d'Electron (tout est recalculé, comme le zoom d'un navigateur).
  // Ailleurs (aperçu web, tests) : propriété CSS zoom.
  const app = (window as { steammm?: { setZoom?: (f: number) => void } }).steammm;
  if (app?.setZoom) {
    app.setZoom(a.zoom);
    root.style.zoom = '';
  } else {
    root.style.zoom = a.zoom === 1 ? '' : String(a.zoom);
  }
}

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

export interface Appearance {
  theme: ThemeId;
}

export const APPEARANCE_KEY = 'steammm.appearance';
export const DEFAULT_APPEARANCE: Appearance = { theme: 'nuit' };

const isTheme = (v: unknown): v is ThemeId => THEMES.some((t) => t.id === v);

export function loadAppearance(): Appearance {
  try {
    const raw = localStorage.getItem(APPEARANCE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<Appearance>) : {};
    return { theme: isTheme(parsed.theme) ? parsed.theme : DEFAULT_APPEARANCE.theme };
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
}

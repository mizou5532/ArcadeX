import { useSyncExternalStore } from 'react';
import { useReducedMotion } from 'framer-motion';
import { GLASS_MATERIALS, type GlassMaterial } from '@shared/window';
import { t } from '@shared/i18n';

// Apparence de l'appli (n° 30, puis 29, 33, 34) : réglages purement visuels, gardés sur ce PC
// (localStorage de l'appli) et appliqués avant le premier rendu (main.tsx).

export type ThemeId = 'nuit' | 'oled' | 'ardoise' | 'neon' | 'clair' | 'arcade' | 'terminal' | 'holo' | 'brume';

export const isLightTheme = (theme: ThemeId): boolean => theme === 'clair' || theme === 'brume';

export interface ThemeInfo {
  id: ThemeId;
  label: string;
  description: string;
  /** Thème « immersif » : polices, décor animé, effets des jaquettes et parfois la disposition changent aussi. */
  immersive?: boolean;
}

/** L'ordre est celui de la section Apparence. Les couleurs sont dans styles.css ([data-theme="…"]). */
export const THEMES: ThemeInfo[] = [
  { id: 'nuit', get label() { return t('Nuit'); }, get description() { return t('Le thème d’origine : sombre et doré'); } },
  { id: 'oled', label: 'OLED', get description() { return t('Noir pur, idéal pour les écrans OLED'); } },
  { id: 'ardoise', get label() { return t('Ardoise'); }, get description() { return t('Bleu-gris plus doux, accent bleu ciel'); } },
  { id: 'neon', get label() { return t('Néon'); }, get description() { return t('Violet profond et rose néon'); } },
  { id: 'clair', get label() { return t('Clair'); }, get description() { return t('Fond clair pour jouer en journée'); } },
  { id: 'arcade', get label() { return t('Néon Arcade'); }, get description() { return t('Années 80 : sol quadrillé, néons rose et cyan'); }, immersive: true },
  { id: 'terminal', get label() { return t('Terminal rétro'); }, get description() { return t('Vert phosphore, écran cathodique, liste en texte'); }, immersive: true },
  { id: 'holo', get label() { return t('Cartes holo'); }, get description() { return t('Tes jeux en cartes à collectionner, rareté et reflets'); }, immersive: true },
  { id: 'brume', get label() { return t('Brume du Matin'); }, get description() { return t('Nordique clair et zen, colonne douce à gauche'); }, immersive: true },
];

/** Rareté d'une carte (thème Cartes holo) d'après le temps de jeu : légendaire ≥ 100 h, rare ≥ 10 h. */
export type Rarity = 'legendary' | 'rare' | 'common';
export function rarityOf(playtimeMinutes: number | null | undefined): Rarity {
  const m = playtimeMinutes ?? 0;
  return m >= 6000 ? 'legendary' : m >= 600 ? 'rare' : 'common';
}

export type AccentId = 'theme' | 'auto' | 'or' | 'cyan' | 'violet' | 'menthe' | 'corail' | 'rouge' | 'rose';

/** N° 29 : « Celle du thème » garde l'accent du thème ; les autres sont dans styles.css ([data-accent="…"]). */
export const ACCENTS: { id: AccentId; label: string }[] = [
  { id: 'theme', get label() { return t('Celle du thème'); } },
  { id: 'auto', get label() { return t('Couleur du jeu'); } },
  { id: 'or', get label() { return t('Or'); } },
  { id: 'cyan', get label() { return t('Cyan'); } },
  { id: 'violet', get label() { return t('Violet'); } },
  { id: 'menthe', get label() { return t('Menthe'); } },
  { id: 'corail', get label() { return t('Corail'); } },
  { id: 'rouge', get label() { return t('Rouge'); } },
  { id: 'rose', get label() { return t('Rose'); } },
];

/**
 * Couleurs de la Boutique (demande du 21 déc.) : la bande du haut et les accents des pages Boutique.
 * Les couleurs sont dans styles.css ([data-store-palette="…"]) ; « Bleu nuit » est la maquette choisie.
 */
export type StorePaletteId = 'nuit' | 'violet' | 'sarcelle' | 'emeraude' | 'ardoise';
export const STORE_PALETTES: { id: StorePaletteId; label: string }[] = [
  { id: 'nuit', get label() { return t('Bleu nuit'); } },
  { id: 'violet', get label() { return t('Améthyste'); } },
  { id: 'sarcelle', get label() { return t('Sarcelle'); } },
  { id: 'emeraude', get label() { return t('Émeraude'); } },
  { id: 'ardoise', get label() { return t('Gris ardoise'); } },
];

/** N° 34 : zoom de toute l'interface (utile en 1440p / 4K). */
export const ZOOMS = [0.9, 1, 1.1, 1.25] as const;
export type Zoom = (typeof ZOOMS)[number];

/** N° 34 : largeur minimale d'une jaquette dans la grille de la bibliothèque. */
export type Density = 'compact' | 'normal' | 'large';
export const DENSITIES: { id: Density; label: string; minWidth: number }[] = [
  { id: 'compact', get label() { return t('Compacte'); }, minWidth: 160 },
  { id: 'normal', get label() { return t('Normale'); }, minWidth: 200 },
  { id: 'large', get label() { return t('Grande'); }, minWidth: 260 },
];

/** Nombre de colonnes de la grille (au moins 2) pour une largeur et une densité. */
export function gridColumns(width: number, density: Density): number {
  const min = DENSITIES.find((d) => d.id === density)?.minWidth ?? 200;
  return Math.max(2, Math.floor(width / min));
}

/** N° 33 : intensité des animations (Réduites/Aucune s'ajoutent au réglage « réduire les animations » de Windows). */
export type Motion = 'full' | 'reduced' | 'none';
export const MOTIONS: { id: Motion; label: string }[] = [
  { id: 'full', get label() { return t('Complètes'); } },
  { id: 'reduced', get label() { return t('Réduites'); } },
  { id: 'none', get label() { return t('Aucune'); } },
];

export interface Appearance {
  theme: ThemeId;
  accent: AccentId;
  zoom: Zoom;
  density: Density;
  motion: Motion;
  /** N° 33 : jaquette qui s'incline en 3D avec un reflet qui suit la souris. */
  tilt: boolean;
  /** N° 33 : flou et transparence (désactivables pour les PC modestes). */
  blur: boolean;
  /** N° 31 : halo et teinte aux couleurs de l'illustration du jeu (bannières, fiche). */
  ambient: boolean;
  /** N° 24 : bande-annonce Steam muette en boucle en fond de fiche (après 2 s). */
  trailers: boolean;
  /** N° 39 : effet de verre Windows 11 (Mica / Acrylic) derrière l'appli. */
  glass: GlassMaterial;
  /** Couleurs de la Boutique (bande du haut, pastilles de rabais, liens). */
  storePalette: StorePaletteId;
}

/** N° 39 : choix proposés dans la section Apparence (Windows 11 22H2+ seulement). */
export const GLASSES: { id: GlassMaterial; label: string }[] = [
  { id: 'off', get label() { return t('Désactivé'); } },
  { id: 'mica', get label() { return t('Mica'); } },
  { id: 'acrylic', get label() { return t('Acrylique'); } },
];

export const APPEARANCE_KEY = 'steammm.appearance';
export const DEFAULT_APPEARANCE: Appearance = {
  theme: 'nuit', accent: 'theme', zoom: 1, density: 'normal', motion: 'full', tilt: false, blur: true, ambient: true, trailers: true, glass: 'off', storePalette: 'nuit',
};

const isTheme = (v: unknown): v is ThemeId => THEMES.some((t) => t.id === v);
const isAccent = (v: unknown): v is AccentId => ACCENTS.some((a) => a.id === v);
const isZoom = (v: unknown): v is Zoom => ZOOMS.includes(v as Zoom);
const isDensity = (v: unknown): v is Density => DENSITIES.some((d) => d.id === v);
const isStorePalette = (v: unknown): v is StorePaletteId => STORE_PALETTES.some((p) => p.id === v);
const isMotion = (v: unknown): v is Motion => MOTIONS.some((m) => m.id === v);
const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);

export function loadAppearance(): Appearance {
  try {
    const raw = localStorage.getItem(APPEARANCE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<Appearance>) : {};
    return {
      theme: isTheme(parsed.theme) ? parsed.theme : DEFAULT_APPEARANCE.theme,
      accent: isAccent(parsed.accent) ? parsed.accent : DEFAULT_APPEARANCE.accent,
      zoom: isZoom(parsed.zoom) ? parsed.zoom : DEFAULT_APPEARANCE.zoom,
      density: isDensity(parsed.density) ? parsed.density : DEFAULT_APPEARANCE.density,
      motion: isMotion(parsed.motion) ? parsed.motion : DEFAULT_APPEARANCE.motion,
      tilt: bool(parsed.tilt, DEFAULT_APPEARANCE.tilt),
      blur: bool(parsed.blur, DEFAULT_APPEARANCE.blur),
      ambient: bool(parsed.ambient, DEFAULT_APPEARANCE.ambient),
      trailers: bool(parsed.trailers, DEFAULT_APPEARANCE.trailers),
      glass: GLASS_MATERIALS.includes(parsed.glass as GlassMaterial) ? (parsed.glass as GlassMaterial) : DEFAULT_APPEARANCE.glass,
      storePalette: isStorePalette(parsed.storePalette) ? parsed.storePalette : DEFAULT_APPEARANCE.storePalette,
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
  // « Couleur du jeu » : accent du thème partout, sauf sur les bannières et la fiche (ambient.ts).
  if (a.accent === 'theme' || a.accent === 'auto') delete root.dataset.accent;
  else root.dataset.accent = a.accent;
  if (a.motion === 'full') delete root.dataset.motion;
  else root.dataset.motion = a.motion;
  if (a.blur) delete root.dataset.blur;
  else root.dataset.blur = 'off';
  // Dans l'appli : zoom natif d'Electron (tout est recalculé, comme le zoom d'un navigateur).
  // Ailleurs (aperçu web, tests) : propriété CSS zoom.
  const app = (window as {
    steammm?: {
      setZoom?: (f: number) => void;
      setTitleBarSymbolColor?: (c: string) => void;
      windowMaterialSupported?: () => boolean;
      setWindowMaterial?: (m: GlassMaterial, dark: boolean) => void;
    };
  }).steammm;
  // N° 39 : Mica / Acrylic seulement là où Windows les propose ; le fond de page devient translucide.
  const glass = a.glass !== 'off' && app?.windowMaterialSupported?.() ? a.glass : 'off';
  if (glass === 'off') delete root.dataset.glass;
  else root.dataset.glass = glass;
  if (app?.windowMaterialSupported?.()) app.setWindowMaterial?.(glass, !isLightTheme(a.theme));
  // Thèmes immersifs : le décor animé (ThemeBackdrop) et certains effets ne s'appliquent qu'à eux.
  if (THEMES.find((t) => t.id === a.theme)?.immersive) root.dataset.immersive = 'on';
  else delete root.dataset.immersive;
  // N° 36 : symboles des boutons de fenêtre natifs dans la couleur du texte du thème.
  if (app?.setTitleBarSymbolColor && typeof getComputedStyle === 'function') {
    const text = getComputedStyle(root).getPropertyValue('--text').trim();
    if (text) app.setTitleBarSymbolColor(text);
  }
  if (app?.setZoom) {
    app.setZoom(a.zoom);
    root.style.zoom = '';
  } else {
    root.style.zoom = a.zoom === 1 ? '' : String(a.zoom);
  }
}

// ---- Magasin réactif : les composants suivent les changements faits dans les Réglages ----------

let current: Appearance | null = null;
const listeners = new Set<() => void>();

export function getAppearance(): Appearance {
  return (current ??= loadAppearance());
}

/** Change l'apparence : retenue, appliquée à l'appli et annoncée aux composants abonnés. */
export function setAppearance(next: Appearance): void {
  current = next;
  saveAppearance(next);
  applyAppearance(next);
  listeners.forEach((l) => l());
}

/** Tests seulement : relit l'apparence depuis le stockage au prochain accès. */
export function resetAppearanceStore(): void {
  current = null;
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function useAppearance(): Appearance {
  return useSyncExternalStore(subscribe, getAppearance, getAppearance);
}

/** Animations à réduire : réglage de Windows (« réduire les animations ») OU réglage Animations de Steammm. */
export function useReducedMotionPref(): boolean {
  const os = useReducedMotion();
  const { motion } = useAppearance();
  return !!os || motion !== 'full';
}

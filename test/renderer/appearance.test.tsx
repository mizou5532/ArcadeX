// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ACCENTS, APPEARANCE_KEY, THEMES, applyAppearance, gridColumns, loadAppearance, rarityOf, resetAppearanceStore, saveAppearance, setAppearance, type Appearance } from '../../src/renderer/appearance';
import { DEMO_GAMES } from '@shared/demo';
import { GameCover } from '../../src/renderer/components/GameCover';
import Settings from '../../src/renderer/pages/Settings';

const BASE: Appearance = { theme: 'nuit', accent: 'theme', zoom: 1, density: 'normal', motion: 'full', tilt: false, blur: true, ambient: true, trailers: true, glass: 'off', storePalette: 'nuit' };

afterEach(() => {
  cleanup();
  localStorage.clear();
  resetAppearanceStore();
  delete document.documentElement.dataset.theme;
  delete document.documentElement.dataset.accent;
  delete document.documentElement.dataset.motion;
  delete document.documentElement.dataset.blur;
});

describe('apparence : thèmes (n° 30)', () => {
  it('propose Nuit, OLED, Ardoise, Néon et Clair, puis les thèmes immersifs, Nuit par défaut', () => {
    expect(THEMES.map((t) => t.label)).toEqual(['Nuit', 'OLED', 'Ardoise', 'Néon', 'Clair', 'Néon Arcade', 'Terminal rétro', 'Cartes holo', 'Brume du Matin']);
    expect(THEMES.filter((t) => t.immersive).map((t) => t.id)).toEqual(['arcade', 'terminal', 'holo', 'brume']);
    expect(loadAppearance().theme).toBe('nuit');
  });

  it('thèmes immersifs : marque data-immersive, retenu, et rareté selon le temps de jeu', () => {
    const root = document.createElement('div');
    applyAppearance({ ...BASE, theme: 'holo' }, root);
    expect(root.dataset.theme).toBe('holo');
    expect(root.dataset.immersive).toBe('on');
    applyAppearance({ ...BASE, theme: 'brume' }, root);
    expect(root.dataset.theme).toBe('brume');
    expect(root.dataset.immersive).toBe('on');
    applyAppearance({ ...BASE, theme: 'nuit' }, root);
    expect(root.dataset.immersive).toBeUndefined();
    saveAppearance({ ...BASE, theme: 'terminal' });
    expect(loadAppearance().theme).toBe('terminal');
    expect(rarityOf(null)).toBe('common');
    expect(rarityOf(599)).toBe('common');
    expect(rarityOf(600)).toBe('rare');
    expect(rarityOf(6000)).toBe('legendary');
  });

  it('mémorise le thème et ignore une valeur illisible', () => {
    saveAppearance({ ...BASE, theme: 'oled' });
    expect(loadAppearance().theme).toBe('oled');
    localStorage.setItem(APPEARANCE_KEY, '{"theme":"inconnu"}');
    expect(loadAppearance().theme).toBe('nuit');
    localStorage.setItem(APPEARANCE_KEY, 'pas du json');
    expect(loadAppearance().theme).toBe('nuit');
  });

  it("applique le thème sur toute l'appli", () => {
    applyAppearance({ ...BASE, theme: 'clair' });
    expect(document.documentElement.dataset.theme).toBe('clair');
  });

  it('chaque thème redéfinit les jetons de base dans styles.css', () => {
    const css = readFileSync(join(__dirname, '../../src/renderer/styles.css'), 'utf8');
    for (const t of THEMES) {
      const block = new RegExp(`\\[data-theme="${t.id}"\\][^{]*\\{([^}]*)\\}`).exec(css);
      expect(block, t.id).not.toBeNull();
      for (const token of ['--bg', '--surface', '--text', '--subtle', '--fg', '--accent']) {
        expect(block![1], `${t.id} ${token}`).toContain(`${token}:`);
      }
    }
  });

  it('la section Apparence des Réglages change le thème en direct et le retient', async () => {
    const user = userEvent.setup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/settings']}>
          <Settings />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const group = await screen.findByRole('radiogroup', { name: 'Thème' });
    expect(screen.getByRole('radio', { name: /Nuit/ })).toHaveAttribute('aria-checked', 'true');
    await user.click(screen.getByRole('radio', { name: /OLED/ }));
    expect(group).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: /OLED/ })).toHaveAttribute('aria-checked', 'true');
    expect(document.documentElement.dataset.theme).toBe('oled');
    expect(loadAppearance().theme).toBe('oled');
  });
});

describe("apparence : couleur d'accent (n° 29)", () => {
  it("par défaut, la couleur du thème ; sinon une des couleurs proposées", () => {
    expect(loadAppearance().accent).toBe('theme');
    expect(ACCENTS.map((a) => a.label)).toEqual(['Celle du thème', 'Couleur du jeu', 'Or', 'Cyan', 'Violet', 'Menthe', 'Corail', 'Rouge', 'Rose']);
    saveAppearance({ ...BASE, accent: 'cyan' });
    expect(loadAppearance()).toMatchObject({ theme: 'nuit', accent: 'cyan' });
    localStorage.setItem(APPEARANCE_KEY, '{"theme":"nuit","accent":"fuchsia"}');
    expect(loadAppearance().accent).toBe('theme');
  });

  it("pose data-accent sur l'appli, et le retire pour « Celle du thème »", () => {
    applyAppearance({ ...BASE, accent: 'violet' });
    expect(document.documentElement.dataset.accent).toBe('violet');
    applyAppearance({ ...BASE });
    expect(document.documentElement.dataset.accent).toBeUndefined();
  });

  it('chaque couleur définit --accent et --on-accent, après les thèmes pour primer sur eux', () => {
    const css = readFileSync(join(__dirname, '../../src/renderer/styles.css'), 'utf8');
    const lastTheme = css.lastIndexOf('[data-theme="clair"] {');
    for (const a of ACCENTS.filter((x) => x.id !== 'theme' && x.id !== 'auto')) {
      const at = css.indexOf(`[data-accent="${a.id}"]`);
      expect(at, a.id).toBeGreaterThan(lastTheme);
      const block = css.slice(at, css.indexOf('}', at));
      expect(block).toContain('--accent:');
      expect(block).toContain('--on-accent:');
    }
  });

  it("la section Apparence change l'accent en direct et le retient", async () => {
    const user = userEvent.setup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/settings']}>
          <Settings />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByRole('radiogroup', { name: "Couleur d'accent" });
    expect(screen.getByRole('radio', { name: 'Celle du thème' })).toHaveAttribute('aria-checked', 'true');
    await user.click(screen.getByRole('radio', { name: 'Menthe' }));
    expect(screen.getByRole('radio', { name: 'Menthe' })).toHaveAttribute('aria-checked', 'true');
    expect(document.documentElement.dataset.accent).toBe('menthe');
    expect(loadAppearance().accent).toBe('menthe');
  });
});

describe("apparence : taille de l'interface et densité (n° 34)", () => {
  it('valeurs par défaut 100 % et normale ; valeurs inconnues ignorées', () => {
    expect(loadAppearance()).toMatchObject({ zoom: 1, density: 'normal' });
    localStorage.setItem(APPEARANCE_KEY, '{"zoom":3,"density":"géante"}');
    expect(loadAppearance()).toMatchObject({ zoom: 1, density: 'normal' });
    saveAppearance({ ...BASE, zoom: 1.25, density: 'compact' });
    expect(loadAppearance()).toMatchObject({ zoom: 1.25, density: 'compact' });
  });

  it("hors de l'appli, le zoom passe par CSS ; dans l'appli, par le zoom natif d'Electron", () => {
    applyAppearance({ ...BASE, zoom: 1.1 });
    expect(document.documentElement.style.zoom).toBe('1.1');
    const setZoom = vi.fn();
    (window as unknown as { steammm?: unknown }).steammm = { setZoom };
    try {
      applyAppearance({ ...BASE, zoom: 1.25 });
      expect(setZoom).toHaveBeenCalledWith(1.25);
      expect(document.documentElement.style.zoom).toBe('');
    } finally {
      delete (window as unknown as { steammm?: unknown }).steammm;
      document.documentElement.style.zoom = '';
    }
  });

  it('la densité règle la largeur minimale des jaquettes', () => {
    expect(gridColumns(1200, 'compact')).toBe(7);
    expect(gridColumns(1200, 'normal')).toBe(6);
    expect(gridColumns(1200, 'large')).toBe(4);
    expect(gridColumns(300, 'large')).toBe(2);
  });

  it('la section Apparence propose la taille et la densité', async () => {
    const user = userEvent.setup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/settings']}>
          <Settings />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByRole('radiogroup', { name: "Taille de l'interface" });
    await user.click(screen.getByRole('radio', { name: '110 %' }));
    expect(document.documentElement.style.zoom).toBe('1.1');
    await user.click(within(screen.getByRole('radiogroup', { name: 'Densité de la grille' })).getByRole('radio', { name: 'Compacte' }));
    expect(loadAppearance()).toMatchObject({ zoom: 1.1, density: 'compact' });
    document.documentElement.style.zoom = '';
  });
});

describe('apparence : animations, effet 3D et flou (n° 33)', () => {
  it('par défaut : animations complètes, effet 3D désactivé, flou activé', () => {
    expect(loadAppearance()).toMatchObject({ motion: 'full', tilt: false, blur: true });
  });

  it('pose data-motion et data-blur sur l’appli', () => {
    applyAppearance({ ...BASE, motion: 'none', blur: false });
    expect(document.documentElement.dataset.motion).toBe('none');
    expect(document.documentElement.dataset.blur).toBe('off');
    applyAppearance(BASE);
    expect(document.documentElement.dataset.motion).toBeUndefined();
    expect(document.documentElement.dataset.blur).toBeUndefined();
  });

  it('styles.css coupe les transitions (aucune) et le flou (désactivé)', () => {
    const css = readFileSync(join(__dirname, '../../src/renderer/styles.css'), 'utf8');
    expect(css).toMatch(/\[data-motion="none"\][^{]*\{[^}]*transition-duration/);
    expect(css).toMatch(/\[data-blur="off"\][^{]*\{[^}]*backdrop-filter:\s*none/);
  });

  it('effet 3D : la jaquette suit la souris seulement quand il est activé', () => {
    const game = DEMO_GAMES[0];
    const first = render(<GameCover game={game} onOpen={vi.fn()} onAction={vi.fn()} />);
    expect(first.container.querySelector('[data-tilt]')).toBeNull();
    first.unmount();

    setAppearance({ ...BASE, tilt: true });
    const { container } = render(<GameCover game={game} onOpen={vi.fn()} onAction={vi.fn()} />);
    const frame = container.querySelector<HTMLElement>('[data-tilt]')!;
    expect(frame).not.toBeNull();
    frame.getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 300, right: 200, bottom: 300, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.mouseMove(container.querySelector('article')!, { clientX: 200, clientY: 0 });
    expect(frame.style.getPropertyValue('--ry')).toBe('6deg');
    expect(frame.style.getPropertyValue('--rx')).toBe('6deg');
    fireEvent.mouseLeave(container.querySelector('article')!);
    expect(frame.style.getPropertyValue('--ry')).toBe('0deg');
  });

  it('les réglages Animations, Effet 3D et Flou sont dans Apparence', async () => {
    const user = userEvent.setup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/settings']}>
          <Settings />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const motion = await screen.findByRole('radiogroup', { name: 'Animations' });
    await user.click(within(motion).getByRole('radio', { name: 'Réduites' }));
    await user.click(screen.getByRole('switch', { name: 'Effet 3D au survol des jaquettes' }));
    await user.click(screen.getByRole('switch', { name: 'Flou et transparence' }));
    await user.click(screen.getByRole('switch', { name: 'Ambiance aux couleurs du jeu' }));
    expect(loadAppearance()).toMatchObject({ motion: 'reduced', tilt: true, blur: false, ambient: false });
    expect(document.documentElement.dataset.motion).toBe('reduced');
    expect(document.documentElement.dataset.blur).toBe('off');
  });
});

describe('apparence : couleurs de la Boutique', () => {
  it('utilise Bleu nuit par défaut, retient le choix et ignore une valeur inconnue', () => {
    expect(loadAppearance().storePalette).toBe('nuit');
    saveAppearance({ ...BASE, storePalette: 'emeraude' });
    expect(loadAppearance().storePalette).toBe('emeraude');
    localStorage.setItem(APPEARANCE_KEY, '{"storePalette":"arc-en-ciel"}');
    expect(loadAppearance().storePalette).toBe('nuit');
  });

  it('permet de changer la palette de la Boutique dans Réglages avec aperçu en direct', async () => {
    const user = userEvent.setup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/settings']}>
          <Settings />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const group = await screen.findByRole('radiogroup', { name: 'Couleurs de la Boutique' });
    expect(within(group).getByRole('radio', { name: 'Bleu nuit' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('store-palette-preview')).toHaveAttribute('data-store-palette', 'nuit');

    await user.click(within(group).getByRole('radio', { name: 'Sarcelle' }));
    expect(within(group).getByRole('radio', { name: 'Sarcelle' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('store-palette-preview')).toHaveAttribute('data-store-palette', 'sarcelle');
    expect(loadAppearance().storePalette).toBe('sarcelle');
  });
});

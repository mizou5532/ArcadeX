// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ACCENTS, APPEARANCE_KEY, THEMES, applyAppearance, gridColumns, loadAppearance, saveAppearance } from '../../src/renderer/appearance';
import Settings from '../../src/renderer/pages/Settings';

afterEach(() => {
  cleanup();
  localStorage.clear();
  delete document.documentElement.dataset.theme;
  delete document.documentElement.dataset.accent;
});

describe('apparence : thèmes (n° 30)', () => {
  it('propose Nuit, OLED, Ardoise, Néon et Clair, Nuit par défaut', () => {
    expect(THEMES.map((t) => t.label)).toEqual(['Nuit', 'OLED', 'Ardoise', 'Néon', 'Clair']);
    expect(loadAppearance().theme).toBe('nuit');
  });

  it('mémorise le thème et ignore une valeur illisible', () => {
    saveAppearance({ theme: 'oled', accent: 'theme', zoom: 1, density: 'normal' });
    expect(loadAppearance().theme).toBe('oled');
    localStorage.setItem(APPEARANCE_KEY, '{"theme":"inconnu"}');
    expect(loadAppearance().theme).toBe('nuit');
    localStorage.setItem(APPEARANCE_KEY, 'pas du json');
    expect(loadAppearance().theme).toBe('nuit');
  });

  it("applique le thème sur toute l'appli", () => {
    applyAppearance({ theme: 'clair', accent: 'theme', zoom: 1, density: 'normal' });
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
    expect(ACCENTS.map((a) => a.label)).toEqual(['Celle du thème', 'Or', 'Cyan', 'Violet', 'Menthe', 'Corail', 'Rouge', 'Rose']);
    saveAppearance({ theme: 'nuit', accent: 'cyan', zoom: 1, density: 'normal' });
    expect(loadAppearance()).toMatchObject({ theme: 'nuit', accent: 'cyan' });
    localStorage.setItem(APPEARANCE_KEY, '{"theme":"nuit","accent":"fuchsia"}');
    expect(loadAppearance().accent).toBe('theme');
  });

  it("pose data-accent sur l'appli, et le retire pour « Celle du thème »", () => {
    applyAppearance({ theme: 'nuit', accent: 'violet', zoom: 1, density: 'normal' });
    expect(document.documentElement.dataset.accent).toBe('violet');
    applyAppearance({ theme: 'nuit', accent: 'theme', zoom: 1, density: 'normal' });
    expect(document.documentElement.dataset.accent).toBeUndefined();
  });

  it('chaque couleur définit --accent et --on-accent, après les thèmes pour primer sur eux', () => {
    const css = readFileSync(join(__dirname, '../../src/renderer/styles.css'), 'utf8');
    const lastTheme = css.lastIndexOf('[data-theme="clair"] {');
    for (const a of ACCENTS.filter((x) => x.id !== 'theme')) {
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
    saveAppearance({ theme: 'nuit', accent: 'theme', zoom: 1.25, density: 'compact' });
    expect(loadAppearance()).toMatchObject({ zoom: 1.25, density: 'compact' });
  });

  it("hors de l'appli, le zoom passe par CSS ; dans l'appli, par le zoom natif d'Electron", () => {
    applyAppearance({ theme: 'nuit', accent: 'theme', zoom: 1.1, density: 'normal' });
    expect(document.documentElement.style.zoom).toBe('1.1');
    const setZoom = vi.fn();
    (window as unknown as { steammm?: unknown }).steammm = { setZoom };
    try {
      applyAppearance({ theme: 'nuit', accent: 'theme', zoom: 1.25, density: 'normal' });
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

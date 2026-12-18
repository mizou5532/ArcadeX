// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { DEMO_GAMES } from '@shared/demo';
import { Hero } from '../../src/renderer/components/Hero';
import { DEFAULT_APPEARANCE, resetAppearanceStore, setAppearance } from '../../src/renderer/appearance';

afterEach(() => {
  cleanup();
  localStorage.clear();
  resetAppearanceStore();
});

// Bogue : dans une fenêtre réduite, le texte de la bannière (logo, boutons, chiffres) passe sur
// plusieurs lignes ; collé en bas d'une bannière de hauteur fixe, il débordait par le haut et le logo était coupé.
describe('bannière dans une fenêtre réduite', () => {
  for (const theme of ['nuit', 'brume'] as const) {
    for (const variant of ['home', 'detail'] as const) {
      it(`grandit avec son contenu (${theme}, ${variant})`, () => {
        setAppearance({ ...DEFAULT_APPEARANCE, theme });
        render(<Hero game={DEMO_GAMES[0]} variant={variant} onAction={vi.fn()} />);
        const hero = screen.getByTestId('hero');
        expect(hero.className).toMatch(/\bmin-h-\[/);
        expect(hero.className).not.toMatch(/(^|\s)h-\[/);
        const content = screen.getByTestId('hero-content');
        expect(content.className).not.toMatch(/\babsolute\b/);
        expect(content.className).toMatch(/\bmt-auto\b/);
      });
    }
  }
});

// Bogue : en mode salon dans une fenêtre basse (ex. 1100 × 700), le titre, les boutons et les jaquettes se chevauchaient.
describe('mode salon dans une fenêtre basse', () => {
  it('se resserre sous 820 px de haut', async () => {
    const { readFileSync } = await import('node:fs');
    const css = readFileSync('src/renderer/styles.css', 'utf8');
    expect(css).toMatch(/@custom-variant short \(@media \(max-height: 820px\)\);/);
    const salon = readFileSync('src/renderer/pages/Salon.tsx', 'utf8');
    expect(salon).toMatch(/sm:w-\[204px\] short:w-\[132px\]/);
    expect(salon).toMatch(/short:line-clamp-1/);
  });
});

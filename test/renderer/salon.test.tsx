// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { dispatchPadAction } from '../../src/renderer/gamepad';
import Salon from '../../src/renderer/pages/Salon';

afterEach(cleanup);

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/salon']}>
        <Routes>
          <Route path="/salon" element={<Salon />} />
          <Route path="/" element={<div>Accueil bureau</div>} />
          <Route path="/game/:id" element={<div>Fiche jeu</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('page Mode salon — manette, clavier et accessibilité (n° 77)', () => {
  it('navigue entièrement à la manette (D-pad, ↑/↓ entre zones, LB/RB catégories, A, B, Menu)', async () => {
    const openSearch = vi.fn();
    setup();

    expect(await screen.findByText('Mode salon')).toBeInTheDocument();
    const firstHeading = await screen.findByRole('heading', { level: 1, name: /Hollow Knight/i });
    const firstTitle = firstHeading.textContent;
    expect(firstTitle).toBeTruthy();

    // Focus initial sur la 1re carte du carrousel
    expect(document.activeElement?.closest('[data-salon-carousel]')).not.toBeNull();

    // D-pad Droite → jeu suivant en vedette
    act(() => dispatchPadAction('ArrowRight', openSearch));
    const secondTitle = screen.getByRole('heading', { level: 1 }).textContent;
    expect(secondTitle).not.toBe(firstTitle);

    // D-pad Gauche → retour au 1er jeu
    act(() => dispatchPadAction('ArrowLeft', openSearch));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(firstTitle);

    // D-pad Haut → monte sur le bouton principal (Jouer / Mettre à jour / Installer)
    act(() => dispatchPadAction('ArrowUp', openSearch));
    expect(document.activeElement?.closest('[data-salon-actions]')).not.toBeNull();

    // D-pad Haut une 2e fois → monte sur l'onglet actif du bandeau supérieur
    act(() => dispatchPadAction('ArrowUp', openSearch));
    expect(document.activeElement?.closest('[data-salon-header]')).not.toBeNull();

    // D-pad Bas → redescend sur les actions puis sur le carrousel
    act(() => dispatchPadAction('ArrowDown', openSearch));
    expect(document.activeElement?.closest('[data-salon-actions]')).not.toBeNull();
    act(() => dispatchPadAction('ArrowDown', openSearch));
    expect(document.activeElement?.closest('[data-salon-carousel]')).not.toBeNull();

    // RB (PageDown) → catégorie « Installés » ; LB (PageUp) → retour « Récents »
    act(() => dispatchPadAction('PageDown', openSearch));
    expect(screen.getByRole('button', { name: 'Installés' })).toHaveAttribute('aria-pressed', 'true');
    act(() => dispatchPadAction('PageUp', openSearch));
    expect(screen.getByRole('button', { name: 'Récents' })).toHaveAttribute('aria-pressed', 'true');

    // Menu → ouvre la recherche
    act(() => dispatchPadAction('Search', openSearch));
    expect(openSearch).toHaveBeenCalledTimes(1);

    // B (Escape) → quitte le Mode salon
    act(() => dispatchPadAction('Escape', openSearch));
    expect(await screen.findByText('Accueil bureau')).toBeInTheDocument();
  });

  it('ouvre et ferme le guide Sunshine + Moonlight et affiche la commande --salon', async () => {
    const user = userEvent.setup();
    setup();

    expect(await screen.findByText('Mode salon')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Guide TV/i }));
    expect(await screen.findByRole('dialog', { name: /Configurer le mode salon/i })).toBeInTheDocument();
    expect(screen.getByText(/--salon/)).toBeInTheDocument();

    // Échap ferme le guide sans quitter le mode salon
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByText('Mode salon')).toBeInTheDocument();
  });
});

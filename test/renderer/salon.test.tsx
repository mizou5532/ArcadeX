// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, within } from '@testing-library/react';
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

describe('page Mode salon — navigation 100 % manette, Menu rapide, Détails internes et sécurité (n° 77)', () => {
  it('navigue entièrement à la manette sans jamais quitter par accident ni perdre le focus', async () => {
    const openSearch = vi.fn();
    setup();

    expect(await screen.findByText('Mode salon')).toBeInTheDocument();
    const firstHeading = await screen.findByRole('heading', { level: 1, name: /Hollow Knight/i });
    const firstTitle = firstHeading.textContent;
    expect(firstTitle).toBeTruthy();

    // Focus initial sur la 1re carte du carrousel
    expect(document.activeElement?.closest('[data-salon-carousel]')).not.toBeNull();

    // D-pad Droite → jeu suivant en vedette ; Gauche → retour au 1er jeu
    act(() => dispatchPadAction('ArrowRight', openSearch));
    const secondTitle = screen.getByRole('heading', { level: 1 }).textContent;
    expect(secondTitle).not.toBe(firstTitle);
    act(() => dispatchPadAction('ArrowLeft', openSearch));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(firstTitle);

    // D-pad Haut → actions → bandeau supérieur ; Droite dans le bandeau navigue entre onglets
    act(() => dispatchPadAction('ArrowUp', openSearch));
    expect(document.activeElement?.closest('[data-salon-actions]')).not.toBeNull();
    act(() => dispatchPadAction('ArrowUp', openSearch));
    expect(document.activeElement?.closest('[data-salon-header]')).not.toBeNull();
    const firstHeaderEl = document.activeElement;
    act(() => dispatchPadAction('ArrowRight', openSearch));
    expect(document.activeElement).not.toBe(firstHeaderEl);
    expect(document.activeElement?.closest('[data-salon-header]')).not.toBeNull();

    // ○ (Escape) depuis le bandeau ramène sur le carrousel sans quitter le Mode salon
    act(() => dispatchPadAction('Escape', openSearch));
    expect(document.activeElement?.closest('[data-salon-carousel]')).not.toBeNull();
    expect(screen.queryByText('Accueil bureau')).not.toBeInTheDocument();

    // L1 / R1 (PageDown / PageUp) change de catégorie
    act(() => dispatchPadAction('PageDown', openSearch));
    expect(screen.getByRole('button', { name: 'Installés' })).toHaveAttribute('aria-pressed', 'true');
    act(() => dispatchPadAction('PageUp', openSearch));
    expect(screen.getByRole('button', { name: 'Récents' })).toHaveAttribute('aria-pressed', 'true');

    // Garde-fou : si le focus retombe sur document.body, une flèche le repose sur le carrousel
    (document.activeElement as HTMLElement | null)?.blur();
    act(() => dispatchPadAction('ArrowRight', openSearch));
    expect(document.activeElement?.closest('[data-salon-carousel]')).not.toBeNull();

    // ○ (Escape) depuis le carrousel ouvre le Menu rapide Salon (et NE quitte PAS le salon !)
    act(() => dispatchPadAction('Escape', openSearch));
    const menu = await screen.findByRole('dialog', { name: 'Menu rapide Salon' });
    expect(menu).toBeInTheDocument();
    expect(screen.queryByText('Accueil bureau')).not.toBeInTheDocument();

    // ○ referme le Menu rapide et restaure le focus
    act(() => dispatchPadAction('Escape', openSearch));
    expect(screen.queryByRole('dialog', { name: 'Menu rapide Salon' })).not.toBeInTheDocument();
  });

  it('ouvre les Détails du jeu en overlay interne avec △ sans quitter le Mode salon', async () => {
    const openSearch = vi.fn();
    setup();

    await screen.findByRole('heading', { level: 1, name: /Hollow Knight/i });

    // Bouton △ (#3) → ouvre Détails en overlay interne (pas de redirection vers /game/:id)
    act(() => dispatchPadAction('Details', openSearch));
    const details = await screen.findByRole('dialog', { name: /Détails de/i });
    expect(details).toBeInTheDocument();
    expect(screen.queryByText('Fiche jeu')).not.toBeInTheDocument();

    // Navigation interne aux boutons de Détails + fermeture par ○
    const firstBtn = document.activeElement;
    expect(details.contains(firstBtn)).toBe(true);
    act(() => dispatchPadAction('ArrowRight', openSearch));
    expect(details.contains(document.activeElement)).toBe(true);

    act(() => dispatchPadAction('Escape', openSearch));
    expect(screen.queryByRole('dialog', { name: /Détails de/i })).not.toBeInTheDocument();
    expect(screen.getByText('Mode salon')).toBeInTheDocument();
  });

  it('ouvre le Menu rapide avec le bouton PS, bloque Xbox Game Bar, ouvre le Guide TV sans lien externe, et exige confirmation pour quitter', async () => {
    const user = userEvent.setup();
    const openSearch = vi.fn();
    setup();

    expect(await screen.findByText('Mode salon')).toBeInTheDocument();

    // Bouton PS (#16) → Menu rapide Salon
    act(() => dispatchPadAction('Home', openSearch));
    const menu = await screen.findByRole('dialog', { name: 'Menu rapide Salon' });

    // Bascule Xbox Game Bar sur le bouton PS
    const gameBarBtn = await within(menu).findByRole('button', { name: /Bouton PS : bloquer Game Bar/i });
    expect(within(gameBarBtn).getByText('Actif')).toBeInTheDocument();
    await user.click(gameBarBtn);
    expect(await within(gameBarBtn).findByText(/Bloqué/)).toBeInTheDocument();

    // Ouvre le Guide TV depuis le menu et vérifie la commande --salon
    await user.click(within(menu).getByRole('button', { name: /Guide TV/i }));
    const guide = await screen.findByRole('dialog', { name: /Guide TV et raccourcis/i });
    expect(within(guide).getByText(/--salon/)).toBeInTheDocument();

    // Échap ferme le guide sans quitter le mode salon
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByText('Mode salon')).toBeInTheDocument();

    // Quitter le Mode salon exige une confirmation explicite
    act(() => dispatchPadAction('Home', openSearch));
    const menu2 = await screen.findByRole('dialog', { name: 'Menu rapide Salon' });
    await user.click(within(menu2).getByRole('button', { name: /Quitter le Mode salon/i }));
    expect(await within(menu2).findByText(/Quitter le Mode salon \?/)).toBeInTheDocument();

    // Annuler reste au salon
    await user.click(within(menu2).getByRole('button', { name: /Rester en Mode salon/i }));
    expect(screen.queryByText('Accueil bureau')).not.toBeInTheDocument();

    // Confirmer ramène au bureau PC
    await user.click(within(menu2).getByRole('button', { name: /Quitter le Mode salon/i }));
    await user.click(within(menu2).getByRole('button', { name: /Confirmer/i }));
    expect(await screen.findByText('Accueil bureau')).toBeInTheDocument();
  });
});

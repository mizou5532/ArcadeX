// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Library from '../../src/renderer/pages/Library';

function PathProbe() {
  return <div data-testid="path">{decodeURIComponent(useLocation().pathname)}</div>;
}

function setup() {
  localStorage.clear();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/library']}>
        <Routes>
          <Route path="/library" element={<Library />} />
          <Route path="/game/:id" element={<PathProbe />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe('modes d’affichage de la bibliothèque (n° 17)', () => {
  it('bascule en vue Liste détaillée, trie en cliquant sur une colonne et ouvre une fiche', async () => {
    const user = userEvent.setup();
    setup();

    await screen.findByText('Hollow Knight: Silksong');
    await user.click(screen.getByRole('button', { name: 'Vue liste' }));

    const table = await screen.findByRole('table', { name: 'Liste des jeux' });
    expect(table).toBeInTheDocument();

    // Cliquer sur la colonne « Note » trie par note critique
    await user.click(within(table).getByRole('button', { name: /Note/ }));
    const rows = within(table).getAllByRole('row').slice(1); // hors en-tête
    expect(rows.length).toBeGreaterThan(0);
    // Cliquer sur la première ligne ouvre la fiche du jeu
    await user.click(rows[0]);
    expect(await screen.findByTestId('path')).toHaveTextContent(/^\/game\//);
  });

  it('regroupe par Plateforme puis par A–Z avec index cliquable', async () => {
    const user = userEvent.setup();
    setup();

    await screen.findByText('Hollow Knight: Silksong');

    await user.click(screen.getByRole('button', { name: /Regrouper/ }));
    await user.click(screen.getByRole('menuitemradio', { name: 'Plateforme' }));
    expect(await screen.findByRole('heading', { name: /Steam/ })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Regrouper/ }));
    await user.click(screen.getByRole('menuitemradio', { name: 'A–Z' }));
    const index = await screen.findByRole('navigation', { name: 'Index alphabétique' });
    expect(within(index).getByRole('button', { name: 'H' })).toBeInTheDocument();
  });

  it('propose un réglage de taille des jaquettes en vue Grille', async () => {
    setup();
    await screen.findByText('Hollow Knight: Silksong');
    const slider = screen.getByRole('slider', { name: 'Taille des jaquettes' });
    expect(slider).toBeInTheDocument();
  });
});

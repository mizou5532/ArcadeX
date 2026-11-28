// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Home from '../../src/renderer/pages/Home';

function PathProbe() {
  return <div data-testid="path">{decodeURIComponent(useLocation().pathname)}</div>;
}

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="*" element={<PathProbe />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(cleanup);

describe('page Accueil', () => {
  it('affiche le jeu le plus récent dans le hero sans le répéter dans Reprendre et ouvre sa fiche', async () => {
    const user = userEvent.setup();
    setup();

    const hero = await screen.findByTestId('hero');
    expect(within(hero).getByAltText('Hollow Knight: Silksong')).toBeInTheDocument();
    expect(within(hero).getByText(/REPRENDRE ·/)).toBeInTheDocument();

    const resumeSection = screen.getByRole('region', { name: 'Reprendre' });
    expect(within(resumeSection).queryByText('Hollow Knight: Silksong')).toBeNull();
    expect(within(resumeSection).getByText('Balatro')).toBeInTheDocument();
    expect(within(resumeSection).getByRole('link', { name: /Tous les 30 jeux/ })).toBeInTheDocument();

    await user.click(within(hero).getByRole('button', { name: 'Fiche du jeu' }));
    expect(await screen.findByTestId('path')).toHaveTextContent('/game/steam:1030300');
  });

  it('affiche les rangées Mises à jour disponibles et Mieux notés, jamais lancés', async () => {
    setup();

    const updatesSection = await screen.findByRole('region', { name: 'Mises à jour disponibles' });
    expect(within(updatesSection).getByText('Hades')).toBeInTheDocument();
    expect(within(updatesSection).getByText('DREDGE')).toBeInTheDocument();

    const topUnplayed = screen.getByRole('region', { name: 'Mieux notés, jamais lancés' });
    expect(within(topUnplayed).getByText('Hades II')).toBeInTheDocument();
    expect(within(topUnplayed).getByText('Outer Wilds')).toBeInTheDocument();
  });
});

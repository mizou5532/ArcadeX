// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '../../src/renderer/bridge';
import GameDetail from '../../src/renderer/pages/GameDetail';

function setup(gameId: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/game/${encodeURIComponent(gameId)}`]}>
        <Routes>
          <Route path="/game/:id" element={<GameDetail />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('page Fiche de jeu', () => {
  it('affiche les succès 16/52, les actus et la note critique pour un jeu Steam', async () => {
    const user = userEvent.setup();
    setup('steam:1030300');

    expect(await screen.findByText('16/52')).toBeInTheDocument();
    expect(screen.getByText('91')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Actus' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Succès' })).toBeInTheDocument();
    expect(screen.getByText(/Patch 1\.0\.3/)).toBeInTheDocument();

    // Ouvrir la liste complète des succès
    await user.click(screen.getByRole('button', { name: /Tous les 52/ }));
    expect(await screen.findByRole('dialog', { name: /Succès/ })).toBeInTheDocument();
  });

  it('affiche — pour les succès et masque Actus/Succès pour un jeu Epic', async () => {
    setup('epic:Calluna');

    const achTile = await screen.findByTestId('stat-achievements');
    expect(achTile).toHaveTextContent('—');
    expect(screen.queryByRole('heading', { name: 'Actus' })).toBeNull();
    expect(screen.getByText(/Non disponible pour les jeux Epic/)).toBeInTheDocument();
  });

  it('affiche le bouton Installer pour un jeu non installé et appelle api.install', async () => {
    const user = userEvent.setup();
    const installSpy = vi.spyOn(api, 'install').mockResolvedValue();
    setup('steam:753640'); // Outer Wilds (non installé dans DEMO_GAMES)

    const btn = await screen.findByRole('button', { name: 'Installer' });
    await user.click(btn);
    expect(installSpy).toHaveBeenCalledWith('steam:753640');
  });

  it('affiche le bandeau Steam non lancé quand steamRunning est faux', async () => {
    const user = userEvent.setup();
    const snap = await api.getLibrary();
    vi.spyOn(api, 'getLibrary').mockResolvedValue({ ...snap, steamRunning: false });
    const startSpy = vi.spyOn(api, 'startSteam').mockResolvedValue();

    setup('steam:1030300');

    expect(await screen.findByText(/Steam n'est pas lancé/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Lancer Steam' }));
    expect(startSpy).toHaveBeenCalled();
  });
});

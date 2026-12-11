// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { GameDetails, LibrarySnapshot } from '@shared/types';
import { api } from '../../src/renderer/bridge';
import { Shell, preloadPages } from '../../src/renderer/App';
import { useLibrarySync } from '../../src/renderer/hooks';

// Pages chargées à la demande (n° 19) : on les charge d'avance, comme l'appli au repos.
beforeAll(() => preloadPages());

function Sync() {
  useLibrarySync();
  return null;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('synchronisation de la bibliothèque', () => {
  it('fait relire l’état des connecteurs (Réglages) à chaque changement de la bibliothèque', async () => {
    let push: ((s: LibrarySnapshot) => void) | null = null;
    vi.spyOn(api, 'onLibraryChanged').mockImplementation((cb) => {
      push = cb;
      return () => undefined;
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    client.setQueryData(['stores'], []);
    render(
      <QueryClientProvider client={client}>
        <Sync />
      </QueryClientProvider>,
    );
    expect(client.getQueryState(['stores'])?.isInvalidated).toBe(false);
    const snap = await api.getLibrary();
    await act(async () => push!(snap));
    expect(client.getQueryState(['stores'])?.isInvalidated).toBe(true);
  });

  it('fait relire les fiches d’amis (synchro PC ↔ Mac) à chaque changement de la bibliothèque', async () => {
    let push: ((s: LibrarySnapshot) => void) | null = null;
    vi.spyOn(api, 'onLibraryChanged').mockImplementation((cb) => {
      push = cb;
      return () => undefined;
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    client.setQueryData(['friend-links'], []);
    render(
      <QueryClientProvider client={client}>
        <Sync />
      </QueryClientProvider>,
    );
    const snap = await api.getLibrary();
    await act(async () => push!(snap));
    expect(client.getQueryState(['friend-links'])?.isInvalidated).toBe(true);
  });

  it("un seul abonnement (dans Shell) met à jour la bibliothèque et la fiche ouverte, sans la recharger", async () => {
    let push: ((s: LibrarySnapshot) => void) | null = null;
    const subscribe = vi.spyOn(api, 'onLibraryChanged').mockImplementation((cb) => {
      push = cb;
      return () => undefined;
    });
    const details = vi.spyOn(api, 'getGameDetails');
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/game/steam%3A1030300']}>
          <Shell />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await screen.findByRole('heading', { name: 'Succès' });
    expect(screen.getByText(/40,1/)).toBeInTheDocument();
    expect(details).toHaveBeenCalledTimes(1);
    // TopBar, ErrorBanner et la fiche lisent tous la bibliothèque : un seul abonnement quand même.
    expect(subscribe).toHaveBeenCalledTimes(1);
    const before = client.getQueryData<GameDetails>(['game', 'steam:1030300'])!;

    const snap = await api.getLibrary();
    const next: LibrarySnapshot = {
      ...snap,
      games: snap.games.map((g) =>
        g.id === 'steam:1030300' ? { ...g, favorite: true, collections: ['À finir'], playtimeMinutes: 3006 } : g,
      ),
    };
    await act(async () => push!(next));

    expect(client.getQueryData(['library'])).toEqual(next);
    const after = client.getQueryData<GameDetails>(['game', 'steam:1030300'])!;
    expect(after.game).toMatchObject({ favorite: true, collections: ['À finir'], playtimeMinutes: 3006 });
    expect(after.achievements).toBe(before.achievements); // succès et actus en cache gardés
    expect(after.news).toBe(before.news);
    expect((await screen.findAllByText(/50,1/))[0]).toBeInTheDocument(); // temps de jeu lu dans la fiche
    expect(details).toHaveBeenCalledTimes(1); // aucun nouvel appel réseau
  });
});

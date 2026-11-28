// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { LibrarySnapshot } from '@shared/types';
import { api } from '../../src/renderer/bridge';
import { Shell } from '../../src/renderer/App';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('synchronisation de la bibliothèque', () => {
  it("un seul abonnement (dans Shell) met à jour la bibliothèque et rafraîchit la fiche ouverte", async () => {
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
    expect(details).toHaveBeenCalledTimes(1);
    // TopBar, ErrorBanner et la fiche lisent tous la bibliothèque : un seul abonnement quand même.
    expect(subscribe).toHaveBeenCalledTimes(1);

    const snap = await api.getLibrary();
    const next = { ...snap, games: snap.games.slice(0, 5) };
    await act(async () => push!(next));

    expect(client.getQueryData(['library'])).toEqual(next);
    await vi.waitFor(() => expect(details).toHaveBeenCalledTimes(2));
    expect(details).toHaveBeenLastCalledWith('steam:1030300');
  });
});

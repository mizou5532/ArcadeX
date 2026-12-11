// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Shell, preloadPages } from '../../src/renderer/App';
import { loadAppearance, resetAppearanceStore } from '../../src/renderer/appearance';

// Pages chargées à la demande (n° 19) : on les charge d'avance, comme l'appli au repos.
beforeAll(() => preloadPages());

afterEach(() => {
  cleanup();
  localStorage.clear();
  resetAppearanceStore();
  delete document.documentElement.dataset.theme;
  delete document.documentElement.dataset.immersive;
});

function renderShell(initialPath = '/settings') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialPath]}>
        <Shell />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('thème Brume du Matin', () => {
  it('active la colonne latérale depuis les Réglages et revient au thème précédent sans encombre', async () => {
    const user = userEvent.setup();
    renderShell('/settings');

    await screen.findByRole('radiogroup', { name: 'Thème' });
    expect(screen.queryByTestId('brume-sidebar')).toBeNull();

    await user.click(screen.getByRole('radio', { name: /Brume du Matin/ }));
    expect(document.documentElement.dataset.theme).toBe('brume');
    expect(loadAppearance().theme).toBe('brume');

    const sidebar = screen.getByTestId('brume-sidebar');
    expect(sidebar).toBeInTheDocument();
    expect(within(sidebar).getByRole('link', { name: 'Accueil' })).toBeInTheDocument();
    expect(within(sidebar).getByRole('link', { name: 'Mes jeux' })).toBeInTheDocument();
    expect(within(sidebar).getByRole('link', { name: 'Favoris' })).toBeInTheDocument();
    expect(within(sidebar).getByRole('link', { name: 'Statistiques' })).toBeInTheDocument();
    expect(within(sidebar).getByRole('link', { name: 'Réglages' })).toBeInTheDocument();

    await user.click(within(sidebar).getByRole('link', { name: 'Statistiques' }));
    await screen.findByText('Tes stats');

    await user.click(within(sidebar).getByRole('link', { name: 'Réglages' }));
    await screen.findByRole('radiogroup', { name: 'Thème' });

    await user.click(screen.getByRole('radio', { name: /Ardoise/ }));
    expect(document.documentElement.dataset.theme).toBe('ardoise');
    expect(screen.queryByTestId('brume-sidebar')).toBeNull();
    expect(screen.getByRole('link', { name: 'Bibliothèque' })).toBeInTheDocument();
  });
});

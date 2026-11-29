// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useLibrarySync } from '../../src/renderer/hooks';
import { resetGameGroupingCache } from '../../src/renderer/game-grouping';
import Library from '../../src/renderer/pages/Library';

function SyncedLibrary() {
  useLibrarySync();
  return <Library />;
}

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/library']}>
        <SyncedLibrary />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  resetGameGroupingCache();
});
afterEach(cleanup);

describe('masquer des jeux et regrouper les doublons (n° 46)', () => {
  it('masque un jeu depuis son menu, permet de le retrouver via Masqués (1) puis de le réafficher', async () => {
    const user = userEvent.setup();
    setup();

    const card = await screen.findByText('Hollow Knight: Silksong');
    await user.pointer({ keys: '[MouseRight]', target: card });
    await user.click(await screen.findByRole('menuitem', { name: 'Masquer ce jeu' }));

    // Le jeu disparaît de la vue normale et la puce Masqués (1) apparaît
    expect(await screen.findByRole('button', { name: 'Masqués (1)' })).toBeInTheDocument();
    expect(screen.queryByText('Hollow Knight: Silksong')).toBeNull();

    // Cliquer sur Masqués (1) le réaffiche pour pouvoir le restaurer
    await user.click(screen.getByRole('button', { name: 'Masqués (1)' }));
    const hiddenCard = await screen.findByText('Hollow Knight: Silksong');
    await user.pointer({ keys: '[MouseRight]', target: hiddenCard });
    await user.click(await screen.findByRole('menuitem', { name: 'Afficher à nouveau' }));

    // Plus aucun jeu masqué
    expect(screen.queryByRole('button', { name: /Masqués/ })).toBeNull();
  });

  it('propose l’option Regrouper les doublons dans le menu Regrouper', async () => {
    const user = userEvent.setup();
    setup();
    await screen.findByRole('heading', { name: 'Ta bibliothèque' });

    await user.click(screen.getByRole('button', { name: /Regrouper/ }));
    const menu = screen.getByRole('menu', { name: 'Regrouper par' });
    const item = within(menu).getByRole('menuitemcheckbox', { name: /Regrouper les doublons/ });
    expect(item).toHaveAttribute('aria-checked', 'true');
    await user.click(item);
    expect(item).toHaveAttribute('aria-checked', 'false');
    await user.click(item);
    expect(item).toHaveAttribute('aria-checked', 'true');
  });
});

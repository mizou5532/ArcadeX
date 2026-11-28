// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Shell } from '../../src/renderer/App';

function Probe() {
  return <div data-testid="path">{decodeURIComponent(useLocation().pathname)}</div>;
}

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/library']}>
        <Shell />
        <Probe />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(cleanup);

describe('palette de recherche', () => {
  it('Ctrl+K ouvre la palette, la saisie filtre et Entrée ouvre la fiche', async () => {
    const user = userEvent.setup();
    setup();
    await screen.findByText(/Rechercher parmi tes \d+ jeux/);
    expect(screen.queryByRole('dialog', { name: 'Recherche' })).toBeNull();

    await user.keyboard('{Control>}k{/Control}');
    const input = await screen.findByRole('combobox', { name: 'Rechercher un jeu' });
    await user.type(input, 'hollow');
    expect(await screen.findByRole('option', { name: /Hollow Knight$/ })).toBeInTheDocument();

    await user.keyboard('{Enter}');
    expect(screen.getByTestId('path')).toHaveTextContent('/game/steam:367520');
    expect(screen.queryByRole('dialog', { name: 'Recherche' })).toBeNull();
  });

  it('Échap ferme la palette', async () => {
    const user = userEvent.setup();
    setup();
    await user.keyboard('{Control>}k{/Control}');
    await screen.findByRole('dialog', { name: 'Recherche' });
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Recherche' })).toBeNull();
  });
});

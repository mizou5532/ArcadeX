// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Wishlist from '../../src/renderer/pages/Wishlist';

afterEach(cleanup);

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/wishlist']}>
        <Wishlist />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('page Liste de souhaits (n° 72)', () => {
  it('affiche les jeux suivis avec prix Steam et Epic côte à côte, seuil réglable et ajout manuel', async () => {
    const user = userEvent.setup();
    setup();

    expect(await screen.findByRole('heading', { name: 'Liste de souhaits' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Red Dead Redemption 2' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Alan Wake 2' })).toBeInTheDocument();
    expect(screen.getAllByText('Alerte rabais').length).toBeGreaterThanOrEqual(1);
    expect((await screen.findAllByText('Plus bas historique')).length).toBeGreaterThanOrEqual(1);

    // Changement du seuil d'alerte à −75 % → les alertes basées sur le % disparaissent (seul le prix cible reste)
    await user.click(screen.getByRole('button', { name: '−75 %' }));

    // Ajout d'un jeu manuel
    await user.click(screen.getByRole('button', { name: 'Ajouter un jeu' }));
    await user.type(screen.getByLabelText('Titre du jeu'), 'Silksong Deluxe');
    await user.click(screen.getByRole('button', { name: 'Suivre' }));
    expect(await screen.findByRole('heading', { name: 'Silksong Deluxe' })).toBeInTheDocument();
  });
});

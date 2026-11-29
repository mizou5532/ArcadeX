// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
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
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('page Mode salon (n° 77)', () => {
  it('affiche les catégories TV, navigue au clavier et ouvre le guide Sunshine + Moonlight', async () => {
    const user = userEvent.setup();
    setup();

    expect(await screen.findByText('Mode salon')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Récents' })).toHaveAttribute('aria-pressed', 'true');

    // Passage sur « Soirée entre amis »
    await user.click(screen.getByRole('button', { name: 'Soirée entre amis' }));
    expect(screen.getByRole('button', { name: 'Soirée entre amis' })).toHaveAttribute('aria-pressed', 'true');

    // Ouverture du guide Sunshine + Moonlight
    await user.click(screen.getByRole('button', { name: /Guide TV/i }));
    expect(await screen.findByRole('dialog', { name: /Configurer le mode salon/i })).toBeInTheDocument();
    expect(screen.getByText(/--salon/)).toBeInTheDocument();

    // Fermeture du guide avec Échap, puis sortie du mode salon avec Échap
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(await screen.findByText('Accueil bureau')).toBeInTheDocument();
  });
});

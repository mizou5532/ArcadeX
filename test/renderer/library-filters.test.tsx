// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DEMO_GAMES } from '@shared/demo';
import Library from '../../src/renderer/pages/Library';

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/library']}>
        <Library />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => localStorage.clear());
afterEach(cleanup);

const count = (n: number) => new RegExp(`^${n} jeux? ·`);

describe('filtres combinables (n° 13)', () => {
  it('Installés + Epic se cumulent, « Tous » efface tout', async () => {
    const user = userEvent.setup();
    setup();
    await screen.findByRole('heading', { name: 'Ta bibliothèque' });
    await user.click(screen.getByRole('button', { name: 'Installés' }));
    await user.click(screen.getByRole('button', { name: 'Epic' }));
    const n = DEMO_GAMES.filter((g) => g.installed && g.platform === 'epic').length;
    expect(screen.getByText(count(n))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Installés' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'Tous' }));
    expect(screen.getByText(count(DEMO_GAMES.length))).toBeInTheDocument();
  });

  it('le champ « Filtrer » cherche dans les titres, studios et genres', async () => {
    const user = userEvent.setup();
    setup();
    await screen.findByRole('heading', { name: 'Ta bibliothèque' });
    await user.type(screen.getByRole('searchbox', { name: 'Filtrer la bibliothèque' }), 'team cherry');
    expect(screen.getByText(count(2))).toBeInTheDocument();
    expect(screen.getByText('Hollow Knight')).toBeInTheDocument();
  });

  it('les genres se choisissent dans un menu et apparaissent en puce avec ✕', async () => {
    const user = userEvent.setup();
    setup();
    await screen.findByRole('heading', { name: 'Ta bibliothèque' });
    await user.click(screen.getByRole('button', { name: /^Genres/ }));
    await user.click(within(screen.getByRole('menu', { name: 'Genres' })).getByRole('menuitemcheckbox', { name: 'Metroidvania' }));
    await user.keyboard('{Escape}');
    const n = DEMO_GAMES.filter((g) => g.meta?.genres.includes('Metroidvania')).length;
    expect(screen.getByText(count(n))).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Retirer le filtre Metroidvania' }));
    expect(screen.getByText(count(DEMO_GAMES.length))).toBeInTheDocument();
  });

  it('une vue enregistrée retrouve ses filtres et son tri', async () => {
    const user = userEvent.setup();
    setup();
    await screen.findByRole('heading', { name: 'Ta bibliothèque' });
    await user.click(screen.getByRole('button', { name: 'Installés' }));
    await user.click(screen.getByRole('button', { name: 'Steam' }));
    await user.click(screen.getByRole('button', { name: /^Vues/ }));
    await user.click(screen.getByRole('menuitem', { name: 'Enregistrer cette vue…' }));
    await user.type(screen.getByRole('textbox', { name: 'Nom de la vue' }), 'Steam installés{Enter}');
    await user.click(screen.getByRole('button', { name: 'Tous' }));
    expect(screen.getByText(count(DEMO_GAMES.length))).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Vues/ }));
    await user.click(screen.getByRole('menuitem', { name: 'Steam installés' }));
    const n = DEMO_GAMES.filter((g) => g.installed && g.platform === 'steam').length;
    expect(screen.getByText(count(n))).toBeInTheDocument();
  });

  it('permet d’épingler une catégorie favorite en puce rapide dans la barre (n° 18)', async () => {
    const user = userEvent.setup();
    setup();
    await screen.findByRole('heading', { name: 'Ta bibliothèque' });

    await user.click(screen.getByRole('button', { name: /^Genres/ }));
    const menu = screen.getByRole('menu', { name: 'Genres' });
    await user.click(within(menu).getByRole('button', { name: 'Épingler Metroidvania' }));
    await user.keyboard('{Escape}');

    const toolbar = screen.getByRole('toolbar', { name: 'Filtres' });
    const pinnedChip = within(toolbar).getByRole('button', { name: 'Metroidvania' });
    expect(pinnedChip).toBeInTheDocument();

    await user.click(pinnedChip);
    const n = DEMO_GAMES.filter((g) => g.meta?.genres.includes('Metroidvania')).length;
    expect(screen.getByText(count(n))).toBeInTheDocument();
  });

  it('filtre les jeux de coop locale avec la puce « Soirée entre amis » (n° 79)', async () => {
    const user = userEvent.setup();
    setup();
    await screen.findByRole('heading', { name: 'Ta bibliothèque' });

    await user.click(screen.getByRole('button', { name: 'Soirée entre amis' }));
    expect(screen.getByText(count(3))).toBeInTheDocument();
  });
});

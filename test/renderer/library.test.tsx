// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Game, LibrarySnapshot } from '@shared/types';
import { DEMO_GAMES } from '@shared/demo';
import { api } from '../../src/renderer/bridge';
import { useLibrarySync } from '../../src/renderer/hooks';
import Library from '../../src/renderer/pages/Library';

/** Dans l'appli, Shell monte l'abonnement aux changements ; ici la page est rendue seule. */
function LibraryWithSync() {
  useLibrarySync();
  return <Library />;
}

function setup(initialSnapshot?: LibrarySnapshot) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (initialSnapshot) {
    client.setQueryData(['library'], initialSnapshot);
  }
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/library']}>
        <LibraryWithSync />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('page Bibliothèque', () => {
  it('dit que la bibliothèque est vide et mène aux réglages quand il n’y a aucun jeu', async () => {
    const empty = { ...(await api.getLibrary()), games: [] as Game[] };
    vi.spyOn(api, 'getLibrary').mockResolvedValue(empty);
    setup(empty);
    expect(await screen.findByText('Aucun jeu pour l’instant')).toBeInTheDocument();
    expect(screen.queryByText('Aucun jeu dans ce filtre')).toBeNull();
    expect(screen.getByRole('link', { name: 'Ouvrir les réglages' })).toHaveAttribute('href', '/settings');
  });

  it('garde « Aucun jeu dans ce filtre » quand des jeux existent mais qu’aucun ne correspond', async () => {
    const user = userEvent.setup();
    setup();
    await screen.findByRole('heading', { name: 'Ta bibliothèque' });
    await user.type(screen.getByLabelText('Filtrer la bibliothèque'), 'zzzz-aucun-jeu');
    expect(await screen.findByText('Aucun jeu dans ce filtre')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Afficher tous les jeux' }));
    expect(screen.queryByText('Aucun jeu dans ce filtre')).toBeNull();
  });

  it('filtre les jeux Epic au clic sur la puce Epic', async () => {
    const user = userEvent.setup();
    setup();

    await screen.findByRole('heading', { name: 'Ta bibliothèque' });
    await user.click(screen.getByRole('button', { name: 'Epic' }));

    const epicCount = DEMO_GAMES.filter((g) => g.platform === 'epic').length;
    expect(screen.getByText(new RegExp(`${epicCount} jeux`))).toBeInTheDocument();
    expect(screen.getByText('Control')).toBeInTheDocument();
    expect(screen.queryByText('Hollow Knight: Silksong')).toBeNull();
  });

  it('trie par Note de la critique avec la meilleure note en premier', async () => {
    const user = userEvent.setup();
    setup();

    await screen.findByRole('heading', { name: 'Ta bibliothèque' });
    await user.click(screen.getByRole('button', { name: /Trier par/ }));
    await user.click(screen.getByRole('menuitemradio', { name: 'Note de la critique' }));

    const cards = screen.getAllByRole('article');
    expect(within(cards[0]).getByText('Disco Elysium - The Final Cut')).toBeInTheDocument();
  });

  it('ajoute un jeu à une nouvelle collection « À finir » via le menu et la propose dans le filtre Collections', async () => {
    const user = userEvent.setup();
    setup();

    await screen.findByRole('heading', { name: 'Ta bibliothèque' });
    const optionsBtn = await screen.findByRole('button', { name: 'Options pour Hollow Knight: Silksong' });
    await user.click(optionsBtn);

    const menu = await screen.findByRole('menu', { name: /Options pour Hollow Knight: Silksong/ });
    await user.click(within(menu).getByRole('menuitem', { name: 'Nouvelle collection…' }));
    const input = within(menu).getByRole('textbox', { name: 'Nom de la collection' });
    await user.type(input, 'À finir{Enter}');

    await user.keyboard('{Escape}');
    await user.click(await screen.findByRole('button', { name: /^Collections/ }));
    expect(within(screen.getByRole('menu', { name: 'Collections' })).getByRole('menuitemcheckbox', { name: 'À finir' })).toBeInTheDocument();
  });

  it('virtualise la grille avec 2 000 jeux et rend moins de 200 jaquettes dans le DOM', async () => {
    const manyGames: Game[] = Array.from({ length: 2000 }, (_, i) => ({
      id: `steam:${10000 + i}`,
      platform: i % 5 === 0 ? 'epic' : 'steam',
      platformId: String(10000 + i),
      title: `Jeu numéro ${i + 1}`,
      installed: i % 2 === 0,
      playtimeMinutes: i * 10,
      lastPlayed: null,
      achievements: null,
      art: {},
      meta: null,
      collections: [],
      favorite: false,
      update: null,
    }));

    const snap: LibrarySnapshot = {
      games: manyGames,
      refreshedAt: '2026-11-28T00:00:00Z',
      refreshing: false,
      errors: [],
      steamRunning: true,
      demo: false,
    };

    vi.spyOn(api, 'getLibrary').mockResolvedValue(snap);
    vi.spyOn(api, 'onLibraryChanged').mockReturnValue(() => undefined);

    setup(snap);

    await screen.findByText(/2[\s\u00a0\u202f]?000 jeux/);
    const renderedCards = screen.getAllByRole('article');
    expect(renderedCards.length).toBeGreaterThan(0);
    expect(renderedCards.length).toBeLessThan(200);
  });
});

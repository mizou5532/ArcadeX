// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '../../src/renderer/bridge';
import { useLibrarySync } from '../../src/renderer/hooks';
import Library from '../../src/renderer/pages/Library';
import { CollectionsManager } from '../../src/renderer/components/CollectionsManager';

function LibraryWithSync() {
  useLibrarySync();
  return <Library />;
}

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/library']}>
        <LibraryWithSync />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function openManager(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: /^Collections/ }));
  await user.click(screen.getByRole('menuitem', { name: 'Gérer les collections…' }));
  return screen.findByRole('dialog', { name: 'Gérer les collections' });
}

describe('gérer les collections (n° 14)', () => {
  it('renomme puis supprime une collection pour tous ses jeux', async () => {
    await api.setCollections('steam:367520', ['Vieux nom']);
    const user = userEvent.setup();
    setup();
    await screen.findByRole('heading', { name: 'Ta bibliothèque' });
    let dialog = await openManager(user);
    await user.click(within(dialog).getByRole('button', { name: 'Renommer Vieux nom' }));
    const input = within(dialog).getByRole('textbox', { name: 'Nouveau nom de Vieux nom' });
    await user.clear(input);
    await user.type(input, 'Nouveau nom{Enter}');
    await waitFor(async () => expect((await api.getLibrary()).games.find((g) => g.id === 'steam:367520')!.collections).toEqual(['Nouveau nom']));

    dialog = screen.getByRole('dialog', { name: 'Gérer les collections' });
    await user.click(within(dialog).getByRole('button', { name: 'Supprimer Nouveau nom' }));
    await user.click(within(dialog).getByRole('button', { name: 'Confirmer la suppression' }));
    await waitFor(async () => expect((await api.getLibrary()).games.find((g) => g.id === 'steam:367520')!.collections).toEqual([]));
  });

  it('change la couleur et l’ordre', async () => {
    await api.setCollections('steam:367520', ['Alpha', 'Bêta']);
    const layout = vi.spyOn(api, 'setCollectionLayout');
    const user = userEvent.setup();
    setup();
    await screen.findByRole('heading', { name: 'Ta bibliothèque' });
    const dialog = await openManager(user);
    await user.click(within(dialog).getByRole('button', { name: 'Couleur de Bêta' }));
    await user.click(within(dialog).getByRole('radio', { name: 'Cyan' }));
    expect(layout).toHaveBeenLastCalledWith(expect.any(Array), expect.objectContaining({ Bêta: { color: 'cyan' } }));
    await user.click(within(dialog).getByRole('button', { name: 'Monter Bêta' }));
    expect(layout.mock.lastCall![0].indexOf('Bêta')).toBeLessThan(layout.mock.lastCall![0].indexOf('Alpha'));
    await api.setCollections('steam:367520', []);
  });
});

describe('sélection multiple (n° 14)', () => {
  it('range plusieurs jeux d’un coup dans une nouvelle collection', async () => {
    const user = userEvent.setup();
    setup();
    await screen.findByRole('heading', { name: 'Ta bibliothèque' });
    await user.click(screen.getByRole('button', { name: 'Sélectionner' }));
    const covers = screen.getAllByRole('article');
    await user.click(covers[0]);
    await user.click(covers[1]);
    expect(screen.getByText('2 jeux sélectionnés')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Ajouter à une collection' }));
    await user.type(screen.getByRole('textbox', { name: 'Nouvelle collection' }), 'Lot{Enter}');
    await waitFor(async () => expect((await api.getLibrary()).games.filter((g) => g.collections.includes('Lot'))).toHaveLength(2));
    expect(screen.queryByText(/sélectionnés/)).toBeNull();
  });
});

describe('collections intelligentes et autres plateformes (connecteurs)', () => {
  it('propose chaque plateforme dans la règle « Plateforme »', async () => {
    const user = userEvent.setup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <CollectionsManager collections={[]} onClose={() => undefined} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await user.click(screen.getByRole('button', { name: 'Collection intelligente' }));
    const select = screen.getByRole('combobox', { name: 'Plateforme' });
    const options = within(select).getAllByRole('option').map((o) => o.textContent);
    expect(options).toEqual(['Toutes', 'Steam', 'Epic Games', 'Xbox', 'Riot Games', 'Battle.net', 'Ubisoft Connect', 'EA app', 'GOG', 'Amazon Games', 'Rockstar Games', 'Ajout manuel']);
  });
});

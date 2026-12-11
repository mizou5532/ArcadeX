// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Shell, preloadPages } from '../../src/renderer/App';
import { api } from '../../src/renderer/bridge';
import { getAppearance, resetAppearanceStore } from '../../src/renderer/appearance';
import Library from '../../src/renderer/pages/Library';

// Pages chargées à la demande (n° 19) : on les charge d'avance, comme l'appli au repos.
beforeAll(() => preloadPages());

function setup(path = '/') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Shell />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  resetAppearanceStore();
  document.documentElement.style.zoom = '';
});

const key = (k: string, opts: KeyboardEventInit = {}) => act(() => {
  fireEvent.keyDown(document.body, { key: k, ...opts });
});

describe('raccourcis clavier et souris (n° 11)', () => {
  it('Ctrl+1/2/3 et Ctrl+, ouvrent Accueil, Bibliothèque, Stats et Réglages', async () => {
    setup('/');
    await screen.findByTestId('hero');
    key('2', { ctrlKey: true });
    expect(await screen.findByText('Ta bibliothèque')).toBeInTheDocument();
    key('3', { ctrlKey: true });
    expect(await screen.findByText('Tes stats')).toBeInTheDocument();
    key(',', { ctrlKey: true });
    expect(await screen.findByRole('heading', { name: 'Réglages' })).toBeInTheDocument();
    key('1', { ctrlKey: true });
    expect(await screen.findByTestId('hero')).toBeInTheDocument();
  });

  it('Alt+← et le bouton « Précédent » de la souris reviennent en arrière, Alt+→ / « Suivant » repartent', async () => {
    setup('/library');
    await screen.findByText('Ta bibliothèque');
    key('3', { ctrlKey: true });
    await screen.findByText('Tes stats');
    key('ArrowLeft', { altKey: true });
    expect(await screen.findByText('Ta bibliothèque')).toBeInTheDocument();
    key('ArrowRight', { altKey: true });
    expect(await screen.findByText('Tes stats')).toBeInTheDocument();
    act(() => {
      fireEvent.mouseUp(document.body, { button: 3 });
    });
    expect(await screen.findByText('Ta bibliothèque')).toBeInTheDocument();
    act(() => {
      fireEvent.mouseUp(document.body, { button: 4 });
    });
    expect(await screen.findByText('Tes stats')).toBeInTheDocument();
  });

  it('F5 actualise la bibliothèque', async () => {
    const refresh = vi.spyOn(api, 'refresh');
    setup('/library');
    await screen.findByText('Ta bibliothèque');
    key('F5');
    expect(refresh).toHaveBeenCalled();
  });

  it("Ctrl+= / Ctrl+- / Ctrl+0 changent la taille de l'interface", async () => {
    setup('/library');
    await screen.findByText('Ta bibliothèque');
    key('=', { ctrlKey: true });
    expect(getAppearance().zoom).toBe(1.1);
    key('-', { ctrlKey: true });
    key('-', { ctrlKey: true });
    expect(getAppearance().zoom).toBe(0.9);
    key('0', { ctrlKey: true });
    expect(getAppearance().zoom).toBe(1);
  });

  it("« ? » ouvre l'aide des raccourcis, mais pas en tapant dans un champ", async () => {
    setup('/library');
    await screen.findByText('Ta bibliothèque');
    key('?', { shiftKey: true });
    expect(await screen.findByRole('dialog', { name: 'Raccourcis clavier' })).toBeInTheDocument();
    key('Escape');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Raccourcis clavier' })).toBeNull());
    key('k', { ctrlKey: true });
    const input = await screen.findByRole('combobox', { name: 'Rechercher un jeu' });
    act(() => {
      fireEvent.keyDown(input, { key: '?', shiftKey: true });
    });
    expect(screen.queryByRole('dialog', { name: 'Raccourcis clavier' })).toBeNull();
  });
});

describe('grille au clavier (n° 11)', () => {
  it('les flèches déplacent le focus entre les jaquettes, Ctrl+Entrée lance le jeu', async () => {
    const play = vi.spyOn(api, 'play').mockResolvedValue();
    const install = vi.spyOn(api, 'install').mockResolvedValue();
    const update = vi.spyOn(api, 'update').mockResolvedValue();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/library']}>
          <Library />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await screen.findByText('Ta bibliothèque');
    const covers = await screen.findAllByRole('article');
    act(() => covers[0].focus());
    act(() => {
      fireEvent.keyDown(covers[0], { key: 'ArrowRight' });
    });
    expect(document.activeElement).toBe(screen.getAllByRole('article')[1]);
    act(() => {
      fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    });
    expect(document.activeElement?.getAttribute('data-index')).toBe('7'); // 6 colonnes en 1200 px
    act(() => {
      fireEvent.keyDown(document.activeElement!, { key: 'Enter', ctrlKey: true });
    });
    // Action principale de la jaquette : jouer, mettre à jour ou installer selon le jeu.
    expect(play.mock.calls.length + install.mock.calls.length + update.mock.calls.length).toBe(1);
  });
});

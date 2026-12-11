// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Shell, preloadPages } from '../../src/renderer/App';
import { api } from '../../src/renderer/bridge';
import { resetAppearanceStore } from '../../src/renderer/appearance';

// Pages chargées à la demande (n° 19) : on les charge d'avance, comme l'appli au repos.
beforeAll(() => preloadPages());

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

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  resetAppearanceStore();
  delete document.documentElement.dataset.theme;
});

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

describe('palette de commandes (n° 12)', () => {
  async function open() {
    const user = userEvent.setup();
    setup();
    await screen.findByText(/Rechercher parmi tes \d+ jeux/);
    await user.keyboard('{Control>}k{/Control}');
    const input = await screen.findByRole('combobox', { name: 'Rechercher un jeu' });
    return { user, input };
  }

  it('champ vide : propose les jeux joués récemment', async () => {
    await open();
    const options = await screen.findAllByRole('option');
    expect(options[0]).toHaveAccessibleName('Hollow Knight: Silksong');
    expect(screen.getByText('Joués récemment')).toBeInTheDocument();
  });

  it('cherche aussi par studio et par genre, en disant pourquoi', async () => {
    const { user, input } = await open();
    await user.type(input, 'team cherry');
    expect(await screen.findByRole('option', { name: 'Hollow Knight' })).toHaveTextContent('Studio : Team Cherry');
    await user.clear(input);
    await user.type(input, 'roguelite');
    expect(await screen.findByRole('option', { name: 'Hades' })).toHaveTextContent('Genre : Roguelite');
  });

  it('affiche le temps de jeu et la dernière session dans les résultats', async () => {
    const { user, input } = await open();
    await user.type(input, 'balatro');
    expect(await screen.findByRole('option', { name: 'Balatro' })).toHaveTextContent(/Joué (hier|il y a \d+ jours|en [a-zûé]+(?: \d{4})?) · 65,8\sh/i);
  });

  it('Ctrl+Entrée lance le jeu sélectionné', async () => {
    const play = vi.spyOn(api, 'play').mockResolvedValue();
    const { user, input } = await open();
    await user.type(input, 'hollow knight');
    await screen.findByRole('option', { name: 'Hollow Knight' });
    await user.keyboard('{Control>}{Enter}{/Control}');
    expect(play).toHaveBeenCalledWith('steam:367520');
  });

  it('commandes : aller aux Stats, changer de thème', async () => {
    const { user, input } = await open();
    await user.type(input, 'stats');
    await user.click(await screen.findByRole('option', { name: 'Aller aux Stats' }));
    expect(screen.getByTestId('path')).toHaveTextContent('/stats');

    await user.keyboard('{Control>}k{/Control}');
    const input2 = await screen.findByRole('combobox', { name: 'Rechercher un jeu' });
    await user.type(input2, 'oled');
    await screen.findByRole('option', { name: 'Thème : OLED' });
    await user.keyboard('{Enter}');
    expect(document.documentElement.dataset.theme).toBe('oled');
  });
});

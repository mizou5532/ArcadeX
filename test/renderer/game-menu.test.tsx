// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Game } from '@shared/types';
import { api } from '../../src/renderer/bridge';
import { GameMenu } from '../../src/renderer/components/GameMenu';
import { demoMessage, onToast } from '../../src/renderer/toast';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function menu(game: Game, onClose = vi.fn()) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <GameMenu game={game} allCollections={[]} position={{ x: 10, y: 10 }} onClose={onClose} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return onClose;
}

const demoGame = async (platform: Game['platform']) => (await api.getLibrary()).games.find((g) => g.platform === platform)!;

describe('GameMenu', () => {
  it('expose « Nouvelle collection… » comme élément de menu', async () => {
    const snap = await api.getLibrary();
    const client = new QueryClient();
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <GameMenu game={snap.games[0]} allCollections={[]} position={{ x: 10, y: 10 }} onClose={vi.fn()} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const item = screen.getByRole('menuitem', { name: /Nouvelle collection/ });
    await userEvent.click(item);
    expect(screen.getByLabelText('Nom de la collection')).toBeInTheDocument();
  });

  it('retire un jeu ajouté à la main, après confirmation', async () => {
    const manual = await demoGame('manual');
    const remove = vi.spyOn(api, 'removeManualGame').mockResolvedValue();
    const onClose = menu(manual);
    await userEvent.click(screen.getByRole('menuitem', { name: 'Retirer de la bibliothèque' }));
    expect(remove).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('menuitem', { name: 'Confirmer le retrait' }));
    expect(remove).toHaveBeenCalledWith(manual.id);
    expect(onClose).toHaveBeenCalled();
  });

  it('ne propose le retrait que pour les jeux ajoutés à la main', async () => {
    for (const platform of ['steam', 'epic', 'xbox', 'riot'] as const) {
      menu(await demoGame(platform));
      expect(screen.queryByRole('menuitem', { name: 'Retirer de la bibliothèque' }), platform).toBeNull();
      cleanup();
    }
  });

  it('explique un retrait refusé', async () => {
    const toasts: string[] = [];
    const stop = onToast((m) => toasts.push(m));
    vi.spyOn(api, 'removeManualGame').mockRejectedValue(new Error('demo'));
    menu(await demoGame('manual'));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Retirer de la bibliothèque' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Confirmer le retrait' }));
    await waitFor(() => expect(toasts).toEqual([demoMessage()]));
    stop();
  });

  it('n’ouvre la boutique que pour un jeu qui en a une', async () => {
    for (const platform of ['steam', 'epic', 'xbox'] as const) {
      menu(await demoGame(platform));
      expect(screen.getByRole('menuitem', { name: 'Voir sur la boutique' }), platform).toBeInTheDocument();
      cleanup();
    }
    for (const platform of ['riot', 'manual'] as const) {
      menu(await demoGame(platform));
      expect(screen.queryByRole('menuitem', { name: 'Voir sur la boutique' }), platform).toBeNull();
      cleanup();
    }
  });

  it('explique une page boutique refusée', async () => {
    const toasts: string[] = [];
    const stop = onToast((m) => toasts.push(m));
    vi.spyOn(api, 'openStorePage').mockRejectedValue(new Error('no-store'));
    menu(await demoGame('xbox'));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Voir sur la boutique' }));
    await waitFor(() => expect(toasts).toEqual(['Aucune page boutique connue pour ce jeu.']));
    stop();
  });
});

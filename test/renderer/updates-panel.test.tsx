// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '../../src/renderer/bridge';
import { TopBar } from '../../src/renderer/components/TopBar';

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/library']}>
        <TopBar overlay={false} onOpenSearch={() => undefined} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('panneau des mises à jour', () => {
  it('affiche la pastille 3, la barre à 40 % pour le téléchargement et déclenche api.update', async () => {
    const user = userEvent.setup();
    const updateSpy = vi.spyOn(api, 'update').mockResolvedValue();
    const downloadsSpy = vi.spyOn(api, 'openSteamDownloads').mockResolvedValue();

    setup();

    const trigger = await screen.findByRole('button', { name: /Mises à jour : 3/ });
    expect(within(trigger).getByText('3')).toBeInTheDocument();

    await user.click(trigger);

    const dialog = await screen.findByRole('dialog', { name: 'Mises à jour' });
    expect(within(dialog).getByText('EN COURS')).toBeInTheDocument();
    expect(within(dialog).getByText('DISPONIBLES')).toBeInTheDocument();

    const progress = within(dialog).getByRole('progressbar', { name: /Hades/ });
    expect(progress).toHaveAttribute('aria-valuenow', '40');
    expect(within(dialog).getByText(/En pause/)).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Mettre à jour' }));
    expect(updateSpy).toHaveBeenCalledWith('steam:1562430');

    await user.click(within(dialog).getByRole('button', { name: 'Ouvrir les téléchargements Steam' }));
    expect(downloadsSpy).toHaveBeenCalled();
  });

  it('affiche le message « Tous tes jeux sont à jour ✓ » quand aucune mise à jour n’est en attente', async () => {
    const user = userEvent.setup();
    const snap = await api.getLibrary();
    vi.spyOn(api, 'getLibrary').mockResolvedValue({
      ...snap,
      games: snap.games.map((g) => ({ ...g, update: g.installed ? { status: 'up-to-date' } : null })),
    });

    setup();

    const trigger = await screen.findByRole('button', { name: /Mises à jour : 0/ });
    await user.click(trigger);

    const dialog = await screen.findByRole('dialog', { name: 'Mises à jour' });
    expect(within(dialog).getByText('Tous tes jeux sont à jour ✓')).toBeInTheDocument();
  });
});

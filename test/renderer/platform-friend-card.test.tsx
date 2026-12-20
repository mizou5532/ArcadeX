// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { LinkedFriend, XboxFriend } from '@shared/types';
import { api } from '../../src/renderer/bridge';
import { onToast } from '../../src/renderer/toast';
import { XboxFriendsSection } from '../../src/renderer/components/XboxFriends';

// Carte d'un ami Xbox : « Fiche : {nom} » ou « Créer sa fiche » (spec 2026-12-07-connexion-xbox-riot, tâche 11).

const SARAH: LinkedFriend = { id: 'ami:1', name: 'Sarah', accounts: [{ platform: 'xbox', id: 'SarahPlays' }], createdAt: '2026-12-01T00:00:00Z' };
const FRIENDS: XboxFriend[] = [
  { xuid: '1', gamertag: 'SarahPlays', status: 'online', totals: { minutes: 600, owned: 3 } },
  { xuid: '2', gamertag: 'Noa', uniqueGamertag: 'Noa#123', status: 'offline', totals: null },
];

function setup(links: LinkedFriend[]) {
  let stored = [...links];
  vi.spyOn(api, 'getXboxStatus').mockResolvedValue({ state: 'ok', gamertag: 'Moi', updatedAt: null });
  vi.spyOn(api, 'getXboxFriends').mockResolvedValue({ state: 'ok', friends: FRIENDS, updatedAt: null });
  vi.spyOn(api, 'getFriendLinks').mockImplementation(async () => stored);
  const set = vi.spyOn(api, 'setFriendLinks').mockImplementation(async (list) => {
    stored = list;
    return list;
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <XboxFriendsSection />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { set, stored: () => stored };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('page Amis : carte d’un ami Xbox', () => {
  it('shows a “Fiche : Sarah” chip linking to the card of a linked friend', async () => {
    setup([SARAH]);
    const card = await screen.findByRole('listitem', { name: 'Sarah' });
    const chip = within(card).getByRole('link', { name: 'Fiche : Sarah' });
    expect(chip).toHaveAttribute('href', '/ami/ami%3A1');
    expect(within(card).queryByRole('button', { name: 'Créer sa fiche' })).toBeNull();
  });

  it('creates a card with the Xbox account from “Créer sa fiche”, then shows the chip', async () => {
    const toasts: string[] = [];
    const off = onToast((m) => toasts.push(m));
    const { set, stored } = setup([SARAH]);
    const card = await screen.findByRole('listitem', { name: 'Noa' });
    expect(within(card).queryByRole('link')).toBeNull();
    await userEvent.click(within(card).getByRole('button', { name: 'Créer sa fiche' }));
    await waitFor(() => expect(set).toHaveBeenCalledTimes(1));
    const added = stored().find((p) => p.name === 'Noa')!;
    expect(added.accounts).toEqual([{ platform: 'xbox', id: 'Noa#123' }]);
    expect(stored()).toHaveLength(2);
    expect(await within(screen.getByRole('listitem', { name: 'Noa' })).findByRole('link', { name: 'Fiche : Noa' })).toHaveAttribute(
      'href',
      `/ami/${encodeURIComponent(added.id)}`,
    );
    expect(toasts).toContain('Fiche de Noa créée');
    off();
  });

  it('does not create a second card when one already exists with that gamertag', async () => {
    const { set, stored } = setup([SARAH]);
    const card = await screen.findByRole('listitem', { name: 'Noa' });
    // Fiche arrivée entre-temps (synchro) : l'enregistrement la garde telle quelle.
    const noa: LinkedFriend = { id: 'ami:2', name: 'Noa', accounts: [{ platform: 'xbox', id: 'noa#123' }], createdAt: '2026-12-03T00:00:00Z' };
    vi.mocked(api.getFriendLinks).mockResolvedValue([SARAH, noa]);
    await userEvent.click(within(card).getByRole('button', { name: 'Créer sa fiche' }));
    await waitFor(() => expect(set).toHaveBeenCalledTimes(1));
    expect(set.mock.calls[0][0]).toEqual([SARAH, noa]);
    expect(stored()).toHaveLength(2);
  });

  it('says so when the card cannot be saved', async () => {
    const toasts: string[] = [];
    const off = onToast((m) => toasts.push(m));
    const { set } = setup([]);
    set.mockRejectedValue(new Error('disk'));
    const card = await screen.findByRole('listitem', { name: 'Noa' });
    const btn = within(card).getByRole('button', { name: 'Créer sa fiche' });
    await userEvent.click(btn);
    await waitFor(() => expect(toasts).toContain('Impossible d’enregistrer cet ami. Réessaie.'));
    await waitFor(() => expect(btn).toBeEnabled());
    off();
  });
});

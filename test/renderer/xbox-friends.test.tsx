// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { LinkedFriend, XboxFriend, XboxFriendsSnapshot, XboxStatus } from '@shared/types';
import { api } from '../../src/renderer/bridge';
import { XboxFriendsSection } from '../../src/renderer/components/XboxFriends';

const LINKS: LinkedFriend[] = [{ id: 'ami:1', name: 'Sarah', accounts: [{ platform: 'xbox', id: 'Sarah Plays' }], createdAt: '2026-12-01T00:00:00Z' }];
const FRIENDS: XboxFriend[] = [
  { xuid: '1', gamertag: 'Noa', uniqueGamertag: 'Noa#123', status: 'offline', totals: null },
  { xuid: '2', gamertag: 'SarahPlays', status: 'ingame', gameName: 'Forza Horizon 5', totals: { minutes: 600, owned: 3 } },
  { xuid: '3', gamertag: 'Theo', status: 'online', totals: 'private' },
];

function setup(status: XboxStatus, snap: XboxFriendsSnapshot) {
  vi.spyOn(api, 'getXboxStatus').mockResolvedValue(status);
  vi.spyOn(api, 'getXboxFriends').mockResolvedValue(snap);
  vi.spyOn(api, 'getFriendLinks').mockResolvedValue(LINKS);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <XboxFriendsSection />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('page Amis : amis Xbox', () => {
  it('lists Xbox friends, in game first, with their games, hours, private games and “—” when unknown', async () => {
    setup({ state: 'ok', gamertag: 'Moi', updatedAt: null }, { state: 'ok', friends: FRIENDS, updatedAt: null });
    const section = await screen.findByRole('region', { name: 'Amis Xbox' });
    expect(within(section).getByRole('heading')).toHaveTextContent('Amis Xbox (3)');
    const cards = within(section).getAllByRole('listitem');
    expect(cards.map((c) => c.getAttribute('aria-label'))).toEqual(['Sarah', 'Theo', 'Noa']);
    // Relié à sa fiche par son gamertag (sans casse ni espaces).
    expect(within(cards[0]).getByRole('link')).toHaveAttribute('href', '/ami/ami%3A1');
    expect(within(cards[0]).getByText('En jeu · Forza Horizon 5')).toBeInTheDocument();
    expect(within(cards[0]).getByText(/3 jeux/)).toHaveTextContent('3 jeux · 10 h');
    expect(within(cards[1]).getByText('Jeux privés sur Xbox')).toBeInTheDocument();
    expect(within(cards[1]).queryByRole('link')).toBeNull();
    expect(within(cards[2]).getByText(/Noa#123/)).toBeInTheDocument();
    expect(within(cards[2]).getByText('—')).toBeInTheDocument();
  });

  it('shows nothing when Xbox is not connected', async () => {
    const { container } = setup({ state: 'signed-out', updatedAt: null }, { state: 'signed-out', friends: [], updatedAt: null });
    await new Promise((r) => setTimeout(r, 50));
    expect(container).toBeEmptyDOMElement();
    cleanup();
    const other = setup({ state: 'unavailable', updatedAt: null }, { state: 'signed-out', friends: [], updatedAt: null });
    await new Promise((r) => setTimeout(r, 50));
    expect(other.container).toBeEmptyDOMElement();
  });

  it('says when the list is loading or unavailable', async () => {
    setup({ state: 'ok', updatedAt: null }, { state: 'loading', friends: [], updatedAt: null });
    expect(await screen.findByText('Chargement de tes amis Xbox…')).toBeInTheDocument();
    cleanup();
    setup({ state: 'expired', updatedAt: null }, { state: 'error', friends: [], updatedAt: null });
    expect(await screen.findByText('Amis Xbox indisponibles pour le moment. Vérifie la connexion Xbox dans les Réglages.')).toBeInTheDocument();
  });
});

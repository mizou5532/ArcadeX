// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { FriendsSnapshot } from '@shared/types';
import { api } from '../../src/renderer/bridge';
import { FriendsButton } from '../../src/renderer/components/FriendsButton';

function Where() {
  return <div data-testid="where">{useLocation().pathname}</div>;
}

function renderButton() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/library']}>
        <Routes>
          <Route
            path="*"
            element={
              <>
                <FriendsButton />
                <Where />
              </>
            }
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function mockSnapshot(s: FriendsSnapshot) {
  let push: (s: FriendsSnapshot) => void = () => undefined;
  vi.spyOn(api, 'getFriends').mockResolvedValue(s);
  vi.spyOn(api, 'onFriendsChanged').mockImplementation((cb) => {
    push = cb;
    return () => undefined;
  });
  return { push: (n: FriendsSnapshot) => act(() => push(n)) };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('FriendsButton', () => {
  it('shows how many friends are in game (demo data)', async () => {
    renderButton();
    expect(await screen.findByRole('button', { name: 'Amis Steam : 2 en jeu' })).toBeInTheDocument();
  });

  it('opens the list grouped by status, offline folded', async () => {
    renderButton();
    await userEvent.click(await screen.findByRole('button', { name: /Amis Steam/ }));
    const dialog = screen.getByRole('dialog', { name: 'Amis Steam' });
    const inGame = within(dialog).getByRole('region', { name: 'En jeu' });
    expect(within(inGame).getByText('Karim')).toBeInTheDocument();
    expect(within(inGame).getByText(/depuis 25 min/)).toBeInTheDocument();
    expect(within(dialog).getByRole('region', { name: 'En ligne' })).toHaveTextContent('Lucas');
    expect(within(dialog).getByRole('region', { name: 'Absent / Occupé' })).toHaveTextContent('Occupé');
    expect(within(dialog).queryByText('Yanis')).not.toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: /Hors ligne \(3\)/ }));
    expect(within(dialog).getByText('Yanis')).toBeInTheDocument();
    expect(within(dialog).getByText('Vu il y a 3 h')).toBeInTheDocument();
    expect(within(dialog).getByText(/Profil privé/)).toBeInTheDocument();
  });

  it('opens my game page from a friend playing a game I own', async () => {
    renderButton();
    await userEvent.click(await screen.findByRole('button', { name: /Amis Steam/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Hollow Knight: Silksong' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/game/steam%3A1030300');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('explains a private friend list', async () => {
    mockSnapshot({ state: 'private-list', friends: [], updatedAt: null });
    renderButton();
    await userEvent.click(await screen.findByRole('button', { name: 'Amis Steam' }));
    expect(screen.getByText(/Ta liste d'amis Steam est privée/)).toBeInTheDocument();
  });

  it('offers to retry after an error', async () => {
    mockSnapshot({ state: 'error', friends: [], updatedAt: null });
    const refresh = vi.spyOn(api, 'refreshFriends').mockResolvedValue({ state: 'error', friends: [], updatedAt: null });
    renderButton();
    await userEvent.click(await screen.findByRole('button', { name: 'Amis Steam' }));
    refresh.mockClear();
    await userEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('is hidden when friends are turned off, and follows pushed updates', async () => {
    const { push } = mockSnapshot({ state: 'disabled', friends: [], updatedAt: null });
    renderButton();
    await act(async () => undefined);
    expect(screen.queryByRole('button', { name: /Amis Steam/ })).not.toBeInTheDocument();
    push({ state: 'ok', updatedAt: new Date().toISOString(), friends: [{ steamId: '1', name: 'Zoé', status: 'online', private: false }] });
    expect(await screen.findByRole('button', { name: 'Amis Steam : 1 en ligne' })).toBeInTheDocument();
  });
});

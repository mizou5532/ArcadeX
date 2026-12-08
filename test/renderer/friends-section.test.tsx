// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { setLanguage } from '@shared/i18n';
import type { FriendGameEntry, GameFriends } from '@shared/types';
import { api } from '../../src/renderer/bridge';
import { resetDetailLayoutStore } from '../../src/renderer/detail-layout';
import GameDetail from '../../src/renderer/pages/GameDetail';
import Settings from '../../src/renderer/pages/Settings';

function renderAt(path: string, element: React.ReactElement, route = '/game/:id') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path={route} element={element} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
const openGame = (id: string) => renderAt(`/game/${encodeURIComponent(id)}`, <GameDetail />);

beforeEach(() => {
  localStorage.setItem('steammm.language', 'fr');
  setLanguage('fr');
});

afterEach(() => {
  localStorage.clear();
  setLanguage('fr');
  resetDetailLayoutStore();
  cleanup();
  vi.restoreAllMocks();
});

describe('section « Tes amis » de la fiche', () => {
  it('lists me then my friends who own the game, by playtime, never-launched last', async () => {
    openGame('steam:1030300');
    const card = await screen.findByRole('complementary', { name: 'Tes amis' });
    const rows = await within(card).findAllByRole('listitem');
    const names = ['Toi', 'Karim', 'Lucas', 'Nora'];
    expect(rows.map((r) => names.find((n) => r.textContent!.includes(n)))).toEqual(names);
    expect(within(rows[3]).getByText('Jamais lancé')).toBeInTheDocument();
    expect(within(rows[1]).getByText('En jeu')).toBeInTheDocument();
    expect(await within(rows[1]).findByText('41/52')).toBeInTheDocument();
    expect(within(rows[0]).getByText('16/52')).toBeInTheDocument();
    expect(within(card).getByText(/1 ami au profil privé : impossible de savoir/)).toBeInTheDocument();
  });

  it('shows … while friends’ achievements load', async () => {
    let release: (v: GameFriends) => void = () => undefined;
    const base = await api.getFriendsForGame('1030300', false);
    vi.spyOn(api, 'getFriendsForGame').mockImplementation(async (_id, withAch) =>
      withAch ? new Promise<GameFriends>((r) => (release = r)) : base,
    );
    openGame('steam:1030300');
    const card = await screen.findByRole('complementary', { name: 'Tes amis' });
    expect(await within(card).findAllByText('…')).toHaveLength(2);
    release(await (await import('../../src/shared/demo-friends')).demoFriendsForGame('1030300', true));
    expect(await within(card).findByText('41/52')).toBeInTheDocument();
  });

  it('folds friends beyond 8, and says when no friend has the game', async () => {
    const owners: FriendGameEntry[] = Array.from({ length: 11 }, (_, i) => ({ steamId: String(i), name: `Ami ${i}`, playtimeMinutes: 100 - i, lastPlayed: null, inGame: false }));
    vi.spyOn(api, 'getFriendsForGame').mockResolvedValue({ status: 'ok', owners, privateCount: 0 });
    openGame('steam:1030300');
    const card = await screen.findByRole('complementary', { name: 'Tes amis' });
    expect(await within(card).findAllByRole('listitem')).toHaveLength(9);
    await userEvent.click(within(card).getByRole('button', { name: 'Voir les 3 autres' }));
    expect(within(card).getAllByRole('listitem')).toHaveLength(12);
    cleanup();

    vi.spyOn(api, 'getFriendsForGame').mockResolvedValue({ status: 'ok', owners: [], privateCount: 0 });
    openGame('steam:367520');
    expect(await screen.findByText(/Aucun de tes amis \(au profil public\) n'a ce jeu/)).toBeInTheDocument();
  });

  it('says it is still loading friends’ games', async () => {
    vi.spyOn(api, 'getFriendsForGame').mockResolvedValue({ status: 'loading-games', owners: [], privateCount: 0 });
    openGame('steam:1030300');
    expect(await screen.findByText('Chargement des jeux de tes amis…')).toBeInTheDocument();
  });

  it('is absent for an Epic game and when friends are unavailable', async () => {
    const spy = vi.spyOn(api, 'getFriendsForGame');
    openGame('epic:Calluna');
    expect((await screen.findAllByText(/Remedy Entertainment/))[0]).toBeInTheDocument();
    expect(screen.queryByRole('complementary', { name: 'Tes amis' })).not.toBeInTheDocument();
    expect(spy).not.toHaveBeenCalled();
    cleanup();

    spy.mockResolvedValue({ status: 'unavailable', owners: [], privateCount: 0 });
    openGame('steam:1030300');
    expect((await screen.findAllByText('16/52'))[0]).toBeInTheDocument();
    await waitFor(() => expect(spy).toHaveBeenCalled());
    expect(screen.queryByText('Tes amis')).not.toBeInTheDocument();
  });

  it('shows the friends section in English as well (M-UI-1)', async () => {
    localStorage.setItem('steammm.language', 'en');
    setLanguage('en');
    openGame('steam:1030300');
    const card = await screen.findByRole('complementary', { name: 'Your friends' });
    const rows = await within(card).findAllByRole('listitem');
    expect(rows).toHaveLength(4);
    expect(await within(card).findByText('41/52')).toBeInTheDocument();
  });
});

describe('réglage « Afficher mes amis Steam »', () => {
  it('turns friends off', async () => {
    const set = vi.spyOn(api, 'setSystemPrefs');
    renderAt('/settings', <Settings />, '/settings');
    await userEvent.click(await screen.findByRole('switch', { name: 'Afficher mes amis Steam' }));
    expect(set).toHaveBeenCalledWith({ showFriends: false });
  });
});

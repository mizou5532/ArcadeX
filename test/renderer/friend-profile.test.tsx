// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '../../src/renderer/bridge';
import FriendProfilePage from '../../src/renderer/pages/FriendProfile';
import { FriendsButton } from '../../src/renderer/components/FriendsButton';

function Where() {
  return <div data-testid="where">{useLocation().pathname}</div>;
}

function renderAt(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route
            path="/friend/:steamId"
            element={
              <>
                <FriendProfilePage />
                <Where />
              </>
            }
          />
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

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('profil d’un ami', () => {
  it('shows identity, tiles and every section for a public profile (demo Karim)', async () => {
    renderAt('/friend/demo-karim');
    expect(await screen.findByRole('heading', { level: 1, name: 'Karim' })).toBeInTheDocument();
    expect(screen.getByText(/En jeu · Hollow Knight: Silksong/)).toBeInTheDocument();
    expect(screen.getByText('Niveau 47')).toBeInTheDocument();
    expect(screen.getByText('France')).toBeInTheDocument();
    expect(screen.getByText(/^Membre depuis 2013/)).toBeInTheDocument();
    expect((await screen.findByText('Chasse aux succès')).closest('header')).not.toBeNull();
    for (const title of ['Vous deux', 'En chiffres', 'Ses jeux les plus joués', 'Joué récemment', 'Ses genres', 'Répartition de ses heures', 'Succès', 'Jeux en commun', "Karim l'a, pas toi", 'Toi, pas Karim', 'Amis en commun']) {
      expect(screen.getByRole('region', { name: title })).toBeInTheDocument();
    }
    const common = screen.getByRole('region', { name: 'Jeux en commun' });
    expect(within(common).getByRole('link', { name: 'Hollow Knight: Silksong' })).toHaveAttribute('href', '/game/steam%3A1030300');
    const notMine = screen.getByRole('region', { name: "Karim l'a, pas toi" });
    expect(within(notMine).getByText('ELDEN RING')).toBeInTheDocument();
    const genres = screen.getByRole('region', { name: 'Ses genres' });
    expect(await within(genres).findByText('RPG')).toBeInTheDocument();
    const ach = screen.getByRole('region', { name: 'Succès' });
    expect(await within(ach).findByText('Toi vs Karim')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Amis en commun' })).getByRole('link', { name: /Lucas/ })).toHaveAttribute('href', '/friend/demo-lucas');
  });

  it('counts my copies on other platforms in the common games, with a badge', async () => {
    renderAt('/friend/demo-karim');
    const common = await screen.findByRole('region', { name: 'Jeux en commun' });
    const rdr2 = within(common).getByRole('link', { name: 'Red Dead Redemption 2' });
    expect(rdr2).toHaveAttribute('href', '/game/rockstar%3Ardr2');
    expect(within(rdr2.closest('tr')!).getByText('toi sur Rockstar Games')).toBeInTheDocument();
    expect(within(within(common).getByRole('link', { name: 'Hollow Knight: Silksong' }).closest('tr')!).queryByText(/^toi sur/)).toBeNull();
    expect(within(screen.getByRole('region', { name: "Karim l'a, pas toi" })).queryByText('Red Dead Redemption 2')).toBeNull();
  });

  it('shows his linked accounts under the header and what we can play together', async () => {
    renderAt('/friend/demo-karim');
    const accounts = await screen.findByRole('region', { name: 'Ses comptes' });
    expect(await within(accounts).findByText('Karim#EUW')).toBeInTheDocument();
    const together = screen.getByRole('region', { name: 'Ensemble' });
    expect(await within(together).findByRole('list', { name: 'Plateformes en commun' })).toHaveTextContent('Riot Games');
  });

  it('shows his accounts and « Ensemble » even when his profile is private', async () => {
    renderAt('/friend/demo-tom');
    expect(await screen.findByRole('region', { name: 'Ses comptes' })).toBeInTheDocument();
    const together = screen.getByRole('region', { name: 'Ensemble' });
    expect(await within(together).findByText(/Associe ses comptes des autres plateformes/)).toBeInTheDocument();
    expect(within(together).queryByText(/plus bas/)).toBeNull();
  });

  it('shows a private profile without fake numbers', async () => {
    renderAt('/friend/demo-tom');
    expect(await screen.findByRole('heading', { level: 1, name: 'Tom' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Profil privé' })).toBeInTheDocument();
    expect(screen.queryByText('HEURES DE JEU')).not.toBeInTheDocument();
    expect(screen.getByText(/Sa liste d'amis est privée/)).toBeInTheDocument();
  });

  it('says when a profile cannot be found', async () => {
    renderAt('/friend/76561198000000009');
    expect(await screen.findByRole('heading', { name: 'Profil introuvable' })).toBeInTheDocument();
  });

  it('asks for extras with my Steam app ids once the profile is loaded', async () => {
    const extras = vi.spyOn(api, 'getFriendProfileExtras');
    renderAt('/friend/demo-sarah');
    await screen.findByRole('heading', { level: 1, name: 'Sarah' });
    await vi.waitFor(() => expect(extras).toHaveBeenCalled());
    const [id, mine] = extras.mock.calls[0];
    expect(id).toBe('demo-sarah');
    expect(mine).toContain('1030300');
  });

  it('opens a profile from the friends list', async () => {
    renderAt('/library');
    await userEvent.click(await screen.findByRole('button', { name: /Amis Steam/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Lucas' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/friend/demo-lucas');
    expect(await screen.findByRole('heading', { level: 1, name: 'Lucas' })).toBeInTheDocument();
  });
});

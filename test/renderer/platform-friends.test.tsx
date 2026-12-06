// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { demoFriendLinks } from '../../src/shared/demo-friends';
import { api } from '../../src/renderer/bridge';
import { resetDetailLayoutStore } from '../../src/renderer/detail-layout';
import GameDetail from '../../src/renderer/pages/GameDetail';
import { PlatformFriendsCard } from '../../src/renderer/components/FriendsSection';

/** Carte « Tes amis sur <plateforme> » de la fiche d'un jeu hors Steam (spec 2026-12-06-amis-multiplateformes §5.2). */

function openGame(id: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/game/${encodeURIComponent(id)}`]}>
        <Routes>
          <Route path="/game/:id" element={<GameDetail />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** Attend la page du jeu et la lecture des fiches d'amis, pour vérifier qu'une carte est absente. */
async function pageRead(title: string, links: { mock: { results: { value: unknown }[] } }) {
  const infos = await screen.findByRole('complementary', { name: 'Infos' });
  expect(screen.getAllByRole('img', { name: title }).length + within(infos).queryAllByText(title).length).toBeGreaterThan(0);
  await waitFor(() => expect(links.mock.results.length).toBeGreaterThan(0));
  await Promise.all(links.mock.results.map((r) => r.value));
  await new Promise((r) => setTimeout(r, 0));
}

beforeEach(async () => {
  await api.setFriendLinks(demoFriendLinks());
});

afterEach(() => {
  localStorage.clear();
  resetDetailLayoutStore();
  cleanup();
  vi.restoreAllMocks();
});

describe('« Tes amis sur <plateforme> » sur la fiche d’un jeu', () => {
  it('lists my friends on Riot with their Riot ID to copy, on VALORANT', async () => {
    const user = userEvent.setup();
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    openGame('riot:valorant');
    const card = await screen.findByRole('complementary', { name: 'Tes amis sur Riot Games' });
    const rows = within(card).getAllByRole('listitem');
    expect(rows.map((r) => r.textContent)).toEqual([expect.stringContaining('Karim#EUW'), expect.stringContaining('Mehdi#7777')]);
    expect(within(rows[0]).getByRole('link', { name: 'Karim' })).toHaveAttribute('href', '/ami/ami%3Ade0000000001');
    expect(within(rows[1]).getByRole('link', { name: 'Mehdi' })).toHaveAttribute('href', '/ami/ami%3Ade0000000004');
    expect(within(card).getByText(/Riot Client/)).toBeInTheDocument();
    await user.click(within(card).getByRole('button', { name: 'Copier Riot ID Mehdi#7777' }));
    expect(write).toHaveBeenCalledWith('Mehdi#7777');
  });

  it('lists every account of a friend on the platform', async () => {
    const links = demoFriendLinks();
    links[3] = { ...links[3], accounts: [...links[3].accounts, { platform: 'riot', id: 'Mehdi#SMURF' }] };
    await api.setFriendLinks(links);
    openGame('riot:valorant');
    const card = await screen.findByRole('complementary', { name: 'Tes amis sur Riot Games' });
    expect(within(card).getAllByRole('listitem')).toHaveLength(2);
    expect(within(card).getByRole('button', { name: 'Copier Riot ID Mehdi#SMURF' })).toBeInTheDocument();
  });

  it('keeps the Steam card on a Steam game', async () => {
    openGame('steam:1030300');
    expect(await screen.findByRole('complementary', { name: 'Tes amis' })).toBeInTheDocument();
    expect(screen.queryByRole('complementary', { name: /^Tes amis sur/ })).not.toBeInTheDocument();
  });

  it('shows nothing on a platform where no friend has an account', async () => {
    const links = vi.spyOn(api, 'getFriendLinks');
    openGame('rockstar:rdr2');
    await pageRead('Red Dead Redemption 2', links);
    expect(screen.queryByText(/^Tes amis/)).not.toBeInTheDocument();
  });

  it('shows nothing for a game added by hand', async () => {
    const links = vi.spyOn(api, 'getFriendLinks');
    openGame('manual:7f3a9c21b04e');
    await pageRead('Path of Exile', links);
    expect(screen.queryByText(/^Tes amis/)).not.toBeInTheDocument();
  });

  it('shows nothing on a platform friends cannot be linked on (Amazon)', async () => {
    await api.setFriendLinks(demoFriendLinks());
    const links = vi.spyOn(api, 'getFriendLinks');
    const amazon = (await api.getLibrary()).games.find((g) => g.platform === 'amazon')!;
    openGame(amazon.id);
    await pageRead(amazon.title, links);
    expect(screen.queryByText(/^Tes amis/)).not.toBeInTheDocument();
  });

  it('never lists SteamIDs: a Steam game has its own card', async () => {
    const links = vi.spyOn(api, 'getFriendLinks');
    const steamGame = (await api.getLibrary()).games.find((g) => g.platform === 'steam')!;
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <PlatformFriendsCard game={steamGame} collapsed={false} resetKey="k" />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(links.mock.results.length).toBeGreaterThan(0));
    await Promise.all(links.mock.results.map((r) => r.value));
    await new Promise((r) => setTimeout(r, 0));
    expect(container).toBeEmptyDOMElement();
  });
});

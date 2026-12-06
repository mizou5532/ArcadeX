// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DEMO_GAMES } from '@shared/demo';
import { libraryStats } from '@shared/library';
import { api } from '../../src/renderer/bridge';
import Stats from '../../src/renderer/pages/Stats';

function PathProbe() {
  return <div data-testid="path">{decodeURIComponent(useLocation().pathname)}</div>;
}

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/stats']}>
        <Routes>
          <Route path="/stats" element={<Stats />} />
          <Route path="*" element={<PathProbe />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('page Stats', () => {
  it('affiche le nombre de jeux démo et classe le top 10 à partir du jeu le plus joué', async () => {
    const user = userEvent.setup();
    const expected = libraryStats(DEMO_GAMES);
    setup();

    const gamesCard = await screen.findByTestId('kpi-games');
    expect(within(gamesCard).getByText(String(DEMO_GAMES.length))).toBeInTheDocument();

    const topSection = screen.getByRole('region', { name: 'Tes 10 jeux les plus joués' });
    const links = within(topSection).getAllByRole('link');
    expect(links).toHaveLength(10);
    expect(links[0]).toHaveTextContent(expected.topGames[0].title);

    await user.click(links[0]);
    expect(await screen.findByTestId('path')).toHaveTextContent(`/game/${expected.topGames[0].id}`);
  });

  it('affiche les indicateurs parlants : jamais lancés, 2 dernières semaines et repères du nuage (n° 27)', async () => {
    setup();
    const gamesCard = await screen.findByTestId('kpi-games');
    expect(gamesCard).toHaveTextContent(/jamais lancé/i);
    expect(screen.getByText(/pépites à lancer/i)).toBeInTheDocument();
  });

  it('ouvre le récap annuel « Ton année » depuis Stats (n° 44)', async () => {
    const user = userEvent.setup();
    setup();
    const btn = await screen.findByRole('button', { name: /ton année/i });
    await user.click(btn);
    const dialog = await screen.findByRole('dialog', { name: /ton année/i });
    expect(within(dialog).getByText(/jeux lancés/i)).toBeInTheDocument();
  });
});

describe('page Stats et autres plateformes (connecteurs)', () => {
  it('compte les jeux et les heures de chaque plateforme présente, Riot comprise', async () => {
    const base = await api.getLibrary();
    const valorant = { ...base.games[0], id: 'riot:valorant', platform: 'riot' as const, platformId: 'valorant', title: 'VALORANT', playtimeMinutes: 6000, epic: undefined };
    vi.spyOn(api, 'getLibrary').mockResolvedValue({ ...base, games: [...base.games, valorant] });
    setup();
    const gamesCard = await screen.findByTestId('kpi-games');
    expect(within(gamesCard).getByText(/· 1 Riot Games/)).toBeInTheDocument();
    const platforms = screen.getByRole('region', { name: 'Heures par plateforme' });
    expect(within(platforms).getByText('Riot Games')).toBeInTheDocument();
    expect(within(platforms).getByText(/^100 h ·/)).toBeInTheDocument();
    expect(screen.getByText('Toutes tes plateformes réunies')).toBeInTheDocument();
    expect(screen.getByText('+ 1 sur d’autres plateformes')).toBeInTheDocument();
  });
});

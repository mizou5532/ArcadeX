// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DEMO_GAMES } from '@shared/demo';
import { demoFriendsOverview } from '@shared/demo-friends';
import { friendsByApp, friendsScore } from '@shared/friends-hub';
import { queryGames, sortGames, EMPTY_QUERY } from '@shared/library';
import Library from '../../src/renderer/pages/Library';

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/library']}>
        <Library />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => localStorage.clear());
afterEach(cleanup);

const byApp = friendsByApp(demoFriendsOverview());
const played = DEMO_GAMES.filter((g) => g.platform === 'steam' && byApp.has(g.platformId));
const count = (n: number) => new RegExp(`^${n} jeux? ·`);

describe('amis dans la bibliothèque', () => {
  it('filters the games my friends played', async () => {
    const user = userEvent.setup();
    setup();
    await screen.findByRole('heading', { name: 'Ta bibliothèque' });
    await user.click(await screen.findByRole('button', { name: 'Joué par tes amis' }));
    expect(screen.getByText(count(played.length))).toBeInTheDocument();
  });

  it('sorts by popularity among friends', async () => {
    const user = userEvent.setup();
    setup();
    await screen.findByRole('heading', { name: 'Ta bibliothèque' });
    await screen.findByRole('button', { name: 'Joué par tes amis' });
    await user.click(screen.getByRole('button', { name: /^Trier par/ }));
    await user.click(screen.getByRole('menuitemradio', { name: /Populaire chez tes amis/ }));
    const best = [...played].sort((a, b) => friendsScore(byApp.get(b.platformId)) - friendsScore(byApp.get(a.platformId)))[0];
    const first = screen.getAllByRole('article')[0];
    expect(first).toHaveTextContent(best.title);
  });

  it('shows mini avatars of friends on covers', async () => {
    setup();
    await screen.findByRole('heading', { name: 'Ta bibliothèque' });
    const silksong = DEMO_GAMES.find((g) => g.id === 'steam:1030300')!;
    const card = (await screen.findAllByRole('article')).find((a) => a.textContent?.includes(silksong.title))!;
    expect(await within(card).findByText(/Joué par 2 amis/)).toBeInTheDocument();
  });
});

describe('queryGames / sortGames with friends context', () => {
  it('filter and sort ignore friends without context', () => {
    // Sans données d'amis (désactivés, en chargement) : filtre sans effet.
    expect(queryGames(DEMO_GAMES, { ...EMPTY_QUERY, states: ['friendsPlayed'] })).toHaveLength(DEMO_GAMES.length);
    const ctx = { scores: new Map([['steam:1030300', 5], ['steam:367520', 9]]) };
    expect(queryGames(DEMO_GAMES, { ...EMPTY_QUERY, states: ['friendsPlayed'] }, ctx).map((g) => g.id).sort()).toEqual(['steam:1030300', 'steam:367520']);
    expect(sortGames(DEMO_GAMES, 'friends', 'desc', ctx).slice(0, 2).map((g) => g.id)).toEqual(['steam:367520', 'steam:1030300']);
  });
});

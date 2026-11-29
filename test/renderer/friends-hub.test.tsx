// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '../../src/renderer/bridge';
import FriendsHub from '../../src/renderer/pages/FriendsHub';
import { timeAgo } from '../../src/renderer/components/FriendActivity';

function renderHub() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/friends']}>
        <Routes>
          <Route path="/friends" element={<FriendsHub />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('page « Tes amis »', () => {
  it('shows the five leaderboards with me in them', async () => {
    renderHub();
    const boards = await screen.findByRole('region', { name: 'Classements' });
    for (const t of ['Heures sur 2 semaines', 'Heures au total', 'Jeux possédés', 'Jeux lancés', 'Affinité avec toi']) {
      expect(within(boards).getByRole('region', { name: t })).toBeInTheDocument();
    }
    const total = within(boards).getByRole('region', { name: 'Heures au total' });
    expect(within(total).getByText('Toi')).toBeInTheDocument();
    expect(within(total).getByRole('link', { name: 'Karim' })).toHaveAttribute('href', '/friend/demo-karim');
    expect(within(within(boards).getByRole('region', { name: 'Affinité avec toi' })).queryByText('Toi')).not.toBeInTheDocument();
  });

  it('shows the activity feed with readable sentences', async () => {
    renderHub();
    const feed = await screen.findByRole('region', { name: 'Activité de tes amis' });
    expect(within(feed).getAllByRole('listitem').length).toBeGreaterThanOrEqual(10);
    expect(within(feed).getAllByText(/a lancé/).map((e) => e.textContent)).toContain('Sarah a lancé Hades II pour la première fois');
    expect(within(feed).getAllByText(/à sa bibliothèque/).length).toBeGreaterThan(0);
    expect(within(feed).getAllByRole('link', { name: 'Hollow Knight: Silksong' })[0]).toHaveAttribute('href', '/game/steam%3A1030300');
  });

  it('lists every friend, in game first, linking to profiles', async () => {
    renderHub();
    const all = await screen.findByRole('region', { name: 'Tous tes amis' });
    expect(within(all).getByRole('heading', { name: 'Tous tes amis (7)' })).toBeInTheDocument();
    const links = within(all).getAllByRole('link');
    // En jeu d'abord, triés par jeu : Hades II (Sarah) avant Silksong (Karim).
    expect(links[0]).toHaveTextContent('Sarah');
    expect(links[1]).toHaveAttribute('href', '/friend/demo-karim');
    expect(within(all).getByText('Profil privé')).toBeInTheDocument();
  });

  it('explains when friends are unavailable', async () => {
    vi.spyOn(api, 'getFriendsOverview').mockResolvedValue({ status: 'unavailable', friends: [], events: [] });
    renderHub();
    expect(await screen.findByText(/Amis indisponibles/)).toBeInTheDocument();
  });

  it('expands a long feed', async () => {
    const base = await api.getFriendsOverview();
    const events = Array.from({ length: 20 }, (_, i) => ({ ...base.events[0], appId: String(i), at: new Date(Date.now() - i * 60_000).toISOString() }));
    vi.spyOn(api, 'getFriendsOverview').mockResolvedValue({ ...base, events });
    renderHub();
    const feed = await screen.findByRole('region', { name: 'Activité de tes amis' });
    expect(within(feed).getAllByRole('listitem')).toHaveLength(15);
    await userEvent.click(within(feed).getByRole('button', { name: 'Voir les 5 autres' }));
    expect(within(feed).getAllByRole('listitem')).toHaveLength(20);
  });
});

describe('timeAgo', () => {
  it('reads like a sentence start', () => {
    expect(timeAgo('2026-11-29T09:00:00.000Z', new Date('2026-11-29T12:00:00.000Z'))).toBe('Il y a 3 h');
  });
});

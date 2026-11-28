// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Game } from '@shared/types';
import { filterRandomCandidates, pickRandomGame, RandomGameModal } from '../../src/renderer/components/RandomGameModal';
import { setAppearance, getAppearance, resetAppearanceStore } from '../../src/renderer/appearance';

function makeGame(p: Partial<Game> & { id: string; title: string }): Game {
  return {
    platform: 'steam',
    platformId: p.id,
    installed: false,
    playtimeMinutes: 0,
    lastPlayed: null,
    achievements: null,
    art: {},
    meta: { genres: ['Action'], tags: [], screenshots: [], fetchedAt: '2026-01-01' },
    collections: [],
    favorite: false,
    update: null,
    ...p,
  };
}

function PathProbe() {
  return <div data-testid="path">{decodeURIComponent(useLocation().pathname)}</div>;
}

afterEach(() => {
  cleanup();
  resetAppearanceStore();
});

describe('tirage au sort « Je ne sais pas à quoi jouer » (n° 43)', () => {
  const games = [
    makeGame({ id: 'steam:1', title: 'Hades', installed: true, playtimeMinutes: 600, meta: { genres: ['Roguelite'], tags: [], screenshots: [], fetchedAt: '2026-01-01' } }),
    makeGame({ id: 'steam:2', title: 'Celeste', installed: true, playtimeMinutes: 0, meta: { genres: ['Plateformes'], tags: [], screenshots: [], fetchedAt: '2026-01-01' } }),
    makeGame({ id: 'steam:3', title: 'Hollow Knight', installed: false, playtimeMinutes: 120, meta: { genres: ['Action'], tags: [], screenshots: [], fetchedAt: '2026-01-01' } }),
    makeGame({ id: 'steam:4', title: 'Caché', installed: true, hidden: true, playtimeMinutes: 0 }),
  ];

  it('filtre correctement par installés, jamais lancés, courts et genre', () => {
    expect(filterRandomCandidates(games, { installed: true, unplayed: false, short: false, genre: '' }).map((g) => g.id)).toEqual(['steam:1', 'steam:2']);
    expect(filterRandomCandidates(games, { installed: true, unplayed: true, short: false, genre: '' }).map((g) => g.id)).toEqual(['steam:2']);
    expect(filterRandomCandidates(games, { installed: false, unplayed: false, short: true, genre: '' }).map((g) => g.id)).toEqual(['steam:2', 'steam:3']);
    expect(filterRandomCandidates(games, { installed: false, unplayed: false, short: false, genre: 'Roguelite' }).map((g) => g.id)).toEqual(['steam:1']);
  });

  it('évite de re-tirer le même jeu quand plusieurs candidats existent', () => {
    const pool = [games[0], games[1]];
    expect(pickRandomGame(pool, 'steam:1', () => 0)?.id).toBe('steam:2');
    expect(pickRandomGame([games[0]], 'steam:1', () => 0)?.id).toBe('steam:1');
    expect(pickRandomGame([], undefined, () => 0)).toBeNull();
  });

  it('affiche un jeu tiré au sort, permet de filtrer, relancer et ouvrir la fiche', async () => {
    setAppearance({ ...getAppearance(), motion: 'reduced' });
    const user = userEvent.setup();
    const onClose = vi.fn();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/library']}>
          <Routes>
            <Route path="/library" element={<RandomGameModal games={games} onClose={onClose} />} />
            <Route path="*" element={<PathProbe />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const dialog = screen.getByRole('dialog', { name: /je ne sais pas à quoi jouer/i });
    expect(within(dialog).getByTestId('random-picked')).toBeInTheDocument();

    // Active « Jamais lancés » → seul Celeste reste parmi les installés
    await user.click(within(dialog).getByRole('button', { name: 'Jamais lancés' }));
    expect(within(dialog).getByTestId('random-picked')).toHaveTextContent('Celeste');

    // Ouvre la fiche
    await user.click(within(dialog).getByRole('button', { name: /voir la fiche/i }));
    expect(onClose).toHaveBeenCalled();
    expect(await screen.findByTestId('path')).toHaveTextContent('/game/steam:2');
  });
});

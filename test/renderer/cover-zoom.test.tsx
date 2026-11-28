// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DEMO_GAMES } from '@shared/demo';
import { recordCoverTransition, takeCoverTransition } from '../../src/renderer/cover-transition';
import { GameCover } from '../../src/renderer/components/GameCover';
import GameDetail from '../../src/renderer/pages/GameDetail';

afterEach(() => {
  cleanup();
  takeCoverTransition('*'); // vide
  vi.useRealTimers();
});

const rect = { left: 100, top: 200, width: 200, height: 300 };

describe('transition jaquette → fiche (n° 8)', () => {
  it('le départ est remis une seule fois, au bon jeu, et expire vite', () => {
    recordCoverTransition('steam:1', rect, 'https://x/cover.jpg');
    expect(takeCoverTransition('steam:2')).toBeNull();
    recordCoverTransition('steam:1', rect, 'https://x/cover.jpg');
    expect(takeCoverTransition('steam:1')).toMatchObject({ rect, src: 'https://x/cover.jpg' });
    expect(takeCoverTransition('steam:1')).toBeNull();

    vi.useFakeTimers();
    recordCoverTransition('steam:1', rect, 'https://x/cover.jpg');
    vi.advanceTimersByTime(2000);
    expect(takeCoverTransition('steam:1')).toBeNull();
  });

  it('cliquer une jaquette retient sa position et son image', () => {
    const game = DEMO_GAMES[0];
    const onOpen = vi.fn();
    const { container } = render(<GameCover game={game} onOpen={onOpen} onAction={vi.fn()} />);
    fireEvent.click(container.querySelector('article')!);
    expect(onOpen).toHaveBeenCalled();
    expect(takeCoverTransition(game.id)).toMatchObject({ src: game.art.cover });
  });

  it('la fiche ouverte depuis une jaquette joue la transition', async () => {
    const game = DEMO_GAMES[1];
    recordCoverTransition(game.id, rect, game.art.cover!);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[`/game/${encodeURIComponent(game.id)}`]}>
          <Routes>
            <Route path="/game/:id" element={<GameDetail />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const zoom = await screen.findByTestId('cover-zoom');
    expect(zoom.querySelector('img')).toHaveAttribute('src', game.art.cover);
  });
});

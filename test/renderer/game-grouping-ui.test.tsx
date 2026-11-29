// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Game } from '@shared/types';
import { api } from '../../src/renderer/bridge';
import GameDetail from '../../src/renderer/pages/GameDetail';
import { resetGameGroupingCache } from '../../src/renderer/game-grouping';

function makeGame(partial: Partial<Game> & { id: string; title: string }): Game {
  return {
    platform: 'steam',
    platformId: partial.id.split(':')[1] ?? partial.id,
    installed: true,
    installPath: 'C:/Games/' + partial.title,
    sizeOnDisk: 10_000_000_000,
    playtimeMinutes: 0,
    lastPlayed: '2026-11-28T10:00:00Z',
    art: {},
    meta: { genres: ['Action'], tags: ['Solo'], screenshots: [], fetchedAt: '2026-11-28T10:00:00Z' },
    achievements: null,
    update: { status: 'up-to-date' },
    collections: [],
    favorite: false,
    ...partial,
  };
}

describe('fiche unifiée multi-plateformes et multi-versions', () => {
  beforeEach(() => {
    localStorage.clear();
    resetGameGroupingCache();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('affiche le sélecteur de versions sur la fiche, bascule entre versions et permet de définir la version par défaut', async () => {
    const user = userEvent.setup();
    const gtaSteam = makeGame({
      id: 'steam:271590',
      title: 'Grand Theft Auto V',
      platform: 'steam',
      playtimeMinutes: 1200,
    });
    const gtaEpic = makeGame({
      id: 'epic:gta-enh',
      title: 'Grand Theft Auto V Enhanced',
      platform: 'epic',
      playtimeMinutes: 180,
    });

    vi.spyOn(api, 'getLibrary').mockResolvedValue({
      games: [gtaSteam, gtaEpic],
      refreshedAt: '2026-11-29T10:00:00Z',
      refreshing: false,
      errors: [],
      demo: false,
      steamRunning: true,
      collections: [],
      smartCollections: [],
    });
    vi.spyOn(api, 'getGameDetails').mockImplementation(async (id) => ({
      game: id === gtaEpic.id ? gtaEpic : gtaSteam,
      achievements: null,
      news: [],
      localScreenshots: [],
    }));
    vi.spyOn(api, 'getGameSaves').mockResolvedValue({
      gameId: gtaSteam.id,
      backupRoot: null,
      detectedPath: null,
      customPath: null,
      savePath: null,
      sourceExists: false,
      backups: [],
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[`/game/${encodeURIComponent(gtaSteam.id)}`]}>
          <Routes>
            <Route path="/game/:id" element={<GameDetail />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    const switcher = await screen.findByRole('region', { name: 'Versions et plateformes' });
    expect(within(switcher).getByText('Versions disponibles (2)')).toBeInTheDocument();
    expect(within(switcher).getByText(/Total combiné/)).toBeInTheDocument();
    expect(within(switcher).getByText('Version principale')).toBeInTheDocument();

    // Bascule vers la version Epic Enhanced
    await user.click(within(switcher).getByRole('tab', { name: /Epic Games · Enhanced/ }));

    // Maintenant on est sur Epic Enhanced, qui n'est pas encore la version principale par défaut
    const setDefaultBtn = await within(switcher).findByRole('button', { name: 'Mettre en avant par défaut' });
    await user.click(setDefaultBtn);

    // Epic Enhanced devient la version principale et le bouton « Rétablir auto » apparaît
    expect(await within(switcher).findByText('Version principale')).toBeInTheDocument();
    expect(within(switcher).getByRole('button', { name: 'Rétablir auto' })).toBeInTheDocument();
  });
});

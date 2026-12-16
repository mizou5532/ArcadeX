// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Game } from '@shared/types';
import { api } from '../../src/renderer/bridge';
import { dispatchPadAction } from '../../src/renderer/gamepad';
import { loadGameGrouping, resetGameGroupingCache } from '../../src/renderer/game-grouping';
import Salon from '../../src/renderer/pages/Salon';

// Audit 16 déc. 2026, M10 : dans le Salon, consulter une version ne doit plus changer la version
// principale par défaut ; seul le bouton explicite « Mettre en avant par défaut » le fait.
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

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/salon']}>
        <Routes>
          <Route path="/salon" element={<Salon />} />
          <Route path="/" element={<div>Accueil bureau</div>} />
          <Route path="/game/:id" element={<div>Fiche jeu</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Salon — sélecteur de versions des Détails', () => {
  beforeEach(() => {
    localStorage.clear();
    resetGameGroupingCache();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('consulter une version ne touche pas à la version principale ; le bouton explicite, oui', async () => {
    const user = userEvent.setup();
    const gtaSteam = makeGame({ id: 'steam:271590', title: 'Grand Theft Auto V', platform: 'steam', playtimeMinutes: 1200 });
    const gtaEpic = makeGame({ id: 'epic:gta-enh', title: 'Grand Theft Auto V Enhanced', platform: 'epic', playtimeMinutes: 180 });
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

    setup();
    await screen.findByRole('heading', { level: 1, name: /Grand Theft Auto V/i });

    act(() => dispatchPadAction('Details', vi.fn()));
    const details = await screen.findByRole('dialog', { name: /Détails de/i });
    expect(within(details).getByText(/Versions disponibles \(2\)/)).toBeInTheDocument();
    // La version affichée au départ est la principale.
    expect(within(details).getByText('Version principale')).toBeInTheDocument();

    // Consulter la version Epic : affichage local seulement, aucun override enregistré.
    await user.click(within(details).getByRole('button', { name: /Grand Theft Auto V Enhanced/ }));
    expect(within(details).getByRole('heading', { level: 2, name: 'Grand Theft Auto V Enhanced' })).toBeInTheDocument();
    expect(loadGameGrouping().primaryOverrides).toEqual({});

    // Le bouton explicite pose l'override, et le badge « Version principale » suit.
    await user.click(within(details).getByRole('button', { name: 'Mettre en avant par défaut' }));
    expect(Object.values(loadGameGrouping().primaryOverrides)).toEqual(['epic:gta-enh']);
    expect(await within(details).findByText('Version principale')).toBeInTheDocument();
  });
});

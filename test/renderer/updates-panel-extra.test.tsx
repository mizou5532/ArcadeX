// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Game } from '../../src/shared/types';
import { api } from '../../src/renderer/bridge';
import { UpdatesPanel, speedAndEta } from '../../src/renderer/components/UpdatesPanel';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const g = (id: string, update: Game['update'], platform: Game['platform'] = 'steam'): Game => ({
  id, platform, platformId: id.split(':')[1], title: `Jeu ${id}`, installed: true, playtimeMinutes: 0, lastPlayed: null, achievements: null,
  art: {}, meta: null, collections: [], favorite: false, update,
});

describe('mises à jour (n° 67, 68)', () => {
  it('affiche vitesse et temps restant', () => {
    expect(speedAndEta({ status: 'downloading', bytesDone: 0, bytesTotal: 600_000_000, bytesPerSecond: 10_000_000 })).toMatch(/\/s · 1 min$/);
    expect(speedAndEta({ status: 'downloading' })).toBeNull();
  });

  it('montre l’étape en cours et lance toutes les mises à jour Steam', async () => {
    const user = userEvent.setup();
    const update = vi.spyOn(api, 'update').mockResolvedValue();
    render(
      <UpdatesPanel
        onClose={() => undefined}
        games={[
          g('steam:1', { status: 'downloading', phase: 'installing', bytesDone: 30, bytesTotal: 60 }),
          g('steam:2', { status: 'available' }),
          g('steam:3', { status: 'available' }),
          g('epic:A', { status: 'available' }, 'epic'),
        ]}
      />,
    );
    expect(screen.getByText('Installation · 50 %')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Tout mettre à jour (2)' }));
    expect(update.mock.calls.map((c) => c[0])).toEqual(['steam:2', 'steam:3']);
  });

  it('montre la vérification estimée, une barre animée sans taille connue et les mises à jour terminées', () => {
    const justNow = new Date(Date.now() - 2 * 60_000).toISOString();
    const old = new Date(Date.now() - 60 * 60_000).toISOString();
    render(
      <UpdatesPanel
        onClose={() => undefined}
        games={[
          g('steam:730', { status: 'downloading', phase: 'verifying', bytesDone: 15, bytesTotal: 100 }),
          g('steam:440', { status: 'downloading', phase: 'preallocating' }),
          g('steam:570', { status: 'downloading', phase: 'downloading', bytesDone: 5_000_000 }),
          g('steam:10', { status: 'up-to-date', finishedAt: justNow }),
          g('steam:20', { status: 'up-to-date', finishedAt: old }),
        ]}
      />,
    );
    expect(screen.getByText('Vérification · 15 %')).toBeInTheDocument();
    expect(screen.getByText(/^≈ /)).toBeInTheDocument();
    expect(screen.getByText('Préparation')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Progression de Jeu steam:440' })).not.toHaveAttribute('aria-valuenow');
    expect(screen.getByText(/téléchargés$/)).toBeInTheDocument();
    expect(screen.getByText('TERMINÉES')).toBeInTheDocument();
    expect(screen.getAllByText('Jeu steam:10').length).toBeGreaterThan(0);
    expect(screen.getByText(/Terminée · il y a 2 min/)).toBeInTheDocument();
    expect(screen.queryAllByText('Jeu steam:20')).toHaveLength(0);
  });

  it('garde les mises à jour terminées visibles quand tout est à jour', () => {
    render(<UpdatesPanel onClose={() => undefined} games={[g('steam:10', { status: 'up-to-date', finishedAt: new Date().toISOString() })]} />);
    expect(screen.getByText('Tous tes jeux sont à jour ✓')).toBeInTheDocument();
    expect(screen.getAllByText('Jeu steam:10').length).toBeGreaterThan(0);
    expect(screen.getByText(/Terminée · à l'instant/)).toBeInTheDocument();
  });
});

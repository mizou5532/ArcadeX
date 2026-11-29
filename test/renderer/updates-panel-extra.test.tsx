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
});

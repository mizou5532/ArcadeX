// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import type { Game } from '@shared/types';
import { api } from '../../src/renderer/bridge';
import { isDustyInstalled, StoragePanel } from '../../src/renderer/components/StoragePanel';

function makeGame(p: Partial<Game> & { id: string; title: string }): Game {
  return {
    platform: 'steam',
    platformId: p.id,
    installed: true,
    playtimeMinutes: 60,
    lastPlayed: new Date().toISOString(),
    achievements: null,
    art: {},
    meta: null,
    collections: [],
    favorite: false,
    update: null,
    ...p,
  };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('StoragePanel (n° 45)', () => {
  const oldDate = '2024-01-01T12:00:00Z';
  const games = [
    makeGame({ id: 'steam:1', title: 'Petit jeu', sizeOnDisk: 2 * 1024 ** 3 }),
    makeGame({ id: 'steam:2', title: 'Gros jeu ancien', sizeOnDisk: 90 * 1024 ** 3, lastPlayed: oldDate }),
    makeGame({ id: 'epic:3', title: 'Non installé', platform: 'epic', installed: false, sizeOnDisk: 50 * 1024 ** 3 }),
  ];

  it('détecte les jeux installés non lancés depuis 6 mois', () => {
    expect(isDustyInstalled(games[0])).toBe(false);
    expect(isDustyInstalled(games[1])).toBe(true);
    expect(isDustyInstalled(games[2])).toBe(false);
  });

  it('trie les jeux installés par taille, filtre par 6 mois et demande confirmation avant désinstallation', async () => {
    const user = userEvent.setup();
    const uninstallSpy = vi.spyOn(api, 'uninstall').mockResolvedValue();

    render(
      <MemoryRouter>
        <StoragePanel games={games} />
      </MemoryRouter>,
    );

    const section = screen.getByRole('region', { name: 'Gestion du stockage' });
    expect(within(section).queryByText('Non installé')).not.toBeInTheDocument();

    // Filtre « Pas lancés depuis 6 mois »
    await user.click(within(section).getByRole('button', { name: /pas lancés depuis 6 mois/i }));
    expect(within(section).getAllByText('Gros jeu ancien').length).toBeGreaterThanOrEqual(1);
    expect(within(section).queryByText('Petit jeu')).not.toBeInTheDocument();

    // 1er clic = confirmation, 2e clic = appel api.uninstall
    const btn = within(section).getByRole('button', { name: 'Désinstaller' });
    await user.click(btn);
    expect(uninstallSpy).not.toHaveBeenCalled();
    await user.click(within(section).getByRole('button', { name: 'Confirmer ?' }));
    expect(uninstallSpy).toHaveBeenCalledWith('steam:2');
  });
});

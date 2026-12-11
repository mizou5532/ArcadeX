// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api } from '../../src/renderer/bridge';
import { SyncCard } from '../../src/renderer/components/SyncCard';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Réglages › Synchronisation PC ↔ Mac', () => {
  it('chooses a folder, shows the status, syncs and stops', async () => {
    render(<SyncCard />);
    await userEvent.click(await screen.findByRole('button', { name: 'Choisir le dossier de synchro' }));
    expect(await screen.findByTitle(/Démo.OneDrive.ArcadeX/)).toBeInTheDocument();
    expect(screen.getByText(/Synchronisé/)).toHaveTextContent('avec MacBook de démo');
    await userEvent.click(screen.getByRole('button', { name: 'Synchroniser maintenant' }));
    await userEvent.click(screen.getByRole('button', { name: 'Arrêter' }));
    expect(await screen.findByRole('button', { name: 'Choisir le dossier de synchro' })).toBeInTheDocument();
  });

  it('shows errors', async () => {
    vi.spyOn(api, 'getSync').mockResolvedValue({ status: 'error', folder: '/x', error: 'Dossier de synchro introuvable (déconnecté ou supprimé ?).' });
    render(<SyncCard />);
    expect(await screen.findByRole('alert')).toHaveTextContent('introuvable');
  });

  it('shows a data-safety warning after a sync that recovered data', async () => {
    vi.spyOn(api, 'getSync').mockResolvedValue({ status: 'ok', folder: '/x', lastSyncAt: new Date().toISOString(), warning: 'ArcadeX n’a rien effacé.' });
    render(<SyncCard />);
    expect(await screen.findByRole('status')).toHaveTextContent('rien effacé');
  });
});

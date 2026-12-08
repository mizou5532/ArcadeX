// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '../../src/renderer/bridge';
import Settings from '../../src/renderer/pages/Settings';

afterEach(cleanup);

describe('Réglages › Windows (n° 38)', () => {
  it('active la zone de notification et le lancement au démarrage', async () => {
    const user = userEvent.setup();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={['/settings']}>
          <Settings />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const tray = await screen.findByRole('switch', { name: 'Garder ArcadeX dans la zone de notification' });
    expect(tray).toHaveAttribute('aria-checked', 'false');
    await user.click(tray);
    await user.click(screen.getByRole('switch', { name: 'Lancer au démarrage de Windows' }));
    expect(await screen.findByRole('switch', { name: 'Lancer au démarrage de Windows' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('switch', { name: 'Garder ArcadeX dans la zone de notification' })).toHaveAttribute('aria-checked', 'true');
    expect(await api.getSystemPrefs()).toMatchObject({ launchAtStartup: true, closeToTray: true, notifications: true });
  });

  it('propose Discord Rich Presence désactivé par défaut et enregistrable (n° 76)', async () => {
    const user = userEvent.setup();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={['/settings']}>
          <Settings />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const rpcSwitch = await screen.findByRole('switch', { name: 'Discord Rich Presence' });
    expect(rpcSwitch).toHaveAttribute('aria-checked', 'false');
    await user.click(rpcSwitch);
    expect(await screen.findByRole('switch', { name: 'Discord Rich Presence' })).toHaveAttribute('aria-checked', 'true');
    expect(await api.getSystemPrefs()).toMatchObject({ discordRpc: true });
  });

  it('propose la pause automatique des mises à jour activée par défaut (n° 89)', async () => {
    const user = userEvent.setup();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={['/settings']}>
          <Settings />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const sw = await screen.findByRole('switch', { name: 'Mettre en pause les mises à jour pendant le jeu' });
    expect(sw).toHaveAttribute('aria-checked', 'true');
    await user.click(sw);
    expect(await screen.findByRole('switch', { name: 'Mettre en pause les mises à jour pendant le jeu' })).toHaveAttribute('aria-checked', 'false');
    expect(await api.getSystemPrefs()).toMatchObject({ autoPauseUpdates: false });
  });

  it('documente le port local CEF (127.0.0.1:8080) et retire le marqueur à la désactivation (m-8)', async () => {
    const { vi } = await import('vitest');
    const user = userEvent.setup();
    const spy = vi.spyOn(api, 'setSteamDirectControl');
    try {
      render(
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter initialEntries={['/settings']}>
            <Settings />
          </MemoryRouter>
        </QueryClientProvider>,
      );
      expect(await screen.findByText(/127\.0\.0\.1:8080/)).toBeInTheDocument();
      const disableBtn = await screen.findByRole('button', { name: 'Désactiver' });
      await user.click(disableBtn);
      expect(spy).toHaveBeenCalledWith(false, false);
    } finally {
      spy.mockRestore();
    }
  });
});

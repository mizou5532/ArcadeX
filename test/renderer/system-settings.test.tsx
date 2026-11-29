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
});

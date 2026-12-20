// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { XboxStatus } from '@shared/types';
import { api } from '../../src/renderer/bridge';
import { PlatformAccountsCard, updatedAgo } from '../../src/renderer/components/PlatformAccountsCard';

function setup(xbox: XboxStatus) {
  vi.spyOn(api, 'getXboxStatus').mockResolvedValue(xbox);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <PlatformAccountsCard />
    </QueryClientProvider>,
  );
}

const xboxRow = () => screen.getByRole('group', { name: 'Xbox' });

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Réglages : compte Xbox', () => {
  it('says Xbox sign-in is not available yet, with no button', async () => {
    setup({ state: 'unavailable', updatedAt: null });
    expect(await within(xboxRow()).findByText('Connexion Xbox pas encore activée dans cette version')).toBeInTheDocument();
    expect(within(xboxRow()).queryByRole('button')).toBeNull();
  });

  it('signs in to Xbox from the button', async () => {
    setup({ state: 'signed-out', updatedAt: null });
    const login = vi.spyOn(api, 'xboxLogin').mockResolvedValue({ state: 'ok', gamertag: 'Noa', updatedAt: null });
    await userEvent.click(await within(xboxRow()).findByRole('button', { name: 'Se connecter à Xbox' }));
    expect(login).toHaveBeenCalledTimes(1);
    expect(await within(xboxRow()).findByText('Connecté en tant que Noa')).toBeInTheDocument();
  });

  it('shows the gamertag and signs out', async () => {
    setup({ state: 'ok', gamertag: 'Noa', updatedAt: new Date(Date.now() - 5 * 60_000).toISOString() });
    const logout = vi.spyOn(api, 'xboxLogout').mockResolvedValue({ state: 'signed-out', updatedAt: null });
    expect(await within(xboxRow()).findByText('Connecté en tant que Noa')).toBeInTheDocument();
    expect(within(xboxRow()).getByText('Mis à jour il y a 5 min')).toBeInTheDocument();
    await userEvent.click(within(xboxRow()).getByRole('button', { name: 'Se déconnecter' }));
    expect(logout).toHaveBeenCalledTimes(1);
    expect(await within(xboxRow()).findByRole('button', { name: 'Se connecter à Xbox' })).toBeInTheDocument();
  });

  it('shows “—” when the gamertag is unknown, and the read error in plain words', async () => {
    setup({ state: 'error', updatedAt: null, error: 'Xbox ne répond pas pour le moment.' });
    expect(await within(xboxRow()).findByText('Connecté en tant que —')).toBeInTheDocument();
    expect(within(xboxRow()).getByText('Xbox ne répond pas pour le moment.')).toBeInTheDocument();
  });

  it('asks to sign in again when the Xbox session expired', async () => {
    setup({ state: 'expired', gamertag: 'Noa', updatedAt: null });
    expect(await within(xboxRow()).findByText('Reconnecte-toi à Xbox.')).toBeInTheDocument();
    expect(within(xboxRow()).getByRole('button', { name: 'Se connecter à Xbox' })).toBeInTheDocument();
  });

  it('writes how long ago the data was read', () => {
    const now = new Date('2026-12-07T12:00:00Z');
    expect(updatedAgo('2026-12-07T11:59:40Z', now)).toBe('Mis à jour à l’instant');
    expect(updatedAgo('2026-12-07T09:00:00Z', now)).toBe('Mis à jour il y a 3 h');
    expect(updatedAgo('2026-12-05T12:00:00Z', now)).toBe('Mis à jour il y a 2 j');
    expect(updatedAgo(null, now)).toBe('');
  });
});

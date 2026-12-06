// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PLATFORMS, platformName } from '@shared/platforms';
import type { Game } from '@shared/types';
import { api } from '../../src/renderer/bridge';
import { PlatformBadge, PlatformIcon } from '../../src/renderer/components/PlatformBadge';
import { InstallDialog } from '../../src/renderer/components/InstallDialog';
import { YearRecapModal } from '../../src/renderer/components/YearRecapModal';
import { MemoryRouter } from 'react-router-dom';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('logos des plateformes', () => {
  it('affiche une pastille nommée et colorée pour chaque plateforme', () => {
    for (const p of PLATFORMS) {
      const { container, unmount } = render(<PlatformBadge platform={p} />);
      const badge = container.firstElementChild as HTMLElement;
      expect(badge.querySelector('svg')).not.toBeNull();
      expect(badge).toHaveAttribute('title', platformName(p));
      expect(screen.getByText(platformName(p))).toHaveClass('sr-only');
      expect(badge.getAttribute('style')).toContain(`var(--${p})`);
      unmount();
    }
  });

  it('dessine un logo différent pour chaque plateforme (aucune ne retombe sur celui d’Epic)', () => {
    const drawings = PLATFORMS.map((p) => {
      const { container, unmount } = render(<PlatformIcon platform={p} />);
      const html = container.innerHTML;
      unmount();
      return html;
    });
    expect(new Set(drawings).size).toBe(PLATFORMS.length);
  });
});

function storeGame(p: Partial<Game> & { id: string; title: string }): Game {
  const [platform, platformId] = p.id.split(':') as [Game['platform'], string];
  return {
    platform, platformId, installed: false, playtimeMinutes: null, lastPlayed: null, achievements: null,
    art: {}, meta: null, collections: [], favorite: false, update: null, ...p,
  };
}

describe('fenêtre « Installer » des autres plateformes', () => {
  it('propose d’ouvrir le lanceur de la plateforme du jeu', async () => {
    vi.spyOn(api, 'getInstallOptions').mockResolvedValue({ requiredBytes: null, libraries: [], canInstallInApp: false, steamRunning: false, gameRunning: false });
    const install = vi.spyOn(api, 'install').mockResolvedValue();
    const user = userEvent.setup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <InstallDialog game={storeGame({ id: 'riot:valorant', title: 'VALORANT' })} onClose={() => undefined} />
      </QueryClientProvider>,
    );
    expect(await screen.findByText('Riot Client va s’ouvrir pour installer le jeu.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Ouvrir Riot Client' }));
    expect(install).toHaveBeenCalledWith('riot:valorant');
  });
});

describe('rétrospective annuelle (connecteurs)', () => {
  it('ne réduit plus la bibliothèque à Steam et Epic', () => {
    render(
      <MemoryRouter>
        <YearRecapModal games={[]} activity={[]} initialYear={2026} onClose={() => undefined} />
      </MemoryRouter>,
    );
    expect(screen.getByText('Rétrospective de toute ta bibliothèque')).toBeInTheDocument();
  });
});

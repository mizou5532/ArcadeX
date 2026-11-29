// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DEMO_GAMES } from '@shared/demo';
import type { Game } from '@shared/types';
import { api } from '../../src/renderer/bridge';
import { GameCover, primaryGameAction } from '../../src/renderer/components/GameCover';
import { actionErrorMessage } from '../../src/renderer/toast';
import Library from '../../src/renderer/pages/Library';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});

const winOnly = { ...DEMO_GAMES.find((g) => !g.installed && g.platform === 'steam')!, macSupport: false } as Game;
const macGame = { ...DEMO_GAMES[0], macSupport: true } as Game;

describe('interface sur Mac', () => {
  it('says « Windows seulement » instead of Installer, only on a Mac', () => {
    expect(primaryGameAction(winOnly).label).toBe('Installer');
    vi.spyOn(api, 'platform').mockReturnValue('darwin');
    expect(primaryGameAction(winOnly).label).toBe('Windows seulement');
    expect(actionErrorMessage(new Error('windows-only'))).toMatch(/que sur Windows/);
  });

  it('shows a Mac badge on compatible covers', () => {
    vi.spyOn(api, 'platform').mockReturnValue('darwin');
    render(<GameCover game={macGame} onOpen={() => undefined} onAction={() => undefined} />);
    expect(screen.getByTitle('Jouable sur ce Mac')).toHaveTextContent('Mac');
  });

  it('offers the « Jouable sur ce Mac » filter on a Mac only', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const ui = () => (
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/library']}>
          <Library />
        </MemoryRouter>
      </QueryClientProvider>
    );
    const { unmount } = render(ui());
    await screen.findByRole('heading', { name: 'Ta bibliothèque' });
    expect(screen.queryByRole('button', { name: 'Jouable sur ce Mac' })).not.toBeInTheDocument();
    unmount();
    vi.spyOn(api, 'platform').mockReturnValue('darwin');
    render(ui());
    expect(await screen.findByRole('button', { name: 'Jouable sur ce Mac' })).toBeInTheDocument();
  });
});

// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '../../src/renderer/bridge';
import { GameMenu } from '../../src/renderer/components/GameMenu';

afterEach(cleanup);

describe('GameMenu', () => {
  it('expose « Nouvelle collection… » comme élément de menu', async () => {
    const snap = await api.getLibrary();
    const client = new QueryClient();
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <GameMenu game={snap.games[0]} allCollections={[]} position={{ x: 10, y: 10 }} onClose={vi.fn()} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const item = screen.getByRole('menuitem', { name: /Nouvelle collection/ });
    await userEvent.click(item);
    expect(screen.getByLabelText('Nom de la collection')).toBeInTheDocument();
  });
});

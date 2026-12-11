// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '../../src/renderer/bridge';
import { Shell, preloadPages } from '../../src/renderer/App';

// Pages chargées à la demande (n° 19) : on les charge d'avance, comme l'appli au repos.
beforeAll(() => preloadPages());

async function setup(path: string) {
  const snap = await api.getLibrary();
  vi.spyOn(api, 'getLibrary').mockResolvedValue({
    ...snap,
    errors: [{ source: 'steam', code: 'network', message: 'Impossible de joindre Steam. Réessaie plus tard.' }],
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Shell />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return screen.findByRole('alert');
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("bandeau d'erreur", () => {
  it("passe sous la barre du haut flottante (accueil, fiche) au lieu d'être caché derrière", async () => {
    for (const path of ['/', '/game/steam%3A1030300']) {
      const banner = await setup(path);
      expect(banner).toHaveTextContent('Impossible de joindre Steam');
      expect(banner).toHaveClass('absolute', 'top-[82px]', 'z-10');
      // The offset assumes a one-row header: it must never wrap (checked visually at 1100 px).
      expect(screen.getByRole('banner')).toHaveClass('flex-nowrap');
      cleanup();
      vi.restoreAllMocks();
    }
  });

  it('reste dans le flux sous la barre du haut opaque (bibliothèque)', async () => {
    const banner = await setup('/library');
    expect(banner).toHaveTextContent('Impossible de joindre Steam');
    expect(banner).not.toHaveClass('absolute');
  });
});

// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import type { ReactElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DEMO_GAMES } from '@shared/demo';
import { sortGames } from '@shared/library';
import { resetAppearanceStore, setAppearance, DEFAULT_APPEARANCE } from '../../src/renderer/appearance';
import Library from '../../src/renderer/pages/Library';
import Stats from '../../src/renderer/pages/Stats';

afterEach(() => {
  cleanup();
  localStorage.clear();
  resetAppearanceStore();
});

function setup(page: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{page}</MemoryRouter>
    </QueryClientProvider>,
  );
}

const lastPlayed = sortGames(DEMO_GAMES, 'recent')[0];

describe('fond ambiant (n° 32)', () => {
  for (const [name, page] of [['Bibliothèque', <Library key="l" />], ['Stats', <Stats key="s" />]] as const) {
    it(`${name} : illustration floutée du dernier jeu joué en fond`, async () => {
      setup(page);
      const backdrop = await screen.findByTestId('ambient-backdrop');
      expect(backdrop.querySelector('img')).toHaveAttribute('src', lastPlayed.art.hero);
    });
  }

  it("absent si l'ambiance ou le flou sont désactivés", async () => {
    setAppearance({ ...DEFAULT_APPEARANCE, ambient: false });
    const first = setup(<Library />);
    await screen.findByText('Ta bibliothèque');
    expect(screen.queryByTestId('ambient-backdrop')).toBeNull();
    first.unmount();
    setAppearance({ ...DEFAULT_APPEARANCE, blur: false });
    setup(<Library />);
    await screen.findByText('Ta bibliothèque');
    expect(screen.queryByTestId('ambient-backdrop')).toBeNull();
  });
});

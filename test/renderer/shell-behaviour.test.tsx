// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Shell } from '../../src/renderer/App';

function setup(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Shell />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(cleanup);

describe('barre du haut au défilement', () => {
  for (const path of ['/', '/game/steam%3A1030300']) {
    it(`devient opaque après 24 px de défilement sur ${path}`, () => {
      setup(path);
      const header = screen.getByRole('banner');
      const main = screen.getByRole('main');
      expect(header).toHaveAttribute('data-scrolled', 'false');
      main.scrollTop = 10;
      fireEvent.scroll(main);
      expect(header).toHaveAttribute('data-scrolled', 'false');
      main.scrollTop = 200;
      fireEvent.scroll(main);
      expect(header).toHaveAttribute('data-scrolled', 'true');
      expect(header).toHaveClass('bg-[#07080c]/85', 'backdrop-blur-xl');
      main.scrollTop = 0;
      fireEvent.scroll(main);
      expect(header).toHaveAttribute('data-scrolled', 'false');
    });
  }

  it('reste inchangée sur une page non flottante', () => {
    setup('/library');
    const header = screen.getByRole('banner');
    const main = screen.getByRole('main');
    main.scrollTop = 300;
    fireEvent.scroll(main);
    expect(header).toHaveAttribute('data-scrolled', 'false');
  });
});

describe('routes inconnues', () => {
  it("redirige vers l'accueil", async () => {
    setup('/nope');
    await screen.findByRole('main');
    expect(screen.getByRole('button', { name: 'Accueil' })).toHaveClass('text-accent');
  });
});

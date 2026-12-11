// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Shell, preloadPages } from '../../src/renderer/App';
import { api } from '../../src/renderer/bridge';

// Pages chargées à la demande (n° 19) : on les charge d'avance, comme l'appli au repos.
beforeAll(() => preloadPages());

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

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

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
      expect(header).toHaveClass('bg-bg/85', 'backdrop-blur-xl');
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
    expect(screen.getByRole('button', { name: 'Accueil' })).toHaveClass('text-accent-ink');
  });
});

describe('défilement entre les pages (n° 1 et 2)', () => {
  it('ouvre une nouvelle page en haut, même si la précédente était défilée', async () => {
    setup('/library');
    await screen.findByText('Ta bibliothèque');
    const main = screen.getByRole('main');
    main.scrollTop = 900;
    fireEvent.scroll(main);
    fireEvent.click(screen.getByRole('link', { name: 'Stats' }));
    await screen.findByText('Tes stats');
    expect(main.scrollTop).toBe(0);
  });

  it('restaure la position de la bibliothèque au retour', async () => {
    setup('/library');
    await screen.findByText('Ta bibliothèque');
    const main = screen.getByRole('main');
    main.scrollTop = 900;
    fireEvent.scroll(main);
    fireEvent.click(screen.getByRole('link', { name: 'Stats' }));
    await screen.findByText('Tes stats');
    fireEvent.click(screen.getByRole('button', { name: 'Retour' }));
    await screen.findByText('Ta bibliothèque');
    await waitFor(() => expect(main.scrollTop).toBe(900));
  });
});

describe('changement de page (n° 7)', () => {
  it("affiche la nouvelle page sans attendre la sortie de l'ancienne", async () => {
    setup('/library');
    await screen.findByText('Ta bibliothèque');
    await act(async () => {
      fireEvent.click(screen.getByRole('link', { name: 'Stats' }));
    });
    expect(screen.queryByText('Ta bibliothèque')).toBeNull();
    expect(screen.getByText('Tes stats')).toBeInTheDocument();
  });
});

describe('pastille « Bibliothèque » (n° 6)', () => {
  it("n'est pas sélectionnée sur l'accueil", () => {
    setup('/');
    expect(screen.getByRole('link', { name: 'Bibliothèque' })).not.toHaveClass('bg-text');
  });

  for (const path of ['/library', '/game/steam%3A1030300']) {
    it(`est sélectionnée sur ${path}`, () => {
      setup(path);
      expect(screen.getByRole('link', { name: 'Bibliothèque' })).toHaveClass('bg-text');
    });
  }
});

describe('bouton Actualiser (n° 10)', () => {
  it("dit depuis quand la bibliothèque est actualisée et l'avancement des infos", async () => {
    const snap = await api.getLibrary();
    vi.spyOn(api, 'getLibrary').mockResolvedValue({ ...snap, enrichment: { done: 120, total: 540 } });
    setup('/library');
    const btn = await screen.findByRole('button', { name: /Actualiser/ });
    await waitFor(() => expect(btn).toHaveAccessibleName(/Infos des jeux : 120 \/ 540/));
    expect(btn).toHaveAttribute('title', expect.stringMatching(/Actualisée à l'instant/));
  });
});

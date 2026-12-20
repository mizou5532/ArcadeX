// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Shell, preloadPages } from '../../src/renderer/App';
import { api } from '../../src/renderer/bridge';
import { resetAppearanceStore } from '../../src/renderer/appearance';

beforeAll(() => preloadPages());

function Probe() {
  const loc = useLocation();
  return <div data-testid="path">{decodeURIComponent(loc.pathname + loc.search)}</div>;
}

function setup(initialPath = '/store') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialPath]}>
        <Shell />
        <Probe />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  resetAppearanceStore();
  // Remet l'option démo showStore à true si un test l'a désactivée
  await api.setSystemPrefs({ showStore: true }).catch(() => undefined);
});

describe('Boutique comparateur de prix (maquette Vitrine)', () => {
  it('affiche les Soldes, le bandeau « En solde, et tes amis l’ont » et filtre par boutique / rabais', async () => {
    const user = userEvent.setup();
    setup('/store');

    expect(await screen.findByRole('heading', { name: 'Soldes' })).toBeInTheDocument();
    expect(await screen.findByText('En solde, et tes amis l’ont')).toBeInTheDocument();
    // Un jeu non possédé apparaît, tandis qu'un jeu déjà dans la bibliothèque (Red Dead Redemption 2) est masqué
    expect((await screen.findAllByText('It Takes Two')).length).toBeGreaterThan(0);
    expect(screen.queryByText('Red Dead Redemption 2')).toBeNull();

    // Filtrer sur GOG masque les jeux vendus seulement hors GOG et garde Cyberpunk 2077
    await user.click(screen.getByRole('button', { name: 'GOG' }));
    await waitFor(() => {
      expect(screen.getAllByText('Cyberpunk 2077').length).toBeGreaterThan(0);
    });

    // Ouvrir une fiche depuis les soldes
    await user.click(screen.getAllByText('Cyberpunk 2077')[0]);
    await waitFor(() => {
      expect(screen.getByTestId('path').textContent).toContain('/store/game/demo-itad-cp2077');
    });
  });

  it('onglet Gratuits : affiche Epic/GOG/Steam, badge possédé, rappel et suivi des récupérations', async () => {
    const user = userEvent.setup();
    setup('/store?tab=free');

    expect(await screen.findByText('Jeux gratuits')).toBeInTheDocument();
    // Badge « Déjà dans ta bibliothèque » sur le jeu gratuit déjà possédé
    expect(await screen.findByText('Déjà dans ta bibliothèque')).toBeInTheDocument();

    // Activer un rappel puis changer l’heure des rappels
    const remindBtns = await screen.findAllByRole('button', { name: /Me le rappeler/i });
    await user.click(remindBtns[0]);
    expect(await screen.findByRole('button', { name: /Rappel activé/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '24 h avant' }));
    expect(screen.getByRole('button', { name: '24 h avant' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('onglet Bundles : signale les jeux de la liste de souhaits et les jeux déjà possédés', async () => {
    setup('/store?tab=bundles');

    expect(await screen.findByText('Humble Choice du mois')).toBeInTheDocument();
    expect((await screen.findAllByText(/est dans ta liste de souhaits/i)).length).toBeGreaterThan(0);
    expect((await screen.findAllByText('À toi')).length).toBeGreaterThan(0);
  });

  it('onglet Liste de souhaits : affiche le suivi multi-boutiques et le badge bundle', async () => {
    setup('/store?tab=wishlist');

    expect((await screen.findAllByText('Dans un bundle')).length).toBeGreaterThan(0);
    expect((await screen.findAllByText('Comparer les boutiques')).length).toBeGreaterThan(0);
  });
});

describe('Fiche jeu Boutique (/store/game/:id)', () => {
  it('affiche les prix de toutes les boutiques, le plus bas historique, les amis et le suivi de prix', async () => {
    const user = userEvent.setup();
    setup('/store/game/demo-itad-cp2077');

    expect(await screen.findByRole('heading', { name: 'Cyberpunk 2077' })).toBeInTheDocument();
    expect(await screen.findByText('Prix dans 4 boutiques')).toBeInTheDocument();
    expect(screen.getAllByText('GOG').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Steam').length).toBeGreaterThan(0);
    expect(screen.getByText('Inclus dans un bundle en cours')).toBeInTheDocument();
    // Amis qui possèdent le jeu
    expect(screen.getByText('Tes amis')).toBeInTheDocument();

    // Ajouter à la liste de souhaits depuis la fiche puis retirer
    const addBtn = screen.getByRole('button', { name: /Ajouter à ma liste de souhaits/i });
    await user.click(addBtn);
    expect(await screen.findByRole('button', { name: /Ne plus suivre/i })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Ne plus suivre/i }));
    expect(await screen.findByRole('button', { name: /Ajouter à ma liste de souhaits/i })).toBeInTheDocument();
  });
});

describe('Recherche rapide : prix en boutique avant de cliquer', () => {
  it('affiche les résultats « En boutique » avec leur prix après une courte pause et ouvre la fiche', async () => {
    const user = userEvent.setup();
    setup('/library');
    await screen.findByText(/Rechercher parmi tes \d+ jeux/);

    await user.keyboard('{Control>}k{/Control}');
    const input = await screen.findByRole('combobox', { name: 'Rechercher un jeu' });
    await user.type(input, 'cyberpunk');

    const storeOption = await screen.findByRole(
      'option',
      { name: /Cyberpunk 2077 — En boutique/i },
      { timeout: 3000 },
    );
    expect(storeOption).toBeInTheDocument();
    expect(storeOption.textContent).toMatch(/−65\s*%/);

    await user.click(storeOption);
    await waitFor(() => {
      expect(screen.getByTestId('path')).toHaveTextContent('/store/game/demo-itad-cp2077');
    });
  });
});

describe('Réglages : clé IsThereAnyDeal et affichage de la Boutique', () => {
  it('enregistre et retire la clé IsThereAnyDeal et permet de masquer la Boutique de la barre', async () => {
    const user = userEvent.setup();
    const saveSpy = vi.spyOn(api, 'saveItadKey');
    setup('/settings');

    expect(await screen.findByRole('heading', { name: /Boutique et comparateur de prix/i })).toBeInTheDocument();
    const keyInput = screen.getByLabelText('Clé IsThereAnyDeal');
    await user.type(keyInput, 'ma-cle-itad-test');
    const form = keyInput.closest('form')!;
    const submitBtn = form.querySelector('button[type="submit"]') as HTMLButtonElement;
    await user.click(submitBtn);
    expect(saveSpy).toHaveBeenCalledWith('ma-cle-itad-test');

    // Masquer la Boutique dans les Réglages retire aussitôt l’onglet de la barre du haut
    expect(screen.getByRole('link', { name: 'Boutique' })).toBeInTheDocument();
    const storeSwitch = screen.getByRole('switch', { name: 'Afficher la Boutique' });
    await user.click(storeSwitch);
    await waitFor(() => {
      expect(screen.queryByRole('link', { name: 'Boutique' })).toBeNull();
    });
  });
});

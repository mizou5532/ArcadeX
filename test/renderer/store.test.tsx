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
  // Remet les options démo par défaut si un test les a modifiées
  await api.setSystemPrefs({ showStore: true }).catch(() => undefined);
  await api.saveItadKey('').catch(() => undefined);
});

describe('Boutique comparateur de prix (vitrine Nuit bleue)', () => {
  it('affiche le titre « Boutique », la bande du haut, les jaquettes, aucun prix « ~ » et le crédit CheapShark', async () => {
    const user = userEvent.setup();
    setup('/store');

    expect(await screen.findByRole('heading', { level: 1, name: 'Boutique' })).toBeInTheDocument();
    expect(screen.getByText('Boutiques officielles seulement')).toBeInTheDocument();
    expect(screen.getByText('Prix en $ CA')).toBeInTheDocument();
    expect(await screen.findByText('En solde, et tes amis l’ont')).toBeInTheDocument();
    expect(await screen.findByText('Tous les soldes')).toBeInTheDocument();
    // Un jeu non possédé apparaît, tandis qu'un jeu déjà dans la bibliothèque (Red Dead Redemption 2) est masqué
    expect((await screen.findAllByText('It Takes Two')).length).toBeGreaterThan(0);
    expect(screen.queryByText('Red Dead Redemption 2')).toBeNull();
    // Palette par défaut appliquée sur la vitrine
    expect(document.querySelector('[data-store-palette="nuit"]')).not.toBeNull();
    // Note de transparence sur les prix estimés et crédit CheapShark
    expect(await screen.findByText(/« Voir le prix » : cette boutique ne publie pas son prix canadien/i)).toBeInTheDocument();
    expect(screen.queryByText(/~\d/)).toBeNull();
    expect(screen.getByRole('link', { name: 'CheapShark' })).toHaveAttribute('href', 'https://www.cheapshark.com/');

    // Filtrer sur GOG garde Cyberpunk 2077 directement dans la grille des soldes
    await user.click(screen.getByRole('button', { name: 'GOG' }));
    await waitFor(() => {
      expect(screen.getAllByText('Cyberpunk 2077').length).toBeGreaterThan(0);
    });

    // Ouvrir une fiche depuis les soldes (et vérifier qu'elle porte la même palette Boutique)
    await user.click(screen.getAllByText('Cyberpunk 2077')[0]);
    await waitFor(() => {
      expect(screen.getByTestId('path').textContent).toContain('/store/game/demo-itad-cp2077');
    });
    expect(document.querySelector('[data-store-palette="nuit"]')).not.toBeNull();
  });

  it('onglet Gratuits : affiche Epic/GOG/Steam, badge possédé, rappel, crédit GamerPower et suivi', async () => {
    const user = userEvent.setup();
    setup('/store?tab=free');

    expect(await screen.findByText('Jeux gratuits')).toBeInTheDocument();
    // Badge « Déjà dans ta bibliothèque » sur le jeu gratuit déjà possédé
    expect(await screen.findByText('Déjà dans ta bibliothèque')).toBeInTheDocument();
    // Lien d'attribution GamerPower exigé par leurs conditions
    expect(screen.getByRole('link', { name: 'GamerPower' })).toHaveAttribute('href', 'https://www.gamerpower.com/');

    // Activer un rappel puis changer l’heure des rappels
    const remindBtns = await screen.findAllByRole('button', { name: /Me le rappeler/i });
    await user.click(remindBtns[0]);
    expect(await screen.findByRole('button', { name: /Rappel activé/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '24 h avant' }));
    expect(screen.getByRole('button', { name: '24 h avant' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('onglet Bundles : signale la liste de souhaits, les jeux possédés et affiche « Prix au choix » sans prix fixe', async () => {
    setup('/store?tab=bundles');

    expect(await screen.findByText('Humble Choice du mois')).toBeInTheDocument();
    expect((await screen.findAllByText(/est dans ta liste de souhaits/i)).length).toBeGreaterThan(0);
    expect((await screen.findAllByText('À toi')).length).toBeGreaterThan(0);

    // Cas réel d'un bundle Fanatical « Build Your Own » sans palier à prix fixe : jamais « 0 $ »
    cleanup();
    vi.spyOn(api, 'storeBundles').mockResolvedValueOnce({
      status: 'ok',
      bundles: [
        {
          id: 'itad-rss:byo',
          title: 'Build your own Indie Bundle',
          shop: 'Fanatical',
          url: 'https://www.fanatical.com/en/pick-and-mix/indie',
          expiry: null,
          gameCount: 2,
          tiers: [
            {
              price: null,
              currency: 'CAD',
              games: [
                { id: 'itad-slug:g1', title: 'Jeu Un' },
                { id: 'itad-slug:g2', title: 'Jeu Deux' },
              ],
            },
          ],
        },
      ],
    });
    setup('/store?tab=bundles');
    expect(await screen.findByText('Build your own Indie Bundle')).toBeInTheDocument();
    expect(screen.getByText('Prix au choix')).toBeInTheDocument();
    expect(screen.queryByText(/0,00/)).toBeNull();
  });

  it('onglet Liste de souhaits : affiche le suivi multi-boutiques et le badge bundle', async () => {
    setup('/store?tab=wishlist');

    expect((await screen.findAllByText('Dans un bundle')).length).toBeGreaterThan(0);
    expect((await screen.findAllByText('Comparer les boutiques')).length).toBeGreaterThan(0);
  });
});

describe('Fiche jeu Boutique (/store/game/:id)', () => {
  it('affiche les prix de toutes les boutiques (estimés hors Steam), le plus bas historique, les amis et le suivi de prix', async () => {
    const user = userEvent.setup();
    setup('/store/game/demo-itad-cp2077');

    expect(await screen.findByRole('heading', { name: 'Cyberpunk 2077' })).toBeInTheDocument();
    // Boutiques des lanceurs seulement : Humble Store (revendeur) n’apparaît plus
    expect(await screen.findByText('Prix dans 3 boutiques')).toBeInTheDocument();
    expect(screen.queryByText('Humble Store')).not.toBeInTheDocument();
    expect(screen.getAllByText('GOG').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Steam').length).toBeGreaterThan(0);
    expect(screen.getByText('Inclus dans un bundle en cours')).toBeInTheDocument();
    expect(screen.getByText(/« Voir le prix » : cette boutique ne publie pas son prix canadien/i)).toBeInTheDocument();
    // GOG et Steam : vrais prix canadiens, sans « ~ » ; Epic (pas de prix canadien public) : « Voir le prix », sans montant
    expect(screen.getAllByText(/27,99/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/~\d/)).toBeNull();
    expect(screen.getAllByText('Voir le prix').length).toBeGreaterThan(0);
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

describe('Réglages : Boutique sans clé, clé IsThereAnyDeal facultative et affichage', () => {
  it('affiche « Actif sans clé » par défaut, permet d’ajouter une clé ITAD facultative et de masquer la Boutique', async () => {
    const user = userEvent.setup();
    const saveSpy = vi.spyOn(api, 'saveItadKey');
    setup('/settings');

    expect(await screen.findByRole('heading', { name: /Boutique et comparateur de prix/i })).toBeInTheDocument();
    expect(await screen.findByText('Actif sans clé')).toBeInTheDocument();
    expect(screen.getByText(/début 2027/i)).toBeInTheDocument();

    const keyInput = screen.getByLabelText('Clé IsThereAnyDeal');
    await user.type(keyInput, 'ma-cle-itad-test');
    const form = keyInput.closest('form')!;
    const submitBtn = form.querySelector('button[type="submit"]') as HTMLButtonElement;
    await user.click(submitBtn);
    expect(saveSpy).toHaveBeenCalledWith('ma-cle-itad-test');
    expect(await screen.findByText('Clé IsThereAnyDeal active')).toBeInTheDocument();

    // Masquer la Boutique dans les Réglages retire aussitôt l’onglet de la barre du haut
    expect(screen.getByRole('link', { name: 'Boutique' })).toBeInTheDocument();
    const storeSwitch = screen.getByRole('switch', { name: 'Afficher la Boutique' });
    await user.click(storeSwitch);
    await waitFor(() => {
      expect(screen.queryByRole('link', { name: 'Boutique' })).toBeNull();
    });
  });
});

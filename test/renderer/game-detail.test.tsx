// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { resetDetailLayoutStore } from '../../src/renderer/detail-layout';
import { api } from '../../src/renderer/bridge';
import GameDetail from '../../src/renderer/pages/GameDetail';
import { useLibrarySync } from '../../src/renderer/hooks';
import { InstallDialogHost } from '../../src/renderer/components/InstallDialog';
import { onToast } from '../../src/renderer/toast';

function SyncedDetail() {
  useLibrarySync();
  return (
    <>
      <GameDetail />
      <InstallDialogHost />
    </>
  );
}

function setup(gameId: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/game/${encodeURIComponent(gameId)}`]}>
        <Routes>
          <Route path="/game/:id" element={<SyncedDetail />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  localStorage.clear();
  resetDetailLayoutStore();
  cleanup();
  vi.restoreAllMocks();
});

describe('page Fiche de jeu', () => {
  it('affiche les succès 16/52, les actus et la note critique pour un jeu Steam', async () => {
    const user = userEvent.setup();
    setup('steam:1030300');

    expect((await screen.findAllByText('16/52'))[0]).toBeInTheDocument();
    expect(screen.getByText('91')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Actus' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Succès' })).toBeInTheDocument();
    // N° 50 : les actus sont repliées par défaut ; un clic sur le titre les ouvre.
    expect(screen.queryByText(/Patch 1\.0\.3/)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Actus' }));
    expect(screen.getByText(/Patch 1\.0\.3/)).toBeInTheDocument();

    // Ouvrir la liste complète des succès
    await user.click(screen.getByRole('button', { name: /Tous les 52/ }));
    expect(await screen.findByRole('dialog', { name: /Succès/ })).toBeInTheDocument();
  });

  it('affiche des tuiles utiles (taille, état, note) et masque le bloc vide pour un jeu Epic (n° 19)', async () => {
    const user = userEvent.setup();
    const folderSpy = vi.spyOn(api, 'openFolder').mockResolvedValue();
    setup('epic:Calluna');

    expect(await screen.findByText('85')).toBeInTheDocument();
    expect(screen.getByText('TAILLE')).toBeInTheDocument();
    expect(screen.getByText('ÉTAT')).toBeInTheDocument();
    expect(screen.queryByTestId('stat-achievements')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Actus' })).toBeNull();
    expect(screen.queryByText(/Non disponible pour les jeux Epic/)).toBeNull();

    await user.click(screen.getByRole('button', { name: /Ouvrir le dossier/ }));
    expect(folderSpy).toHaveBeenCalledWith('epic:Calluna');
  });

  it('Installer ouvre la fenêtre de l’appli : espace nécessaire, dossier, licence, puis installation sans Steam', async () => {
    const user = userEvent.setup();
    const inApp = vi.spyOn(api, 'installInApp').mockResolvedValue();
    const viaSteam = vi.spyOn(api, 'install').mockResolvedValue();
    setup('steam:753640'); // Outer Wilds (non installé dans DEMO_GAMES)

    // La fiche montre l'espace nécessaire avant l'installation.
    expect(await screen.findByText('Espace nécessaire')).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'Installer' }));
    const dialog = await screen.findByRole('dialog', { name: /Installer Outer Wilds/ });
    expect(within(dialog).getByText(/Espace nécessaire/)).toBeInTheDocument();
    expect(await within(dialog).findByText(/E:\\Jeux/)).toBeInTheDocument();
    expect(within(dialog).getByText(/pas assez de place/)).toBeInTheDocument();
    const go = within(dialog).getByRole('button', { name: 'Installer' });
    expect(go).toBeDisabled(); // licence pas encore acceptée
    await user.click(within(dialog).getByRole('radio', { name: /D:\\SteamLibrary/ }));
    await user.click(within(dialog).getByRole('checkbox'));
    await user.click(go);
    expect(inApp).toHaveBeenCalledWith('steam:753640', 'D:\\SteamLibrary');
    expect(viaSteam).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog', { name: /Installer Outer Wilds/ })).not.toBeInTheDocument();
  });

  it('présente un jeu Riot : plateforme, identifiant et couleur des versions (connecteurs)', async () => {
    const base = await api.getLibrary();
    const valorant = { ...base.games[0], id: 'riot:valorant', platform: 'riot' as const, platformId: 'valorant', title: 'VALORANT', epic: undefined, meta: null, achievements: null };
    vi.spyOn(api, 'getLibrary').mockResolvedValue({ ...base, games: [...base.games, valorant] });
    vi.spyOn(api, 'getGameDetails').mockResolvedValue({ game: valorant, achievements: null, news: null });
    setup('riot:valorant');
    const infos = await screen.findByRole('complementary', { name: 'Infos' });
    expect(within(infos).getByText('Riot Games')).toBeInTheDocument();
    expect(within(infos).getByText('Produit Riot')).toBeInTheDocument();
    expect(within(infos).getByText('valorant')).toBeInTheDocument();
    expect(screen.queryByText('Epic Games')).toBeNull();
    expect(screen.getByText((_, el) => el?.tagName === 'P' && /captures de ce jeu\.$/.test(el.textContent ?? ''))).toBeInTheDocument();
  });

  it('n’affiche « Boutique » que pour un jeu qui a une page, et explique un refus (connecteurs)', async () => {
    setup('riot:valorant');
    await screen.findByRole('complementary', { name: 'Infos' });
    expect(screen.queryByRole('button', { name: 'Boutique ↗' })).toBeNull();
    cleanup();

    const xbox = (await api.getLibrary()).games.find((g) => g.platform === 'xbox')!;
    const open = vi.spyOn(api, 'openStorePage').mockRejectedValue(new Error('no-store'));
    const toasts: string[] = [];
    const stop = onToast((m) => toasts.push(m));
    setup(xbox.id);
    await userEvent.click(await screen.findByRole('button', { name: 'Boutique ↗' }));
    expect(open).toHaveBeenCalledWith(xbox.id);
    await waitFor(() => expect(toasts).toEqual(['Aucune page boutique connue pour ce jeu.']));
    stop();
  });

  it('affiche le bandeau Steam non lancé quand steamRunning est faux', async () => {
    const user = userEvent.setup();
    const snap = await api.getLibrary();
    vi.spyOn(api, 'getLibrary').mockResolvedValue({ ...snap, steamRunning: false });
    const startSpy = vi.spyOn(api, 'startSteam').mockResolvedValue();

    setup('steam:1030300');

    expect(await screen.findByText(/Steam n'est pas lancé/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Lancer Steam' }));
    expect(startSpy).toHaveBeenCalled();
  });

  it('parcourt les fiches avec les boutons et Page préc. / Page suiv. dans l’ordre de la liste filtrée (n° 15)', async () => {
    const user = userEvent.setup();
    const list = ['epic:Calluna', 'steam:1030300', 'steam:753640'];
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[{ pathname: `/game/${encodeURIComponent(list[0])}`, state: { list } }]}>
          <Routes>
            <Route path="/game/:id" element={<GameDetail />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText('1 / 3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Fiche précédente/ })).toBeDisabled();

    // Bouton « Fiche suivante » → Silksong (2 / 3)
    await user.click(screen.getByRole('button', { name: /Fiche suivante/ }));
    expect(await screen.findByText('2 / 3')).toBeInTheDocument();
    expect((await screen.findAllByText('16/52'))[0]).toBeInTheDocument();

    // Flèche → → Outer Wilds (3 / 3)
    await user.keyboard('{PageDown}');
    expect(await screen.findByText('3 / 3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Fiche suivante/ })).toBeDisabled();

    // Flèche ← → retour sur Silksong (2 / 3)
    await user.keyboard('{PageUp}');
    expect(await screen.findByText('2 / 3')).toBeInTheDocument();

    // Quand une fenêtre modale (succès) est ouverte, → ne change pas de fiche
    await user.click(screen.getByRole('button', { name: /Tous les 52/ }));
    expect(await screen.findByRole('dialog', { name: /Succès/ })).toBeInTheDocument();
    await user.keyboard('{PageDown}');
    expect(screen.getByText('2 / 3')).toBeInTheDocument();
  });

  it('ouvre une fiche depuis la bibliothèque filtrée et conserve l’ordre filtré (n° 15)', async () => {
    const user = userEvent.setup();
    const { default: Library } = await import('../../src/renderer/pages/Library');
    localStorage.clear();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/library']}>
          <Routes>
            <Route path="/library" element={<Library />} />
            <Route path="/game/:id" element={<GameDetail />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    // Filtre Epic (6 jeux en démo)
    await user.click(await screen.findByRole('button', { name: 'Epic' }));
    const cards = await screen.findAllByRole('article');
    expect(cards.length).toBeGreaterThan(1);
    await user.click(cards[0]);

    expect(await screen.findByText(`1 / ${cards.length}`)).toBeInTheDocument();
    await user.keyboard('{PageDown}');
    expect(await screen.findByText(`2 / ${cards.length}`)).toBeInTheDocument();
  });

  it('affiche le panneau Infos et la section Dans ta bibliothèque aussi (n° 20)', async () => {
    setup('steam:1030300'); // Hollow Knight: Silksong (Team Cherry, Metroidvania, 2025)

    const infos = await screen.findByRole('complementary', { name: 'Infos' });
    expect(infos).toHaveTextContent('Team Cherry');
    expect(infos).toHaveTextContent('2025');
    expect(infos).toHaveTextContent(/Go/);

    const similar = await screen.findByRole('region', { name: 'Dans ta bibliothèque aussi' });
    expect(similar).toHaveTextContent('Hollow Knight');
  });

  it('affiche l’onglet Mes captures quand le jeu a des captures Steam locales (n° 21)', async () => {
    const user = userEvent.setup();
    setup('steam:1030300');

    await user.click(await screen.findByRole('button', { name: 'Médias' }));
    const myTab = await screen.findByRole('tab', { name: /Mes captures \(2\)/ });
    const officialTab = screen.getByRole('tab', { name: /Captures du jeu/ });
    expect(officialTab).toHaveAttribute('aria-selected', 'true');
    expect(myTab).toHaveAttribute('aria-selected', 'false');

    await user.click(myTab);
    expect(myTab).toHaveAttribute('aria-selected', 'true');
    const mediaSection = screen.getByRole('region', { name: 'Médias' });
    expect(within(mediaSection).getAllByRole('button', { name: /Agrandir la capture/ })).toHaveLength(2);

    // N° 71 : section distincte « Tes captures » visible directement sur la fiche
    const mySection = screen.getByRole('region', { name: 'Tes captures' });
    expect(within(mySection).getAllByRole('button', { name: /Agrandir la capture/ })).toHaveLength(2);
  });

  it('affiche la rareté mondiale, les filtres et l’anti-spoil sur les succès cachés (n° 22)', async () => {
    const user = userEvent.setup();
    setup('steam:1030300');

    await user.click(await screen.findByRole('button', { name: /Tous les 52/ }));
    const dialog = await screen.findByRole('dialog', { name: /Succès/ });

    // Filtres présents + succès caché masqué par défaut
    expect(within(dialog).getByRole('button', { name: /Rares/ })).toBeInTheDocument();
    expect(within(dialog).getAllByText('Succès caché').length).toBeGreaterThan(0);

    // Révéler les succès cachés
    await user.click(within(dialog).getByRole('button', { name: /Révéler les cachés/ }));
    expect(within(dialog).queryByText('Succès caché')).not.toBeInTheDocument();

    // Filtrer sur Rares (< 10 %)
    await user.click(within(dialog).getByRole('button', { name: /Rares/ }));
    expect(within(dialog).getAllByText(/% des joueurs|,\d %/).length).toBeGreaterThan(0);
  });

  it('affiche les avis des joueurs Steam sur la fiche (n° 23)', async () => {
    setup('steam:1030300');
    expect(await screen.findByText('AVIS STEAM')).toBeInTheDocument();
    expect(screen.getByText(/Extrêmement positives|Très positives/)).toBeInTheDocument();
  });

  it('permet de définir statut et note perso dans Mon suivi (n° 40)', async () => {
    const user = userEvent.setup();
    setup('steam:1030300');

    const tracker = await screen.findByRole('complementary', { name: 'Mon suivi' });
    const completed = within(tracker).getByRole('button', { name: 'Terminé' });
    await user.click(completed);
    expect(completed).toHaveAttribute('aria-pressed', 'true');

    const star4 = within(tracker).getByRole('button', { name: '4 étoiles' });
    await user.click(star4);
    expect(star4).toHaveAttribute('aria-pressed', 'true');

    // N° 55 : les notes libres sont passées dans le journal de partie.
    expect(within(tracker).queryByRole('textbox')).toBeNull();
  });

  it('tient un journal de partie avec mise en forme (n° 55)', async () => {
    const user = userEvent.setup();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    setup('steam:1030300');
    const journal = await screen.findByRole('region', { name: 'Journal de partie' });
    await user.click(within(journal).getByRole('button', { name: /Nouvelle entrée/ }));
    await user.type(within(journal).getByRole('textbox', { name: 'Titre de l’entrée' }), 'Acte 2');
    await user.type(within(journal).getByRole('textbox', { name: 'Texte de l’entrée' }), 'Boss **Lace** battu{enter}- trouver la clé');
    await user.click(within(journal).getByRole('button', { name: 'Enregistrer' }));
    expect(await within(journal).findByRole('heading', { name: 'Acte 2' })).toBeInTheDocument();
    expect(within(journal).getByText('Lace').tagName).toBe('STRONG');
    expect(within(journal).getByText('trouver la clé').closest('ul')).not.toBeNull();
    await user.click(within(journal).getByRole('button', { name: /Supprimer l’entrée/ }));
    expect(within(journal).queryByRole('heading', { name: 'Acte 2' })).toBeNull();
  });

  it('gère une liste « À faire » avec progression (n° 56)', async () => {
    const user = userEvent.setup();
    setup('steam:1030300');
    const todos = await screen.findByRole('complementary', { name: 'À faire' });
    await user.type(within(todos).getByRole('textbox', { name: 'Nouvel objectif' }), 'Trouver la clé{enter}');
    await user.type(within(todos).getByRole('textbox', { name: 'Nouvel objectif' }), 'Battre Lace{enter}');
    await user.click(await within(todos).findByRole('checkbox', { name: 'Trouver la clé' }));
    expect(await within(todos).findByText('1/2')).toBeInTheDocument();
    await user.click(within(todos).getByRole('button', { name: 'Masquer les objectifs faits' }));
    expect(within(todos).queryByRole('checkbox', { name: 'Trouver la clé' })).toBeNull();
  });

  it('se personnalise : section masquée, repliée ou déplacée pour toutes les fiches (n° 50)', async () => {
    const user = userEvent.setup();
    setup('steam:1030300');
    await screen.findAllByText('16/52');
    expect(screen.getByRole('heading', { name: 'À propos' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Personnaliser la fiche/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Personnaliser la fiche' });
    await user.click(within(dialog).getByRole('checkbox', { name: 'À propos' }));
    await user.click(within(dialog).getByRole('checkbox', { name: 'Replier par défaut : Actus' }));
    await user.click(within(dialog).getByRole('button', { name: 'Monter : Actus' }));
    await user.click(within(dialog).getByRole('button', { name: 'Fermer' }));

    expect(screen.queryByRole('heading', { name: 'À propos' })).toBeNull();
    expect(screen.getByText(/Patch 1\.0\.3/)).toBeInTheDocument();
    const saved = JSON.parse(localStorage.getItem('steammm.detail.layout')!) as { id: string; visible: boolean; collapsed: boolean }[];
    expect(saved.find((p) => p.id === 'about')!.visible).toBe(false);
    expect(saved.findIndex((p) => p.id === 'news')).toBeLessThan(saved.findIndex((p) => p.id === 'screenshots'));
  });

  it('affiche la fiche technique : dates, build et identifiant copiable (n° 51)', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    setup('steam:1030300');
    const infos = await screen.findByRole('complementary', { name: 'Infos' });
    expect(within(infos).getByText('Ajouté à la bibliothèque')).toBeInTheDocument();
    expect(within(infos).getByText('Installé le')).toBeInTheDocument();
    expect(within(infos).getByText('Dernière mise à jour')).toBeInTheDocument();
    expect(within(infos).getByText('Build')).toBeInTheDocument();
    await user.click(within(infos).getByRole('button', { name: 'Copier l’identifiant' }));
    expect(writeText).toHaveBeenCalledWith('1030300');
  });

  it('ajoute et supprime un lien perso dans la section Liens (n° 52)', async () => {
    const user = userEvent.setup();
    setup('steam:1030300');
    const links = await screen.findByRole('complementary', { name: 'Liens' });
    expect(within(links).getByRole('link', { name: /SteamDB/ })).toHaveAttribute('href', 'https://steamdb.info/app/1030300/');
    await user.click(within(links).getByRole('button', { name: /Ajouter un lien/ }));
    await user.type(within(links).getByRole('textbox', { name: 'Titre du lien' }), 'Carte');
    await user.type(within(links).getByRole('textbox', { name: 'Adresse du lien' }), 'mapgenie.io/silksong');
    await user.click(within(links).getByRole('button', { name: 'Ajouter' }));
    expect(await within(links).findByRole('link', { name: /Carte/ })).toHaveAttribute('href', 'https://mapgenie.io/silksong');
    await user.click(within(links).getByRole('button', { name: 'Supprimer le lien Carte' }));
    expect(within(links).queryByRole('link', { name: /Carte/ })).toBeNull();
  });

  it('regroupe les médias : captures, mes captures et fonds d’écran (n° 53)', async () => {
    const user = userEvent.setup();
    setup('steam:1030300');
    await user.click(await screen.findByRole('button', { name: 'Médias' }));
    const tabs = screen.getByRole('tablist', { name: 'Médias' });
    expect(within(tabs).getByRole('tab', { name: /Captures du jeu/ })).toHaveAttribute('aria-selected', 'true');
    await user.click(within(tabs).getByRole('tab', { name: /Fonds d'écran/ }));
    expect(screen.getAllByRole('link', { name: /Ouvrir l’image en grand/ }).length).toBeGreaterThan(0);
  });
});

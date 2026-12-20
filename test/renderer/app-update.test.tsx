// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { AppUpdateState } from '@shared/types';
import { api, createDemoApi } from '../../src/renderer/bridge';
import { TopBar } from '../../src/renderer/components/TopBar';
import Settings from '../../src/renderer/pages/Settings';

const AVAILABLE: AppUpdateState = {
  status: 'available',
  currentVersion: '0.2.0',
  version: '0.3.0',
  notes: 'Une pastille pour les nouvelles versions.',
};

/** Mocks the update API with a controllable onAppUpdate stream. */
function mockAppUpdate(initial: AppUpdateState) {
  let push: (s: AppUpdateState) => void = () => undefined;
  vi.spyOn(api, 'getAppUpdate').mockResolvedValue(initial);
  vi.spyOn(api, 'onAppUpdate').mockImplementation((cb) => {
    push = cb;
    return () => undefined;
  });
  return { push: (s: AppUpdateState) => act(() => push(s)) };
}

function renderWithProviders(ui: React.ReactElement, path = '/library') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="*" element={ui} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const renderTopBar = () => renderWithProviders(<TopBar overlay={false} onOpenSearch={() => undefined} />);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  localStorage.clear();
});

describe('pastille « Nouvelle version »', () => {
  it('reste cachée quand les mises à jour ne sont pas prises en charge ou que Steammm est à jour', async () => {
    mockAppUpdate({ status: 'unsupported', currentVersion: '0.2.0' });
    renderTopBar();
    await screen.findByRole('button', { name: /Mises à jour : 3/ });
    expect(screen.queryByRole('button', { name: /Nouvelle version/ })).not.toBeInTheDocument();
    cleanup();
    vi.restoreAllMocks();

    mockAppUpdate({ status: 'not-available', currentVersion: '0.2.0' });
    renderTopBar();
    await screen.findByRole('button', { name: /Mises à jour : 3/ });
    expect(screen.queryByRole('button', { name: /Nouvelle version/ })).not.toBeInTheDocument();
  });

  it('apparaît quand une version est disponible ; télécharger → progression → redémarrer', async () => {
    const user = userEvent.setup();
    const stream = mockAppUpdate(AVAILABLE);
    const download = vi.spyOn(api, 'downloadAppUpdate').mockImplementation(async () => {
      stream.push({ ...AVAILABLE, status: 'downloading', percent: 42 });
    });
    const install = vi.spyOn(api, 'installAppUpdate').mockResolvedValue();
    renderTopBar();

    await user.click(await screen.findByRole('button', { name: /Nouvelle version/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Ce qui change pour toi' });
    expect(within(dialog).getByText('Nouvelle version · 0.3.0')).toBeInTheDocument();
    expect(within(dialog).getByText('Une pastille pour les nouvelles versions.')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Installer la mise à jour' }));
    expect(download).toHaveBeenCalled();
    const bar = await within(dialog).findByRole('progressbar', { name: /Téléchargement/ });
    expect(bar).toHaveAttribute('aria-valuenow', '42');
    expect(within(dialog).getByText('Téléchargement… 42 %')).toBeInTheDocument();

    stream.push({ ...AVAILABLE, status: 'downloaded', percent: 100 });
    await user.click(await within(dialog).findByRole('button', { name: 'Redémarrer maintenant' }));
    expect(install).toHaveBeenCalled();
  });

  it('erreur de téléchargement : « Réessayer » relance le téléchargement', async () => {
    const user = userEvent.setup();
    mockAppUpdate({ ...AVAILABLE, status: 'error', failedAction: 'download', error: 'Le téléchargement de la mise à jour a échoué.' });
    const download = vi.spyOn(api, 'downloadAppUpdate').mockResolvedValue();
    const check = vi.spyOn(api, 'checkAppUpdate').mockResolvedValue(AVAILABLE);
    renderTopBar();

    await user.click(await screen.findByRole('button', { name: /Nouvelle version/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Ce qui change pour toi' });
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Le téléchargement de la mise à jour a échoué.');
    await user.click(within(dialog).getByRole('button', { name: 'Réessayer' }));
    expect(download).toHaveBeenCalled();
    expect(check).not.toHaveBeenCalled();
  });

  it('erreur de vérification : « Réessayer » relance la recherche', async () => {
    const user = userEvent.setup();
    const error = 'Impossible de vérifier les mises à jour. Vérifie ta connexion.';
    mockAppUpdate({ ...AVAILABLE, status: 'error', failedAction: 'check', error });
    const download = vi.spyOn(api, 'downloadAppUpdate').mockResolvedValue();
    const check = vi.spyOn(api, 'checkAppUpdate').mockResolvedValue(AVAILABLE);
    renderTopBar();

    await user.click(await screen.findByRole('button', { name: /Nouvelle version/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Ce qui change pour toi' });
    expect(within(dialog).getByRole('alert')).toHaveTextContent(error);
    await user.click(within(dialog).getByRole('button', { name: 'Réessayer' }));
    expect(check).toHaveBeenCalled();
    expect(download).not.toHaveBeenCalled();
  });

  it('reste visible (popover ouvert) pendant une nouvelle recherche ; ne se rouvre pas toute seule', async () => {
    const user = userEvent.setup();
    const stream = mockAppUpdate(AVAILABLE);
    renderTopBar();

    await user.click(await screen.findByRole('button', { name: /Nouvelle version/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Ce qui change pour toi' });
    stream.push({ ...AVAILABLE, status: 'checking' });
    // TanStack Query notifie les observateurs au tick suivant : on attend le rendu.
    expect(await within(dialog).findByText(/Recherche de mises à jour/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Nouvelle version/ })).toBeInTheDocument();
    expect(within(dialog).getByText('Nouvelle version · 0.3.0')).toBeInTheDocument();

    stream.push({ status: 'not-available', currentVersion: '0.2.0' });
    await waitFor(() => expect(screen.queryByRole('button', { name: /Nouvelle version/ })).not.toBeInTheDocument());
    stream.push(AVAILABLE);
    expect(await screen.findByRole('button', { name: /Nouvelle version/ })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('dialog', { name: 'Ce qui change pour toi' })).not.toBeInTheDocument();
  });

  it('se ferme avec Échap', async () => {
    const user = userEvent.setup();
    mockAppUpdate(AVAILABLE);
    renderTopBar();
    await user.click(await screen.findByRole('button', { name: /Nouvelle version/ }));
    await screen.findByRole('dialog', { name: 'Ce qui change pour toi' });
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Ce qui change pour toi' })).not.toBeInTheDocument());
  });
});

describe('fenêtre « Nouvelle version » : nouveautés en tuiles (maquette A)', () => {
  const DETAILED: AppUpdateState = {
    ...AVAILABLE,
    notesDetail: [
      { title: 'Nouveautés', kind: 'new', items: [{ title: 'Page Amis toute neuve', text: 'Vois qui joue en ce moment.' }, { title: 'Connexion Xbox', text: 'Relie ton compte.' }] },
      { title: 'Corrections', kind: 'fixed', items: [{ title: 'Fenêtre plus petite', text: 'La barre du haut ne passe plus sous les boutons.' }] },
    ],
  };

  it('met les nouveautés en avant et le reste en lignes, chacune avec un mot (pas la couleur seule)', async () => {
    const user = userEvent.setup();
    mockAppUpdate(DETAILED);
    renderTopBar();
    await user.click(await screen.findByRole('button', { name: /Nouvelle version/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Ce qui change pour toi' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    const highlights = within(dialog).getByRole('heading', { name: /À ne pas manquer/ }).closest('section')!;
    expect(within(highlights).getAllByRole('heading', { level: 4 }).map((h) => h.textContent)).toEqual(['Page Amis toute neuve', 'Connexion Xbox']);
    expect(within(highlights).getAllByText('Nouveau')).toHaveLength(2);
    const rest = within(dialog).getByRole('heading', { name: /Aussi dans cette version/ }).closest('section')!;
    expect(within(rest).getByText('Corrigé')).toBeInTheDocument();
    expect(within(rest).getByText(/La barre du haut ne passe plus sous les boutons/)).toBeInTheDocument();
    // Le texte brut n'est pas répété quand les sections sont connues.
    expect(within(dialog).queryByText('Une pastille pour les nouvelles versions.')).not.toBeInTheDocument();
    expect(within(dialog).getByText('Tu utilises la version 0.2.0.')).toBeInTheDocument();
    // Résumé chiffré + mini-scènes illustrées différentes selon le sujet de chaque nouveauté.
    expect(within(dialog).getByText('2 nouveautés')).toBeInTheDocument();
    expect(within(dialog).getByText('1 correction')).toBeInTheDocument();
    const scenes = [...highlights.querySelectorAll('[data-scene]')].map((el) => el.getAttribute('data-scene'));
    expect(scenes).toEqual(['friends', 'xbox']);
  });

  it('« Plus tard », la croix et un clic à côté ferment la fenêtre ; le focus va au bouton principal', async () => {
    const user = userEvent.setup();
    mockAppUpdate(DETAILED);
    renderTopBar();
    const pill = await screen.findByRole('button', { name: /Nouvelle version/ });
    await user.click(pill);
    let dialog = await screen.findByRole('dialog', { name: 'Ce qui change pour toi' });
    expect(within(dialog).getByRole('button', { name: 'Installer la mise à jour' })).toHaveFocus();
    await user.click(within(dialog).getByRole('button', { name: 'Plus tard' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    await user.click(pill);
    dialog = await screen.findByRole('dialog', { name: 'Ce qui change pour toi' });
    await user.click(within(dialog).getByRole('button', { name: 'Fermer' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    await user.click(pill);
    dialog = await screen.findByRole('dialog', { name: 'Ce qui change pour toi' });
    await user.pointer({ keys: '[MouseLeft]', target: dialog.parentElement! });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('la pastille montre l’avancement du téléchargement, puis « Prête à installer »', async () => {
    const stream = mockAppUpdate({ ...DETAILED, status: 'downloading', percent: 30 });
    renderTopBar();
    expect(await screen.findByRole('button', { name: 'Téléchargement… 30 %' })).toBeInTheDocument();
    stream.push({ ...DETAILED, status: 'downloaded', percent: 100 });
    expect(await screen.findByRole('button', { name: 'Prête à installer' })).toBeInTheDocument();
  });

  it('ne vole pas le focus si un autre dialogue (ex. recherche Ctrl+K) s’ouvre juste après la fermeture', async () => {
    const user = userEvent.setup();
    mockAppUpdate(DETAILED);
    renderTopBar();
    const pill = await screen.findByRole('button', { name: /Nouvelle version/ });
    await user.click(pill);
    await screen.findByRole('dialog', { name: 'Ce qui change pour toi' });

    // Simule un autre dialogue (ex. palette Ctrl+K) qui prend le focus avant la fin de l'animation de sortie.
    const otherDialog = document.createElement('div');
    otherDialog.setAttribute('role', 'dialog');
    const searchInput = document.createElement('input');
    otherDialog.appendChild(searchInput);
    document.body.appendChild(otherDialog);
    try {
      await user.keyboard('{Escape}');
      searchInput.focus();
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Ce qui change pour toi' })).not.toBeInTheDocument());
      expect(searchInput).toHaveFocus();
    } finally {
      otherDialog.remove();
    }
  });
});

describe('carte « Application » des réglages', () => {
  it('appli non installée : pas de recherche possible', async () => {
    mockAppUpdate({ status: 'unsupported', currentVersion: '0.2.0' });
    renderWithProviders(<Settings />, '/settings');
    expect(await screen.findByText('Version actuelle : 0.2.0')).toBeInTheDocument();
    expect(screen.getByText("Mises à jour automatiques disponibles dans l'appli installée")).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Rechercher des mises à jour' })).not.toBeInTheDocument();
  });

  it('« Rechercher des mises à jour » affiche « ArcadeX est à jour »', async () => {
    const user = userEvent.setup();
    mockAppUpdate({ status: 'idle', currentVersion: '0.2.0' });
    const check = vi.spyOn(api, 'checkAppUpdate').mockResolvedValue({ status: 'not-available', currentVersion: '0.2.0' });
    renderWithProviders(<Settings />, '/settings');
    await user.click(await screen.findByRole('button', { name: 'Rechercher des mises à jour' }));
    expect(check).toHaveBeenCalled();
    expect(await screen.findByText('ArcadeX est à jour')).toBeInTheDocument();
  });

  it('affiche la version disponible', async () => {
    mockAppUpdate(AVAILABLE);
    renderWithProviders(<Settings />, '/settings');
    expect(await screen.findByText(/ArcadeX 0\.3\.0 est disponible/)).toBeInTheDocument();
  });

  it('affiche les erreurs', async () => {
    mockAppUpdate({ status: 'error', currentVersion: '0.2.0', error: 'Impossible de vérifier les mises à jour. Vérifie ta connexion.' });
    renderWithProviders(<Settings />, '/settings');
    expect(await screen.findByText('Impossible de vérifier les mises à jour. Vérifie ta connexion.')).toBeInTheDocument();
  });
});

describe('pont démo — mise à jour de l’appli', () => {
  it('« unsupported » par défaut', async () => {
    const demo = createDemoApi();
    expect((await demo.getAppUpdate()).status).toBe('unsupported');
    expect((await demo.checkAppUpdate()).status).toBe('unsupported');
  });

  it('avec steammm.demoAppUpdate = 1 : 0.9.9 disponible, téléchargement simulé jusqu’à « downloaded »', async () => {
    vi.useFakeTimers();
    localStorage.setItem('steammm.demoAppUpdate', '1');
    const demo = createDemoApi();
    expect(await demo.getAppUpdate()).toMatchObject({ status: 'available', version: '0.9.9' });
    const seen: AppUpdateState[] = [];
    demo.onAppUpdate((s) => seen.push(s));
    const done = demo.downloadAppUpdate();
    await vi.advanceTimersByTimeAsync(5_000);
    await done;
    expect(seen[0]).toMatchObject({ status: 'downloading', percent: 0 });
    expect(seen.some((s) => s.status === 'downloading' && (s.percent ?? 0) > 0 && (s.percent ?? 0) < 100)).toBe(true);
    expect(await demo.getAppUpdate()).toMatchObject({ status: 'downloaded', percent: 100 });
  });

  it('ignore un localStorage inaccessible', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    expect((await createDemoApi().getAppUpdate()).status).toBe('unsupported');
  });
});

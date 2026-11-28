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
    const dialog = await screen.findByRole('dialog', { name: /Nouvelle version de Steammm/ });
    expect(within(dialog).getByText('Steammm 0.3.0 est disponible')).toBeInTheDocument();
    expect(within(dialog).getByText('Une pastille pour les nouvelles versions.')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Télécharger et installer' }));
    expect(download).toHaveBeenCalled();
    const bar = await within(dialog).findByRole('progressbar', { name: /Téléchargement/ });
    expect(bar).toHaveAttribute('aria-valuenow', '42');
    expect(within(dialog).getByText('42 %')).toBeInTheDocument();

    stream.push({ ...AVAILABLE, status: 'downloaded', percent: 100 });
    await user.click(await within(dialog).findByRole('button', { name: 'Redémarrer pour installer' }));
    expect(install).toHaveBeenCalled();
  });

  it('erreur de téléchargement : « Réessayer » relance le téléchargement', async () => {
    const user = userEvent.setup();
    mockAppUpdate({ ...AVAILABLE, status: 'error', failedAction: 'download', error: 'Le téléchargement de la mise à jour a échoué.' });
    const download = vi.spyOn(api, 'downloadAppUpdate').mockResolvedValue();
    const check = vi.spyOn(api, 'checkAppUpdate').mockResolvedValue(AVAILABLE);
    renderTopBar();

    await user.click(await screen.findByRole('button', { name: /Nouvelle version/ }));
    const dialog = await screen.findByRole('dialog', { name: /Nouvelle version de Steammm/ });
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
    const dialog = await screen.findByRole('dialog', { name: /Nouvelle version de Steammm/ });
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
    const dialog = await screen.findByRole('dialog', { name: /Nouvelle version de Steammm/ });
    stream.push({ ...AVAILABLE, status: 'checking' });
    // TanStack Query notifie les observateurs au tick suivant : on attend le rendu.
    expect(await within(dialog).findByText(/Recherche de mises à jour/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Nouvelle version/ })).toBeInTheDocument();
    expect(within(dialog).getByText('Steammm 0.3.0 est disponible')).toBeInTheDocument();

    stream.push({ status: 'not-available', currentVersion: '0.2.0' });
    await waitFor(() => expect(screen.queryByRole('button', { name: /Nouvelle version/ })).not.toBeInTheDocument());
    stream.push(AVAILABLE);
    expect(await screen.findByRole('button', { name: /Nouvelle version/ })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('dialog', { name: /Nouvelle version de Steammm/ })).not.toBeInTheDocument();
  });

  it('se ferme avec Échap', async () => {
    const user = userEvent.setup();
    mockAppUpdate(AVAILABLE);
    renderTopBar();
    await user.click(await screen.findByRole('button', { name: /Nouvelle version/ }));
    await screen.findByRole('dialog', { name: /Nouvelle version de Steammm/ });
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /Nouvelle version de Steammm/ })).not.toBeInTheDocument());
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

  it('« Rechercher des mises à jour » affiche « Steammm est à jour »', async () => {
    const user = userEvent.setup();
    mockAppUpdate({ status: 'idle', currentVersion: '0.2.0' });
    const check = vi.spyOn(api, 'checkAppUpdate').mockResolvedValue({ status: 'not-available', currentVersion: '0.2.0' });
    renderWithProviders(<Settings />, '/settings');
    await user.click(await screen.findByRole('button', { name: 'Rechercher des mises à jour' }));
    expect(check).toHaveBeenCalled();
    expect(await screen.findByText('Steammm est à jour')).toBeInTheDocument();
  });

  it('affiche la version disponible', async () => {
    mockAppUpdate(AVAILABLE);
    renderWithProviders(<Settings />, '/settings');
    expect(await screen.findByText(/Steammm 0\.3\.0 est disponible/)).toBeInTheDocument();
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

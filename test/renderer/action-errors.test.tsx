// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '../../src/renderer/bridge';
import { TopBar } from '../../src/renderer/components/TopBar';
import GameDetail from '../../src/renderer/pages/GameDetail';
import { InstallDialogHost } from '../../src/renderer/components/InstallDialog';
import { actionErrorMessage, demoMessage, onToast } from '../../src/renderer/toast';

const GENERIC = "L'action a échoué. Réessaie.";
let toasts: string[] = [];
let unsubscribe: () => void = () => undefined;

beforeEach(() => {
  toasts = [];
  unsubscribe = onToast((m) => toasts.push(m));
});

afterEach(() => {
  unsubscribe();
  cleanup();
  vi.restoreAllMocks();
});

function renderAt(path: string, element: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/game/:id" element={element} />
          <Route path="*" element={element} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('actionErrorMessage', () => {
  it("traduit Error('demo') en « Mode démo : action simulée » et le reste en message court", () => {
    expect(demoMessage()).toBe('Mode démo : action simulée');
    expect(actionErrorMessage(new Error('demo'))).toBe(demoMessage());
    expect(actionErrorMessage(new Error('spawn steam ENOENT'))).toBe(GENERIC);
    expect(actionErrorMessage('oops')).toBe(GENERIC);
  });

  it('explique les refus des jeux des connecteurs', () => {
    expect(actionErrorMessage(new Error('no-launch'))).toBe('ArcadeX ne peut pas faire cette action pour ce jeu : passe par son lanceur.');
    expect(actionErrorMessage(new Error('launch-refused'))).toBe('Lancement refusé : la commande enregistrée pour ce jeu n’est pas sûre. Actualise la bibliothèque.');
    expect(actionErrorMessage(new Error('no-store'))).toBe('Aucune page boutique connue pour ce jeu.');
    expect(actionErrorMessage(new Error('console-only'))).toBe('Ce jeu a été joué sur console : il ne se lance pas sur ce PC.');
    expect(actionErrorMessage(new Error('manual-path-refused'))).toBe('Ce fichier ne peut pas être ajouté : choisis un programme, un raccourci ou une application.');
  });
});

describe('erreurs des actions', () => {
  it('Installer (fiche) : démo → toast démo, autre erreur → toast court en français', async () => {
    const user = userEvent.setup();
    const install = vi.spyOn(api, 'installInApp').mockRejectedValueOnce(new Error('demo')).mockRejectedValueOnce(new Error('ENOENT'));
    renderAt(
      '/game/steam%3A753640',
      <>
        <GameDetail />
        <InstallDialogHost />
      </>,
    ); // Outer Wilds, non installé
    const btn = await screen.findByRole('button', { name: /Installer/ });
    for (const expected of [[demoMessage()], [demoMessage(), GENERIC]]) {
      await user.click(btn);
      const dialog = await screen.findByRole('dialog', { name: /Installer Outer Wilds/ });
      await user.click(await within(dialog).findByRole('checkbox'));
      await user.click(within(dialog).getByRole('button', { name: 'Installer' }));
      await vi.waitFor(() => expect(toasts).toEqual(expected));
    }
    expect(install).toHaveBeenCalledTimes(2);
  });

  it('Actualiser et Ouvrir les téléchargements Steam (barre du haut) passent par le même message', async () => {
    const user = userEvent.setup();
    vi.spyOn(api, 'refresh').mockRejectedValue(new Error('demo'));
    vi.spyOn(api, 'openSteamDownloads').mockRejectedValue(new Error('demo'));
    vi.spyOn(api, 'update').mockRejectedValue(new Error('timeout'));
    renderAt('/library', <TopBar overlay={false} onOpenSearch={() => undefined} />);

    await user.click(await screen.findByRole('button', { name: 'Actualiser' }));
    await vi.waitFor(() => expect(toasts).toEqual([demoMessage()]));

    await user.click(await screen.findByRole('button', { name: /Mises à jour : 3/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Mises à jour' });
    await user.click(within(dialog).getByRole('button', { name: 'Mettre à jour' }));
    await vi.waitFor(() => expect(toasts).toEqual([demoMessage(), GENERIC]));

    await user.click(within(dialog).getByRole('button', { name: 'Ouvrir les téléchargements Steam' }));
    await vi.waitFor(() => expect(toasts).toEqual([demoMessage(), GENERIC, demoMessage()]));
  });
});

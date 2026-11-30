// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dispatchPadAction, isGamepadNavSuspended } from '../../src/renderer/gamepad';
import Salon from '../../src/renderer/pages/Salon';

function renderSalon() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/salon']}>
        <Routes>
          <Route path="/salon" element={<Salon />} />
          <Route path="/" element={<div>Accueil</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Mode salon — HUD stats TV, test manette DualSense 100 % pilotable et rapport de problème TV', () => {
  it('affiche et masque le HUD stats TV (FPS, résolution, latence, Sunshine) via le Menu salon et F3', async () => {
    const user = userEvent.setup();
    renderSalon();

    expect(screen.queryByTestId('salon-hud')).toBeNull();

    await user.click(await screen.findByRole('button', { name: /Ouvrir le menu salon/i }));
    const menu = await screen.findByRole('dialog', { name: 'Menu rapide Salon' });
    await user.click(within(menu).getByRole('button', { name: /Stats TV en direct/i }));

    const hud = await screen.findByTestId('salon-hud');
    expect(within(hud).getByText(/FPS/)).toBeInTheDocument();
    expect(within(hud).getByText(/Latence/)).toBeInTheDocument();
    expect(within(hud).getByText(/Sunshine prêt/)).toBeInTheDocument();

    // F3 masque le HUD
    await user.keyboard('{F3}');
    expect(screen.queryByTestId('salon-hud')).toBeNull();
  });

  it('ouvre le Test manette avec libellés PlayStation (DualSense) SANS bloquer la navigation manette par défaut', async () => {
    const user = userEvent.setup();
    const openSearch = vi.fn();
    const fakeDualSense = {
      index: 0,
      id: 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)',
      connected: true,
      mapping: 'standard',
      axes: [0.01, -0.02, 0, 0],
      buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: i === 0, value: i === 0 ? 1 : 0 })),
    } as unknown as Gamepad;

    const orig = Object.getOwnPropertyDescriptor(navigator, 'getGamepads');
    Object.defineProperty(navigator, 'getGamepads', {
      configurable: true,
      value: () => [fakeDualSense],
    });
    try {
      renderSalon();

      expect(isGamepadNavSuspended()).toBe(false);
      await user.click(await screen.findByRole('button', { name: /Ouvrir le menu salon/i }));
      const menu = await screen.findByRole('dialog', { name: 'Menu rapide Salon' });
      await user.click(within(menu).getByRole('button', { name: /Test manette & latence/i }));

      const dialog = await screen.findByRole('dialog', { name: 'Test manette et latence' });
      // CRITIQUE : la navigation manette reste ACTIVE à l'ouverture (jamais coincé sur la télé !)
      expect(isGamepadNavSuspended()).toBe(false);
      expect(await within(dialog).findByText(/DualSense Wireless Controller/)).toBeInTheDocument();
      expect(within(dialog).getByText(/Mapping standard \(PlayStation\)/)).toBeInTheDocument();
      expect(within(dialog).getByText('✕')).toBeInTheDocument();
      expect(within(dialog).getByText('L1')).toBeInTheDocument();
      expect(within(dialog).getByTestId('reaction-box')).toBeInTheDocument();

      // Navigation manette entre les boutons du testeur fonctionne directement
      const firstFocused = document.activeElement;
      expect(dialog.contains(firstFocused)).toBe(true);
      act(() => dispatchPadAction('ArrowRight', openSearch));
      expect(document.activeElement).not.toBe(firstFocused);
      expect(dialog.contains(document.activeElement)).toBe(true);

      // Le Mode libre boutons suspend la navigation UNIQUEMENT sur demande explicite, et Échap le quitte
      await user.click(within(dialog).getByRole('button', { name: /Mode libre boutons/i }));
      expect(isGamepadNavSuspended()).toBe(true);
      expect(within(dialog).getByTestId('free-test-banner')).toBeInTheDocument();

      await user.keyboard('{Escape}');
      expect(isGamepadNavSuspended()).toBe(false);
      expect(screen.getByRole('dialog', { name: 'Test manette et latence' })).toBeInTheDocument();

      // Un second ○ / Échap ferme proprement le testeur
      await user.keyboard('{Escape}');
      expect(screen.queryByRole('dialog', { name: 'Test manette et latence' })).not.toBeInTheDocument();
      expect(isGamepadNavSuspended()).toBe(false);
    } finally {
      if (orig) Object.defineProperty(navigator, 'getGamepads', orig);
      else delete (navigator as unknown as { getGamepads?: unknown }).getGamepads;
    }
  });

  it('ouvre Signaler un problème en mode TV (sans champ clavier ni Explorateur) et enregistre un rapport', async () => {
    const user = userEvent.setup();
    renderSalon();

    await user.click(await screen.findByRole('button', { name: /Ouvrir le menu salon/i }));
    const menu = await screen.findByRole('dialog', { name: 'Menu rapide Salon' });
    await user.click(within(menu).getByRole('button', { name: /Signaler un problème/i }));

    const dialog = await screen.findByRole('dialog', { name: 'Signaler un problème et diagnostics' });
    // Mode TV : pas de champ texte PC ni bouton Explorateur Windows
    expect(within(dialog).queryByRole('textbox')).toBeNull();
    expect(within(dialog).queryByRole('button', { name: /Ouvrir le dossier/i })).toBeNull();

    await user.click(within(dialog).getByRole('button', { name: 'Manette / latence' }));
    await user.click(within(dialog).getByRole('button', { name: 'Capture instantanée' }));
    expect(await within(dialog).findByText(/Rapport sauvegardé \(/)).toBeInTheDocument();

    // Démarre un enregistrement continu → pastille REC · Arrêter dans le bandeau → arrête et sauvegarde
    await user.click(within(dialog).getByRole('button', { name: /Démarrer l'enregistrement/i }));
    const recBtn = await screen.findByRole('button', { name: /REC · Arrêter/i });
    await user.click(recBtn);

    const dialog2 = await screen.findByRole('dialog', { name: 'Signaler un problème et diagnostics' });
    await user.click(within(dialog2).getByRole('button', { name: /Arrêter et sauvegarder/i }));
    expect(await within(dialog2).findByText(/Rapport sauvegardé \(/)).toBeInTheDocument();
    expect(within(dialog2).getByText(/rapports sauvegardés sur le PC/i)).toBeInTheDocument();
  });
});

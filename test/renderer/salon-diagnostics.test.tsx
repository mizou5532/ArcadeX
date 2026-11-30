// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isGamepadNavSuspended } from '../../src/renderer/gamepad';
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

describe('Mode salon — HUD stats TV, test manette DualSense et rapport de problème', () => {
  it('affiche et masque le HUD stats TV (FPS, résolution, latence, Sunshine) via le bouton et F3', async () => {
    const user = userEvent.setup();
    renderSalon();

    expect(screen.queryByTestId('salon-hud')).toBeNull();

    const btn = await screen.findByRole('button', { name: 'Stats TV' });
    await user.click(btn);

    const hud = await screen.findByTestId('salon-hud');
    expect(within(hud).getByText(/FPS/)).toBeInTheDocument();
    expect(within(hud).getByText(/Latence/)).toBeInTheDocument();
    expect(within(hud).getByText(/Sunshine prêt/)).toBeInTheDocument();

    // F3 masque le HUD
    await user.keyboard('{F3}');
    expect(screen.queryByTestId('salon-hud')).toBeNull();
  });

  it('ouvre le Test manette avec libellés PlayStation (DualSense) et suspend la navigation manette', async () => {
    const user = userEvent.setup();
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
      await user.click(await screen.findByRole('button', { name: 'Test manette' }));

      const dialog = await screen.findByRole('dialog', { name: 'Test manette et latence' });
      expect(isGamepadNavSuspended()).toBe(true);
      expect(await within(dialog).findByText(/DualSense Wireless Controller/)).toBeInTheDocument();
      expect(within(dialog).getByText(/Mapping standard \(PlayStation\)/)).toBeInTheDocument();
      expect(within(dialog).getByText('✕')).toBeInTheDocument();
      expect(within(dialog).getByText('L1')).toBeInTheDocument();
      expect(within(dialog).getByTestId('reaction-box')).toBeInTheDocument();

      await user.click(within(dialog).getByRole('button', { name: 'Fermer le test manette' }));
      expect(isGamepadNavSuspended()).toBe(false);
    } finally {
      if (orig) Object.defineProperty(navigator, 'getGamepads', orig);
      else delete (navigator as unknown as { getGamepads?: unknown }).getGamepads;
    }
  });

  it('permet de capturer un rapport instantané et d’enregistrer un incident depuis Problème', async () => {
    const user = userEvent.setup();
    renderSalon();

    await user.click(await screen.findByRole('button', { name: 'Problème' }));
    const dialog = await screen.findByRole('dialog', { name: 'Signaler un problème et diagnostics' });

    await user.click(within(dialog).getByRole('button', { name: 'Manette / latence' }));
    await user.click(within(dialog).getByRole('button', { name: 'Capture instantanée' }));

    expect(await within(dialog).findByText(/Rapports enregistrés \(1\)/)).toBeInTheDocument();

    // Démarre un enregistrement continu puis l'arrête
    await user.click(within(dialog).getByRole('button', { name: /Démarrer l'enregistrement/ }));
    const recBtn = await screen.findByRole('button', { name: /REC · Problème/ });
    await user.click(recBtn);

    const dialog2 = await screen.findByRole('dialog', { name: 'Signaler un problème et diagnostics' });
    await user.click(within(dialog2).getByRole('button', { name: /Arrêter et sauvegarder/ }));
    expect(await within(dialog2).findByText(/Rapports enregistrés \(2\)/)).toBeInTheDocument();
  });
});

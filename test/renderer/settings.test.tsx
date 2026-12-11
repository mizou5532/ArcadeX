// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { SettingsView } from '@shared/types';
import { api } from '../../src/renderer/bridge';
import { Shell, preloadPages } from '../../src/renderer/App';
import Settings from '../../src/renderer/pages/Settings';

// Pages chargées à la demande (n° 19) : on les charge d'avance, comme l'appli au repos.
beforeAll(() => preloadPages());

function setup(initial = '/settings', initialSettings?: SettingsView) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (initialSettings) {
    vi.spyOn(api, 'getSettings').mockResolvedValue(initialSettings);
  }
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initial]}>
        <Routes>
          <Route path="/settings" element={<Settings />} />
          <Route path="/" element={<div data-testid="home">Accueil</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function LocationProbe() {
  const loc = useLocation();
  return <div data-testid="loc">{`${loc.pathname}${loc.search}`}</div>;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('page Réglages et premier lancement', () => {
  it('montre la carte « Autres plateformes » dans les réglages, pas à l’accueil', async () => {
    setup('/settings');
    expect(await screen.findByRole('heading', { name: 'Autres plateformes' })).toBeInTheDocument();
    cleanup();
    setup('/settings?welcome=1');
    await screen.findByRole('heading', { name: 'Bienvenue dans ArcadeX' });
    expect(screen.queryByRole('heading', { name: 'Autres plateformes' })).toBeNull();
  });

  it('soumet Steam et affiche le pseudo, et affiche une erreur sur bad-key', async () => {
    const user = userEvent.setup();
    const unconfigured: SettingsView = {
      steam: { configured: false, detectedSteamId: '76561198000000000' },
      epic: { loggedIn: false },
      igdb: { configured: false },
      demo: false,
    };

    const saveSpy = vi
      .spyOn(api, 'saveSteam')
      .mockRejectedValueOnce(new Error('bad-key'))
      .mockResolvedValueOnce({
        ...unconfigured,
        steam: { configured: true, steamId: '76561198000000000', personaName: 'Benj' },
      });

    setup('/settings?welcome=1', unconfigured);

    const profileInput = await screen.findByLabelText(/Profil Steam/i);
    await waitFor(() => expect(profileInput).toHaveValue('76561198000000000'));

    const keyInput = screen.getByLabelText(/Clé API/i);
    await user.type(keyInput, 'WRONG_KEY');
    await user.click(screen.getByRole('button', { name: /Enregistrer Steam/i }));

    expect(saveSpy).toHaveBeenCalledWith({ apiKey: 'WRONG_KEY', profile: '76561198000000000' });
    expect(await screen.findByText('Clé API refusée par Steam')).toBeInTheDocument();

    await user.clear(keyInput);
    await user.type(keyInput, 'GOOD_KEY');
    await user.click(screen.getByRole('button', { name: /Enregistrer Steam/i }));

    expect(await screen.findByText(/Benj/)).toBeInTheDocument();
  });

  it('coller un JSON Epic appelle api.epicLoginWithCode avec ce texte', async () => {
    const user = userEvent.setup();
    const unconfigured: SettingsView = {
      steam: { configured: false },
      epic: { loggedIn: false },
      igdb: { configured: false },
      demo: false,
    };
    const codeSpy = vi.spyOn(api, 'epicLoginWithCode').mockResolvedValue({
      ...unconfigured,
      epic: { loggedIn: true, displayName: 'EpicUser' },
    });

    setup('/settings', unconfigured);

    await screen.findByRole('button', { name: /Coller le code/i });
    await user.click(screen.getByRole('button', { name: /Coller le code/i }));

    const codeInput = screen.getByLabelText(/Code d’autorisation Epic/i);
    const payload = '{"authorizationCode":"abc"}';
    await user.click(codeInput);
    await user.paste(payload);
    await user.click(screen.getByRole('button', { name: /Valider le code/i }));

    expect(codeSpy).toHaveBeenCalledWith(payload);
    expect(await screen.findByText(/Connecté en tant que EpicUser/)).toBeInTheDocument();
  });

  it('redirige vers /settings?welcome=1 si rien n’est configuré et pas de démo', async () => {
    vi.spyOn(api, 'getSettings').mockResolvedValue({
      steam: { configured: false },
      epic: { loggedIn: false },
      igdb: { configured: false },
      demo: false,
    });

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/']}>
          <Shell />
          <LocationProbe />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('loc')).toHaveTextContent('/settings?welcome=1'));
  });
});

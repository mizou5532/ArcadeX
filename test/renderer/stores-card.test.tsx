// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { StoreStatus } from '@shared/types';
import { api } from '../../src/renderer/bridge';
import { StoresCard, storeStatusText } from '../../src/renderer/components/StoresCard';
import { demoMessage, onToast } from '../../src/renderer/toast';

const STATUS: StoreStatus[] = [
  { platform: 'xbox', enabled: true, detected: true, games: 2 },
  { platform: 'riot', enabled: true, detected: true, games: 1 },
  { platform: 'battlenet', enabled: true, detected: false, games: 0 },
  { platform: 'ubisoft', enabled: false, detected: false, games: 0 },
  { platform: 'ea', enabled: true, detected: true, games: 0 },
  { platform: 'gog', enabled: true, detected: true, games: 0, error: 'Impossible de lire les jeux GOG.' },
  { platform: 'amazon', enabled: true, detected: false, games: 0 },
  { platform: 'rockstar', enabled: true, detected: false, games: 0 },
  { platform: 'manual', enabled: true, detected: true, games: 0 },
];

let toasts: string[] = [];
let stopToasts: () => void = () => undefined;

function setup(status: StoreStatus[] = STATUS) {
  const getStatus = vi.spyOn(api, 'getStoreStatus').mockResolvedValue(status);
  toasts = [];
  stopToasts = onToast((m) => toasts.push(m));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <StoresCard />
    </QueryClientProvider>,
  );
  return { getStatus };
}

const row = (name: string) => screen.getByRole('listitem', { name });

afterEach(() => {
  stopToasts();
  cleanup();
  vi.restoreAllMocks();
});

describe('Réglages › Autres plateformes', () => {
  it('liste les 9 plateformes lues sur le PC avec leur état', async () => {
    setup();
    expect(await screen.findByRole('heading', { name: 'Autres plateformes' })).toBeInTheDocument();
    const items = await screen.findAllByRole('listitem');
    expect(items.map((li) => li.getAttribute('aria-label'))).toEqual([
      'Xbox', 'Riot Games', 'Battle.net', 'Ubisoft Connect', 'EA app', 'GOG', 'Amazon Games', 'Rockstar Games', 'Ajout manuel',
    ]);
    expect(within(row('Xbox')).getByText('2 jeux')).toBeInTheDocument();
    expect(within(row('Riot Games')).getByText('1 jeu')).toBeInTheDocument();
    expect(within(row('Battle.net')).getByText('Non détecté sur ce PC')).toBeInTheDocument();
    expect(within(row('Ubisoft Connect')).getByText('Désactivé')).toBeInTheDocument();
    expect(within(row('EA app')).getByText('Aucun jeu installé')).toBeInTheDocument();
    expect(within(row('GOG')).getByText('Impossible de lire les jeux GOG.')).toBeInTheDocument();
    expect(within(row('Ajout manuel')).getByText('Aucun jeu ajouté')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Xbox' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('switch', { name: 'Ubisoft Connect' })).toHaveAttribute('aria-checked', 'false');
  });

  it('dit « ce Mac » sur un Mac', async () => {
    vi.spyOn(api, 'platform').mockReturnValue('darwin');
    setup();
    // Battle.net existe sur Mac : « non détecté » ; Amazon et Rockstar n'ont pas de version Mac.
    expect(await screen.findAllByText('Non détecté sur ce Mac')).toHaveLength(1);
    expect(screen.getAllByText('Windows seulement pour l’instant')).toHaveLength(2);
  });

  it('coupe une plateforme et affiche le nouvel état', async () => {
    setup();
    const off = STATUS.map((s) => (s.platform === 'xbox' ? { ...s, enabled: false, detected: false, games: 0 } : s));
    let finish: (s: StoreStatus[]) => void = () => undefined;
    const set = vi.spyOn(api, 'setStoreEnabled').mockImplementation(() => new Promise((r) => (finish = r)));
    await userEvent.click(await screen.findByRole('switch', { name: 'Xbox' }));
    expect(set).toHaveBeenCalledWith('xbox', false);
    // Pendant l'actualisation, l'interrupteur ne se clique pas deux fois.
    expect(screen.getByRole('switch', { name: 'Xbox' })).toBeDisabled();
    finish(off);
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Xbox' })).toHaveAttribute('aria-checked', 'false'));
    expect(within(row('Xbox')).getByText('Désactivé')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Xbox' })).toBeEnabled();
  });

  it('rallume une plateforme coupée', async () => {
    setup();
    const set = vi.spyOn(api, 'setStoreEnabled').mockResolvedValue(STATUS);
    await userEvent.click(await screen.findByRole('switch', { name: 'Ubisoft Connect' }));
    expect(set).toHaveBeenCalledWith('ubisoft', true);
  });

  it('explique un changement refusé', async () => {
    setup();
    vi.spyOn(api, 'setStoreEnabled').mockRejectedValue(new Error('demo'));
    await userEvent.click(await screen.findByRole('switch', { name: 'Riot Games' }));
    await waitFor(() => expect(toasts).toEqual([demoMessage()]));
    expect(screen.getByRole('switch', { name: 'Riot Games' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('switch', { name: 'Riot Games' })).toBeEnabled();
  });

  it('ajoute un jeu choisi sur le disque, avec le nom proposé puis corrigé', async () => {
    const { getStatus } = setup();
    vi.spyOn(api, 'chooseManualGame').mockResolvedValue({ path: 'D:\\Jeux\\Celeste\\Celeste.exe', title: 'Celeste' });
    const add = vi.spyOn(api, 'addManualGame').mockResolvedValue();
    await userEvent.click(await screen.findByRole('button', { name: 'Ajouter un jeu…' }));
    const name = await screen.findByRole('textbox', { name: 'Nom du jeu' });
    expect(name).toHaveValue('Celeste');
    expect(name).toHaveAttribute('maxlength', '200');
    expect(screen.getByText('D:\\Jeux\\Celeste\\Celeste.exe')).toBeInTheDocument();
    await userEvent.clear(name);
    expect(screen.getByRole('button', { name: 'Ajouter' })).toBeDisabled();
    await userEvent.type(name, '  Celeste (itch.io) ');
    const calls = getStatus.mock.calls.length;
    await userEvent.click(screen.getByRole('button', { name: 'Ajouter' }));
    expect(add).toHaveBeenCalledWith({ title: 'Celeste (itch.io)', path: 'D:\\Jeux\\Celeste\\Celeste.exe' });
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Nom du jeu' })).toBeNull());
    expect(toasts).toEqual(['« Celeste (itch.io) » a été ajouté à ta bibliothèque.']);
    await waitFor(() => expect(getStatus.mock.calls.length).toBeGreaterThan(calls));
  });

  it('ne change rien quand le choix du fichier est annulé', async () => {
    setup();
    const choose = vi.spyOn(api, 'chooseManualGame').mockResolvedValue(null);
    await userEvent.click(await screen.findByRole('button', { name: 'Ajouter un jeu…' }));
    await waitFor(() => expect(choose).toHaveBeenCalled());
    expect(screen.queryByRole('textbox', { name: 'Nom du jeu' })).toBeNull();
    expect(toasts).toEqual([]);
  });

  it('laisse annuler l’ajout', async () => {
    setup();
    vi.spyOn(api, 'chooseManualGame').mockResolvedValue({ path: 'D:\\Jeux\\Celeste\\Celeste.exe', title: 'Celeste' });
    const add = vi.spyOn(api, 'addManualGame');
    await userEvent.click(await screen.findByRole('button', { name: 'Ajouter un jeu…' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Annuler' }));
    expect(screen.queryByRole('textbox', { name: 'Nom du jeu' })).toBeNull();
    expect(add).not.toHaveBeenCalled();
  });

  it('explique un fichier refusé et garde le formulaire', async () => {
    setup();
    vi.spyOn(api, 'chooseManualGame').mockResolvedValue({ path: 'D:\\Jeux\\Celeste\\Celeste.exe', title: 'Celeste' });
    vi.spyOn(api, 'addManualGame').mockRejectedValue(new Error('manual-path-refused'));
    await userEvent.click(await screen.findByRole('button', { name: 'Ajouter un jeu…' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Ajouter' }));
    await waitFor(() => expect(toasts).toEqual(['Ce fichier ne peut pas être ajouté : choisis un programme, un raccourci ou une application.']));
    expect(screen.getByRole('textbox', { name: 'Nom du jeu' })).toHaveValue('Celeste');
    expect(screen.getByRole('button', { name: 'Ajouter' })).toBeEnabled();
  });

  it('explique un sélecteur de fichier refusé', async () => {
    setup();
    vi.spyOn(api, 'chooseManualGame').mockRejectedValue(new Error('demo'));
    await userEvent.click(await screen.findByRole('button', { name: 'Ajouter un jeu…' }));
    await waitFor(() => expect(toasts).toEqual([demoMessage()]));
  });
});

describe('storeStatusText on a Mac', () => {
  const off = (platform: StoreStatus['platform']): StoreStatus => ({ platform, enabled: true, detected: false, games: 0 });
  it('explains Windows-only launchers instead of saying "not found"', () => {
    expect(storeStatusText(off('ubisoft'), 'ce Mac', true)).toBe('Windows seulement pour l’instant');
    expect(storeStatusText(off('rockstar'), 'ce Mac', true)).toBe('Windows seulement pour l’instant');
    expect(storeStatusText(off('xbox'), 'ce Mac', true)).toMatch(/Windows seulement.*compte Xbox/);
  });
  it('keeps "not found" for launchers that exist on Mac, and on Windows', () => {
    expect(storeStatusText(off('gog'), 'ce Mac', true)).toBe('Non détecté sur ce Mac');
    expect(storeStatusText(off('battlenet'), 'ce Mac', true)).toBe('Non détecté sur ce Mac');
    expect(storeStatusText(off('ubisoft'), 'ce PC', false)).toBe('Non détecté sur ce PC');
  });
  it('shows the game count when the Xbox account brings games on a Mac', () => {
    expect(storeStatusText({ ...off('xbox'), games: 3 }, 'ce Mac', true)).toBe('3 jeux');
  });
});

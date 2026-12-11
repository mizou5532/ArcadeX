// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { DEMO_GAMES } from '@shared/demo';
import { GameSavesCard } from '../../src/renderer/components/GameSavesCard';
import { api } from '../../src/renderer/bridge';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function renderCard() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const game = DEMO_GAMES.find((g) => g.id === 'steam:367520')!;
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <GameSavesCard game={game} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('GameSavesCard (n° 75)', () => {
  it('affiche les sauvegardes, crée un backup en 1 clic et confirme la restauration', async () => {
    const user = userEvent.setup();
    renderCard();

    // Attend le chargement des 2 backups démo de Hollow Knight
    expect(await screen.findByText('2 copies')).toBeInTheDocument();
    expect(screen.getByText(/Détecté auto/)).toBeInTheDocument();

    // Sauvegarder maintenant -> passe à 3 copies
    await user.click(screen.getByRole('button', { name: /Sauvegarder maintenant/i }));
    await waitFor(() => expect(screen.getByText('3 copies')).toBeInTheDocument());

    // Cliquer Restaurer demande confirmation, puis crée la copie de sécurité auto -> 4 copies
    const restoreBtns = screen.getAllByRole('button', { name: /Restaurer la sauvegarde/i });
    await user.click(restoreBtns[0]);
    expect(screen.getByText(/Copie de sécurité auto créée avant restauration/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Confirmer' }));
    await waitFor(() => expect(screen.getByText('4 copies')).toBeInTheDocument());
  });

  it('signale une copie incomplète et demande une confirmation explicite avant de la restaurer (n° 11)', async () => {
    const user = userEvent.setup();
    const base = {
      gameId: 'steam:367520',
      backupRoot: 'D:\\Backups',
      savePath: 'C:\\Saves\\HK',
      detectedPath: 'C:\\Saves\\HK',
      customPath: null,
      sourceExists: true,
    };
    vi.spyOn(api, 'getGameSaves').mockResolvedValue({
      ...base,
      backups: [
        { id: '2026-11-28_21-15-00', createdAt: '2026-11-28T21:15:00.000Z', sizeBytes: 10, fileCount: 1 },
        { id: '2026-12-01_10-00-00', createdAt: '2026-12-01T10:00:00.000Z', sizeBytes: 1, fileCount: 1, incomplete: true },
      ],
    });
    const restore = vi.spyOn(api, 'restoreGameSaves').mockResolvedValue({ ...base, backups: [] });
    renderCard();
    expect(await screen.findByText('Incomplète')).toBeInTheDocument();
    const restoreBtns = screen.getAllByRole('button', { name: /Restaurer la sauvegarde/i });
    await user.click(restoreBtns[1]);
    expect(screen.getByText(/incomplète.*des fichiers peuvent manquer/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Restaurer quand même' }));
    await waitFor(() => expect(restore).toHaveBeenCalledWith('steam:367520', '2026-12-01_10-00-00', { allowIncomplete: true }));
  });

  it('demande où restaurer quand le dossier du jeu est inconnu sur ce PC (n° 12)', async () => {
    const user = userEvent.setup();
    const unknown = {
      gameId: 'steam:367520',
      backupRoot: 'D:\\Backups',
      savePath: null,
      detectedPath: null,
      customPath: null,
      sourceExists: false,
      backups: [{ id: '2026-11-28_21-15-00', createdAt: '2026-11-28T21:15:00.000Z', sizeBytes: 10, fileCount: 1, sourcePath: 'E:\\Autre PC\\HK' }],
    };
    vi.spyOn(api, 'getGameSaves').mockResolvedValue(unknown);
    const choose = vi
      .spyOn(api, 'chooseGameSavePath')
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ ...unknown, savePath: 'C:\\Saves\\HK', customPath: 'C:\\Saves\\HK', sourceExists: true });
    const restore = vi.spyOn(api, 'restoreGameSaves').mockResolvedValue({ ...unknown, savePath: 'C:\\Saves\\HK', customPath: 'C:\\Saves\\HK', sourceExists: true });
    renderCard();
    await user.click(await screen.findByRole('button', { name: /Restaurer la sauvegarde/i }));
    expect(screen.getByText(/Choisis d’abord le dossier/i)).toBeInTheDocument();

    // Fenêtre fermée sans choix : rien n'est restauré.
    await user.click(screen.getByRole('button', { name: 'Choisir le dossier et restaurer' }));
    await waitFor(() => expect(choose).toHaveBeenCalledTimes(1));
    expect(restore).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: /Restaurer la sauvegarde/i }));
    await user.click(screen.getByRole('button', { name: 'Choisir le dossier et restaurer' }));
    await waitFor(() => expect(restore).toHaveBeenCalledWith('steam:367520', '2026-11-28_21-15-00'));
  });
});

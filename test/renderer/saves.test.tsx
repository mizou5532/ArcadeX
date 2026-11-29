// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { DEMO_GAMES } from '@shared/demo';
import { GameSavesCard } from '../../src/renderer/components/GameSavesCard';

afterEach(cleanup);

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
});

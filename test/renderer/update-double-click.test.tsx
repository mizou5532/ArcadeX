// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { DEMO_GAMES } from '@shared/demo';
import type { Game, UpdateRequestResult } from '@shared/types';
import { api } from '../../src/renderer/bridge';
import { useAction } from '../../src/renderer/hooks';
import { Hero } from '../../src/renderer/components/Hero';
import { UpdatesPanel } from '../../src/renderer/components/UpdatesPanel';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const g = (id: string, update: Game['update']): Game => ({
  id, platform: 'steam', platformId: id.split(':')[1], title: `Jeu ${id}`, installed: true, playtimeMinutes: 0, lastPlayed: null, achievements: null,
  art: {}, meta: null, collections: [], favorite: false, update,
});

/** Demande qui reste en cours tant que le test ne la termine pas. */
function pendingUpdate() {
  const resolvers: Array<(r: UpdateRequestResult | void) => void> = [];
  const spy = vi.spyOn(api, 'update').mockImplementation(() => new Promise((r) => resolvers.push(r)));
  return { spy, finishAll: () => resolvers.splice(0).forEach((r) => r()) };
}

describe('double clic sur « Mettre à jour » (#8)', () => {
  it('le panneau n’envoie qu’une demande par jeu et grise le bouton tant qu’elle est en cours', async () => {
    const { spy, finishAll } = pendingUpdate();
    render(<UpdatesPanel onClose={() => undefined} games={[g('steam:2', { status: 'available' }), g('steam:3', { status: 'available' })]} />);
    const btn = screen.getAllByRole('button', { name: 'Mettre à jour' })[0];
    fireEvent.click(btn);
    fireEvent.click(btn);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('button', { name: 'En attente de Steam' })).toBeDisabled();

    // « Tout mettre à jour » pendant ce temps : le jeu déjà demandé n'est pas renvoyé, et un 2e clic ne relance rien.
    const all = screen.getByRole('button', { name: 'Tout mettre à jour (2)' });
    fireEvent.click(all);
    fireEvent.click(all);
    await act(async () => undefined);
    expect(spy.mock.calls.map((c) => c[0])).toEqual(['steam:2', 'steam:3']);
    await act(async () => finishAll());
  });

  it('la fiche du jeu n’envoie qu’une demande et grise son bouton tant qu’elle est en cours', async () => {
    const { spy, finishAll } = pendingUpdate();
    const game: Game = { ...DEMO_GAMES[0], platform: 'steam', installed: true, update: { status: 'available' } };
    const { result } = renderHook(() => useAction());
    render(<Hero game={game} variant="detail" onAction={(_, x) => void result.current.update(x.id)} />);
    const btn = screen.getByRole('button', { name: /Mettre à jour/ });
    fireEvent.click(btn);
    fireEvent.click(btn);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('button', { name: /Mettre à jour/ })).toBeDisabled();
    await act(async () => finishAll());
    expect(screen.getByRole('button', { name: /Mettre à jour/ })).not.toBeDisabled();
  });
});

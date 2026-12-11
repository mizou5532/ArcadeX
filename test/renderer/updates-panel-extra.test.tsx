// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Game } from '../../src/shared/types';
import { api } from '../../src/renderer/bridge';
import { UpdatesPanel, speedAndEta } from '../../src/renderer/components/UpdatesPanel';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const g = (id: string, update: Game['update'], platform: Game['platform'] = 'steam'): Game => ({
  id, platform, platformId: id.split(':')[1], title: `Jeu ${id}`, installed: true, playtimeMinutes: 0, lastPlayed: null, achievements: null,
  art: {}, meta: null, collections: [], favorite: false, update,
});

describe('mises à jour (n° 67, 68)', () => {
  it('affiche vitesse et temps restant', () => {
    expect(speedAndEta({ status: 'downloading', bytesDone: 0, bytesTotal: 600_000_000, bytesPerSecond: 10_000_000 })).toMatch(/\/s · 1 min$/);
    expect(speedAndEta({ status: 'downloading' })).toBeNull();
  });

  it('montre l’étape en cours et lance toutes les mises à jour Steam', async () => {
    const user = userEvent.setup();
    const update = vi.spyOn(api, 'update').mockResolvedValue();
    render(
      <UpdatesPanel
        onClose={() => undefined}
        games={[
          g('steam:1', { status: 'downloading', phase: 'installing', bytesDone: 30, bytesTotal: 60 }),
          g('steam:2', { status: 'available' }),
          g('steam:3', { status: 'available' }),
          g('epic:A', { status: 'available' }, 'epic'),
        ]}
      />,
    );
    expect(screen.getByText('Installation · 50 %')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Tout mettre à jour (2)' }));
    expect(update.mock.calls.map((c) => c[0])).toEqual(['steam:2', 'steam:3']);
  });

  it('montre la vérification estimée, une barre animée sans taille connue et les mises à jour terminées', () => {
    const justNow = new Date(Date.now() - 2 * 60_000).toISOString();
    const old = new Date(Date.now() - 60 * 60_000).toISOString();
    render(
      <UpdatesPanel
        onClose={() => undefined}
        games={[
          g('steam:730', { status: 'downloading', phase: 'verifying', bytesDone: 15, bytesTotal: 100 }),
          g('steam:440', { status: 'downloading', phase: 'preallocating' }),
          g('steam:570', { status: 'downloading', phase: 'downloading', bytesDone: 5_000_000 }),
          g('steam:10', { status: 'up-to-date', finishedAt: justNow }),
          g('steam:20', { status: 'up-to-date', finishedAt: old }),
        ]}
      />,
    );
    expect(screen.getByText('Vérification · 15 %')).toBeInTheDocument();
    expect(screen.getByText(/^≈ /)).toBeInTheDocument();
    expect(screen.getByText('Préparation')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Progression de Jeu steam:440' })).not.toHaveAttribute('aria-valuenow');
    expect(screen.getByText(/téléchargés$/)).toBeInTheDocument();
    expect(screen.getByText('TERMINÉES')).toBeInTheDocument();
    expect(screen.getAllByText('Jeu steam:10').length).toBeGreaterThan(0);
    expect(screen.getByText(/Terminée · il y a 2 min/)).toBeInTheDocument();
    expect(screen.queryAllByText('Jeu steam:20')).toHaveLength(0);
  });

  it('garde les mises à jour terminées visibles quand tout est à jour', () => {
    render(<UpdatesPanel onClose={() => undefined} games={[g('steam:10', { status: 'up-to-date', finishedAt: new Date().toISOString() })]} />);
    expect(screen.getByText('Tous tes jeux sont à jour ✓')).toBeInTheDocument();
    expect(screen.getAllByText('Jeu steam:10').length).toBeGreaterThan(0);
    expect(screen.getByText(/Terminée · à l'instant/)).toBeInTheDocument();
  });

  it('affiche les KPI réseau/pic/disque, le graphique en direct et toutes les commandes de contrôle', async () => {
    const user = userEvent.setup();
    const pauseSpy = vi.spyOn(api, 'pauseUpdate').mockResolvedValue();
    const resumeSpy = vi.spyOn(api, 'resumeUpdate').mockResolvedValue();
    const prioSpy = vi.spyOn(api, 'prioritizeUpdate').mockResolvedValue();
    const moveSpy = vi.spyOn(api, 'moveUpdateInQueue').mockResolvedValue();
    const removeSpy = vi.spyOn(api, 'removeUpdateFromQueue').mockResolvedValue();
    const pauseAllSpy = vi.spyOn(api, 'pauseAllUpdates').mockResolvedValue();
    const resumeAllSpy = vi.spyOn(api, 'resumeAllUpdates').mockResolvedValue();
    const throttleSpy = vi.spyOn(api, 'setDownloadThrottling').mockResolvedValue();
    const launchSpy = vi.spyOn(api, 'setLaunchOnUpdateComplete').mockResolvedValue();
    const clearSpy = vi.spyOn(api, 'clearFinishedUpdates').mockResolvedValue();
    const playSpy = vi.spyOn(api, 'play').mockResolvedValue();

    render(
      <UpdatesPanel
        onClose={() => undefined}
        downloads={{
          mode: 'cef',
          cefMarkerPresent: true,
          allPaused: false,
          throttlingSuspended: false,
          activeGameId: 'steam:960090',
          networkBytesPerSecond: 42_000_000,
          peakNetworkBytesPerSecond: 58_000_000,
          diskBytesPerSecond: 75_000_000,
          sessionDownloadedBytes: 2_500_000_000,
          history: [
            { t: 1000, net: 20_000_000, disk: 30_000_000 },
            { t: 2500, net: 42_000_000, disk: 75_000_000 },
          ],
        }}
        games={[
          g('steam:960090', {
            status: 'downloading',
            phase: 'downloading',
            bytesDone: 650_000_000,
            bytesTotal: 1_300_000_000,
            stagedBytes: 300_000_000,
            stageTotal: 1_500_000_000,
            bytesPerSecond: 42_000_000,
            peakBytesPerSecond: 58_000_000,
            diskBytesPerSecond: 75_000_000,
            etaSeconds: 15,
            lanPeer: 'SALON-PC',
            queuePosition: 0,
            source: 'cef',
          }),
          g('steam:2767030', { status: 'queued', queuePosition: 1, bytesTotal: 2_800_000_000, source: 'cef' }),
          g('steam:440', { status: 'paused', bytesDone: 100_000_000, bytesTotal: 500_000_000, error: "Steam n'a pas démarré la mise à jour" }),
          g('steam:570', { status: 'available', bytesTotal: 1_100_000_000, scheduledAt: new Date(Date.now() + 86_400_000).toISOString() }),
          g('steam:10', { status: 'up-to-date', finishedAt: new Date().toISOString() }),
        ]}
      />,
    );

    // Badge mode direct + KPIs + graphique SVG
    expect(screen.getByText('Contrôle direct')).toBeInTheDocument();
    expect(screen.getByText('RÉSEAU')).toBeInTheDocument();
    expect(screen.getByText('PIC')).toBeInTheDocument();
    expect(screen.getByText('DISQUE')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Graphique des débits réseau et disque' })).toBeInTheDocument();
    expect(screen.getByText(/LAN · SALON-PC/)).toBeInTheDocument();
    expect(screen.getByText(/Disque 20 %/)).toBeInTheDocument();
    expect(screen.getByText(/Planifiée :/)).toBeInTheDocument();
    expect(screen.getByText(/à télécharger/)).toBeInTheDocument();

    // Commandes globales
    await user.click(screen.getByRole('button', { name: /Débrider/ }));
    expect(throttleSpy).toHaveBeenCalledWith(true);
    await user.click(screen.getByRole('button', { name: /Pause tout/ }));
    expect(pauseAllSpy).toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: /Reprendre tout/ }));
    expect(resumeAllSpy).toHaveBeenCalled();

    // Commandes par jeu
    await user.click(screen.getByRole('button', { name: 'Mettre en pause Jeu steam:960090' }));
    expect(pauseSpy).toHaveBeenCalledWith('steam:960090');
    await user.click(screen.getByRole('button', { name: 'Lancer Jeu steam:960090 à la fin' }));
    expect(launchSpy).toHaveBeenCalledWith('steam:960090');
    await user.click(screen.getByRole('button', { name: 'Prioriser Jeu steam:2767030' }));
    expect(prioSpy).toHaveBeenCalledWith('steam:2767030');
    await user.click(screen.getByRole('button', { name: 'Monter Jeu steam:2767030 dans la file' }));
    expect(moveSpy).toHaveBeenCalledWith('steam:2767030', 'up');
    await user.click(screen.getByRole('button', { name: 'Retirer Jeu steam:2767030 de la file' }));
    expect(removeSpy).toHaveBeenCalledWith('steam:2767030');
    await user.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(resumeSpy).toHaveBeenCalledWith('steam:440');

    // Terminées : Effacer + Jouer
    await user.click(screen.getByRole('button', { name: /Effacer/ }));
    expect(clearSpy).toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Jouer à Jeu steam:10' }));
    expect(playSpy).toHaveBeenCalledWith('steam:10');
  });

  it('propose le bouton 1-clic pour activer le contrôle direct Steam en mode standard', async () => {
    const user = userEvent.setup();
    const directSpy = vi.spyOn(api, 'setSteamDirectControl').mockResolvedValue({ cefMarkerPresent: true, connected: true });
    render(
      <UpdatesPanel
        onClose={() => undefined}
        downloads={{
          mode: 'fallback',
          cefMarkerPresent: false,
          allPaused: false,
          throttlingSuspended: false,
          networkBytesPerSecond: 0,
          peakNetworkBytesPerSecond: 0,
          diskBytesPerSecond: 0,
          sessionDownloadedBytes: 0,
          history: [],
        }}
        games={[g('steam:960090', { status: 'available' })]}
      />,
    );
    expect(screen.getByText('Standard')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Activer' }));
    expect(directSpy).toHaveBeenCalledWith(true, true);
  });

  it('n’affiche jamais « lancées » quand Steam refuse (tout refus, partiel, unitaire) et montre l’erreur + Réessayer', async () => {
    const user = userEvent.setup();
    const { onToast } = await import('../../src/renderer/toast');
    const toasts: string[] = [];
    const off = onToast((m) => toasts.push(m));
    try {
      // 1) Tout refusé : aucun faux succès
      const updateAllRefused = vi.spyOn(api, 'update').mockResolvedValue({
        gameId: 'steam:2',
        status: 'refused-scheduled',
        error: 'Steam a gardé cette mise à jour en planification (prévue le 10 déc. 01:41)',
      });
      const { unmount } = render(
        <UpdatesPanel
          onClose={() => undefined}
          games={[
            g('steam:2', { status: 'available', scheduledAt: '2026-12-10T01:41:00Z' }),
            g('steam:3', { status: 'available', scheduledAt: '2026-12-20T02:32:00Z' }),
          ]}
        />,
      );
      await user.click(screen.getByRole('button', { name: 'Tout mettre à jour (2)' }));
      expect(updateAllRefused).toHaveBeenCalledTimes(2);
      expect(toasts.at(-1)).toBe('Aucune mise à jour démarrée : Steam les a gardées en planification');
      expect(toasts.some((m) => /mises à jour lancées/.test(m))).toBe(false);
      unmount();

      // 2) Partiel : 1 confirmée, 1 refusée
      toasts.length = 0;
      vi.spyOn(api, 'update')
        .mockResolvedValueOnce({ gameId: 'steam:2', status: 'started', tier: 1 })
        .mockResolvedValueOnce({ gameId: 'steam:3', status: 'refused-scheduled', error: 'Steam a gardé cette mise à jour en planification' });
      const r2 = render(
        <UpdatesPanel
          onClose={() => undefined}
          games={[
            g('steam:2', { status: 'available' }),
            g('steam:3', { status: 'available' }),
          ]}
        />,
      );
      await user.click(screen.getByRole('button', { name: 'Tout mettre à jour (2)' }));
      expect(toasts.at(-1)).toBe('1 mise à jour lancée, 1 gardée en planification par Steam');
      r2.unmount();

      // 3) Bouton unitaire + jeu disponible portant une erreur de refus persistante
      toasts.length = 0;
      const retrySpy = vi.spyOn(api, 'update').mockResolvedValue({
        gameId: 'steam:2',
        status: 'refused-paused',
        error: 'Téléchargements en pause dans Steam',
      });
      render(
        <UpdatesPanel
          onClose={() => undefined}
          games={[
            g('steam:2', {
              status: 'available',
              scheduledAt: '2026-12-10T01:41:00Z',
              error: 'Steam a gardé cette mise à jour en planification (prévue le 10 déc. 01:41)',
            }),
          ]}
        />,
      );
      expect(screen.getByText(/Steam a gardé cette mise à jour en planification/)).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Réessayer' }));
      expect(retrySpy).toHaveBeenCalledWith('steam:2');
      expect(toasts.at(-1)).toBe('Téléchargements en pause dans Steam');
    } finally {
      off();
    }
  });

  it('propose « Vérifier les fichiers du jeu (long) » seulement quand c’est nécessaire, et ne l’envoie que sur ce clic', async () => {
    const user = userEvent.setup();
    const { onToast } = await import('../../src/renderer/toast');
    const toasts: string[] = [];
    const off = onToast((m) => toasts.push(m));
    try {
      const update = vi.spyOn(api, 'update').mockResolvedValue();
      const verify = vi.spyOn(api, 'verifySteamFiles').mockResolvedValue({ gameId: 'steam:2', status: 'verify-sent', tier: 3 });
      render(
        <UpdatesPanel
          onClose={() => undefined}
          games={[
            g('steam:2', { status: 'available', error: "Steam n'a pas démarré la mise à jour", verifyNeeded: true }),
            g('steam:3', { status: 'available', error: 'En attente : un jeu est en cours' }),
          ]}
        />,
      );
      // Un seul bouton : le jeu bloqué par une partie en cours n'en a pas.
      const btns = screen.getAllByRole('button', { name: 'Vérifier les fichiers du jeu (long)' });
      expect(btns).toHaveLength(1);
      expect(screen.getByText('Steam relit tous les fichiers du jeu : 10 à 30 min d’activité disque.')).toBeInTheDocument();
      expect(screen.getByText('En attente : un jeu est en cours')).toBeInTheDocument();
      expect(verify).not.toHaveBeenCalled();
      await user.click(btns[0]);
      expect(verify).toHaveBeenCalledWith('steam:2');
      expect(update).not.toHaveBeenCalled();
      expect(toasts.at(-1)).toBe('Vérification des fichiers demandée à Steam : suivi dans le panneau');
    } finally {
      off();
    }
  });

  it('#9 — compte à part les mises à jour lancées et celles en file d’attente (jamais « lancées » pour une file)', async () => {
    const user = userEvent.setup();
    const { onToast } = await import('../../src/renderer/toast');
    const toasts: string[] = [];
    const off = onToast((m) => toasts.push(m));
    try {
      vi.spyOn(api, 'update')
        .mockResolvedValueOnce({ gameId: 'steam:2', status: 'started', tier: 1 })
        .mockResolvedValueOnce({ gameId: 'steam:3', status: 'queued-verified', tier: 1 });
      const r = render(<UpdatesPanel onClose={() => undefined} games={[g('steam:2', { status: 'available' }), g('steam:3', { status: 'available' })]} />);
      await user.click(screen.getByRole('button', { name: 'Tout mettre à jour (2)' }));
      expect(toasts.at(-1)).toBe('1 lancée, 1 en file d’attente');
      r.unmount();

      toasts.length = 0;
      vi.spyOn(api, 'update').mockResolvedValue({ gameId: 'steam:2', status: 'queued-verified', tier: 1 });
      render(<UpdatesPanel onClose={() => undefined} games={[g('steam:2', { status: 'available' }), g('steam:3', { status: 'available' })]} />);
      await user.click(screen.getByRole('button', { name: 'Tout mettre à jour (2)' }));
      expect(toasts.at(-1)).toBe('2 mises à jour en file d’attente');
      expect(toasts.some((m) => /lancées?/.test(m))).toBe(false);
    } finally {
      off();
    }
  });

  it('C6 — tant que Steam n’a pas confirmé, affiche « En attente de Steam » et non « Vérification »', () => {
    render(<UpdatesPanel onClose={() => undefined} games={[g('steam:2', { status: 'queued', phase: 'starting', queuePosition: 0 })]} />);
    expect(screen.getByText('En attente de Steam')).toBeInTheDocument();
    expect(screen.queryByText(/Vérification/)).toBeNull();
  });
});

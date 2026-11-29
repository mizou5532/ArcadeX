// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DEFAULT_STATS_LAYOUT, moveStatsBlock, normalizeStatsLayout, resetStatsLayoutStore } from '../../src/renderer/stats-layout';
import Stats from '../../src/renderer/pages/Stats';

afterEach(() => {
  cleanup();
  localStorage.clear();
  resetStatsLayoutStore();
});

describe('stats personnalisables (n° 57)', () => {
  it('insère un bloc d’une nouvelle version à sa place par défaut', () => {
    const l = normalizeStatsLayout([{ id: 'top' }, { id: 'kpis', visible: false }]);
    expect(l[0]).toEqual({ id: 'top', visible: true });
    expect(l[1].id).toBe('years'); // suit « top » comme dans l'ordre par défaut
    const k = l.findIndex((p) => p.id === 'kpis');
    expect(l[k]).toEqual({ id: 'kpis', visible: false });
    expect(l[k + 1].id).toBe('calendar');
    expect(l).toHaveLength(DEFAULT_STATS_LAYOUT.length);
    expect(moveStatsBlock(DEFAULT_STATS_LAYOUT, 'kpis', -1)).toBe(DEFAULT_STATS_LAYOUT);
  });

  it('masque et déplace un bloc depuis « Personnaliser »', async () => {
    const user = userEvent.setup();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <Stats />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByRole('region', { name: 'Heures par genre' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Personnaliser' }));
    const dialog = screen.getByRole('dialog', { name: 'Personnaliser les stats' });
    await user.click(within(dialog).getByRole('checkbox', { name: 'Heures par genre' }));
    await user.click(within(dialog).getByRole('button', { name: 'Monter : Tes 10 jeux les plus joués' }));
    await user.click(within(dialog).getByRole('button', { name: 'Monter : Tes 10 jeux les plus joués' }));
    await user.click(within(dialog).getByRole('button', { name: 'Fermer' }));
    expect(screen.queryByRole('region', { name: 'Heures par genre' })).toBeNull();
    const order = [...document.querySelectorAll('[data-block]')].map((e) => e.getAttribute('data-block'));
    expect(order.indexOf('top')).toBeLessThan(order.indexOf('platforms'));
  });
});

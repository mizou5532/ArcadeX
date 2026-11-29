// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '../../src/renderer/bridge';
import { applyAppearance, DEFAULT_APPEARANCE, resetAppearanceStore } from '../../src/renderer/appearance';
import Settings from '../../src/renderer/pages/Settings';

afterEach(() => {
  cleanup();
  localStorage.clear();
  resetAppearanceStore();
  vi.restoreAllMocks();
  delete (window as { steammm?: unknown }).steammm;
  delete document.documentElement.dataset.glass;
});

describe('effet de verre Windows 11 (n° 39)', () => {
  it('pose data-glass et demande la matière à Windows seulement si elle est prise en charge', () => {
    const setWindowMaterial = vi.fn();
    (window as { steammm?: unknown }).steammm = { windowMaterialSupported: () => true, setWindowMaterial };
    applyAppearance({ ...DEFAULT_APPEARANCE, glass: 'mica', theme: 'clair' });
    expect(document.documentElement.dataset.glass).toBe('mica');
    expect(setWindowMaterial).toHaveBeenLastCalledWith('mica', false);
    applyAppearance({ ...DEFAULT_APPEARANCE, glass: 'mica', theme: 'brume' });
    expect(setWindowMaterial).toHaveBeenLastCalledWith('mica', false);
    applyAppearance({ ...DEFAULT_APPEARANCE, glass: 'off' });
    expect(document.documentElement.dataset.glass).toBeUndefined();
    expect(setWindowMaterial).toHaveBeenLastCalledWith('off', true);

    (window as { steammm?: unknown }).steammm = { windowMaterialSupported: () => false, setWindowMaterial };
    applyAppearance({ ...DEFAULT_APPEARANCE, glass: 'acrylic' });
    expect(document.documentElement.dataset.glass).toBeUndefined();
  });

  it('propose le choix dans Apparence seulement sous Windows 11', async () => {
    const user = userEvent.setup();
    const ui = () => (
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={['/settings']}>
          <Settings />
        </MemoryRouter>
      </QueryClientProvider>
    );
    const { unmount } = render(ui());
    await screen.findByText('Réglages');
    expect(screen.queryByRole('radiogroup', { name: 'Effet de verre Windows 11' })).toBeNull();
    unmount();

    vi.spyOn(api, 'windowMaterialSupported').mockReturnValue(true);
    render(ui());
    await user.click(await screen.findByRole('radio', { name: 'Mica' }));
    expect(screen.getByRole('radio', { name: 'Mica' })).toHaveAttribute('aria-checked', 'true');
    expect(JSON.parse(localStorage.getItem('steammm.appearance')!).glass).toBe('mica');
  });
});

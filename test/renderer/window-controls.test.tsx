// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { api } from '../../src/renderer/bridge';
import { WindowControls } from '../../src/renderer/components/WindowControls';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('boutons de fenêtre (n° 36)', () => {
  it('réserve seulement la place des boutons natifs sous Windows', () => {
    vi.spyOn(api, 'nativeWindowControls').mockReturnValue(true);
    render(<WindowControls />);
    expect(screen.getByTestId('native-controls-space')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Fermer' })).toBeNull();
  });

  it('ne réserve rien à droite sur Mac (feux tricolores à gauche)', () => {
    vi.spyOn(api, 'nativeWindowControls').mockReturnValue(true);
    vi.spyOn(api, 'platform').mockReturnValue('darwin');
    const { container } = render(<WindowControls />);
    expect(container).toBeEmptyDOMElement();
  });

  it('passe de « Agrandir » à « Restaurer » quand la fenêtre est agrandie', async () => {
    let push: (s: { maximized: boolean }) => void = () => undefined;
    vi.spyOn(api, 'getWindowState').mockResolvedValue({ maximized: false });
    vi.spyOn(api, 'onWindowState').mockImplementation((cb) => {
      push = cb;
      return () => undefined;
    });
    render(<WindowControls />);
    expect(await screen.findByRole('button', { name: 'Agrandir' })).toBeInTheDocument();
    act(() => push({ maximized: true }));
    expect(screen.getByRole('button', { name: 'Restaurer' })).toBeInTheDocument();
  });
});

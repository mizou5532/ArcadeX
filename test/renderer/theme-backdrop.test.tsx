// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { DEFAULT_APPEARANCE, resetAppearanceStore, setAppearance } from '../../src/renderer/appearance';
import { ThemeBackdrop } from '../../src/renderer/components/ThemeBackdrop';

afterEach(() => {
  cleanup();
  localStorage.clear();
  resetAppearanceStore();
});

describe('décor des thèmes immersifs', () => {
  it("n'affiche rien pour un thème classique et suit le changement de thème", () => {
    setAppearance({ ...DEFAULT_APPEARANCE, theme: 'nuit' });
    const { container } = render(<ThemeBackdrop />);
    expect(screen.queryByTestId('theme-backdrop')).toBeNull();
    act(() => setAppearance({ ...DEFAULT_APPEARANCE, theme: 'arcade' }));
    expect(container.querySelector('.arcade-floor')).not.toBeNull();
    act(() => setAppearance({ ...DEFAULT_APPEARANCE, theme: 'terminal' }));
    expect(container.querySelector('.crt-lines')).not.toBeNull();
    act(() => setAppearance({ ...DEFAULT_APPEARANCE, theme: 'holo' }));
    expect(container.querySelector('.holo-felt')).not.toBeNull();
    act(() => setAppearance({ ...DEFAULT_APPEARANCE, theme: 'brume' }));
    expect(container.querySelector('.brume-mist')).not.toBeNull();
  });
});

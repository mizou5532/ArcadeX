import { describe, expect, it } from 'vitest';
import { sanitizeSymbolColor, windowChromeOptions } from '../../src/main/window-chrome';

describe('window chrome (n° 36)', () => {
  it('uses native Windows caption buttons over a transparent overlay', () => {
    const o = windowChromeOptions('win32');
    expect(o.titleBarStyle).toBe('hidden');
    expect(o.frame).toBeUndefined();
    expect(o.titleBarOverlay).toMatchObject({ color: '#00000000', height: 40 });
  });

  it('keeps a frameless window elsewhere', () => {
    expect(windowChromeOptions('linux')).toEqual({ frame: false });
    expect(windowChromeOptions('darwin')).toEqual({ titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 16, y: 18 } });
  });

  it('only accepts hex colours from the renderer', () => {
    expect(sanitizeSymbolColor(' #15171d ')).toBe('#15171d');
    expect(sanitizeSymbolColor('#fff')).toBe('#fff');
    expect(sanitizeSymbolColor('red; x')).toBeNull();
    expect(sanitizeSymbolColor(12)).toBeNull();
  });
});

describe('effet de verre (n° 39)', () => {
  const fakeWin = () => {
    const calls: string[] = [];
    return { calls, win: { setBackgroundMaterial: (m: string) => calls.push(`material:${m}`), setBackgroundColor: (c: string) => calls.push(`color:${c}`) } };
  };

  it('needs Windows 11 22H2 or later', async () => {
    const { supportsBackgroundMaterial } = await import('@shared/window');
    expect(supportsBackgroundMaterial('win32', '10.0.22621')).toBe(true);
    expect(supportsBackgroundMaterial('win32', '10.0.22000')).toBe(false);
    expect(supportsBackgroundMaterial('win32', '10.0.19045')).toBe(false);
    expect(supportsBackgroundMaterial('linux', '10.0.22631')).toBe(false);
  });

  it('turns the window background transparent with Mica tinted by the theme, and back', async () => {
    const { applyWindowMaterial } = await import('../../src/main/window-chrome');
    const theme = { themeSource: 'system' as 'system' | 'light' | 'dark' };
    const { calls, win } = fakeWin();
    expect(applyWindowMaterial(win, 'mica', false, theme, 'win32', '10.0.22631')).toBe('mica');
    expect(theme.themeSource).toBe('light');
    expect(calls).toEqual(['color:#00000000', 'material:mica']);
    expect(applyWindowMaterial(win, 'nope', true, theme, 'win32', '10.0.22631')).toBe('off');
    expect(calls.slice(2)).toEqual(['material:none', 'color:#07080c']);
    expect(theme.themeSource).toBe('system');
  });

  it('does nothing where Windows has no backdrop materials', async () => {
    const { applyWindowMaterial } = await import('../../src/main/window-chrome');
    const { calls, win } = fakeWin();
    expect(applyWindowMaterial(win, 'acrylic', true, { themeSource: 'system' }, 'win32', '10.0.19045')).toBe('off');
    expect(calls).toEqual([]);
  });
});

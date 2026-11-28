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
    expect(windowChromeOptions('darwin')).toEqual({ frame: false });
  });

  it('only accepts hex colours from the renderer', () => {
    expect(sanitizeSymbolColor(' #15171d ')).toBe('#15171d');
    expect(sanitizeSymbolColor('#fff')).toBe('#fff');
    expect(sanitizeSymbolColor('red; x')).toBeNull();
    expect(sanitizeSymbolColor(12)).toBeNull();
  });
});

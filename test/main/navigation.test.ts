import { describe, expect, it } from 'vitest';
import { decideNavigation, isExternalUrl } from '../../src/main/navigation';

describe('decideNavigation', () => {
  const DEV = 'http://localhost:5173/';
  const FILE = 'file:///C:/Program%20Files/Steammm/resources/app.asar/out/renderer/index.html';

  it('allows reloading the app page (dev server or file:// index), whatever the hash', () => {
    expect(decideNavigation(DEV, DEV)).toBe('allow');
    expect(decideNavigation(`${DEV}#/library`, `${DEV}#/game/steam%3A1`)).toBe('allow');
    expect(decideNavigation(FILE, FILE)).toBe('allow');
    expect(decideNavigation(`${FILE}#/stats`, FILE)).toBe('allow');
  });

  it('opens https links in the browser instead of navigating the window', () => {
    expect(decideNavigation(DEV, 'https://store.steampowered.com/app/367520')).toBe('external');
    expect(decideNavigation(FILE, 'https://www.igdb.com/')).toBe('external');
  });

  it('blocks every other navigation', () => {
    expect(decideNavigation(DEV, 'http://example.com/')).toBe('block');
    expect(decideNavigation(DEV, 'http://localhost:5173/other.html')).toBe('block');
    expect(decideNavigation(FILE, 'file:///C:/Windows/System32/')).toBe('block');
    expect(decideNavigation(FILE, 'javascript:alert(1)')).toBe('block');
    expect(decideNavigation('', 'not a url')).toBe('block');
    expect(decideNavigation('', 'steam://run/367520')).toBe('block');
  });
});

describe('isExternalUrl', () => {
  it('accepts only well-formed https URLs', () => {
    expect(isExternalUrl('https://store.epicgames.com/')).toBe(true);
    expect(isExternalUrl('http://store.epicgames.com/')).toBe(false);
    expect(isExternalUrl('https://')).toBe(false);
    expect(isExternalUrl('file:///C:/')).toBe(false);
  });
});

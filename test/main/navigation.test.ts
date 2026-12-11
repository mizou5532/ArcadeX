import { describe, expect, it } from 'vitest';
import { decideNavigation, isEpicHostUrl, isEpicLoginNavigation, isEpicRedirectUrl, isExternalUrl } from '../../src/main/navigation';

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

describe('fenêtre de connexion Epic (#15)', () => {
  it("ne lit le code que sur la page de redirection d'Epic (https, epicgames.com ou un sous-domaine)", () => {
    expect(isEpicRedirectUrl('https://www.epicgames.com/id/api/redirect?clientId=x&responseType=code')).toBe(true);
    expect(isEpicRedirectUrl('https://epicgames.com/id/api/redirect')).toBe(true);
    expect(isEpicRedirectUrl('https://evil.example/id/api/redirect')).toBe(false);
    expect(isEpicRedirectUrl('https://epicgames.com.evil.example/id/api/redirect')).toBe(false);
    expect(isEpicRedirectUrl('https://evilepicgames.com/id/api/redirect')).toBe(false);
    expect(isEpicRedirectUrl('http://www.epicgames.com/id/api/redirect')).toBe(false);
    expect(isEpicRedirectUrl('https://user:pw@www.epicgames.com/id/api/redirect')).toBe(false);
    expect(isEpicRedirectUrl('https://www.epicgames.com/id/login')).toBe(false);
    expect(isEpicRedirectUrl('pas une adresse')).toBe(false);
  });

  it("reconnaît les pages d'Epic par l'hôte exact, jamais par la fin du chemin", () => {
    expect(isEpicHostUrl('https://www.epicgames.com/id/login')).toBe(true);
    expect(isEpicHostUrl('https://talon-website-prod.ecosec.on.epicgames.com/')).toBe(true);
    expect(isEpicHostUrl('https://evil.example/www.epicgames.com')).toBe(false);
    expect(isEpicHostUrl('https://epicgames.com.evil.example/')).toBe(false);
  });

  it('la fenêtre ne navigue que vers des pages https', () => {
    expect(isEpicLoginNavigation('https://www.epicgames.com/id/login')).toBe(true);
    // Connexion par un compte externe (Google, Xbox, PlayStation…) : pages https d'autres sites permises.
    expect(isEpicLoginNavigation('https://accounts.google.com/o/oauth2/auth')).toBe(true);
    expect(isEpicLoginNavigation('http://www.epicgames.com/id/login')).toBe(false);
    expect(isEpicLoginNavigation('file:///C:/Windows/')).toBe(false);
    expect(isEpicLoginNavigation('steam://run/1')).toBe(false);
    expect(isEpicLoginNavigation('javascript:alert(1)')).toBe(false);
  });
});

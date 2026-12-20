import { describe, expect, it } from 'vitest';
import { decideNavigation, isAllowedExternalLink, isEpicHostUrl, isEpicLoginNavigation, isEpicRedirectUrl, isExternalUrl } from '../../src/main/navigation';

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

describe('liens ouverts dans le navigateur (openExternalUrl)', () => {
  it('accepte les sites prévus, en https', () => {
    for (const u of [
      'https://store.epicgames.com/fr/free-games',
      'https://store.steampowered.com/app/367520',
      'https://isthereanydeal.com/game/hollowknight/info/',
      'https://steamcommunity.com/sharedfiles/filedetails/?id=1',
      'https://www.pcgamingwiki.com/wiki/Hollow_Knight',
      'https://github.com/LizardByte/Sunshine',
      'https://github.com/LizardByte/Sunshine/releases',
      'https://moonlight-stream.org/',
      'https://localhost:47990/',
    ]) expect(isAllowedExternalLink(u), u).toBe(true);
  });

  it('refuse les contournements du vieux contrôle par début de texte', () => {
    for (const u of [
      'https://localhost:47990@evil.example/',
      'https://store.steampowered.com@evil.example/',
      'https://user:pw@store.steampowered.com/app/1',
      'https://github.com/LizardByte/Sunshine.evil/x',
      'https://github.com/LizardByte/SunshineFake',
      'https://github.com/evil/repo',
      'https://store.steampowered.com.evil.example/',
      'https://evil.store.epicgames.com.example/',
      'http://store.steampowered.com/app/1',
      'https://store.steampowered.com:8443/app/1',
      'https://localhost:8080/',
      'https://127.0.0.1:47990/',
      'javascript:alert(1)',
      'file:///C:/Windows/System32/calc.exe',
      'steam://run/1',
      'pas une adresse',
    ]) expect(isAllowedExternalLink(u), u).toBe(false);
  });

  it('accepte les boutiques PC officielles et les liens itad.link (aucun revendeur gris)', () => {
    for (const u of [
      'https://itad.link/0193abc/',
      'https://www.cheapshark.com/redirect?dealID=abc%3D',
      'https://www.gamerpower.com/open/circle-empires-gog-giveaway',
      'https://www.gamerpower.com/',
      'https://www.gog.com/en/game/hollow_knight',
      'https://gog.com/game/hades',
      'https://www.humblebundle.com/games/indie-bundle',
      'https://www.fanatical.com/en/bundle/platinum',
      'https://www.greenmangaming.com/games/clair-obscur/',
      'https://store.ubisoft.com/ca/game',
      'https://www.xbox.com/fr-CA/games/store/x',
      'https://us.shop.battle.net/en-us/product/diablo-iv',
      'https://uk.gamesplanet.com/game/demo',
      'https://www.wingamestore.com/product/123/',
    ]) expect(isAllowedExternalLink(u), u).toBe(true);

    for (const u of [
      'https://www.g2a.com/game',
      'https://www.kinguin.net/game',
      'https://www.eneba.com/game',
      'https://www.cdkeys.com/game',
      'https://loaded.com/game',
      'https://gog.com.evil.example/game',
      'https://evilgog.com/game',
      'http://www.cheapshark.com/redirect?dealID=abc',
      'https://www.cheapshark.com.evil.example/redirect?dealID=abc',
      'https://www.gamerpower.com:8443/open/x',
      'http://www.gog.com/game/hades',
      'https://www.gog.com:8443/game/hades',
      `https://user:pass@${'www.gog.com'}/game/hades`,
    ]) expect(isAllowedExternalLink(u), u).toBe(false);
  });
});


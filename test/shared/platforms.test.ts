import { describe, expect, it } from 'vitest';
import {
  installHint,
  isPlatform,
  openLauncherLabel,
  isStorePlatform,
  PLATFORM_INFO,
  platformColor,
  platformName,
  platformRank,
  PLATFORMS,
  STORE_PLATFORMS,
  storeStatusFromGames,
  storeUrl,
} from '@shared/platforms';

describe('registre des plateformes', () => {
  it('nomme chaque plateforme comme son lanceur la nomme', () => {
    expect(platformName('steam')).toBe('Steam');
    expect(platformName('epic')).toBe('Epic Games');
    expect(platformName('riot')).toBe('Riot Games');
    expect(platformName('xbox')).toBe('Xbox');
    expect(platformName('battlenet')).toBe('Battle.net');
    expect(platformName('ubisoft')).toBe('Ubisoft Connect');
    expect(platformName('ea')).toBe('EA app');
    expect(platformName('gog')).toBe('GOG');
    expect(platformName('amazon')).toBe('Amazon Games');
    expect(platformName('rockstar')).toBe('Rockstar Games');
    expect(platformName('manual')).toBe('Ajout manuel');
  });

  it('donne à chaque plateforme un jeton de couleur CSS', () => {
    for (const p of PLATFORMS) expect(platformColor(p)).toBe(`var(--${p})`);
  });

  it('ne reconnaît que les plateformes connues, y compris face aux noms hérités des objets', () => {
    expect(isPlatform('riot')).toBe(true);
    expect(isPlatform('manual')).toBe(true);
    expect(isPlatform('origin')).toBe(false);
    expect(isPlatform('toString')).toBe(false);
    expect(isPlatform('__proto__')).toBe(false);
    expect(isPlatform(undefined)).toBe(false);
    expect(isPlatform(42)).toBe(false);
    expect(isStorePlatform('xbox')).toBe(true);
    expect(isStorePlatform('manual')).toBe(true);
    expect(isStorePlatform('steam')).toBe(false);
    expect(isStorePlatform('epic')).toBe(false);
  });

  it('liste onze plateformes, dont neuf lues sur ce PC', () => {
    expect(PLATFORMS).toEqual(['steam', 'epic', 'xbox', 'riot', 'battlenet', 'ubisoft', 'ea', 'gog', 'amazon', 'rockstar', 'manual']);
    expect(STORE_PLATFORMS).toHaveLength(9);
    expect(STORE_PLATFORMS).not.toContain('steam');
    expect(STORE_PLATFORMS).not.toContain('epic');
    expect(PLATFORM_INFO.steam.source).toBe('account');
    expect(PLATFORM_INFO.epic.source).toBe('account');
    for (const p of STORE_PLATFORMS) expect(PLATFORM_INFO[p].source).toBe('local');
  });

  it('range Steam, puis Epic, puis les autres dans l’ordre du registre', () => {
    expect(platformRank('steam')).toBeLessThan(platformRank('epic'));
    expect(platformRank('epic')).toBeLessThan(platformRank('xbox'));
    expect(platformRank('xbox')).toBeLessThan(platformRank('riot'));
    expect(platformRank('rockstar')).toBeLessThan(platformRank('manual'));
  });

  it('nomme le lanceur à ouvrir et l’identifiant affiché sur la fiche', () => {
    expect(PLATFORM_INFO.riot.launcher).toBe('Riot Client');
    expect(PLATFORM_INFO.riot.idLabel).toBe('Produit Riot');
    expect(PLATFORM_INFO.xbox.launcher).toBe('l’appli Xbox');
    expect(PLATFORM_INFO.battlenet.launcher).toBe('Battle.net');
    expect(PLATFORM_INFO.gog.launcher).toBe('GOG Galaxy');
    expect(PLATFORM_INFO.steam.idLabel).toBe('AppID Steam');
    expect(PLATFORM_INFO.epic.idLabel).toBe('ID Epic');
    expect(PLATFORM_INFO.manual.launcher).toBeNull();
  });

  it('garde « Epic » court sur les puces, le nom complet ailleurs', () => {
    expect(PLATFORM_INFO.epic.short).toBe('Epic');
    expect(PLATFORM_INFO.steam.short).toBe('Steam');
    expect(PLATFORM_INFO.riot.short).toBe('Riot Games');
  });

  it('rédige le bouton et la phrase qui ouvrent le lanceur', () => {
    expect(openLauncherLabel('steam')).toBe('Ouvrir Steam');
    expect(openLauncherLabel('epic')).toBe('Ouvrir le lanceur Epic');
    expect(openLauncherLabel('riot')).toBe('Ouvrir Riot Client');
    expect(openLauncherLabel('xbox')).toBe('Ouvrir l’appli Xbox');
    expect(openLauncherLabel('manual')).toBeNull();
    expect(installHint('epic')).toBe('Le lanceur Epic va s’ouvrir pour choisir le dossier et lancer le téléchargement.');
    expect(installHint('xbox')).toBe('L’appli Xbox va s’ouvrir pour installer le jeu.');
    expect(installHint('gog')).toBe('GOG Galaxy va s’ouvrir pour installer le jeu.');
  });
});

describe('état des connecteurs déduit des jeux (mode démo)', () => {
  it('compte les jeux de chaque plateforme, toutes activées', () => {
    const g = (id: string) => ({ id, platform: id.split(':')[0] }) as never;
    const status = storeStatusFromGames([g('steam:1'), g('riot:valorant'), g('riot:lol'), g('manual:0123456789ab')]);
    expect(status.map((s) => s.platform)).toEqual([...STORE_PLATFORMS]);
    expect(status.find((s) => s.platform === 'riot')).toEqual({ platform: 'riot', enabled: true, detected: true, games: 2 });
    expect(status.find((s) => s.platform === 'xbox')).toEqual({ platform: 'xbox', enabled: true, detected: false, games: 0 });
    expect(status.find((s) => s.platform === 'manual')).toEqual({ platform: 'manual', enabled: true, detected: true, games: 1 });
  });
});

describe('page boutique d’un jeu', () => {
  const g = (platform: string, extra: object = {}) => ({ platform, platformId: '1551360', title: 'Forza Horizon 5', ...extra }) as never;

  it('vient de Steam, d’Epic ou de l’adresse https donnée par le connecteur', () => {
    expect(storeUrl(g('steam'))).toBe('https://store.steampowered.com/app/1551360/');
    expect(storeUrl(g('epic'))).toBe('https://store.epicgames.com/fr/browse?q=Forza%20Horizon%205');
    const page = 'https://www.xbox.com/fr-CA/games/store/-/9NKX70BBCDRN';
    expect(storeUrl(g('xbox', { launch: { store: page } }))).toBe(page);
  });

  it('manque pour les jeux sans page sûre (Riot, ajout manuel, adresse douteuse)', () => {
    expect(storeUrl(g('riot'))).toBeNull();
    expect(storeUrl(g('manual', { launch: { play: { open: 'C:\\Jeux\\Jeu.lnk' } } }))).toBeNull();
    expect(storeUrl(g('xbox', { launch: { store: 'http://www.xbox.com/x' } }))).toBeNull();
    expect(storeUrl(g('xbox', { launch: { store: 'https://www.xbox.com/a b' } }))).toBeNull();
    expect(storeUrl(g('xbox', { launch: { store: `https://x.com/${'a'.repeat(2048)}` } }))).toBeNull();
  });
});

import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { appManifestText, installDirName, restartSteamQuietly, steamLibraryChoices, writeInstallManifest } from '../../../src/main/steam/install';
import { isFullyInstalled } from '../../../src/main/steam/local';
import { parseVdf } from '../../../src/main/steam/vdf';

describe('installation Steam depuis ArcadeX', () => {
  it('nomme le dossier du jeu sans caractères interdits', () => {
    expect(installDirName('Total War: SHOGUN 2', '201270')).toBe('Total War SHOGUN 2');
    expect(installDirName('Mass Effect™ Édition Légendaire', '1')).toBe('Mass Effect Édition Légendaire');
    expect(installDirName('???', '42')).toBe('app_42');
    expect(installDirName('CON', '7')).toBe('app_7');
    expect(installDirName('Jeu. ', '8')).toBe('Jeu');
  });

  it('écrit un manifeste « téléchargement demandé » lisible par Steam', () => {
    const vdf = parseVdf(appManifestText('201270', 'Total War: "SHOGUN" 2', 'Total War SHOGUN 2')) as { appstate: Record<string, string> };
    expect(vdf.appstate).toMatchObject({ appid: '201270', stateflags: '1026', installdir: 'Total War SHOGUN 2', universe: '1' });
    expect(isFullyInstalled(1026)).toBe(false);
    expect(isFullyInstalled(4)).toBe(true);
    expect(isFullyInstalled(1542)).toBe(true); // mise à jour d'un jeu installé
    expect(isFullyInstalled(0)).toBe(true);
  });

  it('écrit le manifeste dans la bibliothèque choisie et refuse un jeu déjà présent', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'steammm-install-'));
    const a = path.join(root, 'A');
    const b = path.join(root, 'B');
    await mkdir(path.join(a, 'steamapps'), { recursive: true });
    const file = await writeInstallManifest([a, b], b, '201270', 'Total War: SHOGUN 2');
    expect(file).toBe(path.join(b, 'steamapps', 'appmanifest_201270.acf'));
    expect(await readFile(file, 'utf8')).toContain('"StateFlags"\t\t"1026"');
    await expect(writeInstallManifest([a, b], a, '201270', 'x')).rejects.toThrow('already-installing');
    await writeFile(path.join(a, 'steamapps', 'appmanifest_440.acf'), '"AppState"{}');
    await expect(writeInstallManifest([a, b], b, '440', 'TF2')).rejects.toThrow('already-installing');
    await expect(writeInstallManifest([a], a, '../1', 'x')).rejects.toThrow();
  });

  it("liste les bibliothèques avec l'espace libre de leur disque", async () => {
    const libs = await steamLibraryChoices('/steam', {
      folders: async () => ['/steam', '/mnt/jeux'],
      space: async (p) => (p === '/steam' ? { free: 10, total: 100 } : null),
    });
    expect(libs).toEqual([
      { path: '/steam', freeBytes: 10, totalBytes: 100, isSteamFolder: true },
      { path: '/mnt/jeux', freeBytes: null, totalBytes: null, isSteamFolder: false },
    ]);
  });

  it('redémarre Steam discrètement (fermeture, attente, relance en arrière-plan)', async () => {
    let running = 3; // Steam se ferme après 2 vérifications
    const run = vi.fn(async () => undefined);
    const start = vi.fn();
    await restartSteamQuietly('C:\\Steam', { platform: 'win32', isRunning: async () => running-- > 0, run, start, wait: async () => undefined });
    expect(run).toHaveBeenCalledWith(path.join('C:\\Steam', 'steam.exe'), ['-shutdown']);
    expect(start).toHaveBeenCalledWith(path.join('C:\\Steam', 'steam.exe'), ['-silent']);

    const run2 = vi.fn(async () => undefined);
    const start2 = vi.fn();
    await restartSteamQuietly('/Steam', { platform: 'darwin', isRunning: async () => false, run: run2, start: start2, wait: async () => undefined, extraArgs: ['-cef-enable-debugging'] });
    expect(run2).not.toHaveBeenCalled(); // Steam fermé : simple lancement
    expect(start2).toHaveBeenCalledWith('open', ['-g', '-a', 'Steam', '--args', '-silent', '-cef-enable-debugging']);

    const start3 = vi.fn();
    await restartSteamQuietly('C:\\Steam', { platform: 'win32', isRunning: async () => false, run: vi.fn(async () => undefined), start: start3, wait: async () => undefined, extraArgs: ['-cef-enable-debugging'] });
    expect(start3).toHaveBeenCalledWith(path.join('C:\\Steam', 'steam.exe'), ['-silent', '-cef-enable-debugging']);
  });

  it('ne relance pas Steam s’il ne s’est jamais fermé, et signale l’échec (audit m4)', async () => {
    const start = vi.fn();
    await expect(
      restartSteamQuietly('C:\\Steam', { platform: 'win32', isRunning: async () => true, run: vi.fn(async () => undefined), start, wait: async () => undefined }),
    ).rejects.toThrow('steam-still-running');
    expect(start).not.toHaveBeenCalled();
  });
});

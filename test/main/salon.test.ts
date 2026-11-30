import { describe, expect, it, vi } from 'vitest';
import {
  detectSalonInfo,
  hasSalonArg,
  readGameBarGuideStatus,
  sunshineCandidatePaths,
  writeGameBarGuideDisabled,
} from '../../src/main/salon';

describe('Mode salon — détection Sunshine, --salon & Xbox Game Bar (n° 77)', () => {
  it('détecte --salon dans argv', () => {
    expect(hasSalonArg(['ArcadeX.exe', '--salon'])).toBe(true);
    expect(hasSalonArg(['ArcadeX.exe', '--hidden'])).toBe(false);
  });

  it('retourne les emplacements Sunshine Windows et Mac', () => {
    const win = sunshineCandidatePaths('win32', { ProgramFiles: 'C:\\Program Files', LOCALAPPDATA: 'C:\\Users\\Me\\AppData\\Local' });
    expect(win).toContain('C:\\Program Files\\Sunshine\\sunshine.exe');
    expect(win).toContain('C:\\Users\\Me\\AppData\\Local\\Programs\\Sunshine\\sunshine.exe');

    const mac = sunshineCandidatePaths('darwin', {});
    expect(mac).toContain('/Applications/Sunshine.app');
  });

  it('construit SalonInfo avec la commande --salon et le statut Sunshine', () => {
    const found = detectSalonInfo(
      'C:\\Program Files\\ArcadeX\\ArcadeX.exe',
      'win32',
      { ProgramFiles: 'C:\\Program Files' },
      (p) => p === 'C:\\Program Files\\Sunshine\\sunshine.exe',
    );
    expect(found).toEqual({
      sunshineInstalled: true,
      sunshinePath: 'C:\\Program Files\\Sunshine\\sunshine.exe',
      launchCommand: '"C:\\Program Files\\ArcadeX\\ArcadeX.exe" --salon',
      platform: 'win32',
    });

    const missing = detectSalonInfo('/usr/bin/arcadex', 'linux', {}, () => false);
    expect(missing.sunshineInstalled).toBe(false);
    expect(missing.launchCommand).toBe('"/usr/bin/arcadex" --salon');
  });

  it('lit et modifie le statut Xbox Game Bar sur le bouton Guide / PS (Windows uniquement)', async () => {
    expect(await readGameBarGuideStatus('darwin')).toEqual({ supported: false, disabled: false });
    expect(await writeGameBarGuideDisabled(true, 'linux')).toEqual({ supported: false, disabled: false });

    // Valeur 0x0 → désactivé (bloqué)
    expect(
      await readGameBarGuideStatus('win32', async () => '    UseNexusForGameBarEnabled    REG_DWORD    0x0\r\n'),
    ).toEqual({ supported: true, disabled: true });

    // Valeur 0x1 ou absente → actif (non bloqué)
    expect(
      await readGameBarGuideStatus('win32', async () => '    UseNexusForGameBarEnabled    REG_DWORD    0x1\r\n'),
    ).toEqual({ supported: true, disabled: false });
    expect(
      await readGameBarGuideStatus('win32', async () => {
        throw new Error('ERROR: The system was unable to find the specified registry key or value.');
      }),
    ).toEqual({ supported: true, disabled: false });

    // Écriture 0 (bloqué) et 1 (actif)
    const runReg = vi.fn(async () => 'The operation completed successfully.');
    expect(await writeGameBarGuideDisabled(true, 'win32', runReg)).toEqual({ supported: true, disabled: true });
    expect(runReg).toHaveBeenLastCalledWith([
      'add',
      'HKCU\\Software\\Microsoft\\GameBar',
      '/v',
      'UseNexusForGameBarEnabled',
      '/t',
      'REG_DWORD',
      '/d',
      '0',
      '/f',
    ]);

    expect(await writeGameBarGuideDisabled(false, 'win32', runReg)).toEqual({ supported: true, disabled: false });
    expect(runReg).toHaveBeenLastCalledWith([
      'add',
      'HKCU\\Software\\Microsoft\\GameBar',
      '/v',
      'UseNexusForGameBarEnabled',
      '/t',
      'REG_DWORD',
      '/d',
      '1',
      '/f',
    ]);
  });
});

import { describe, expect, it } from 'vitest';
import { detectSalonInfo, hasSalonArg, sunshineCandidatePaths } from '../../src/main/salon';

describe('Mode salon — détection Sunshine & argument --salon (n° 77)', () => {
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
});

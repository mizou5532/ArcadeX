import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  detectRunningSteamAppId,
  isEpicLauncherRunning,
  isSteamRunning,
  parseRegistryVdfRunningAppId,
  runningProcesses,
  trackedGameFromProcesses,
} from '../../src/main/launcher';
import { epicManifestsDir } from '../../src/main/epic/manifests';
import { macSteamPath } from '../../src/main/steam/local';

describe('ArcadeX sur Mac : chemins', () => {
  it('uses the Mac folders of Steam and the Epic launcher', () => {
    expect(macSteamPath('/Users/h')).toBe(path.join('/Users/h', 'Library', 'Application Support', 'Steam'));
    expect(epicManifestsDir('darwin', '/Users/h')).toBe(path.join('/Users/h', 'Library', 'Application Support', 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests'));
    expect(epicManifestsDir('win32')).toBe(String.raw`C:\ProgramData\Epic\EpicGamesLauncher\Data\Manifests`);
  });
});

describe('ArcadeX sur Mac : programmes en cours', () => {
  it('asks pgrep, never tasklist', async () => {
    const run = vi.fn(async (cmd: string, args: string[]) => (cmd === 'pgrep' && args[1] === 'steam_osx' ? '4242\n' : ''));
    expect(await isSteamRunning('darwin', run)).toBe(true);
    expect(await isEpicLauncherRunning('darwin', run)).toBe(false);
    expect(run.mock.calls.map((c) => c[0])).toEqual(['pgrep', 'pgrep']);
    const failing = vi.fn(async () => {
      throw new Error('exit 1');
    });
    expect(await isSteamRunning('darwin', failing)).toBe(false);
  });
  it('lists program names and full paths with ps', async () => {
    const run = vi.fn(async () => '/usr/sbin/cfprefsd\nlaunchd\n/Users/h/Games/Hades.app/Contents/MacOS/Hades\n');
    const procs = await runningProcesses('darwin', run);
    expect(run).toHaveBeenCalledWith('ps', ['-axo', 'comm=']);
    expect(procs).toEqual([{ name: 'cfprefsd', path: '/usr/sbin/cfprefsd' }, { name: 'launchd' }, { name: 'Hades', path: '/Users/h/Games/Hades.app/Contents/MacOS/Hades' }]);
    expect(trackedGameFromProcesses(procs, [{ id: 'epic:hades', installPath: '/Users/h/Games/Hades.app' }, { id: 'epic:x', installPath: '/Users/h/Games/X' }])).toBe('epic:hades');
    expect(await runningProcesses('darwin', async () => Promise.reject(new Error('ps')))).toEqual([]);
  });
  it('reads RunningAppID in registry.vdf', async () => {
    const vdf = '"Registry"\n{\n "HKCU"\n {\n  "Software"\n  {\n   "Valve"\n   {\n    "Steam"\n    {\n     "RunningAppID"\t\t"1030300"\n    }\n   }\n  }\n }\n}';
    expect(parseRegistryVdfRunningAppId(vdf)).toBe('1030300');
    expect(parseRegistryVdfRunningAppId(vdf.replace('1030300', '0'))).toBeNull();
    const run = vi.fn();
    expect(await detectRunningSteamAppId('darwin', run, async () => vdf)).toBe('1030300');
    expect(await detectRunningSteamAppId('darwin', run, async () => Promise.reject(new Error('ENOENT')))).toBeNull();
    expect(run).not.toHaveBeenCalled();
  });
});

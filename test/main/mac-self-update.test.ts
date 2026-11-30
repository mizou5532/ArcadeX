import { describe, expect, it, vi } from 'vitest';
import { appBundleFromExe, checksumFor, installBlocker, installScript, MacSelfUpdater, macChecksumsName, macZipName, type MacUpdaterDeps } from '../../src/main/mac-self-update';
import { AppUpdateService } from '../../src/main/updater';

const SHA = 'a'.repeat(64);

function setup(over: Partial<MacUpdaterDeps> = {}) {
  const calls: string[] = [];
  const deps: MacUpdaterDeps = {
    currentVersion: '0.3.56',
    arch: 'arm64',
    exePath: '/Applications/ArcadeX.app/Contents/MacOS/ArcadeX',
    pid: 4242,
    tempDir: '/tmp',
    fetchJson: async () => ({ tag_name: 'v0.3.57', body: 'Nouveautés', draft: false }),
    fetchText: async (url) => {
      calls.push(`text ${url}`);
      return `${SHA}  ${macZipName('0.3.57', 'arm64')}\n${'b'.repeat(64)}  ${macZipName('0.3.57', 'x64')}\n`;
    },
    download: vi.fn(async (url: string, _file: string, onProgress: (r: number) => void) => {
      calls.push(`get ${url}`);
      onProgress(0.5);
      onProgress(1);
    }),
    sha256: async () => SHA,
    unzip: vi.fn(async () => undefined),
    bundleVersion: async () => '0.3.57',
    canWrite: async () => true,
    mkdirClean: async () => undefined,
    writeScript: vi.fn(async () => undefined),
    runDetached: vi.fn(),
    quit: vi.fn(),
    ...over,
  };
  return { updater: new MacSelfUpdater(deps), deps, calls };
}

describe('mise à jour intégrée sur Mac', () => {
  it('reads the checksum file and finds the bundle path', () => {
    expect(checksumFor(`${SHA}  ArcadeX-1-arm64-mac.zip\n`, 'ArcadeX-1-arm64-mac.zip')).toBe(SHA);
    expect(checksumFor(`${SHA}  autre.zip\n`, 'ArcadeX-1-arm64-mac.zip')).toBeNull();
    expect(appBundleFromExe('/Applications/ArcadeX.app/Contents/MacOS/ArcadeX')).toBe('/Applications/ArcadeX.app');
    expect(macChecksumsName('1.2.3')).toBe('ArcadeX-1.2.3-mac-sha256.txt');
  });

  it('refuses to update from the disk image or a translocated copy', () => {
    expect(installBlocker('/Volumes/ArcadeX/ArcadeX.app')).toMatch(/Applications/);
    expect(installBlocker('/private/var/folders/x/AppTranslocation/ABC/d/ArcadeX.app')).toMatch(/Applications/);
    expect(installBlocker('/Applications/ArcadeX.app')).toBeNull();
  });

  it('downloads the zip for this Mac, checks it, then installs and relaunches through the app update flow', async () => {
    const { updater, deps, calls } = setup();
    const service = new AppUpdateService({ updater, currentVersion: '0.3.56' });
    expect((await service.check())).toMatchObject({ status: 'available', version: '0.3.57' });
    expect(service.state().manual).toBeUndefined();
    await service.download();
    expect(calls).toContain('get https://github.com/mizou5532/steammm/releases/download/v0.3.57/ArcadeX-0.3.57-arm64-mac.zip');
    expect(service.state()).toMatchObject({ status: 'downloaded', percent: 100 });
    await service.install();
    await vi.waitFor(() => expect(deps.quit).toHaveBeenCalled());
    expect(deps.writeScript).toHaveBeenCalledWith('/tmp/arcadex-update-0.3.57/install.sh', expect.stringContaining("OLD='/Applications/ArcadeX.app'"));
    expect(deps.runDetached).toHaveBeenCalledWith('/tmp/arcadex-update-0.3.57/install.sh');
  });

  it('installs nothing when the download is damaged or not the expected version', async () => {
    for (const over of [{ sha256: async () => 'f'.repeat(64) }, { bundleVersion: async () => '0.3.55' }]) {
      const { updater } = setup(over);
      const service = new AppUpdateService({ updater, currentVersion: '0.3.56' });
      await service.check();
      await service.download();
      expect(service.state().status).toBe('error');
      expect(service.state().error).toMatch(/abîmée|ne correspond pas/);
    }
  });

  it('explains how to fix it when the app runs from the disk image', async () => {
    const { updater, deps } = setup({ exePath: '/Volumes/ArcadeX/ArcadeX.app/Contents/MacOS/ArcadeX' });
    const service = new AppUpdateService({ updater, currentVersion: '0.3.56' });
    await service.check();
    await service.download();
    expect(service.state().error).toMatch(/Glisse d’abord ArcadeX dans le dossier Applications/);
    expect(deps.download).not.toHaveBeenCalled();
  });

  it('writes an install script that waits, replaces with rollback and relaunches', () => {
    const s = installScript({ pid: 7, newApp: "/tmp/u/app/ArcadeX.app", oldApp: "/Applications/Arcade X's.app" });
    expect(s).toContain('PID=7');
    expect(s).toContain(`OLD='/Applications/Arcade X'\\''s.app'`);
    expect(s).toContain('mv "$OLD.old" "$OLD"');
    expect(s).toContain('open "$OLD"');
  });
});

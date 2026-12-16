import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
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
    expect(calls).toContain('get https://github.com/mizou5532/ArcadeX/releases/download/v0.3.57/ArcadeX-0.3.57-arm64-mac.zip');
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

// Audit 16 déc. 2026, M1 : le script est exécuté pour de vrai (bash + commandes simulées) —
// un échec du déplacement initial ne doit jamais supprimer l'appli en place.
describe.skipIf(process.platform === 'win32')('install script, run for real', () => {
  const run = promisify(execFile);

  async function sandbox(stubs: Record<string, string>) {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'arcadex-macupd-'));
    const bin = path.join(dir, 'bin');
    mkdirSync(bin);
    for (const [name, body] of Object.entries({ open: 'exit 0', xattr: 'exit 0', ...stubs })) {
      writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
    }
    const oldApp = path.join(dir, 'ArcadeX.app');
    const newApp = path.join(dir, 'New.app');
    mkdirSync(oldApp);
    mkdirSync(newApp);
    writeFileSync(path.join(oldApp, 'marker.txt'), 'ancienne');
    writeFileSync(path.join(newApp, 'marker.txt'), 'nouvelle');
    const script = path.join(dir, 'install.sh');
    // PID hors plage : la boucle d'attente sort tout de suite (le processus est déjà fermé).
    writeFileSync(script, installScript({ pid: 2147483647, newApp, oldApp }));
    await run('bash', [script], { env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
    return { dir, oldApp };
  }

  it('keeps the installed app when the initial move fails', async () => {
    const { dir, oldApp } = await sandbox({ mv: 'exit 1', ditto: 'exit 0' });
    try {
      expect(readFileSync(path.join(oldApp, 'marker.txt'), 'utf8')).toBe('ancienne');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('restores the old app when the copy fails after a successful move', async () => {
    const { dir, oldApp } = await sandbox({ ditto: 'exit 1' });
    try {
      expect(readFileSync(path.join(oldApp, 'marker.txt'), 'utf8')).toBe('ancienne');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('installs the new app when everything succeeds', async () => {
    const { dir, oldApp } = await sandbox({ ditto: 'cp -R "$1" "$2"' });
    try {
      expect(readFileSync(path.join(oldApp, 'marker.txt'), 'utf8')).toBe('nouvelle');
      expect(existsSync(`${oldApp}.old`)).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

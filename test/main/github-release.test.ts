import { describe, expect, it, vi } from 'vitest';
import { githubCheckOnlyUpdater, isNewerVersion, releasePageUrl } from '../../src/main/github-release';
import { AppUpdateService } from '../../src/main/updater';

describe('mise à jour sur Mac (sans certificat Apple)', () => {
  it('compares versions', () => {
    expect(isNewerVersion('0.3.49', '0.3.48')).toBe(true);
    expect(isNewerVersion('v0.4.0', '0.3.99')).toBe(true);
    expect(isNewerVersion('0.3.48', '0.3.48')).toBe(false);
    expect(isNewerVersion('0.3.9', '0.3.10')).toBe(false);
  });

  it('reads the latest GitHub release and opens its page instead of installing', async () => {
    const fetchJson = vi.fn(async () => ({ tag_name: 'v0.3.50', body: '### Nouveautés\n- Mac', draft: false }));
    const manualDownload = vi.fn(async () => undefined);
    const service = new AppUpdateService({ updater: githubCheckOnlyUpdater('0.3.49', fetchJson), currentVersion: '0.3.49', manualDownload });
    expect(service.state()).toMatchObject({ status: 'idle', manual: true });
    const s = await service.check();
    expect(s).toMatchObject({ status: 'available', version: '0.3.50', manual: true });
    await service.download();
    expect(manualDownload).toHaveBeenCalledWith('0.3.50');
    expect(service.state().status).toBe('available');
    expect(releasePageUrl('0.3.50')).toBe('https://github.com/mizou5532/ArcadeX/releases/tag/v0.3.50');
  });

  it('says up to date when the latest release is not newer', async () => {
    const service = new AppUpdateService({ updater: githubCheckOnlyUpdater('0.3.49', async () => ({ tag_name: 'v0.3.49' })), currentVersion: '0.3.49', manualDownload: async () => undefined });
    expect((await service.check()).status).toBe('not-available');
  });

  it('aligns electron-builder and release workflow on mizou5532/ArcadeX (P-2)', async () => {
    const { readFileSync } = await import('node:fs');
    const builder = readFileSync('electron-builder.yml', 'utf8');
    const workflow = readFileSync('.github/workflows/release.yml', 'utf8');
    expect(builder).toMatch(/repo:\s*ArcadeX/);
    expect(builder).not.toMatch(/repo:\s*steammm/);
    expect(workflow).toContain('--repo mizou5532/ArcadeX');
    expect(workflow).not.toContain('mizou5532/steammm');
  });
});

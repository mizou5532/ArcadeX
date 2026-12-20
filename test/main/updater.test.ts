import { EventEmitter } from 'node:events';
import { setLanguage } from '../../src/shared/i18n';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppUpdateState } from '@shared/types';
import { AppUpdateService, packagedUpdater, pickNotes, releaseNotesText, type UpdateInfoLike, type UpdaterLike } from '../../src/main/updater';

/** Fake electron-updater: tests drive its events and promise outcomes. */
class FakeUpdater extends EventEmitter implements UpdaterLike {
  autoDownload = true;
  autoInstallOnAppQuit = false;
  checkForUpdates = vi.fn(async (): Promise<{ isUpdateAvailable: boolean; updateInfo: UpdateInfoLike } | null> => null);
  downloadUpdate = vi.fn(async (): Promise<unknown> => []);
  quitAndInstall = vi.fn();
}

function setup() {
  const fake = new FakeUpdater();
  const service = new AppUpdateService({ updater: fake, currentVersion: '0.2.0' });
  const changes: AppUpdateState[] = [];
  service.on('changed', (s: AppUpdateState) => changes.push(s));
  return { fake, service, changes };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('AppUpdateService', () => {
  it('is unsupported (and never touches an updater) when the app is not packaged', async () => {
    const service = new AppUpdateService({ updater: null, currentVersion: '0.2.0' });
    expect(service.state()).toEqual({ status: 'unsupported', currentVersion: '0.2.0' });
    expect(await service.check()).toEqual({ status: 'unsupported', currentVersion: '0.2.0' });
    await expect(service.download()).resolves.toBeUndefined();
    await expect(service.install()).resolves.toBeUndefined();
    expect(service.state().status).toBe('unsupported');
  });

  it('checkIfStale ne vérifie que si la dernière vérification est assez ancienne (A6)', async () => {
    const { fake, service } = setup();
    await service.checkIfStale(30 * 60_000);
    expect(fake.checkForUpdates).toHaveBeenCalledTimes(1);
    await service.checkIfStale(30 * 60_000);
    expect(fake.checkForUpdates).toHaveBeenCalledTimes(1);
    await service.checkIfStale(30 * 60_000, Date.now() + 31 * 60_000);
    expect(fake.checkForUpdates).toHaveBeenCalledTimes(2);
  });

  it('configures the updater: manual download, install on quit', () => {
    const { fake, service } = setup();
    expect(fake.autoDownload).toBe(false);
    expect(fake.autoInstallOnAppQuit).toBe(true);
    expect(service.state()).toEqual({ status: 'idle', currentVersion: '0.2.0' });
  });

  it('check → available with version and plain-text notes', async () => {
    const { fake, service, changes } = setup();
    fake.checkForUpdates.mockImplementation(async () => {
      fake.emit('checking-for-update');
      const info = { version: '0.3.0', releaseNotes: '<p>Nouvelle <b>pastille</b> &amp; correctifs</p>' };
      fake.emit('update-available', info);
      return { isUpdateAvailable: true, updateInfo: info };
    });
    const state = await service.check();
    expect(state).toEqual({ status: 'available', currentVersion: '0.2.0', version: '0.3.0', notes: 'Nouvelle pastille & correctifs',
      notesDetail: [{ title: '', kind: 'other', items: [{ text: 'Nouvelle pastille & correctifs' }] }] });
    expect(changes.map((s) => s.status)).toEqual(['checking', 'available']);
  });

  it('check → not-available', async () => {
    const { fake, service } = setup();
    fake.checkForUpdates.mockImplementation(async () => {
      fake.emit('update-not-available', { version: '0.2.0' });
      return { isUpdateAvailable: false, updateInfo: { version: '0.2.0' } };
    });
    expect(await service.check()).toEqual({ status: 'not-available', currentVersion: '0.2.0' });
  });

  it('check → error with a short French message (rejection and error event)', async () => {
    const { fake, service } = setup();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    fake.checkForUpdates.mockImplementation(async () => {
      fake.emit('error', new Error('net::ERR_INTERNET_DISCONNECTED'));
      throw new Error('net::ERR_INTERNET_DISCONNECTED');
    });
    const state = await service.check();
    expect(state.status).toBe('error');
    expect(state.error).toBe('Impossible de vérifier les mises à jour. Vérifie ta connexion.');
    expect(state.failedAction).toBe('check');
    expect(state.version).toBeUndefined();
  });

  it('falls back on the check result when no event was emitted', async () => {
    const { fake, service } = setup();
    fake.checkForUpdates.mockResolvedValue({ isUpdateAvailable: true, updateInfo: { version: '0.4.0' } });
    expect(await service.check()).toMatchObject({ status: 'available', version: '0.4.0' });
  });

  it('shares one check between concurrent callers', async () => {
    const { fake, service } = setup();
    let finish!: () => void;
    fake.checkForUpdates.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = () => resolve({ isUpdateAvailable: false, updateInfo: { version: '0.2.0' } });
        }),
    );
    const a = service.check();
    const b = service.check();
    expect(service.state().status).toBe('checking');
    finish();
    await Promise.all([a, b]);
    expect(fake.checkForUpdates).toHaveBeenCalledTimes(1);
  });

  it('download: progress percent → downloaded; a later check keeps the downloaded update', async () => {
    const { fake, service, changes } = setup();
    fake.checkForUpdates.mockResolvedValue({ isUpdateAvailable: true, updateInfo: { version: '0.3.0' } });
    await service.check();
    fake.downloadUpdate.mockImplementation(async () => {
      fake.emit('download-progress', { percent: 41.6, transferred: 1, total: 2, delta: 1, bytesPerSecond: 1 });
      fake.emit('update-downloaded', { version: '0.3.0', downloadedFile: 'x.exe' });
      return ['x.exe'];
    });
    await service.download();
    expect(changes.filter((s) => s.status === 'downloading').map((s) => s.percent)).toEqual([0, 42]);
    expect(service.state()).toMatchObject({ status: 'downloaded', version: '0.3.0', percent: 100 });

    await service.check();
    expect(fake.checkForUpdates).toHaveBeenCalledTimes(1);
    expect(service.state().status).toBe('downloaded');
  });

  it('download failure → error keeping the version, and the download can be retried', async () => {
    const { fake, service } = setup();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    fake.checkForUpdates.mockResolvedValue({ isUpdateAvailable: true, updateInfo: { version: '0.3.0' } });
    await service.check();
    fake.downloadUpdate.mockRejectedValueOnce(new Error('sha512 checksum mismatch'));
    await service.download();
    expect(service.state()).toMatchObject({
      status: 'error',
      version: '0.3.0',
      error: 'Le téléchargement de la mise à jour a échoué.',
      failedAction: 'download',
    });

    fake.downloadUpdate.mockImplementation(async () => {
      fake.emit('update-downloaded', { version: '0.3.0' });
      return [];
    });
    await service.download();
    expect(service.state().status).toBe('downloaded');
  });

  it('a re-check keeps the known version visible while checking', async () => {
    const { fake, service, changes } = setup();
    fake.checkForUpdates.mockResolvedValue({ isUpdateAvailable: true, updateInfo: { version: '0.3.0', releaseNotes: 'Notes' } });
    await service.check();
    changes.length = 0;
    fake.checkForUpdates.mockImplementation(async () => {
      fake.emit('checking-for-update');
      fake.emit('update-available', { version: '0.3.0', releaseNotes: 'Notes' });
      return { isUpdateAvailable: true, updateInfo: { version: '0.3.0' } };
    });
    await service.check();
    expect(changes[0]).toEqual({ status: 'checking', currentVersion: '0.2.0', version: '0.3.0', notes: 'Notes', notesDetail: [{ title: '', kind: 'other', items: [{ text: 'Notes' }] }] });
    expect(service.state()).toMatchObject({ status: 'available', version: '0.3.0' });
  });

  it('available → failed re-check → back to available (the update stays known)', async () => {
    const { fake, service } = setup();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    fake.checkForUpdates.mockResolvedValue({ isUpdateAvailable: true, updateInfo: { version: '0.3.0', releaseNotes: 'Notes' } });
    await service.check();
    fake.checkForUpdates.mockImplementation(async () => {
      fake.emit('error', new Error('offline'));
      throw new Error('offline');
    });
    expect(await service.check()).toEqual({ status: 'available', currentVersion: '0.2.0', version: '0.3.0', notes: 'Notes', notesDetail: [{ title: '', kind: 'other', items: [{ text: 'Notes' }] }] });
    expect(console.warn).toHaveBeenCalledTimes(1);

    fake.checkForUpdates.mockResolvedValue(null);
    expect((await service.check()).status).toBe('available');
  });

  it('a failed download survives a failed re-check (retry still downloads)', async () => {
    const { fake, service } = setup();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    fake.checkForUpdates.mockResolvedValue({ isUpdateAvailable: true, updateInfo: { version: '0.3.0' } });
    await service.check();
    fake.downloadUpdate.mockRejectedValueOnce(new Error('reset'));
    await service.download();
    fake.checkForUpdates.mockRejectedValue(new Error('offline'));
    expect(await service.check()).toMatchObject({ status: 'error', version: '0.3.0', failedAction: 'download' });
  });

  it('download does nothing when no update is available', async () => {
    const { fake, service } = setup();
    await service.download();
    expect(fake.downloadUpdate).not.toHaveBeenCalled();
  });

  it('install calls quitAndInstall only once the update is downloaded', async () => {
    const { fake, service } = setup();
    await service.install();
    expect(fake.quitAndInstall).not.toHaveBeenCalled();
    fake.checkForUpdates.mockResolvedValue({ isUpdateAvailable: true, updateInfo: { version: '0.3.0' } });
    await service.check();
    fake.downloadUpdate.mockImplementation(async () => {
      fake.emit('update-downloaded', { version: '0.3.0' });
      return [];
    });
    await service.download();
    await service.install();
    expect(fake.quitAndInstall).toHaveBeenCalledWith(true, true);
  });

  it('schedules a first check after the delay, then periodic checks', async () => {
    vi.useFakeTimers();
    const { fake, service } = setup();
    fake.checkForUpdates.mockResolvedValue({ isUpdateAvailable: false, updateInfo: { version: '0.2.0' } });
    const stop = service.schedule(10_000, 6 * 3600_000);
    await vi.advanceTimersByTimeAsync(9_999);
    expect(fake.checkForUpdates).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(fake.checkForUpdates).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(6 * 3600_000);
    expect(fake.checkForUpdates).toHaveBeenCalledTimes(2);
    stop();
    await vi.advanceTimersByTimeAsync(6 * 3600_000);
    expect(fake.checkForUpdates).toHaveBeenCalledTimes(2);
  });

  it('schedule is a no-op when unsupported', () => {
    vi.useFakeTimers();
    const service = new AppUpdateService({ updater: null, currentVersion: '0.2.0' });
    service.schedule(10, 20);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('packagedUpdater', () => {
  it('only loads the real updater in the installed app', () => {
    const fake = new FakeUpdater();
    const load = vi.fn(() => fake);
    expect(packagedUpdater(false, load)).toBeNull();
    expect(load).not.toHaveBeenCalled();
    expect(packagedUpdater(true, load)).toBe(fake);
  });
});

describe('releaseNotesText', () => {
  it('turns HTML into plain text and truncates', () => {
    expect(releaseNotesText('<h2>Nouveautés</h2><ul><li>A</li><li>B&nbsp;C</li></ul>')).toBe('Nouveautés A B C');
    const long = releaseNotesText('x'.repeat(500));
    expect(long!.length).toBe(300);
    expect(long!.endsWith('…')).toBe(true);
  });

  it('decodes valid numeric entities and leaves out-of-range ones untouched', () => {
    expect(releaseNotesText('&#233;t&#xE9; &#99999999; &#x110000; &#x10FFFF;')).toBe('été &#99999999; &#x110000; \u{10FFFF}');
    expect(releaseNotesText('&#1' + '0'.repeat(400) + ';')).toBe('&#1' + '0'.repeat(296) + '…');
  });

  it('joins the notes of a list and returns undefined when empty', () => {
    expect(releaseNotesText([{ version: '0.3.0', note: 'Un' }, { version: '0.2.1', note: null }, { version: '0.2.0', note: 'Deux' }])).toBe('Un Deux');
    expect(releaseNotesText('### Nouveautés\n\n- **Steam** en `arrière-plan`\n- Epic')).toBe('Nouveautés : • Steam en arrière-plan • Epic');
    expect(releaseNotesText(null)).toBeUndefined();
    expect(releaseNotesText('  <p> </p> ')).toBeUndefined();
  });
});

describe('UpdaterService — langue', () => {
  it("donne l'erreur de vérification en anglais quand l'appli est en anglais", async () => {
    setLanguage('en');
    try {
      const { fake, service } = setup();
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      fake.checkForUpdates.mockImplementation(async () => {
        throw new Error('net::ERR_INTERNET_DISCONNECTED');
      });
      const state = await service.check();
      expect(state.error).toBe('Couldn’t check for updates. Check your connection.');
    } finally {
      setLanguage('fr');
    }
  });
});

describe('pickNotes — notes de version bilingues', () => {
  it('sépare aussi des notes aux fins de ligne Windows (latest.yml publié)', () => {
    const md = '## What’s new in 0.3.63\r\n- English UI\r\n\r\n---\r\n\r\n## Français\r\n\r\n## Nouveautés de la version 0.3.63\r\n- Interface en anglais\r\n';
    expect(pickNotes(md, 'en')).toBe('## What’s new in 0.3.63\r\n- English UI');
    expect(pickNotes(md, 'fr')).toBe('## Nouveautés de la version 0.3.63\r\n- Interface en anglais');
  });

  const md = '## What’s new in 0.3.63\n- English UI\n\n---\n\n## Français\n\n## Nouveautés de la version 0.3.63\n- Interface en anglais\n';
  const html = '<h2>What’s new</h2><ul><li>English UI</li></ul><hr><h2>Français</h2><h2>Nouveautés</h2><ul><li>Interface en anglais</li></ul>';

  it("garde la partie anglaise en anglais et la partie après « Français » en français", () => {
    expect(pickNotes(md, 'en')).toBe('## What’s new in 0.3.63\n- English UI');
    expect(pickNotes(md, 'fr')).toBe('## Nouveautés de la version 0.3.63\n- Interface en anglais');
    expect(releaseNotesText(pickNotes(html, 'en'))).toBe('What’s new English UI');
    expect(releaseNotesText(pickNotes(html, 'fr'))).toBe('Nouveautés Interface en anglais');
  });

  it('rend tel quel un texte sans partie française (anciennes notes)', () => {
    expect(pickNotes('<h2>Nouveautés</h2><p>A</p>', 'en')).toBe('<h2>Nouveautés</h2><p>A</p>');
  });

  it('suit la langue de l’appli pour la pastille de mise à jour', async () => {
    setLanguage('en');
    try {
      const { fake, service } = setup();
      fake.checkForUpdates.mockResolvedValue({ isUpdateAvailable: true, updateInfo: { version: '9.9.9', releaseNotes: html } });
      const state = await service.check();
      expect(state.notes).toBe('What’s new English UI');
    } finally {
      setLanguage('fr');
    }
  });
});

describe('AppUpdateService — notes en sections (fenêtre « Nouvelle version »)', () => {
  const NOTES = '## What’s new in 0.4.0\n\n### New\n- **Friends page**: see who is playing.\n\n---\n\n## Français\n\n## Nouveautés de la version 0.4.0\n\n### Nouveautés\n- **Page Amis** : vois qui joue.\n';

  it('garde les sections de la langue de l’appli pendant le téléchargement et après une erreur', async () => {
    setLanguage('fr');
    const { fake, service, changes } = setup();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    fake.checkForUpdates.mockResolvedValue({ isUpdateAvailable: true, updateInfo: { version: '0.4.0', releaseNotes: NOTES } });
    await service.check();
    const detail = [{ title: 'Nouveautés', kind: 'new', items: [{ title: 'Page Amis', text: 'vois qui joue.' }] }];
    expect(service.state().notesDetail).toEqual(detail);
    fake.downloadUpdate.mockRejectedValueOnce(new Error('offline'));
    await service.download();
    expect(changes.find((s) => s.status === 'downloading')?.notesDetail).toEqual(detail);
    expect(service.state()).toMatchObject({ status: 'error', notesDetail: detail });
  });

  it('sans notes : pas de sections', async () => {
    const { fake, service } = setup();
    fake.checkForUpdates.mockResolvedValue({ isUpdateAvailable: true, updateInfo: { version: '0.4.0' } });
    await service.check();
    expect(service.state().notesDetail).toBeUndefined();
  });
});

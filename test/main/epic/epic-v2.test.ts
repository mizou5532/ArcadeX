import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { epicV2Dir, parseEpicV2Catalog, parseEpicV2Installations, readAllEpicInstalled, readEpicV2Installed } from '../../../src/main/epic/manifests';
import { loadEpicGames } from '../../../src/main/epic/provider';

// Forme réelle de `installations.jsonl` du nouveau lanceur Epic (rapportée par BoilR n° 641 et DLSS Swapper n° 978).
const header = JSON.stringify({ version: 1, writtenAt: '2026-11-01T10:00:00.000Z', entries: 0 });
const entry = (o: Record<string, unknown>) =>
  JSON.stringify({
    installationId: 'inst-alpha', complete: true, dir: 'C:\\Users\\Joueur\\Epic Games\\AlphaQuest', platform: 'Windows',
    namespace: 'nsA', itemId: 'catA', artifactId: 'AlphaApp', tags: [], pendingVersion: null, version: '2.0.1',
    sidecar: null, launchCommand: '', launchExecutable: 'Alpha.exe', writtenAt: '2026-11-02T10:00:00.000Z', ...o,
  });

const tmps: string[] = [];
const tmpDir = () => {
  const d = mkdtempSync(path.join(os.tmpdir(), 'arcadex-eglv2-'));
  tmps.push(d);
  return d;
};
const prevV2 = process.env.STEAMMM_EPIC_V2_DIR;
afterEach(() => {
  for (const d of tmps.splice(0)) rmSync(d, { recursive: true, force: true });
  process.env.STEAMMM_EPIC_V2_DIR = prevV2;
  delete process.env.STEAMMM_EPIC_MANIFESTS;
  vi.unstubAllGlobals();
});

describe('epicV2Dir', () => {
  it('uses %LOCALAPPDATA%\\com.epicgames.eglv2 on Windows', () => {
    expect(epicV2Dir('win32', { LOCALAPPDATA: 'C:\\Users\\Joueur\\AppData\\Local' })).toBe('C:\\Users\\Joueur\\AppData\\Local\\com.epicgames.eglv2');
  });
  it('falls back to USERPROFILE, honours the override and knows no Mac path yet', () => {
    expect(epicV2Dir('win32', { USERPROFILE: 'C:\\Users\\Joueur' })).toBe('C:\\Users\\Joueur\\AppData\\Local\\com.epicgames.eglv2');
    expect(epicV2Dir('win32', { STEAMMM_EPIC_V2_DIR: '/x', LOCALAPPDATA: 'C:\\L' })).toBe('/x');
    expect(epicV2Dir('darwin', {})).toBeNull();
  });
});

describe('parseEpicV2Installations', () => {
  it('keeps the last line of each installation, only complete games', () => {
    const text = [
      header,
      entry({ complete: false, version: '2.0.0', writtenAt: '2026-11-01T09:00:00.000Z' }),
      entry({}),
      entry({ installationId: 'inst-beta', artifactId: 'BetaApp', itemId: 'catB', dir: 'D:\\Epic\\Beta', complete: false }),
    ].join('\n');
    const r = parseEpicV2Installations(text, { catA: 'Alpha Quest' });
    expect(r).toEqual([
      {
        appName: 'AlphaApp', displayName: 'Alpha Quest', namespace: 'nsA', catalogItemId: 'catA',
        installPath: 'C:\\Users\\Joueur\\Epic Games\\AlphaQuest', version: '2.0.1', sizeOnDisk: 0,
        installedAt: '2026-11-01T09:00:00.000Z', newLauncher: true,
      },
    ]);
  });
  it('drops DLC (parentInstallationId), Unreal Engine, broken lines and a game later marked incomplete', () => {
    const text = [
      header,
      entry({}),
      entry({ installationId: 'inst-dlc', artifactId: 'AlphaDLC', parentInstallationId: 'inst-alpha' }),
      entry({ installationId: 'inst-ue', artifactId: 'UE_5.6', namespace: 'ue' }),
      '{"installationId":"inst-cut", "comp',
      entry({ installationId: 'inst-gamma', artifactId: 'GammaApp' }),
      entry({ installationId: 'inst-gamma', artifactId: 'GammaApp', complete: false }),
    ].join('\r\n');
    expect(parseEpicV2Installations(text).map((g) => g.appName)).toEqual(['AlphaApp']);
  });
  it('uses the folder name when the catalogue does not know the title', () => {
    expect(parseEpicV2Installations(entry({ dir: 'C:\\Epic Games\\Été à Québec\\' }))[0].displayName).toBe('Été à Québec');
  });
  it('returns [] for empty or garbage text', () => {
    expect(parseEpicV2Installations('')).toEqual([]);
    expect(parseEpicV2Installations('pas du json\n[1,2]\nnull')).toEqual([]);
  });
});

describe('parseEpicV2Catalog', () => {
  it('reads { items: { id: { item: { title } } } } and ignores the rest', () => {
    const c = JSON.stringify({ items: { catA: { item: { title: 'Alpha Quest' } }, catB: { item: {} }, catC: { title: 'Gamma' } } });
    expect(parseEpicV2Catalog(c)).toEqual({ catA: 'Alpha Quest', catC: 'Gamma' });
    expect(parseEpicV2Catalog('{')).toEqual({});
    expect(parseEpicV2Catalog('null')).toEqual({});
  });
});

describe('readEpicV2Installed / readAllEpicInstalled', () => {
  it('reads installations.jsonl and the catalogue cache from the launcher folder', async () => {
    const d = tmpDir();
    writeFileSync(path.join(d, 'installations.jsonl'), `${header}\n${entry({})}\n`);
    mkdirSync(path.join(d, 'cache', 'prod'), { recursive: true });
    writeFileSync(path.join(d, 'cache', 'prod', 'catalog-cache.json'), JSON.stringify({ items: { catA: { item: { title: 'Alpha Quest' } } } }));
    const r = await readEpicV2Installed(d);
    expect(r.map((g) => [g.appName, g.displayName])).toEqual([['AlphaApp', 'Alpha Quest']]);
  });
  it('returns [] when the new launcher is absent', async () => {
    expect(await readEpicV2Installed(path.join(tmpDir(), 'absent'))).toEqual([]);
    expect(await readEpicV2Installed(null)).toEqual([]);
  });
  it('merges old and new launchers; the new one wins when the folder moved', async () => {
    const legacy = tmpDir();
    writeFileSync(path.join(legacy, 'a.item'), JSON.stringify({ AppName: 'AlphaApp', DisplayName: 'Alpha Quest', CatalogNamespace: 'nsA', CatalogItemId: 'catA', InstallLocation: 'C:\\Old\\Alpha', AppVersionString: '1.0', InstallSize: 1000 }));
    writeFileSync(path.join(legacy, 'b.item'), JSON.stringify({ AppName: 'BetaApp', DisplayName: 'Beta', CatalogNamespace: 'nsB', CatalogItemId: 'catB', InstallLocation: 'D:\\Epic\\Beta', AppVersionString: '3.0', InstallSize: 500 }));
    const v2 = tmpDir();
    writeFileSync(path.join(v2, 'installations.jsonl'), [header, entry({}), entry({ installationId: 'inst-beta', artifactId: 'BetaApp', itemId: 'catB', dir: 'D:\\Epic\\Beta\\' })].join('\n'));
    process.env.STEAMMM_EPIC_MANIFESTS = legacy;
    process.env.STEAMMM_EPIC_V2_DIR = v2;
    const all = await readAllEpicInstalled();
    const alpha = all.find((g) => g.appName === 'AlphaApp')!;
    const beta = all.find((g) => g.appName === 'BetaApp')!;
    expect(alpha.installPath).toBe('C:\\Users\\Joueur\\Epic Games\\AlphaQuest');
    expect(alpha.newLauncher).toBe(true);
    expect(beta.sizeOnDisk).toBe(500); // même dossier : la fiche de l'ancien lanceur (taille connue) reste
    expect(beta.newLauncher).toBeUndefined();
  });
});

describe('loadEpicGames with the new launcher', () => {
  it('shows a game installed only by the new launcher, size unknown, flagged for launcher updates', async () => {
    const v2 = tmpDir();
    writeFileSync(path.join(v2, 'installations.jsonl'), `${header}\n${entry({})}`);
    process.env.STEAMMM_EPIC_MANIFESTS = path.join(tmpDir(), 'no-legacy');
    process.env.STEAMMM_EPIC_V2_DIR = v2;
    const { games } = await loadEpicGames(null);
    expect(games).toHaveLength(1);
    const g = games[0];
    expect(g).toMatchObject({ id: 'epic:AlphaApp', title: 'AlphaQuest', installed: true, version: '2.0.1', installPath: 'C:\\Users\\Joueur\\Epic Games\\AlphaQuest' });
    expect(g.epic).toEqual({ namespace: 'nsA', catalogItemId: 'catA', appName: 'AlphaApp', newLauncher: true });
    expect(g.sizeOnDisk).toBeUndefined();
    expect(g.install?.installedAt).toBe('2026-11-02T10:00:00.000Z');
  });
});

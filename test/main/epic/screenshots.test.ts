import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { LocalScreenshotRegistry, readLocalEpicScreenshots } from '../../../src/main/epic/screenshots';

const dirs: string[] = [];
afterEach(async () => {
  for (const d of dirs.splice(0)) await rm(d, { recursive: true, force: true });
});

describe('readLocalEpicScreenshots (n° 71)', () => {
  it('détecte les captures dans le dossier du jeu Epic et les sert uniquement par jeton', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'steammm-epic-shots-'));
    dirs.push(root);
    const install = path.join(root, 'game');
    const shotsDir = path.join(install, 'Saved', 'Screenshots');
    await mkdir(shotsDir, { recursive: true });
    await writeFile(path.join(shotsDir, 'shot1.png'), Buffer.from([137, 80, 78, 71]));
    await writeFile(path.join(shotsDir, 'notes.txt'), 'pas une image');

    const registry = new LocalScreenshotRegistry();
    const urls = await readLocalEpicScreenshots(install, 'Alan Wake 2', registry, root);
    expect(urls).toHaveLength(1);
    expect(urls[0]).toMatch(/^steammm-img:\/\/localshot\/[a-f0-9]{24}$/);

    const token = urls[0].split('/').pop()!;
    const loaded = await registry.read(token);
    expect(loaded?.contentType).toBe('image/png');
    expect(loaded?.body.length).toBe(4);

    // Rejette toute tentative de traversée de chemin ou jeton inconnu
    expect(await registry.read('../etc/passwd')).toBeNull();
    expect(await registry.read('000000000000000000000000')).toBeNull();
  });
});

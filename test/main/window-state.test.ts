import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_SIZE, initialBounds, parseWindowState, WindowStateStore } from '../../src/main/window-state';

const SCREEN = { x: 0, y: 0, width: 2560, height: 1400 };
let dir: string;
beforeEach(async () => { dir = await mkdtemp(path.join(os.tmpdir(), 'steammm-win-')); });
afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

describe('window state (n° 37)', () => {
  it('starts at the default size without a saved state', () => {
    expect(initialBounds(null, [SCREEN])).toEqual({ bounds: DEFAULT_SIZE, maximized: false });
  });

  it('restores size, position and maximized state on a visible screen', () => {
    const saved = { bounds: { x: 300, y: 120, width: 1600, height: 1000 }, maximized: true };
    expect(initialBounds(saved, [SCREEN])).toEqual(saved);
  });

  it('forgets a position on an unplugged screen but keeps a sane size', () => {
    const saved = { bounds: { x: 3000, y: 100, width: 1800, height: 1000 }, maximized: false };
    expect(initialBounds(saved, [SCREEN])).toEqual({ bounds: { width: 1440, height: 900 }, maximized: false });
    // Barre du haut au-dessus de l'écran : invisible, donc oubliée aussi.
    expect(initialBounds({ ...saved, bounds: { ...saved.bounds, x: 100, y: -500 } }, [SCREEN]).bounds.x).toBeUndefined();
    // Deuxième écran à gauche : la position est gardée.
    expect(initialBounds({ ...saved, bounds: { ...saved.bounds, x: -1700 } }, [SCREEN, { x: -1920, y: 0, width: 1920, height: 1040 }]).bounds.x).toBe(-1700);
  });

  it('enforces the minimum size and rejects bad files', () => {
    expect(initialBounds({ bounds: { x: 10, y: 10, width: 600, height: 400 }, maximized: false }, [SCREEN]).bounds).toMatchObject({ width: 1100, height: 700 });
    expect(parseWindowState({ bounds: { x: 'a' } })).toBeNull();
    expect(parseWindowState(null)).toBeNull();
  });

  it('saves the last state once after a burst of changes and reads it back', async () => {
    const store = new WindowStateStore(dir, 10_000);
    store.saveSoon({ bounds: { x: 1, y: 2, width: 1200, height: 800 }, maximized: false });
    store.saveSoon({ bounds: { x: 5, y: 6, width: 1300, height: 850 }, maximized: true });
    await store.flush();
    expect(JSON.parse(await readFile(path.join(dir, 'window-state.json'), 'utf8'))).toEqual({ bounds: { x: 5, y: 6, width: 1300, height: 850 }, maximized: true });
    expect(await new WindowStateStore(dir).load()).toEqual({ bounds: { x: 5, y: 6, width: 1300, height: 850 }, maximized: true });
    await writeFile(path.join(dir, 'window-state.json'), '{oops');
    expect(await new WindowStateStore(dir).load()).toBeNull();
  });
});

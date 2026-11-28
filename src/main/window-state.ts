import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * N° 37 : taille, position et état agrandi de la fenêtre, retenus entre deux lancements
 * (`<données>/window-state.json`). Une position hors de tout écran (écran débranché) est oubliée.
 */

export interface Rect { x: number; y: number; width: number; height: number }
export interface WindowState { bounds: Rect; maximized: boolean }

export const DEFAULT_SIZE = { width: 1440, height: 900 };
export const MIN_SIZE = { width: 1100, height: 700 };
/** Surface minimale (px) de la barre du haut qui doit rester visible sur un écran. */
const MIN_VISIBLE = 120;

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function parseWindowState(v: unknown): WindowState | null {
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Record<string, unknown>;
  const b = o.bounds as Record<string, unknown> | undefined;
  if (!b || !isNum(b.x) || !isNum(b.y) || !isNum(b.width) || !isNum(b.height)) return null;
  if (b.width < 200 || b.height < 200) return null;
  return { bounds: { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) }, maximized: o.maximized === true };
}

/**
 * Taille et position à utiliser au lancement, d'après l'état retenu et les zones utiles des écrans.
 * Sans état valide (ou fenêtre hors des écrans) : taille par défaut, centrée par Electron.
 */
export function initialBounds(saved: WindowState | null, workAreas: Rect[]): { bounds: Partial<Rect> & { width: number; height: number }; maximized: boolean } {
  if (!saved) return { bounds: { ...DEFAULT_SIZE }, maximized: false };
  const width = Math.max(MIN_SIZE.width, saved.bounds.width);
  const height = Math.max(MIN_SIZE.height, saved.bounds.height);
  const { x, y } = saved.bounds;
  // La barre du haut (zone de déplacement) doit être visible sur au moins un écran.
  const visible = workAreas.some((a) => {
    const overlapX = Math.min(x + width, a.x + a.width) - Math.max(x, a.x);
    const topInside = y >= a.y - 8 && y < a.y + a.height - 40;
    return overlapX >= MIN_VISIBLE && topInside;
  });
  if (!visible) return { bounds: { width: Math.min(width, DEFAULT_SIZE.width), height: Math.min(height, DEFAULT_SIZE.height) }, maximized: saved.maximized };
  return { bounds: { x, y, width, height }, maximized: saved.maximized };
}

export class WindowStateStore {
  private readonly file: string;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pending: WindowState | null = null;

  constructor(dir: string, private readonly delayMs = 500) {
    this.file = path.join(dir, 'window-state.json');
  }

  async load(): Promise<WindowState | null> {
    try {
      return parseWindowState(JSON.parse(await readFile(this.file, 'utf8')));
    } catch {
      return null;
    }
  }

  /** Enregistre après un court délai (déplacements et redimensionnements en rafale). */
  saveSoon(state: WindowState): void {
    this.pending = state;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), this.delayMs);
  }

  async flush(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const state = this.pending;
    this.pending = null;
    if (!state) return;
    try {
      await mkdir(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.tmp`;
      await writeFile(tmp, JSON.stringify(state));
      await rename(tmp, this.file);
    } catch {
      /* sans gravité : la fenêtre reprendra sa taille par défaut */
    }
  }
}

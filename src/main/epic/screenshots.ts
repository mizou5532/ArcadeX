import { createHash } from 'node:crypto';
import { readdir, readFile, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

/**
 * N° 71 : détection locale des captures d'écran de jeux Epic (dossiers Screenshots / Saved/Screenshots
 * dans le dossier d'installation, plus ~/Pictures/Screenshots/<nom du jeu>).
 * Les fichiers découverts sont enregistrés dans une table de jetons en mémoire pour être servis
 * via `steammm-img://localshot/<token>` sans jamais exposer de chemin arbitraire au rendu.
 */

const IMAGE_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

const MAX_SHOTS = 60;

export class LocalScreenshotRegistry {
  private readonly byToken = new Map<string, string>();

  register(filePath: string): string {
    const resolved = path.resolve(filePath);
    const token = createHash('sha256').update(resolved).digest('hex').slice(0, 24);
    this.byToken.set(token, resolved);
    return `steammm-img://localshot/${token}`;
  }

  async read(token: string): Promise<{ body: Buffer; contentType: string } | null> {
    if (!/^[a-f0-9]{24}$/.test(token)) return null;
    const filePath = this.byToken.get(token);
    if (!filePath) return null;
    const ext = path.extname(filePath).toLowerCase();
    const contentType = IMAGE_MIME[ext];
    if (!contentType) return null;
    try {
      const body = await readFile(filePath);
      return { body, contentType };
    } catch {
      return null;
    }
  }
}

function candidateDirs(installPath: string | undefined, title: string, homeDir: string): string[] {
  const dirs: string[] = [];
  if (installPath) {
    dirs.push(
      path.join(installPath, 'Screenshots'),
      path.join(installPath, 'screenshots'),
      path.join(installPath, 'Saved', 'Screenshots'),
      path.join(installPath, 'Saved', 'Screenshots', 'WindowsClient'),
      path.join(installPath, 'Saved', 'Screenshots', 'WindowsNoEditor'),
    );
  }
  const safeTitle = title.replace(/[<>:"/\\|?*]/g, '').trim();
  if (safeTitle) {
    dirs.push(path.join(homeDir, 'Pictures', 'Screenshots', safeTitle));
  }
  return dirs;
}

/** Liste les captures locales d'un jeu Epic (les plus récentes d'abord) et les enregistre dans `registry`. */
export async function readLocalEpicScreenshots(
  installPath: string | undefined,
  title: string,
  registry: LocalScreenshotRegistry,
  homeDir = os.homedir(),
): Promise<string[]> {
  const found: Array<{ url: string; mtime: number; name: string }> = [];
  const seen = new Set<string>();

  for (const dir of candidateDirs(installPath, title, homeDir)) {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      if (!e.isFile()) continue;
      const ext = path.extname(e.name).toLowerCase();
      if (!IMAGE_MIME[ext]) continue;
      const full = path.resolve(dir, e.name);
      if (seen.has(full)) continue;
      const s = await stat(full).catch(() => null);
      if (!s?.isFile()) continue;
      seen.add(full);
      found.push({ url: registry.register(full), mtime: s.mtimeMs, name: e.name });
    }
  }

  found.sort((a, b) => b.mtime - a.mtime || b.name.localeCompare(a.name));
  return found.slice(0, MAX_SHOTS).map((f) => f.url);
}

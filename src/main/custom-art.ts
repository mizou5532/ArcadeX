import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ArtKind } from '@shared/types';
import { isAllowedImageUrl } from './image-cache';

/**
 * N° 35 : images choisies par l'utilisateur sur son PC. Le rendu envoie le fichier en data URL ;
 * il est vérifié (type et signature), copié dans `<données>/custom-art/<aléatoire>.<ext>` et servi
 * par le protocole `steammm-img://custom/<nom>`. Une image SteamGridDB reste une adresse https
 * (mise en cache disque comme les autres).
 */

export const ART_KINDS: readonly ArtKind[] = ['cover', 'hero', 'logo'];
export const CUSTOM_ART_PREFIX = 'steammm-img://custom/';
export const MAX_CUSTOM_ART_BYTES = 15 * 1024 * 1024;

const TYPES: Record<string, { ext: string; contentType: string }> = {
  'image/png': { ext: 'png', contentType: 'image/png' },
  'image/jpeg': { ext: 'jpg', contentType: 'image/jpeg' },
  'image/jpg': { ext: 'jpg', contentType: 'image/jpeg' },
  'image/webp': { ext: 'webp', contentType: 'image/webp' },
  'image/gif': { ext: 'gif', contentType: 'image/gif' },
};
const CONTENT_TYPE_BY_EXT: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };
const NAME_RE = /^[a-f0-9]{16}\.(png|jpg|webp|gif)$/;

export const isArtKind = (v: unknown): v is ArtKind => typeof v === 'string' && (ART_KINDS as readonly string[]).includes(v);

/** Le contenu correspond-il vraiment au type annoncé ? (signature des premiers octets) */
function hasSignature(ext: string, b: Buffer): boolean {
  if (ext === 'png') return b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (ext === 'jpg') return b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  if (ext === 'gif') return b.length > 6 && b.subarray(0, 4).toString('latin1') === 'GIF8';
  if (ext === 'webp') return b.length > 12 && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP';
  return false;
}

/** null si ce n'est pas une image png / jpeg / webp / gif valide de taille raisonnable. */
export function decodeImageDataUrl(dataUrl: string): { ext: string; data: Buffer } | null {
  const m = /^data:([a-z/+.-]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl);
  if (!m) return null;
  const type = TYPES[m[1].toLowerCase()];
  if (!type) return null;
  if (m[2].length > Math.ceil((MAX_CUSTOM_ART_BYTES * 4) / 3) + 8) return null;
  const data = Buffer.from(m[2], 'base64');
  if (data.length === 0 || data.length > MAX_CUSTOM_ART_BYTES) return null;
  if (!hasSignature(type.ext, data)) return null;
  return { ext: type.ext, data };
}

/** Nom de fichier d'une image locale (`steammm-img://custom/<nom>`), sinon null. */
export function customArtFileName(url: string): string | null {
  if (!url.startsWith(CUSTOM_ART_PREFIX)) return null;
  const name = url.slice(CUSTOM_ART_PREFIX.length);
  return NAME_RE.test(name) ? name : null;
}

/** Adresse acceptée comme image personnalisée : fichier local copié, ou image https d'un hôte autorisé. */
export function isValidCustomArtUrl(url: string): boolean {
  return customArtFileName(url) !== null || isAllowedImageUrl(url);
}

export class CustomArtFiles {
  constructor(
    private readonly dir: string,
    private readonly randomName: () => string = () => randomBytes(8).toString('hex'),
  ) {}

  /** Rejette avec Error('bad-image') si le fichier n'est pas une image acceptée. */
  async save(dataUrl: string): Promise<string> {
    const img = decodeImageDataUrl(dataUrl);
    if (!img) throw new Error('bad-image');
    const name = `${this.randomName()}.${img.ext}`;
    if (!NAME_RE.test(name)) throw new Error('bad-image');
    await mkdir(this.dir, { recursive: true });
    const file = path.join(this.dir, name);
    const tmp = `${file}.tmp`;
    await writeFile(tmp, img.data);
    await rename(tmp, file);
    return CUSTOM_ART_PREFIX + name;
  }

  async read(name: string): Promise<{ body: Buffer; contentType: string } | null> {
    if (!NAME_RE.test(name)) return null;
    try {
      const body = await readFile(path.join(this.dir, name));
      return { body, contentType: CONTENT_TYPE_BY_EXT[name.split('.').pop()!] };
    } catch {
      return null;
    }
  }

  /** Supprime le fichier d'une image locale (sans effet pour une adresse https). */
  async remove(url: string): Promise<void> {
    const name = customArtFileName(url);
    if (name) await rm(path.join(this.dir, name), { force: true });
  }
}

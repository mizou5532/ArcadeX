import { useEffect, useState, type CSSProperties } from 'react';
import type { AccentId } from './appearance';
import { imageSrc } from './image-src';

/**
 * N° 31 : ambiance aux couleurs du jeu. Une couleur vive est extraite de l'illustration (réduite à
 * 32 × 32 dans un canvas) ; la bannière et la fiche s'en servent pour un halo et une teinte de fond,
 * et pour l'accent si l'utilisateur a choisi « Couleur du jeu ».
 */

export type Rgb = [number, number, number];

function toHsl([r, g, b]: Rgb): [number, number, number] {
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = max === rn ? (gn - bn) / d + (gn < bn ? 6 : 0) : max === gn ? (bn - rn) / d + 2 : (rn - gn) / d + 4;
  h /= 6;
  return [h, s, l];
}

function fromHsl([h, s, l]: [number, number, number]): Rgb {
  if (s === 0) return [l, l, l].map((v) => Math.round(v * 255)) as Rgb;
  const hue = (p: number, q: number, t: number) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [hue(p, q, h + 1 / 3), hue(p, q, h), hue(p, q, h - 1 / 3)].map((v) => Math.round(v * 255)) as Rgb;
}

/**
 * Couleur vive dominante : les pixels assez saturés et ni trop sombres ni trop clairs sont rangés
 * par teinte (24 secteurs) ; le secteur le plus « lourd » (nombre × saturation) l'emporte et sa
 * moyenne est renvoyée. `null` si l'image n'a pas assez de couleur (le thème garde son accent).
 */
export function pickAmbientColor(data: Uint8ClampedArray): Rgb | null {
  const buckets = Array.from({ length: 24 }, () => ({ w: 0, r: 0, g: 0, b: 0 }));
  let opaque = 0;
  for (let i = 0; i + 3 < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    opaque++;
    const rgb: Rgb = [data[i], data[i + 1], data[i + 2]];
    const [h, s, l] = toHsl(rgb);
    if (s < 0.25 || l < 0.12 || l > 0.88) continue;
    const bucket = buckets[Math.min(23, Math.floor(h * 24))];
    const w = s;
    bucket.w += w;
    bucket.r += rgb[0] * w;
    bucket.g += rgb[1] * w;
    bucket.b += rgb[2] * w;
  }
  const best = buckets.reduce((a, b) => (b.w > a.w ? b : a));
  // Il faut une part de couleur visible (au moins ~3 % de pixels pleinement saturés).
  if (opaque === 0 || best.w < opaque * 0.03) return null;
  return [Math.round(best.r / best.w), Math.round(best.g / best.w), Math.round(best.b / best.w)];
}

/** Version lisible comme accent : saturation ≥ 55 %, luminosité entre 50 et 65 %. */
export function toAccent(rgb: Rgb): Rgb {
  const [h, s, l] = toHsl(rgb);
  return fromHsl([h, Math.max(s, 0.55), Math.min(0.65, Math.max(0.5, l))]);
}

const css = ([r, g, b]: Rgb) => `color(srgb ${(r / 255).toFixed(3)} ${(g / 255).toFixed(3)} ${(b / 255).toFixed(3)})`;
const luminance = ([r, g, b]: Rgb) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

/** Variables CSS posées sur la bannière et la fiche (vide si pas de couleur ou ambiance coupée). */
export function ambientStyle(color: Rgb | null, opts: { ambient: boolean; accent: AccentId }): Record<string, string> {
  if (!color) return {};
  const style: Record<string, string> = {};
  if (opts.ambient) style['--ambient'] = css(toAccent(color));
  if (opts.accent === 'auto') {
    const accent = toAccent(color);
    style['--accent'] = css(accent);
    style['--on-accent'] = luminance(accent) > 0.55 ? 'color-mix(in srgb, black 88%, var(--accent))' : 'white';
  }
  return style;
}

// ---- Lecture de l'image (navigateur) ------------------------------------------------------------

const cache = new Map<string, Rgb | null>();

function readColor(url: string): Promise<Rgb | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 32;
        canvas.height = 32;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return resolve(null);
        ctx.drawImage(img, 0, 0, 32, 32);
        resolve(pickAmbientColor(ctx.getImageData(0, 0, 32, 32).data));
      } catch {
        resolve(null); // image d'une autre origine sans CORS : pas de couleur
      }
    };
    img.onerror = () => resolve(null);
    img.src = imageSrc(url);
  });
}

/** Couleur d'ambiance de la première illustration lisible parmi `srcs` (mémorisée par adresse). */
export function useAmbientColor(srcs: (string | undefined)[], enabled: boolean): Rgb | null {
  const list = srcs.filter((s): s is string => !!s);
  const key = list.join('\0');
  const [state, setState] = useState<{ key: string; color: Rgb | null }>(() => ({ key, color: cache.get(list[0] ?? '') ?? null }));
  useEffect(() => {
    if (!enabled || list.length === 0) return;
    let cancelled = false;
    (async () => {
      for (const url of list) {
        if (!cache.has(url)) cache.set(url, await readColor(url));
        const color = cache.get(url) ?? null;
        if (color) {
          if (!cancelled) setState({ key, color });
          return;
        }
      }
      if (!cancelled) setState({ key, color: null });
    })();
    return () => {
      cancelled = true;
    };
    // `key` résume `list`.
  }, [key, enabled]); // eslint-disable-line react-hooks/exhaustive-deps
  return enabled && state.key === key ? state.color : null;
}

/** Halo de la bannière : lueur colorée en bas à gauche et léger voile de couleur. */
export const AMBIENT_GLOW: CSSProperties = {
  background:
    'radial-gradient(ellipse 70% 60% at 15% 100%, color-mix(in srgb, var(--ambient) 38%, transparent), transparent 70%)',
};

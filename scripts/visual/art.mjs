// Générateur d'images de remplacement (SVG) pour les URL du CDN Steam, bloqué dans ce conteneur.
// Donne un rendu proche de vraies illustrations : dégradés, halo, silhouettes, titres.
import { readFileSync } from 'node:fs';

export function loadTitles(demoPath) {
  const src = readFileSync(demoPath, 'utf8');
  const map = new Map();
  const re = /art: '(\d+)', title: (?:'((?:[^'\\]|\\.)*)'|"([^"]*)")/g;
  let m;
  while ((m = re.exec(src))) map.set(m[1], (m[2] ?? m[3]).replace(/\\'/g, "'"));
  return map;
}

function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function lines(title, maxChars) {
  const words = title.replace(/[™®]/g, '').split(/\s+/);
  const out = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > maxChars && cur) {
      out.push(cur);
      cur = w;
    } else cur = (cur + ' ' + w).trim();
  }
  if (cur) out.push(cur);
  return out.slice(0, 3);
}

function scene(w, h, seed, { bright = false } = {}) {
  const r = rng(seed);
  const hue = Math.floor(r() * 360);
  const hue2 = (hue + 30 + Math.floor(r() * 60)) % 360;
  const glowHue = (hue + 180 + Math.floor(r() * 60)) % 360;
  const l1 = bright ? 62 : 16 + Math.floor(r() * 10);
  const l2 = bright ? 78 : 30 + Math.floor(r() * 16);
  const gx = 0.45 + r() * 0.4;
  const gy = 0.2 + r() * 0.3;
  let mountains = '';
  for (let layer = 0; layer < 3; layer++) {
    const base = h * (0.55 + layer * 0.12);
    let d = `M0 ${h} L0 ${base}`;
    const steps = 8 + layer * 3;
    for (let i = 1; i <= steps; i++) {
      const x = (w / steps) * i;
      const y = base - r() * h * (0.28 - layer * 0.06);
      d += ` L${x.toFixed(0)} ${y.toFixed(0)}`;
    }
    d += ` L${w} ${h} Z`;
    mountains += `<path d="${d}" fill="hsl(${hue} 35% ${Math.max(3, (bright ? 40 : 12) - layer * 4)}%)" opacity="${0.75 + layer * 0.1}"/>`;
  }
  let stars = '';
  for (let i = 0; i < 40; i++) {
    stars += `<circle cx="${(r() * w).toFixed(0)}" cy="${(r() * h * 0.6).toFixed(0)}" r="${(r() * 2.2 + 0.4).toFixed(1)}" fill="white" opacity="${(r() * 0.6 + 0.2).toFixed(2)}"/>`;
  }
  const figX = w * (0.55 + r() * 0.25);
  const figS = h * 0.22;
  const figure = `<g fill="hsl(${hue} 40% 6%)"><circle cx="${figX}" cy="${h * 0.52}" r="${figS * 0.22}"/><path d="M${figX - figS * 0.35} ${h * 0.95} Q${figX} ${h * 0.45} ${figX + figS * 0.35} ${h * 0.95} Z"/></g>`;
  return {
    hue,
    body: `<defs>
<linearGradient id="sky" x1="0" y1="0" x2="0.3" y2="1"><stop offset="0" stop-color="hsl(${hue} 55% ${l1}%)"/><stop offset="1" stop-color="hsl(${hue2} 60% ${l2}%)"/></linearGradient>
<radialGradient id="glow" cx="${gx}" cy="${gy}" r="0.45"><stop offset="0" stop-color="hsl(${glowHue} 95% 72%)" stop-opacity="0.95"/><stop offset="1" stop-color="hsl(${glowHue} 90% 60%)" stop-opacity="0"/></radialGradient>
</defs>
<rect width="${w}" height="${h}" fill="url(#sky)"/><rect width="${w}" height="${h}" fill="url(#glow)"/>${stars}${mountains}${figure}`,
  };
}

export function svgFor(kind, appId, title) {
  const seed = hash(appId);
  // Quelques images claires pour éprouver la lisibilité du texte posé dessus.
  const bright = ['1145360', '413150', '504230'].includes(appId);
  const t = esc(title ?? `App ${appId}`);
  if (kind === 'logo') {
    const ls = lines(title ?? `App ${appId}`, 14);
    const fs = ls.length === 1 ? 96 : ls.length === 2 ? 78 : 62;
    const hue = hash(appId + 'logo') % 360;
    const text = ls
      .map((l, i) => `<text x="8" y="${fs * (i + 1) + 8}" font-family="DejaVu Serif" font-weight="bold" font-size="${fs}" letter-spacing="2" fill="url(#lg)" stroke="rgba(0,0,0,.55)" stroke-width="3" paint-order="stroke">${esc(l.toUpperCase())}</text>`)
      .join('');
    const h = fs * ls.length + 30;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="${h}" viewBox="0 0 900 ${h}"><defs><linearGradient id="lg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="hsl(${hue} 80% 78%)"/></linearGradient></defs>${text}</svg>`;
  }
  const dims = {
    hero: [1920, 620],
    cover: [600, 900],
    header: [460, 215],
    capsule: [616, 353],
  }[kind];
  const [w, h] = dims;
  const s = scene(w, h, seed, { bright });
  let label = '';
  if (kind === 'cover') {
    const ls = lines(title ?? '', 11);
    const fs = 64;
    label = ls
      .map((l, i) => `<text x="40" y="${h - 60 - (ls.length - 1 - i) * (fs + 6)}" font-family="DejaVu Sans" font-weight="bold" font-size="${fs}" fill="white" stroke="rgba(0,0,0,.4)" stroke-width="4" paint-order="stroke">${esc(l.toUpperCase())}</text>`)
      .join('');
  } else if (kind === 'header' || kind === 'capsule') {
    const fs = kind === 'header' ? 34 : 44;
    label = `<text x="${w / 2}" y="${h / 2 + fs / 3}" text-anchor="middle" font-family="DejaVu Sans" font-weight="bold" font-size="${fs}" fill="white" stroke="rgba(0,0,0,.45)" stroke-width="3" paint-order="stroke">${t.toUpperCase().slice(0, 22)}</text>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${s.body}${label}</svg>`;
}

export function kindOf(file) {
  if (file.startsWith('library_hero')) return 'hero';
  if (file.startsWith('logo')) return 'logo';
  if (file.startsWith('library_600x900')) return 'cover';
  if (file.startsWith('header')) return 'header';
  if (file.startsWith('capsule')) return 'capsule';
  return 'header';
}

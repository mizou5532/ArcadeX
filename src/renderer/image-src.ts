// N° 9 : dans l'appli Electron, les images passent par le cache disque du processus principal
// (protocole steammm-img, voir src/main/image-cache.ts). Hors Electron (aperçu web, tests), l'adresse
// du CDN est gardée telle quelle.

export const IMAGE_SCHEME = 'steammm-img';

const STEAM_HTTP_RE = /^http:\/\/((?:[a-z0-9-]+\.)*(?:steampowered\.com|steamstatic\.com)|steamcdn-a\.akamaihd\.net|steamcommunity-a\.akamaihd\.net|steamuserimages-a\.akamaihd\.net)\//i;

export function normalizeImageUrl(url: string): string {
  return STEAM_HTTP_RE.test(url) ? `https://${url.slice('http://'.length)}` : url;
}

export function imageSrc(url: string): string {
  const normalized = normalizeImageUrl(url);
  const inApp = typeof window !== 'undefined' && !!(window as { steammm?: unknown }).steammm;
  if (!inApp || !normalized.startsWith('https://')) return normalized;
  return `${IMAGE_SCHEME}://img/?u=${encodeURIComponent(normalized)}`;
}

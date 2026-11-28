// N° 9 : dans l'appli Electron, les images passent par le cache disque du processus principal
// (protocole steammm-img, voir src/main/image-cache.ts). Hors Electron (aperçu web, tests), l'adresse
// du CDN est gardée telle quelle.

export const IMAGE_SCHEME = 'steammm-img';

export function imageSrc(url: string): string {
  const inApp = typeof window !== 'undefined' && !!(window as { steammm?: unknown }).steammm;
  if (!inApp || !url.startsWith('https://')) return url;
  return `${IMAGE_SCHEME}://img/?u=${encodeURIComponent(url)}`;
}

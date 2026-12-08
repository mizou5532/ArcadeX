/**
 * Content-Security-Policy (P-3) : défense en profondeur sur la fenêtre principale.
 *
 * - En production Electron (`target: 'electron'`), les images passent par le protocole
 *   `steammm-img:` (liste blanche d'hôtes dans `image-cache.ts`), les polices `@fontsource` sont
 *   embarquées localement (`'self'`) et aucun script en ligne n'est autorisé.
 * - En aperçu web (`target: 'web'`), les images démo viennent directement des CDN https.
 * - `includeFrameAncestors` est réservé à l'en-tête HTTP (`session.webRequest`), car la directive
 *   `frame-ancestors` est ignorée dans une balise `<meta>`.
 */
export function buildCsp(opts: {
  target: 'electron' | 'web';
  isDev?: boolean;
  includeFrameAncestors?: boolean;
}): string {
  const { target, isDev = false, includeFrameAncestors = false } = opts;
  const imgSrc =
    target === 'electron'
      ? "'self' steammm-img: data: blob:"
      : "'self' https: data: blob:";
  const scriptSrc = isDev ? "'self' 'unsafe-inline'" : "'self'";
  const connectSrc = isDev
    ? "'self' steammm-img: ws: http://localhost:* http://127.0.0.1:*"
    : target === 'electron'
      ? "'self' steammm-img:"
      : "'self'";
  const directives = [
    "default-src 'self'",
    `script-src ${scriptSrc}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src ${imgSrc}`,
    "font-src 'self' data:",
    "media-src 'self' https://*.steamstatic.com https://*.steampowered.com https://*.akamaihd.net blob:",
    `connect-src ${connectSrc}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ];
  if (includeFrameAncestors) directives.push("frame-ancestors 'none'");
  return directives.join('; ');
}

/** Détermine si une réponse `onHeadersReceived` appartient au document de l'appli (et non à Epic OAuth). */
export function shouldApplyAppCsp(url: string, devOrigin?: string): boolean {
  if (url.startsWith('file://')) return true;
  if (devOrigin) {
    try {
      return new URL(url).origin === new URL(devOrigin).origin;
    } catch {
      return false;
    }
  }
  return false;
}

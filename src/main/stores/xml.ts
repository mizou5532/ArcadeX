/** Lecture minimale des fichiers XML des lanceurs (manifestes Xbox, installerdata.xml d'EA), sans dépendance. */

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g, (whole, e: string) => {
    if (!e.startsWith('#')) return ENTITIES[e];
    const code = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}

export const withoutComments = (xml: string) => xml.replace(/^\uFEFF/, '').replace(/<!--[\s\S]*?-->/g, '');

/** Attributs de la première balise `<name …>` (valeurs entre guillemets, « > » permis dedans). */
export function element(xml: string, name: string): Record<string, string> | null {
  const m = new RegExp(`<${name}((?:\\s+[\\w:.-]+\\s*=\\s*(?:"[^"]*"|'[^']*'))*)\\s*/?>`).exec(xml);
  if (!m) return null;
  const attrs: Record<string, string> = {};
  for (const a of m[1].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[a[1]] = decodeEntities(a[2] ?? a[3]).trim();
  return attrs;
}

/** Texte de la première balise `<name>…</name>`. */
export function text(xml: string, name: string): string | undefined {
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([^<]*)</${name}>`).exec(xml);
  return (m && decodeEntities(m[1]).trim()) || undefined;
}

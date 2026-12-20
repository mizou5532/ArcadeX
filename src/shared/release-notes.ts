/**
 * Notes de version structurées pour la fenêtre « Nouvelle version » (maquette A, 2026-12-20).
 *
 * Les notes arrivent de `latest.yml` (Markdown de build/release-notes.md) ou de GitHub (HTML).
 * On en tire des sections (### Titre) et des points (- **Titre** : phrase). Le genre d'une section
 * vient de son titre : « New / Nouveautés », « Improved / Améliorations », « Fixed / Corrections ».
 */

export type ReleaseNoteKind = 'new' | 'improved' | 'fixed' | 'other';

export interface ReleaseNoteItem {
  /** Le début en gras du point (« **Page Amis** … »), s'il y en a un. */
  title?: string;
  text: string;
}

export interface ReleaseNoteSection {
  title: string;
  kind: ReleaseNoteKind;
  items: ReleaseNoteItem[];
}

/** Un point avec le genre et le titre de sa section, prêt à afficher. */
export interface ReleaseNotePoint extends ReleaseNoteItem {
  kind: ReleaseNoteKind;
  section: string;
}

const MAX_ITEMS = 24;
const MAX_TEXT = 400;
const MAX_TITLE = 80;
const MAX_HIGHLIGHTS = 3;

const ENTITIES: Record<string, string> = { nbsp: ' ', lt: '<', gt: '>', quot: '"', apos: "'", amp: '&', rsquo: '’', lsquo: '‘', laquo: '«', raquo: '»', hellip: '…' };

function decodeEntities(s: string): string {
  return s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (m, dec?: string, hex?: string, name?: string) => {
    if (dec || hex) {
      const code = dec ? Number(dec) : parseInt(hex!, 16);
      return Number.isInteger(code) && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[name!.toLowerCase()] ?? m;
  });
}

/** HTML de GitHub → Markdown simple (titres, puces, gras), le reste en texte. */
function htmlToMarkdown(html: string): string {
  return decodeEntities(
    html
      .replace(/<h([1-6])[^>]*>/gi, (_m, n: string) => `\n${'#'.repeat(Number(n))} `)
      .replace(/<\/h[1-6]>/gi, '\n')
      .replace(/<li[^>]*>/gi, '\n- ')
      .replace(/<\/?(?:strong|b)\b[^>]*>/gi, '**')
      .replace(/<(?:br|hr)\b[^>]*>|<\/?(?:p|div|ul|ol|li|blockquote|pre|table|tr|td|th)\b[^>]*>/gi, '\n')
      .replace(/<[^>]*>/g, ''),
  );
}

function clip(s: string, max: number): string {
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
}

/** Retire la mise en forme Markdown en ligne (gras, code, liens). */
function plain(s: string): string {
  return s
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\*\*|__|`/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function sectionKind(title: string): ReleaseNoteKind {
  const t = title.toLowerCase();
  if (/^(?:new\b|nouveau|nouveauté|nouvelle|ajout|added)/.test(t)) return 'new';
  if (/^(?:improv|amélior|better|mieux)/.test(t)) return 'improved';
  if (/^(?:fix|bug|correct|corrig|répar)/.test(t)) return 'fixed';
  return 'other';
}

/** « What’s new in 0.3.71 » / « Nouveautés de la version 0.3.71 » : titre du document, pas une section. */
const DOC_TITLE = /what.?s new in|nouveautés de la version|^(?:arcadex|steammm)\s+v?\d/i;

function toItem(raw: string): ReleaseNoteItem | null {
  // « **Titre** : phrase » (séparateur obligatoire). Sans séparateur (« **Ce bouton** montre… »),
  // le gras fait partie de la phrase : on garde la phrase entière, sans titre.
  const m = /^\*\*(.+?)\*\*\s*[:：–—]\s*([\s\S]*)$/.exec(raw.trim()) ?? /^\*\*(.+?)\*\*\s*$/.exec(raw.trim());
  if (m) {
    const title = clip(plain(m[1]!).replace(/[\s:：.]+$/, ''), MAX_TITLE);
    const text = clip(plain(m[2] ?? ''), MAX_TEXT);
    if (title && text) return { title, text };
    if (title || text) return { text: title || text };
    return null;
  }
  const text = clip(plain(raw), MAX_TEXT);
  return text ? { text } : null;
}

/** Notes (Markdown ou HTML) → sections. Vide si rien d'utile. */
export function parseReleaseNotes(raw: string | null | undefined): ReleaseNoteSection[] {
  if (!raw || !raw.trim()) return [];
  const md = /<[a-z][^>]*>/i.test(raw) ? htmlToMarkdown(raw) : raw;
  const sections: ReleaseNoteSection[] = [];
  let section: ReleaseNoteSection | null = null;
  let buf: string | null = null; // point en cours (peut tenir sur plusieurs lignes)
  let count = 0;

  const flush = () => {
    if (buf === null) return;
    const item = toItem(buf);
    buf = null;
    if (!item || count >= MAX_ITEMS) return;
    if (!section) {
      section = { title: '', kind: 'other', items: [] };
      sections.push(section);
    }
    section.items.push(item);
    count += 1;
  };

  for (const line of md.split(/\r?\n/)) {
    const heading = /^\s*#{1,6}\s+(.*?)\s*#*\s*$/.exec(line);
    if (heading) {
      flush();
      const title = plain(heading[1]!);
      if (!title || DOC_TITLE.test(title) || /^français$|^english$/i.test(title)) continue;
      section = { title: clip(title, MAX_TITLE), kind: sectionKind(title), items: [] };
      sections.push(section);
      continue;
    }
    const bullet = /^\s*(?:[-*•]|\d+[.)])\s+(.*)$/.exec(line);
    if (bullet) {
      flush();
      buf = bullet[1]!;
      continue;
    }
    if (!line.trim() || /^\s*(?:---+|\*\*\*+)\s*$/.test(line)) {
      flush();
      continue;
    }
    buf = buf === null ? line : `${buf} ${line.trim()}`;
  }
  flush();
  return sections.filter((s) => s.items.length > 0);
}

/**
 * Les points à mettre en avant (tuiles) et le reste (cartes compactes).
 * En avant : les nouveautés (3 au plus) ; sans section « Nouveautés », les premiers points.
 */
export function splitHighlights(sections: ReleaseNoteSection[]): { highlights: ReleaseNotePoint[]; rest: ReleaseNotePoint[] } {
  const points: ReleaseNotePoint[] = sections.flatMap((s) => s.items.map((it) => ({ ...it, kind: s.kind, section: s.title })));
  const hasNew = points.some((p) => p.kind === 'new');
  const highlights: ReleaseNotePoint[] = [];
  const rest: ReleaseNotePoint[] = [];
  for (const p of points) {
    const eligible = hasNew ? p.kind === 'new' : p.kind !== 'fixed';
    if (eligible && highlights.length < MAX_HIGHLIGHTS) highlights.push(p);
    else rest.push(p);
  }
  return { highlights, rest };
}

/** Compte le nombre de nouveautés, d'améliorations et de corrections dans des notes structurées. */
export function countReleaseKinds(sections: ReleaseNoteSection[]): { new: number; improved: number; fixed: number; other: number } {
  const counts = { new: 0, improved: 0, fixed: 0, other: 0 };
  for (const s of sections) counts[s.kind] += s.items.length;
  return counts;
}

/** Sujet visuel détecté automatiquement pour illustrer chaque nouveauté et amélioration. */
export type ReleaseNoteTopic =
  | 'bundles'
  | 'free'
  | 'search'
  | 'wishlist'
  | 'low'
  | 'settings'
  | 'friends'
  | 'xbox'
  | 'gog'
  | 'epic'
  | 'steam'
  | 'salon'
  | 'window'
  | 'speed'
  | 'store'
  | 'fix'
  | 'general';

const TOPIC_RULES: readonly [ReleaseNoteTopic, RegExp][] = [
  ['bundles', /\bbundles?\b|\bhumble\b|\bfanatical\b/i],
  ['free', /\bgratuits?\b|\bfree games?\b|\bgiveaway|\brappels?\b|\breminders?\b/i],
  ['search', /\brecherche\b|\bsearch\b|\bctrl\+k\b|\bcmd\+k\b|\bpalette\b/i],
  ['wishlist', /\bliste de souhaits?\b|\bwishlist\b|\bsuivre le prix\b|\btrack price\b/i],
  ['low', /\bplus bas\b|\bhistorical low\b|\blowest\b|\bisthereanydeal\b|\bitad\b/i],
  ['settings', /\bmasquer\b|\bcacher\b|\bhide\b|\bréglages?\b|\bsettings?\b|\boption\b|\bparamètre/i],
  ['friends', /\bamis?\b|\bfriends?\b|\ben commun\b|\bsoirées?|\brivalit/i],
  ['xbox', /\bxbox\b|\bgame pass\b/i],
  ['gog', /\bgog\b|\bgalaxy\b/i],
  ['epic', /\bepic\b|\blegendary\b/i],
  ['salon', /\bsalon\b|\bcouch\b|\bmanettes?\b|\bcontrollers?\b|\bgamepads?\b|\btélé/i],
  ['window', /\bfenêtres?\b|\bwindows?\b|\bbarre du haut\b|\btop bar\b|\bpanneau|\bthèmes?\b|\bthemes?\b|\bdesign\b|\bmise à jour\b|\bupdate\b|\bnew version\b|\bnouvelle version\b|\billustr|\bicônes?\b|\bicons?\b|\bvisuels?\b|\bcartes?\b/i],
  ['speed', /\brapide\b|\bléger\b|\blégère\b|\bvitesse\b|\bperformance\b|\bfast\b|\blightweight\b|\bstartup\b/i],
  ['store', /\bboutique\b|\bstore\b|\bsoldes?\b|\bdeals?\b|\bcomparateur\b|\bprice\b|\bprix\b|\brabais\b/i],
  ['steam', /\bsteam\b/i],
];

function matchTopic(raw: string): ReleaseNoteTopic | null {
  if (!raw) return null;
  for (const [topic, re] of TOPIC_RULES) {
    if (re.test(raw)) return topic;
  }
  return null;
}

/**
 * Associe chaque point de note de version à un sujet visuel (icône + couleur + mini-illustration).
 * On analyse le titre en priorité pour éviter les faux positifs (ex. « Prix dans la recherche rapide » → `search`,
 * « Option pour masquer la Boutique » → `settings`, « Badge Plus bas historique » → `low`).
 */
export function detectReleaseTopic(point: { title?: string; text: string; kind?: ReleaseNoteKind }): ReleaseNoteTopic {
  const fromTitle = point.title ? matchTopic(point.title) : null;
  if (fromTitle) return fromTitle;
  const fromText = matchTopic(point.text);
  if (fromText) return fromText;
  return point.kind === 'fixed' ? 'fix' : 'general';
}


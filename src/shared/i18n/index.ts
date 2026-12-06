import { en } from './en';

/** Langues de l'interface. Réglage propre à chaque ordinateur (`SystemPrefs.language`). */
export type Language = 'en' | 'fr';
export const LANGUAGES: readonly Language[] = ['en', 'fr'];
/** Choix A de l'utilisateur : anglais au premier lancement, y compris sans réglage enregistré. */
export const DEFAULT_LANGUAGE: Language = 'en';
/** Libellé du choix de langue, identique dans les deux langues pour qu'on le trouve sans lire l'autre. */
export const LANGUAGE_LABEL = 'Language / Langue';
export const LANGUAGE_NAMES: Record<Language, string> = { en: 'English', fr: 'Français' };

/** Clé de traduction : le texte français lui-même, présent dans `en.ts`. */
export type MsgKey = keyof typeof en;
export type Params = Record<string, string | number>;

const dictionaries: Record<Language, Partial<Record<string, string>>> = { en, fr: {} };
const LOCALES: Record<Language, string> = { en: 'en-CA', fr: 'fr-FR' };

let current: Language = DEFAULT_LANGUAGE;
const listeners = new Set<(l: Language) => void>();

export function isLanguage(v: unknown): v is Language {
  return v === 'en' || v === 'fr';
}

export function getLanguage(): Language {
  return current;
}

export function setLanguage(l: Language): void {
  if (!isLanguage(l) || l === current) return;
  current = l;
  for (const fn of [...listeners]) fn(l);
}

export function onLanguageChange(fn: (l: Language) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function fill(text: string, params?: Params): string {
  if (!params) return text;
  // Une seule passe : un paramètre qui contient « {x} » n'est pas relu.
  return text.replace(/\{(\w+)\}/g, (m, name: string) => (Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : m));
}

/** Texte dans la langue courante. En français, la clé est le texte. */
export function t(key: MsgKey, params?: Params): string {
  return fill(dictionaries[current][key] ?? key, params);
}

/** Pluriel selon les règles de la langue (`Intl.PluralRules`) ; `{n}` vaut le nombre. */
export function plural(n: number, one: MsgKey, other: MsgKey, params?: Params): string {
  const cat = pluralRules().select(n);
  // En français, le nombre reste écrit tel quel (« 1685 jeux »), comme avant la traduction.
  const shown = current === 'fr' ? String(n) : numberFormat().format(n);
  return t(cat === 'one' ? one : other, { ...params, n: shown });
}

/** Code de langue pour `Intl` et `toLocale…String`. */
export function locale(): string {
  return LOCALES[current];
}

const cache = new Map<string, unknown>();
function memo<T>(kind: string, opts: object | undefined, make: () => T): T {
  const key = `${kind}|${current}|${JSON.stringify(opts ?? {})}`;
  let v = cache.get(key) as T | undefined;
  if (v === undefined) {
    v = make();
    cache.set(key, v);
  }
  return v;
}

export function numberFormat(opts?: Intl.NumberFormatOptions): Intl.NumberFormat {
  return memo('n', opts, () => new Intl.NumberFormat(locale(), opts));
}

export function dateFormat(opts?: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  return memo('d', opts, () => new Intl.DateTimeFormat(locale(), opts));
}

function pluralRules(): Intl.PluralRules {
  return memo('p', undefined, () => new Intl.PluralRules(locale()));
}

/** Tri alphabétique selon la langue, sans tenir compte des accents ni de la casse. */
export function compareText(a: string, b: string): number {
  return memo('c', undefined, () => new Intl.Collator(locale(), { sensitivity: 'base', numeric: true })).compare(a, b);
}

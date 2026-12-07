import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_LANGUAGE, compareText, dateFormat, getLanguage, isLanguage, locale, numberFormat, onLanguageChange, plural, setLanguage, t } from '../../src/shared/i18n';
import { en } from '../../src/shared/i18n/en';

afterEach(() => setLanguage('fr'));

describe('i18n — langue', () => {
  it("l'anglais est la langue par défaut", () => {
    expect(DEFAULT_LANGUAGE).toBe('en');
  });

  it('reconnaît seulement en et fr', () => {
    expect(isLanguage('en')).toBe(true);
    expect(isLanguage('fr')).toBe(true);
    expect(isLanguage('de')).toBe(false);
    expect(isLanguage(undefined)).toBe(false);
  });

  it('prévient les abonnés quand la langue change, une seule fois par changement', () => {
    setLanguage('fr');
    const seen: string[] = [];
    const off = onLanguageChange((l) => seen.push(l));
    setLanguage('en');
    setLanguage('en');
    setLanguage('fr');
    off();
    setLanguage('en');
    expect(seen).toEqual(['en', 'fr']);
    expect(getLanguage()).toBe('en');
  });
});

describe('i18n — t()', () => {
  it('rend la clé en français et sa traduction en anglais', () => {
    setLanguage('fr');
    expect(t('Réglages')).toBe('Réglages');
    setLanguage('en');
    expect(t('Réglages')).toBe('Settings');
  });

  it('remplace les paramètres dans les deux langues', () => {
    setLanguage('fr');
    expect(t('Jouer à {title}', { title: 'Hades' })).toBe('Jouer à Hades');
    setLanguage('en');
    expect(t('Jouer à {title}', { title: 'Hades' })).toBe('Play {title}'.replace('{title}', 'Hades'));
  });

  it("n'interprète pas un paramètre comme un autre paramètre", () => {
    setLanguage('fr');
    expect(t('Jouer à {title}', { title: '{title}' })).toBe('Jouer à {title}');
  });

  it("chaque traduction anglaise garde les mêmes paramètres que sa clé", () => {
    const names = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
    for (const [k, v] of Object.entries(en)) expect(names(v), k).toBe(names(k));
  });

  it('refuse à la compilation une clé sans traduction', () => {
    // @ts-expect-error — clé absente du dictionnaire anglais
    expect(t('Phrase qui n’existe nulle part')).toBe('Phrase qui n’existe nulle part');
  });
});

describe('i18n — pluriels', () => {
  it('suit les règles du français (0 et 1 au singulier)', () => {
    setLanguage('fr');
    expect(plural(0, '{n} jeu', '{n} jeux')).toBe('0 jeu');
    expect(plural(1, '{n} jeu', '{n} jeux')).toBe('1 jeu');
    expect(plural(2, '{n} jeu', '{n} jeux')).toBe('2 jeux');
  });

  it("suit les règles de l'anglais (0 au pluriel)", () => {
    setLanguage('en');
    expect(plural(0, '{n} jeu', '{n} jeux')).toBe('0 games');
    expect(plural(1, '{n} jeu', '{n} jeux')).toBe('1 game');
    expect(plural(1685, '{n} jeu', '{n} jeux')).toBe('1,685 games');
  });

  it('écrit le nombre à la française (« 1 685 jeux »)', () => {
    setLanguage('fr');
    expect(plural(1685, '{n} jeu', '{n} jeux').replace(/\s/g, ' ')).toBe('1 685 jeux');
    expect(plural(12345, '{n} jeu', '{n} jeux').replace(/\s/g, ' ')).toBe('12 345 jeux');
  });
});

describe('i18n — formats', () => {
  it('met en forme nombres et dates selon la langue', () => {
    const d = new Date(Date.UTC(2026, 11, 6, 12));
    setLanguage('en');
    expect(locale()).toBe('en-CA');
    expect(numberFormat().format(1234.5)).toBe('1,234.5');
    expect(dateFormat({ day: 'numeric', month: 'long', timeZone: 'UTC' }).format(d)).toBe('December 6');
    setLanguage('fr');
    expect(locale()).toBe('fr-FR');
    expect(numberFormat().format(1234.5).replace(/\s/g, ' ')).toBe('1 234,5');
    expect(dateFormat({ day: 'numeric', month: 'long', timeZone: 'UTC' }).format(d)).toBe('6 décembre');
  });

  it('réutilise le même objet de mise en forme pour les mêmes options', () => {
    setLanguage('en');
    expect(numberFormat({ maximumFractionDigits: 1 })).toBe(numberFormat({ maximumFractionDigits: 1 }));
    expect(dateFormat({ month: 'long' })).not.toBe(dateFormat({ month: 'short' }));
  });

  it('trie selon la langue, sans tenir compte des accents et de la casse', () => {
    setLanguage('fr');
    expect(['été', 'Eau', 'zèbre', 'abc'].sort(compareText)).toEqual(['abc', 'Eau', 'été', 'zèbre']);
  });
});

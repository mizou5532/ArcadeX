import { getLanguage } from './i18n';

/** Libellés des avis Steam, en anglais (tel que Steam les donne) et en français. */
const REVIEWS: readonly (readonly [en: string, fr: string])[] = [
  ['Overwhelmingly Positive', 'Extrêmement positives'],
  ['Very Positive', 'Très positives'],
  ['Mostly Positive', 'Plutôt positives'],
  ['Positive', 'Positives'],
  ['Mixed', 'Variables'],
  ['Mostly Negative', 'Plutôt négatives'],
  ['Negative', 'Négatives'],
  ['Very Negative', 'Très négatives'],
  ['Overwhelmingly Negative', 'Extrêmement négatives'],
];

/**
 * Libellé d'avis Steam dans la langue de l'appli, qu'il ait été enregistré en anglais ou en
 * français (cache d'une ancienne langue) ; un libellé inconnu est rendu tel quel.
 */
export function reviewLabel(label: string): string {
  const key = label.trim().toLowerCase();
  const row = REVIEWS.find(([en, fr]) => en.toLowerCase() === key || fr.toLowerCase() === key);
  if (!row) return label;
  return getLanguage() === 'en' ? row[0] : row[1];
}

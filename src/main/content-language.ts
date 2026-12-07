import { getLanguage } from '@shared/i18n';

/** Paramètre `l` des API Steam (boutique, succès) selon la langue de l'appli. */
export function steamLanguage(): 'english' | 'french' {
  return getLanguage() === 'en' ? 'english' : 'french';
}

/** Paramètre `locale` des API Epic selon la langue de l'appli. */
export function epicLocale(): 'en-US' | 'fr' {
  return getLanguage() === 'en' ? 'en-US' : 'fr';
}

/** Chemin de langue des pages de la boutique Epic (« /en-US/ », « /fr/ »). */
export function epicStorePath(): string {
  return getLanguage() === 'en' ? 'en-US' : 'fr';
}

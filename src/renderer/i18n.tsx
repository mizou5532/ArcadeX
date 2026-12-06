import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { DEFAULT_LANGUAGE, getLanguage, isLanguage, onLanguageChange, setLanguage, type Language } from '@shared/i18n';
import type { SteammmApi } from '@shared/types';
import { api } from './bridge';

function applyHtmlLang(l: Language): void {
  if (typeof document !== 'undefined') document.documentElement.lang = l;
}

/** Avant le premier rendu : la langue enregistrée sur cet ordinateur (absente = anglais). */
export async function initLanguage(source: Pick<SteammmApi, 'getSystemPrefs'> = api): Promise<void> {
  let lang: Language = DEFAULT_LANGUAGE;
  try {
    const prefs = await source.getSystemPrefs();
    if (isLanguage(prefs.language)) lang = prefs.language;
  } catch {
    /* langue par défaut */
  }
  setLanguage(lang);
  applyHtmlLang(lang);
}

/**
 * Rend à nouveau tout l'arbre quand la langue change : la clé force le remontage, aucun texte
 * calculé avant le changement (mémo, état local) ne peut rester dans l'ancienne langue.
 * Les données (React Query) sont au-dessus et sont gardées.
 */
export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState<Language>(getLanguage);
  useEffect(() => onLanguageChange(setLang), []);
  useEffect(() => applyHtmlLang(lang), [lang]);
  return <Fragment key={lang}>{children}</Fragment>;
}

/** Change la langue tout de suite et l'enregistre (réglage propre à cet ordinateur). */
export async function chooseLanguage(l: Language): Promise<void> {
  setLanguage(l);
  await api.setSystemPrefs({ language: l });
}

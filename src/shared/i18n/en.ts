/**
 * Dictionnaire anglais. Clé = texte français tel qu'écrit dans le code (`t('Réglages')`),
 * valeur = son anglais. Une clé absente d'ici est refusée par le typecheck.
 * Les paramètres `{nom}` doivent être les mêmes des deux côtés (vérifié par test/shared/i18n.test.ts).
 */
export const en = {
  'Réglages': 'Settings',
  'Jouer à {title}': 'Play {title}',
  '{n} jeu': '{n} game',
  '{n} jeux': '{n} games',
} satisfies Record<string, string>;

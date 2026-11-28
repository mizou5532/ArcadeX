// Position de défilement de chaque entrée d'historique (n° 1 et 2) : une nouvelle page s'ouvre en haut,
// un retour (Précédent / Suivant) retrouve la position où on l'avait laissée.

const positions = new Map<string, number>();

export function rememberScroll(key: string, y: number): void {
  positions.set(key, y);
}

/** POP = Précédent / Suivant : position mémorisée ; PUSH / REPLACE = nouvelle page : en haut. */
export function scrollTarget(key: string, navigationType: 'POP' | 'PUSH' | 'REPLACE'): number {
  return navigationType === 'POP' ? (positions.get(key) ?? 0) : 0;
}

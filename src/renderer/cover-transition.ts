// N° 8 : transition « jaquette → fiche ». Au clic, la jaquette note sa position et son image ;
// la fiche du même jeu, qui s'ouvre juste après, les reprend pour faire grandir une copie de la
// jaquette jusqu'à sa bannière (components/CoverZoom.tsx).

export interface CoverRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Au-delà, la fiche ne s'est pas ouverte « depuis » la jaquette : pas de transition. */
const MAX_AGE_MS = 1200;

let pending: { id: string; rect: CoverRect; src: string; at: number } | null = null;

export function recordCoverTransition(id: string, rect: CoverRect, src: string): void {
  pending = { id, rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height }, src, at: Date.now() };
}

/** Lit le départ enregistré pour ce jeu sans l'effacer (sûr même si React initialise deux fois). */
export function peekCoverTransition(id: string): { rect: CoverRect; src: string } | null {
  const p = pending;
  if (!p || p.id !== id || Date.now() - p.at > MAX_AGE_MS) return null;
  return { rect: p.rect, src: p.src };
}

/** Rend le départ enregistré pour ce jeu (une seule fois), ou null. */
export function takeCoverTransition(id: string): { rect: CoverRect; src: string } | null {
  const p = pending;
  pending = null;
  if (!p || p.id !== id || Date.now() - p.at > MAX_AGE_MS) return null;
  return { rect: p.rect, src: p.src };
}

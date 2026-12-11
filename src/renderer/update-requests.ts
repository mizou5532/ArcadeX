import { useSyncExternalStore } from 'react';

/**
 * Demandes de mise à jour en cours, par jeu (n° 8 de l'audit) : un double clic sur « Mettre à jour »
 * (panneau, fiche, jaquette) n'envoie qu'une seule demande, et le bouton reste grisé jusqu'à la réponse.
 */
const inFlight = new Set<string>();
const listeners = new Set<() => void>();

const notify = () => listeners.forEach((l) => l());

/** Réserve la demande pour ce jeu ; `false` si une demande est déjà en cours (ne rien renvoyer). */
export function beginUpdateRequest(id: string): boolean {
  if (inFlight.has(id)) return false;
  inFlight.add(id);
  notify();
  return true;
}

export function endUpdateRequest(id: string): void {
  if (inFlight.delete(id)) notify();
}

export function isUpdateRequestInFlight(id: string): boolean {
  return inFlight.has(id);
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

/** Vrai tant qu'une demande de mise à jour pour ce jeu attend sa réponse. */
export function useUpdateRequestInFlight(id: string): boolean {
  return useSyncExternalStore(subscribe, () => inFlight.has(id), () => false);
}

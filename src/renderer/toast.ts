// Petit bus d'événements : permet au pont démo (hors React) d'afficher des toasts.

export const DEMO_MESSAGE = 'Mode démo : action simulée';

/**
 * Message du toast quand une action (Jouer, Installer, Mettre à jour, Actualiser, téléchargements
 * Steam) échoue : le processus principal rejette avec Error('demo') en mode démo.
 */
export function actionErrorMessage(e: unknown): string {
  if (e instanceof Error && e.message === 'windows-only') return 'Ce jeu n’existe que sur Windows : lance-le depuis ton PC.';
  return e instanceof Error && e.message === 'demo' ? DEMO_MESSAGE : "L'action a échoué. Réessaie.";
}

type Listener = (message: string) => void;
const listeners = new Set<Listener>();

export function emitToast(message: string): void {
  listeners.forEach((l) => l(message));
}

export function onToast(l: Listener): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

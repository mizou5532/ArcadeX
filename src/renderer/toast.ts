import { t } from '@shared/i18n';
// Petit bus d'événements : permet au pont démo (hors React) d'afficher des toasts.

export const demoMessage = () => t('Mode démo : action simulée');

/**
 * Message du toast quand une action (Jouer, Installer, Mettre à jour, Actualiser, téléchargements
 * Steam) échoue : le processus principal rejette avec Error('demo') en mode démo.
 */
export function actionErrorMessage(e: unknown): string {
  if (e instanceof Error && e.message === 'windows-only') return t('Ce jeu n’existe que sur Windows : lance-le depuis ton PC.');
  if (e instanceof Error && e.message === 'steam-game-running') return t('Un jeu Steam est en cours : ferme-le avant de redémarrer Steam.');
  if (e instanceof Error && e.message === 'steam-missing') return t('Steam est introuvable sur cet ordinateur.');
  if (e instanceof Error && e.message === 'no-launch') return t('ArcadeX ne peut pas faire cette action pour ce jeu : passe par son lanceur.');
  if (e instanceof Error && e.message === 'launch-refused') return t('Lancement refusé : la commande enregistrée pour ce jeu n’est pas sûre. Actualise la bibliothèque.');
  if (e instanceof Error && e.message === 'no-store') return t('Aucune page boutique connue pour ce jeu.');
  if (e instanceof Error && e.message === 'console-only') return t('Ce jeu a été joué sur console : il ne se lance pas sur ce PC.');
  if (e instanceof Error && e.message === 'manual-path-refused') return t('Ce fichier ne peut pas être ajouté : choisis un programme, un raccourci ou une application.');
  return e instanceof Error && e.message === 'demo' ? demoMessage() : t("L'action a échoué. Réessaie.");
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

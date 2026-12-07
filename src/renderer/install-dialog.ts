import { t } from '@shared/i18n';
/** Ouverture de la fenêtre « Installer » depuis n'importe quel bouton (une seule fenêtre, montée dans Shell). */
type Listener = (id: string | null) => void;
const listeners = new Set<Listener>();

export function openInstallDialog(id: string): void {
  listeners.forEach((l) => l(id));
}

export function onInstallDialog(l: Listener): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

/** Message d'erreur d'installation lisible. */
export function installErrorMessage(e: unknown): string | null {
  const m = e instanceof Error ? e.message : '';
  if (m === 'already-installing') return t('Ce jeu a déjà un dossier d’installation : il est en cours d’installation ou déjà installé.');
  if (m === 'already-installed') return t('Ce jeu est déjà installé.');
  if (m === 'steam-game-running') return t('Un jeu Steam est en cours : ferme-le d’abord, Steam doit redémarrer pour lancer l’installation.');
  if (m === 'steam-missing') return t('Steam est introuvable sur cet ordinateur.');
  return null;
}

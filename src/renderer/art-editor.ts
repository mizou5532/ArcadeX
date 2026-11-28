// N° 35 : ouverture de la fenêtre « Personnaliser les images » depuis n'importe quel menu de jeu.
// Petit bus (comme toast.ts) : le menu se ferme aussitôt, la fenêtre vit dans Shell.

type Listener = (gameId: string) => void;
const listeners = new Set<Listener>();

export function openArtEditor(gameId: string): void {
  listeners.forEach((l) => l(gameId));
}

export function onOpenArtEditor(l: Listener): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

/** Lit un fichier choisi par l'utilisateur en data URL. */
export function readFileAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => (typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('bad-image')));
    reader.onerror = () => reject(new Error('bad-image'));
    reader.readAsDataURL(file);
  });
}

export const ACCEPTED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
export const MAX_IMAGE_BYTES = 15 * 1024 * 1024;

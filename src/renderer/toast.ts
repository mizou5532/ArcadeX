// Petit bus d'événements : permet au pont démo (hors React) d'afficher des toasts.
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

import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { ZOOMS, getAppearance, setAppearance } from './appearance';
import { api } from './bridge';
import { actionErrorMessage, emitToast } from './toast';

/** N° 11 : liste affichée par l'aide « ? » (components/ShortcutsHelp.tsx). */
export const SHORTCUTS: { keys: string; label: string }[] = [
  { keys: 'Ctrl K', label: 'Rechercher un jeu' },
  { keys: 'Ctrl 1 · Ctrl 2 · Ctrl 3', label: 'Accueil · Bibliothèque · Stats' },
  { keys: 'Ctrl ,', label: 'Réglages' },
  { keys: 'Alt ← · Alt →', label: 'Page précédente · suivante (ou boutons latéraux de la souris)' },
  { keys: 'F5', label: 'Actualiser la bibliothèque' },
  { keys: 'F11', label: 'Basculer le plein écran' },
  { keys: 'Ctrl + · Ctrl − · Ctrl 0', label: "Agrandir · réduire · taille normale de l'interface" },
  { keys: '← ↑ → ↓', label: 'Se déplacer partout (jaquettes, boutons, menus) ; la 1re flèche sélectionne' },
  { keys: 'Page préc. · Page suiv.', label: 'Fiche précédente · suivante (sur une fiche)' },
  { keys: 'Entrée · Ctrl Entrée', label: 'Ouvrir / valider · Jouer (ou installer)' },
  { keys: 'Échap', label: 'Fermer un menu ou une fenêtre, sinon revenir en arrière' },
  { keys: 'Manette', label: 'Croix ou stick : se déplacer · A : valider · B : retour · LB / RB : fiche précédente / suivante · Menu : rechercher' },
  { keys: '?', label: 'Afficher cette aide' },
];

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));

function stepZoom(dir: -1 | 0 | 1): void {
  const a = getAppearance();
  const i = ZOOMS.indexOf(a.zoom);
  const zoom = dir === 0 ? 1 : ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, i + dir))];
  if (zoom !== a.zoom) setAppearance({ ...a, zoom });
}

/** Raccourcis globaux (montés une fois, dans Shell) et boutons latéraux de la souris. */
export function useGlobalShortcuts({ openSearch, openHelp }: { openSearch: () => void; openHelp: () => void }): void {
  const navigate = useNavigate();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const ctrl = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      let handled = true;
      if (ctrl && k === 'k') openSearch();
      else if (ctrl && !e.altKey && ['1', '2', '3', ','].includes(e.key)) {
        navigate({ '1': '/', '2': '/library', '3': '/stats', ',': '/settings' }[e.key]!);
      } else if (e.altKey && e.key === 'ArrowLeft') navigate(-1);
      else if (e.altKey && e.key === 'ArrowRight') navigate(1);
      else if (e.key === 'F5') void api.refresh().catch((err: unknown) => emitToast(actionErrorMessage(err)));
      else if (e.key === 'F11') {
        void api
          .getWindowState()
          .then((s) => api.setFullScreen(!s.fullScreen))
          .catch(() => undefined);
      } else if (ctrl && (e.key === '=' || e.key === '+')) stepZoom(1);
      else if (ctrl && e.key === '-') stepZoom(-1);
      else if (ctrl && e.key === '0') stepZoom(0);
      else if (e.key === '?' && !isTyping(e.target)) openHelp();
      else handled = false;
      if (handled) e.preventDefault();
    };
    // Boutons latéraux de la souris (Windows : XButton1 / XButton2 → boutons 3 et 4).
    const onMouse = (e: MouseEvent) => {
      if (e.button === 3) navigate(-1);
      else if (e.button === 4) navigate(1);
      else return;
      e.preventDefault();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mouseup', onMouse);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mouseup', onMouse);
    };
  }, [navigate, openSearch, openHelp]);
}

import { t } from '@shared/i18n';
import { useEffect } from 'react';
import { padEvents, setKeyNavMode } from './spatial-nav';
import { emitToast } from './toast';

/**
 * Manette (spec 2026-11-29-keyboard-gamepad-design) : API Gamepad, disposition standard (Xbox /
 * PlayStation). Chaque bouton devient une touche du clavier envoyée à l'élément sélectionné : tout ce
 * qui marche au clavier marche à la manette.
 */

export type PadAction = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight' | 'Enter' | 'Escape' | 'PageUp' | 'PageDown' | 'Search' | 'Home' | 'Details';

/** Boutons de la disposition standard → action. */
const BUTTONS: Record<number, PadAction> = {
  12: 'ArrowUp',
  13: 'ArrowDown',
  14: 'ArrowLeft',
  15: 'ArrowRight',
  0: 'Enter',
  1: 'Escape',
  3: 'Details',
  4: 'PageUp',
  5: 'PageDown',
  9: 'Search',
  16: 'Home',
};
const REPEATABLE = new Set<PadAction>(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
export const REPEAT_DELAY_MS = 350;
export const REPEAT_EVERY_MS = 110;
const STICK = 0.55;

export interface PadLike { buttons: readonly { pressed: boolean }[]; axes: readonly number[]; mapping?: string }
/** Action tenue et moment de son prochain envoi (répétition). */
export type PadState = Map<PadAction, number>;

function held(pad: PadLike): Set<PadAction> {
  const out = new Set<PadAction>();
  pad.buttons.forEach((b, i) => {
    if (b?.pressed && BUTTONS[i]) out.add(BUTTONS[i]);
  });
  const [x = 0, y = 0] = pad.axes;
  if (x <= -STICK) out.add('ArrowLeft');
  if (x >= STICK) out.add('ArrowRight');
  if (y <= -STICK) out.add('ArrowUp');
  if (y >= STICK) out.add('ArrowDown');
  return out;
}

/**
 * Actions à envoyer à cet instant : un appui donne une action tout de suite ; une direction tenue
 * se répète (350 ms puis toutes les 110 ms) ; les autres boutons ne se répètent pas.
 */
export function padActions(pad: PadLike, state: PadState, now: number): PadAction[] {
  // Volants, pédales, joysticks… (disposition non standard) : ignorés, un axe au repos à ±1 enverrait des flèches sans fin.
  if (pad.mapping !== undefined && pad.mapping !== 'standard') return [];
  const down = held(pad);
  const out: PadAction[] = [];
  for (const a of [...state.keys()]) if (!down.has(a)) state.delete(a);
  for (const a of down) {
    const next = state.get(a);
    if (next === undefined) {
      out.push(a);
      state.set(a, REPEATABLE.has(a) ? now + REPEAT_DELAY_MS : Infinity);
    } else if (now >= next) {
      out.push(a);
      state.set(a, now + REPEAT_EVERY_MS);
    }
  }
  return out;
}

export interface PadExtraHandlers {
  onHome?: () => void;
  onDetails?: () => void;
}

/** Joue une action comme une touche : Entrée clique un bouton ou un lien (une touche simulée ne le ferait pas). */
export function dispatchPadAction(
  a: PadAction,
  openSearch: () => void,
  doc: Document = document,
  extras?: PadExtraHandlers,
): void {
  setKeyNavMode(true);
  if (a === 'Search') return openSearch();
  if (a === 'Home') {
    if (extras?.onHome) extras.onHome();
    else if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('steammm:salon-menu'));
    return;
  }
  if (a === 'Details') {
    if (extras?.onDetails) extras.onDetails();
    else if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('steammm:salon-details'));
    return;
  }
  const target = (doc.activeElement instanceof HTMLElement ? doc.activeElement : null) ?? doc.body;
  if (
    a === 'Enter' &&
    target !== doc.body &&
    target.matches(
      'button, a[href], [role="button"], [role="tab"], [role^="menuitem"], [role="option"], [role="switch"], [role="radio"], input[type="checkbox"], summary',
    )
  ) {
    target.click();
    return;
  }
  const ev = new KeyboardEvent('keydown', { key: a, bubbles: true, cancelable: true });
  padEvents.add(ev);
  target.dispatchEvent(ev);
}

let suspendCount = 0;

/** Suspend temporairement la navigation par manette (ex. pendant le Test manette). */
export function suspendGamepadNav(paused: boolean): void {
  suspendCount = Math.max(0, suspendCount + (paused ? 1 : -1));
}

export function isGamepadNavSuspended(): boolean {
  return suspendCount > 0;
}

/** Monté une fois (Shell) : lit les manettes quand la fenêtre a le focus. */
export function useGamepadNavigation({
  openSearch,
  onHome,
  onDetails,
}: {
  openSearch: () => void;
  onHome?: () => void;
  onDetails?: () => void;
}): void {
  useEffect(() => {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return;
    const states = new Map<number, PadState>();
    let frame = 0;
    const anyPad = () => [...navigator.getGamepads()].some((p) => p?.connected && p.mapping === 'standard');
    const extras: PadExtraHandlers = { onHome, onDetails };
    const loop = () => {
      frame = 0;
      // Pas de manette ou fenêtre en arrière-plan : la boucle s'arrête (relancée au branchement / au retour).
      if (!document.hasFocus() || !anyPad()) return;
      frame = requestAnimationFrame(loop);
      if (suspendCount > 0) {
        states.clear();
        return;
      }
      const now = performance.now();
      for (const pad of navigator.getGamepads()) {
        if (!pad || !pad.connected) continue;
        let st = states.get(pad.index);
        if (!st) states.set(pad.index, (st = new Map()));
        for (const a of padActions(pad, st, now)) dispatchPadAction(a, openSearch, document, extras);
      }
    };
    const start = () => {
      if (!frame) frame = requestAnimationFrame(loop);
    };
    const onConnect = (e: GamepadEvent) => {
      emitToast(t('Manette connectée : {name}', { name: e.gamepad.id.replace(/\s*\(.*\)\s*$/, '') || t('manette') }));
      start();
    };
    const onDisconnect = (e: GamepadEvent) => states.delete(e.gamepad.index);
    const onFocus = () => start();
    window.addEventListener('gamepadconnected', onConnect);
    window.addEventListener('gamepaddisconnected', onDisconnect);
    window.addEventListener('focus', onFocus);
    // Manette déjà branchée au lancement (Chromium la signale au premier appui).
    if (anyPad()) start();
    return () => {
      window.removeEventListener('gamepadconnected', onConnect);
      window.removeEventListener('gamepaddisconnected', onDisconnect);
      window.removeEventListener('focus', onFocus);
      cancelAnimationFrame(frame);
      frame = 0;
    };
  }, [openSearch, onHome, onDetails]);
}

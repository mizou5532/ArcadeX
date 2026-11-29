import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';

/**
 * Navigation au clavier partout (spec 2026-11-29-keyboard-gamepad-design) : les flèches déplacent la
 * sélection vers l'élément le plus proche dans la direction ; Échap revient en arrière. Les gestions
 * existantes (grille de la bibliothèque, carrousels, menus, champs) passent avant : touche déjà
 * traitée = ignorée.
 */

export type Direction = 'up' | 'down' | 'left' | 'right';
export interface Box { left: number; top: number; width: number; height: number }

/** Touches envoyées par la manette (dispatchPadAction) : elles ne font rien dans un champ, on y déplace la sélection. */
export const padEvents = new WeakSet<Event>();

const KEY_DIR: Record<string, Direction> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };

/**
 * Le candidat le plus proche dans la direction : son centre doit être dans le demi-plan visé ;
 * score = distance dans l'axe + 2 × décalage perpendiculaire (moins s'ils se chevauchent sur cet axe).
 */
export function pickNext<T>(from: Box, candidates: readonly { item: T; box: Box }[], dir: Direction): T | null {
  const cx = from.left + from.width / 2;
  const cy = from.top + from.height / 2;
  let best: { item: T; score: number } | null = null;
  for (const c of candidates) {
    const b = c.box;
    const bx = b.left + b.width / 2;
    const by = b.top + b.height / 2;
    let primary: number;
    let ortho: number;
    let overlap: boolean;
    if (dir === 'left' || dir === 'right') {
      primary = dir === 'right' ? b.left - (from.left + from.width) : from.left - (b.left + b.width);
      if ((dir === 'right' ? bx - cx : cx - bx) <= 1) continue;
      ortho = Math.abs(by - cy);
      overlap = b.top < from.top + from.height && b.top + b.height > from.top;
    } else {
      primary = dir === 'down' ? b.top - (from.top + from.height) : from.top - (b.top + b.height);
      if ((dir === 'down' ? by - cy : cy - by) <= 1) continue;
      ortho = Math.abs(bx - cx);
      overlap = b.left < from.left + from.width && b.left + b.width > from.left;
    }
    const score = Math.max(0, primary) + (overlap ? 0.5 : 2) * ortho;
    if (!best || score < best.score) best = { item: c.item, score };
  }
  return best?.item ?? null;
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [role="button"]:not([aria-disabled="true"])';

const isTextField = (el: Element | null): el is HTMLElement =>
  el instanceof HTMLElement && (el.isContentEditable || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || (el.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit', 'range'].includes((el as HTMLInputElement).type)));

function visible(el: HTMLElement): boolean {
  const r = el.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return false;
  const st = getComputedStyle(el);
  return st.visibility !== 'hidden' && st.display !== 'none' && el.closest('[aria-hidden="true"], [inert]') === null;
}

/** Zone de navigation : la fenêtre ou le menu ouvert le plus récent, sinon toute la page. */
export function navScope(doc: Document = document): ParentNode {
  const layers = [...doc.querySelectorAll<HTMLElement>('[role="dialog"], [role="menu"], [aria-modal="true"]')].filter(visible);
  return layers.at(-1) ?? doc;
}

function candidates(scope: ParentNode, except: Element | null): { item: HTMLElement; box: Box }[] {
  return [...scope.querySelectorAll<HTMLElement>(FOCUSABLE)]
    // Ni l'élément sélectionné, ni ce qu'il contient (boutons « Jouer » / « … » d'une jaquette), ni ce qui le contient.
    .filter((el) => el !== except && !(except && (except.contains(el) || el.contains(except))) && visible(el))
    .map((el) => {
      const r = el.getBoundingClientRect();
      return { item: el, box: { left: r.left, top: r.top, width: r.width, height: r.height } };
    });
}

/** Premier élément à sélectionner quand rien ne l'est : `[data-nav-default]`, sinon le premier visible du contenu. */
export function firstTarget(scope: ParentNode): HTMLElement | null {
  const vh = typeof window !== 'undefined' ? window.innerHeight : 10_000;
  const onScreen = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    return visible(el) && r.bottom > 0 && r.top < vh;
  };
  const preferred = [...scope.querySelectorAll<HTMLElement>('[data-nav-default]')].find(onScreen);
  if (preferred) return preferred;
  const main = scope === document ? document.querySelector('main') ?? document : scope;
  const all = [...main.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(onScreen);
  all.sort((a, b) => {
    const ra = a.getBoundingClientRect();
    const rb = b.getBoundingClientRect();
    return ra.top - rb.top || ra.left - rb.left;
  });
  return all[0] ?? null;
}

function focusEl(el: HTMLElement): void {
  el.focus({ preventScroll: true });
  el.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
}

/** Marque la navigation au clavier / à la manette (contour visible) ; un mouvement de souris l'enlève. */
export function setKeyNavMode(on: boolean): void {
  const root = document.documentElement;
  if (on) root.setAttribute('data-nav', 'keys');
  else root.removeAttribute('data-nav');
}

/**
 * Mémoire de la sélection : le dernier élément sélectionné (et sa position) et l'élément qui a ouvert
 * la fenêtre / le menu en cours. Quand un menu se ferme ou qu'une section se replie, la sélection
 * retombe sur la page : la flèche suivante repart de là, pas de la première jaquette.
 */
const memory: { last: HTMLElement | null; lastBox: Box | null; opener: HTMLElement | null } = { last: null, lastBox: null, opener: null };
const layerOf = (el: Element | null) => el?.closest('[role="dialog"], [role="menu"], [aria-modal="true"]') ?? null;

export function rememberFocus(el: Element | null): void {
  if (!(el instanceof HTMLElement) || el === document.body) return;
  const prev = memory.last;
  // Entrée dans une fenêtre / un menu depuis la page : on retient qui l'a ouvert.
  if (layerOf(el) && prev && !layerOf(prev)) memory.opener = prev;
  memory.last = el;
  const r = el.getBoundingClientRect();
  memory.lastBox = { left: r.left, top: r.top, width: r.width, height: r.height };
}

export function resetFocusMemory(): void {
  memory.last = null;
  memory.lastBox = null;
  memory.opener = null;
}

/** Traite une flèche : true si la sélection a bougé (ou a été posée). */
export function moveFocus(dir: Direction, doc: Document = document): boolean {
  const scope = navScope(doc);
  const active = doc.activeElement instanceof HTMLElement && doc.activeElement !== doc.body ? doc.activeElement : null;
  const inScope = active && (scope === doc || (scope as Element).contains(active)) && visible(active);
  if (!inScope) {
    const inside = (el: HTMLElement | null): el is HTMLElement => !!el && el.isConnected && visible(el) && (scope === doc || (scope as Element).contains(el));
    // Menu / fenêtre refermé : retour sur ce qui l'avait ouvert, sinon sur le dernier élément sélectionné.
    if (scope === doc && inside(memory.opener)) {
      const back = memory.opener;
      memory.opener = null;
      focusEl(back);
      return true;
    }
    if (inside(memory.last)) {
      focusEl(memory.last);
      return true;
    }
    // L'élément a disparu (section repliée…) : on repart de sa position.
    if (memory.lastBox) {
      const near = pickNext(memory.lastBox, candidates(scope, null), dir);
      if (near) {
        focusEl(near);
        return true;
      }
    }
    const first = firstTarget(scope);
    if (!first) return false;
    focusEl(first);
    return true;
  }
  const r = active.getBoundingClientRect();
  const next = pickNext({ left: r.left, top: r.top, width: r.width, height: r.height }, candidates(scope, active), dir);
  if (!next) return false;
  focusEl(next);
  return true;
}

/** Monté une fois (Shell) : flèches partout, Échap = retour. */
export function useSpatialNavigation(): void {
  const navigate = useNavigate();
  useEffect(() => {
    // Échap : on regarde AVANT que la fenêtre / le menu ouvert ne se ferme (phase de capture).
    let layerOpenAtEscape = false;
    const onCapture = (e: KeyboardEvent) => {
      if (e.key === 'Escape') layerOpenAtEscape = navScope() !== document || !!document.querySelector('[role="dialog"], [role="menu"], [role="listbox"]');
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      const dir = KEY_DIR[e.key];
      const target = e.target instanceof Element ? e.target : null;
      if (dir) {
        if (e.shiftKey) return;
        setKeyNavMode(true);
        // Champs : les flèches déplacent le curseur ; ↑ / ↓ sortent d'un champ d'une ligne. Curseurs (taille) :
        // ← / → leur reviennent. Touches simulées (manette) : elles ne font rien dans un champ, on déplace donc la sélection.
        if (!padEvents.has(e)) {
          if (isTextField(target) && (target.tagName !== 'INPUT' || dir === 'left' || dir === 'right')) return;
          if ((dir === 'left' || dir === 'right') && target?.closest('[role="slider"], input[type="range"]')) return;
        }
        if (moveFocus(dir)) e.preventDefault();
        return;
      }
      if (e.key === 'Escape') {
        // Dans un champ (texte, liste, curseur…), Échap / B le quitte seulement.
        const field = target?.closest('input, select, textarea, [contenteditable="true"], [role="slider"]');
        if (layerOpenAtEscape || field) {
          if (field instanceof HTMLElement) field.blur();
          return;
        }
        if (window.location.hash.replace(/^#/, '') !== '/' && window.history.length > 1) {
          e.preventDefault();
          navigate(-1);
        }
        return;
      }
      if (e.key === 'Tab' || e.key === 'Enter') setKeyNavMode(true);
    };
    const onMouse = () => setKeyNavMode(false);
    const onFocusIn = (e: FocusEvent) => rememberFocus(e.target as Element | null);
    document.addEventListener('focusin', onFocusIn);
    window.addEventListener('keydown', onCapture, true);
    document.addEventListener('keydown', onKey);
    window.addEventListener('mousemove', onMouse, { passive: true });
    window.addEventListener('mousedown', onMouse, { passive: true });
    return () => {
      window.removeEventListener('keydown', onCapture, true);
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('mousemove', onMouse);
      window.removeEventListener('mousedown', onMouse);
    };
  }, [navigate]);
}

// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { moveFocus, pickNext, resetFocusMemory, useSpatialNavigation, type Box } from '../../src/renderer/spatial-nav';
import { dispatchPadAction, padActions, REPEAT_DELAY_MS, REPEAT_EVERY_MS, type PadLike, type PadState } from '../../src/renderer/gamepad';

const box = (left: number, top: number, width = 100, height = 100): Box => ({ left, top, width, height });

describe('pickNext', () => {
  // Grille 3 × 2 : a b c / d e f
  const grid = [
    { item: 'a', box: box(0, 0) }, { item: 'b', box: box(120, 0) }, { item: 'c', box: box(240, 0) },
    { item: 'd', box: box(0, 120) }, { item: 'e', box: box(120, 120) }, { item: 'f', box: box(240, 120) },
  ];
  const from = (id: string) => grid.find((g) => g.item === id)!.box;
  const others = (id: string) => grid.filter((g) => g.item !== id);
  it('moves to the neighbour in each direction', () => {
    expect(pickNext(from('b'), others('b'), 'right')).toBe('c');
    expect(pickNext(from('b'), others('b'), 'left')).toBe('a');
    expect(pickNext(from('b'), others('b'), 'down')).toBe('e');
    expect(pickNext(from('e'), others('e'), 'up')).toBe('b');
  });
  it('returns null at an edge', () => {
    expect(pickNext(from('c'), others('c'), 'right')).toBeNull();
    expect(pickNext(from('a'), others('a'), 'up')).toBeNull();
  });
  it('prefers an aligned element over a closer diagonal one', () => {
    const cands = [{ item: 'diag', box: box(130, 60, 40, 40) }, { item: 'below', box: box(0, 200) }];
    expect(pickNext(box(0, 0), cands, 'down')).toBe('below');
  });
});

/** jsdom ne calcule pas la mise en page : chaque élément donne sa boîte par data-box="x,y,w,h". */
beforeEach(() => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const [x, y, w, h] = (this.getAttribute('data-box') ?? '0,0,0,0').split(',').map(Number);
    return { left: x, top: y, width: w, height: h, right: x + w, bottom: y + h, x, y, toJSON: () => ({}) } as DOMRect;
  });
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.documentElement.removeAttribute('data-nav');
  resetFocusMemory();
});

function Where() {
  return <span data-testid="where">{useLocation().pathname}</span>;
}
function Page() {
  useSpatialNavigation();
  return (
    <main>
      <button data-box="0,0,80,40">Retour</button>
      <input aria-label="Recherche" data-box="100,0,200,40" />
      <a href="#/game/1" data-nav-default data-box="0,100,150,200">Jeu 1<button data-box="100,250,40,40">Jouer à Jeu 1</button></a>
      <a href="#/game/2" data-nav-default data-box="170,100,150,200">Jeu 2</a>
      <a href="#/game/3" data-nav-default data-box="0,320,150,200">Jeu 3</a>
      <Where />
    </main>
  );
}
function renderPage(path = '/library') {
  return render(
    <MemoryRouter initialEntries={['/', path]} initialIndex={1}>
      <Routes>
        <Route path="*" element={<Page />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('navigation aux flèches', () => {
  it('first arrow selects the first game instead of scrolling, then moves between games', () => {
    renderPage();
    const down = fireEvent.keyDown(document.body, { key: 'ArrowDown' });
    expect(down).toBe(false); // défilement empêché
    expect(screen.getByText('Jeu 1')).toHaveFocus();
    expect(document.documentElement).toHaveAttribute('data-nav', 'keys');
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
    expect(screen.getByText('Jeu 2')).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' });
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    expect(screen.getByText('Jeu 3')).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' });
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' });
    expect(screen.getByText('Retour')).toHaveFocus();
  });

  it('leaves the arrows to text fields (left / right) and to handlers that already acted', () => {
    renderPage();
    const field = screen.getByLabelText('Recherche');
    field.focus();
    expect(fireEvent.keyDown(field, { key: 'ArrowLeft' })).toBe(true);
    expect(field).toHaveFocus();
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    expect(field).not.toHaveFocus();
    const game = screen.getByText('Jeu 1');
    game.focus();
    game.addEventListener('keydown', (e) => e.preventDefault(), { once: true });
    fireEvent.keyDown(game, { key: 'ArrowRight' });
    expect(game).toHaveFocus();
  });

  it('stays inside an open dialog', () => {
    renderPage();
    const dlg = document.createElement('div');
    dlg.setAttribute('role', 'dialog');
    dlg.setAttribute('data-box', '400,400,300,300');
    dlg.innerHTML = '<button data-box="420,420,100,40">Oui</button><button data-box="540,420,100,40">Non</button>';
    document.body.appendChild(dlg);
    expect(moveFocus('right')).toBe(true);
    expect(document.activeElement?.textContent).toBe('Oui');
    moveFocus('right');
    expect(document.activeElement?.textContent).toBe('Non');
    expect(moveFocus('up')).toBe(false);
    dlg.remove();
  });

  it('Escape goes back, except in a field', () => {
    renderPage('/game/1');
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.getByTestId('where')).toHaveTextContent('/');
  });

  it('a mouse move hides the keyboard outline', () => {
    renderPage();
    fireEvent.keyDown(document.body, { key: 'ArrowDown' });
    fireEvent.mouseMove(window);
    expect(document.documentElement).not.toHaveAttribute('data-nav');
  });
});

describe('manette', () => {
  const pad = (pressed: number[], axes: number[] = [0, 0]): PadLike => ({ buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i) })), axes });

  it('maps buttons and the stick, repeats held directions only', () => {
    const st: PadState = new Map();
    expect(padActions(pad([13]), st, 0)).toEqual(['ArrowDown']);
    expect(padActions(pad([13]), st, 100)).toEqual([]);
    expect(padActions(pad([13]), st, REPEAT_DELAY_MS)).toEqual(['ArrowDown']);
    expect(padActions(pad([13]), st, REPEAT_DELAY_MS + REPEAT_EVERY_MS)).toEqual(['ArrowDown']);
    expect(padActions(pad([]), st, 1000)).toEqual([]);
    expect(padActions(pad([0]), st, 1100)).toEqual(['Enter']);
    expect(padActions(pad([0]), st, 5000)).toEqual([]);
    expect(padActions(pad([], [0.9, 0]), new Map(), 0)).toEqual(['ArrowRight']);
    expect(padActions(pad([1, 3, 4, 5, 9, 16]), new Map(), 0)).toEqual(['Escape', 'Details', 'PageUp', 'PageDown', 'Search', 'Home']);
  });

  it('A clicks the selected button, other actions become keys', () => {
    renderPage();
    const back = screen.getByText('Retour');
    const click = vi.fn();
    back.addEventListener('click', click);
    back.focus();
    dispatchPadAction('Enter', () => undefined);
    expect(click).toHaveBeenCalled();
    dispatchPadAction('ArrowDown', () => undefined);
    expect(screen.getByText('Jeu 1')).toHaveFocus();
    const search = vi.fn();
    dispatchPadAction('Search', search);
    expect(search).toHaveBeenCalled();
  });

  it('ignores non-standard devices (wheels, pedals)', () => {
    expect(padActions({ ...pad([], [-1, -1]), mapping: '' }, new Map(), 0)).toEqual([]);
    expect(padActions({ ...pad([13]), mapping: 'standard' }, new Map(), 0)).toEqual(['ArrowDown']);
  });

  it('moves out of a text field with the gamepad', () => {
    renderPage();
    const field = screen.getByLabelText('Recherche');
    field.focus();
    dispatchPadAction('ArrowRight', () => undefined);
    expect(field).not.toHaveFocus();
  });
});

describe('mémoire de la sélection', () => {
  it('never selects the buttons inside the selected cover', () => {
    renderPage();
    screen.getByText('Jeu 1', { selector: 'a' }).focus();
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    expect(screen.getByText('Jeu 3')).toHaveFocus();
  });

  it('comes back to the button that opened a menu once it closes', () => {
    renderPage();
    const opener = screen.getByText('Retour');
    opener.focus();
    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    menu.setAttribute('data-box', '0,50,200,100');
    menu.innerHTML = '<button data-box="0,60,200,30">Trier par nom</button>';
    document.body.appendChild(menu);
    (menu.firstChild as HTMLElement).focus();
    menu.remove();
    expect(document.activeElement).toBe(document.body);
    fireEvent.keyDown(document.body, { key: 'ArrowDown' });
    expect(opener).toHaveFocus();
  });

});

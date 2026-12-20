/**
 * « Ne plus me montrer » (0.3.80) : les jeux que tu retires toi-même de la Boutique. Gardés sur ce PC
 * (localStorage), par titre sans édition : toutes les éditions et boutiques du jeu disparaissent ensemble.
 */
import { useSyncExternalStore } from 'react';
import { hiddenGameKey } from '@shared/store-rank';

const KEY = 'arcadex.store.hidden.v1';
const MAX = 2000;
const listeners = new Set<() => void>();
let snapshot: ReadonlyMap<string, string> | null = null;

function read(): ReadonlyMap<string, string> {
  if (snapshot) return snapshot;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown;
    const list = Array.isArray(raw) ? raw.filter((x): x is { k: string; t: string } => !!x && typeof x.k === 'string' && typeof x.t === 'string') : [];
    snapshot = new Map(list.map((x) => [x.k, x.t]));
  } catch {
    snapshot = new Map();
  }
  return snapshot;
}

function write(next: Map<string, string>): void {
  const list = [...next.entries()].slice(-MAX).map(([k, t]) => ({ k, t }));
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* stockage plein ou indisponible : le choix reste pour cette session */
  }
  snapshot = new Map(list.map((x) => [x.k, x.t]));
  listeners.forEach((l) => l());
}

export function hideStoreGame(title: string): void {
  const k = hiddenGameKey(title);
  if (!k) return;
  const next = new Map(read());
  next.delete(k);
  next.set(k, title);
  write(next);
}

export function unhideStoreGame(title: string): void {
  const next = new Map(read());
  next.delete(hiddenGameKey(title));
  write(next);
}

export function clearHiddenStoreGames(): void {
  write(new Map());
}

export function isStoreGameHidden(hidden: ReadonlyMap<string, string>, title: string): boolean {
  return hidden.has(hiddenGameKey(title));
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) {
      snapshot = null;
      l();
    }
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(l);
    window.removeEventListener('storage', onStorage);
  };
}

/** Jeux masqués : clé → titre affiché (dans l'ordre où ils ont été masqués). */
export function useHiddenStoreGames(): ReadonlyMap<string, string> {
  return useSyncExternalStore(subscribe, read, read);
}

/** Pour les tests. */
export function resetHiddenStoreGamesCache(): void {
  snapshot = null;
}

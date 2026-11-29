import { useEffect, useSyncExternalStore } from 'react';
import type { WishlistItem, WishlistSettings, WishlistSnapshot } from '@shared/types';
import { DEFAULT_WISHLIST_SETTINGS, bestWishlistOffer, isWishlistAlert, maxWishlistDiscount } from '@shared/wishlist';

/**
 * Suivi local des alertes de rabais de la liste de souhaits déjà consultées par l'utilisateur.
 * La pastille en haut n'affiche que les NOUVELLES promotions non encore vues, et disparaît
 * dès que l'utilisateur ouvre la page Liste de souhaits.
 */

export const WISHLIST_SEEN_KEY = 'steammm.wishlist.seenAlerts';

const listeners = new Set<() => void>();
let cachedRaw: string | null | undefined;
let cachedSeen: ReadonlySet<string> = new Set();

function readSeen(): ReadonlySet<string> {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(WISHLIST_SEEN_KEY);
  } catch {
    return cachedSeen;
  }
  if (raw === cachedRaw) return cachedSeen;
  cachedRaw = raw;
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    const list = Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
    cachedSeen = new Set(list);
  } catch {
    cachedSeen = new Set();
  }
  return cachedSeen;
}

function writeSeen(keys: Iterable<string>): void {
  const unique = [...new Set(keys)].sort();
  const raw = JSON.stringify(unique);
  if (raw === cachedRaw) return;
  cachedRaw = raw;
  cachedSeen = new Set(unique);
  try {
    localStorage.setItem(WISHLIST_SEEN_KEY, raw);
  } catch {
    // ignoré
  }
  for (const fn of listeners) fn();
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Empreinte d'une alerte active (change si le jeu est en promo à un nouveau prix / rabais). */
export function wishlistAlertKey(item: WishlistItem, settings: WishlistSettings = DEFAULT_WISHLIST_SETTINGS): string | null {
  if (!isWishlistAlert(item, settings)) return null;
  const best = bestWishlistOffer(item);
  if (!best) return null;
  return `${item.id}|${best.platform}|${best.price.final}|${maxWishlistDiscount(item)}`;
}

export function activeWishlistAlertKeys(snapshot: WishlistSnapshot | undefined): string[] {
  if (!snapshot) return [];
  const settings = snapshot.settings ?? DEFAULT_WISHLIST_SETTINGS;
  const out: string[] = [];
  for (const item of snapshot.items) {
    const key = wishlistAlertKey(item, settings);
    if (key) out.push(key);
  }
  return out;
}

export function getUnseenWishlistAlertCount(snapshot: WishlistSnapshot | undefined, seen: ReadonlySet<string> = readSeen()): number {
  const keys = activeWishlistAlertKeys(snapshot);
  let count = 0;
  for (const k of keys) if (!seen.has(k)) count++;
  return count;
}

/** Marque toutes les alertes actuellement actives comme vues (et nettoie les promos terminées). */
export function markWishlistAlertsSeen(snapshot: WishlistSnapshot | undefined): void {
  if (!snapshot) return;
  writeSeen(activeWishlistAlertKeys(snapshot));
}

/** Retire les empreintes de promos terminées pour qu'une future promo sur ce jeu re-notifie. */
export function pruneInactiveWishlistAlerts(snapshot: WishlistSnapshot | undefined): void {
  if (!snapshot) return;
  const seen = readSeen();
  if (seen.size === 0) return;
  const active = new Set(activeWishlistAlertKeys(snapshot));
  let stale = false;
  for (const k of seen) {
    if (!active.has(k)) {
      stale = true;
      break;
    }
  }
  if (!stale) return;
  writeSeen([...seen].filter((k) => active.has(k)));
}

/** Réinitialise le cache mémoire (utile dans les tests unitaires). */
export function resetWishlistSeenCache(): void {
  cachedRaw = undefined;
  cachedSeen = new Set();
}

export function useUnseenWishlistAlerts(snapshot: WishlistSnapshot | undefined): number {
  const seen = useSyncExternalStore(subscribe, readSeen, readSeen);
  useEffect(() => {
    if (snapshot) pruneInactiveWishlistAlerts(snapshot);
  }, [snapshot]);
  return getUnseenWishlistAlertCount(snapshot, seen);
}

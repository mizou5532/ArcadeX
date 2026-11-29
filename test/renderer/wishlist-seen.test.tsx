// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import type { WishlistItem, WishlistSnapshot } from '@shared/types';
import {
  getUnseenWishlistAlertCount,
  markWishlistAlertsSeen,
  pruneInactiveWishlistAlerts,
  resetWishlistSeenCache,
} from '../../src/renderer/wishlist-seen';

function item(id: string, discount: number, final: number): WishlistItem {
  return {
    id,
    title: id,
    platform: 'steam',
    platformId: id.replace('steam:', ''),
    addedAt: '2026-11-01T00:00:00Z',
    manual: true,
    steamPrice: { currency: 'CAD', initial: 5000, final, discount },
  };
}

function snap(items: WishlistItem[]): WishlistSnapshot {
  return {
    items,
    settings: { defaultDiscountThreshold: 50 },
    updatedAt: '2026-11-29T12:00:00Z',
    alertCount: items.filter((i) => (i.steamPrice?.discount ?? 0) >= 50).length,
  };
}

describe('wishlist-seen — pastille uniquement pour les nouveaux rabais', () => {
  beforeEach(() => {
    localStorage.clear();
    resetWishlistSeenCache();
  });

  it('disparaît après consultation et réapparaît seulement pour un nouveau jeu ou un nouveau rabais', () => {
    const s1 = snap([item('steam:1', 60, 2000), item('steam:2', 20, 4000)]);
    expect(getUnseenWishlistAlertCount(s1)).toBe(1);

    // L'utilisateur ouvre la page Liste de souhaits → tout est marqué comme vu.
    markWishlistAlertsSeen(s1);
    expect(getUnseenWishlistAlertCount(s1)).toBe(0);

    // Un 2e jeu suivi passe en rabais −50 % → pastille = 1 (seulement le nouveau).
    const s2 = snap([item('steam:1', 60, 2000), item('steam:2', 50, 2500)]);
    expect(getUnseenWishlistAlertCount(s2)).toBe(1);

    // L'utilisateur consulte à nouveau → pastille = 0.
    markWishlistAlertsSeen(s2);
    expect(getUnseenWishlistAlertCount(s2)).toBe(0);

    // Le 1er jeu baisse encore (−75 %) → nouvelle alerte.
    const s3 = snap([item('steam:1', 75, 1250), item('steam:2', 50, 2500)]);
    expect(getUnseenWishlistAlertCount(s3)).toBe(1);
    markWishlistAlertsSeen(s3);

    // La promo se termine puis revient plus tard → re-notifie.
    const sEnded = snap([item('steam:1', 0, 5000), item('steam:2', 0, 5000)]);
    pruneInactiveWishlistAlerts(sEnded);
    expect(getUnseenWishlistAlertCount(sEnded)).toBe(0);

    const sReturns = snap([item('steam:1', 75, 1250)]);
    expect(getUnseenWishlistAlertCount(sReturns)).toBe(1);
  });
});

import type { Game, GameLaunch } from '@shared/types';
import { storeGame } from '../stores/game';
import type { StoreLoadResult } from '../stores/index';
import type { XboxTitle } from './api';

/**
 * Jeux du compte Xbox dans la bibliothèque (spec 2026-12-07-connexion-xbox-riot §5.2) : un titre devient
 * le jeu Xbox installé dont il a le paquet (PFN), sinon un jeu `xbox:t<titleId>` non installé ; les titres
 * sans PFN ni console (jeux Steam notés par la Game Bar) sont exclus. Les heures Xbox remplacent le chronomètre.
 */

export const CONSOLE_DEVICES: readonly string[] = ['XboxOne', 'XboxSeries', 'Xbox360', 'Scarlett', 'Durango'];
const PC_DEVICES = new Set(['PC', 'Win32']);
const STORE_ID = /^[A-Za-z0-9]{6,20}$/;

const later = (a: string | null, b: string | null): string | null => {
  if (!a) return b;
  if (!b) return a;
  return Date.parse(b) > Date.parse(a) ? b : a;
};

export function xboxAccountGames(titles: readonly XboxTitle[], minutes: ReadonlyMap<string, number>, local: readonly Game[]): Game[] {
  const out = new Map(local.map((g) => [g.id, g]));
  const used = new Set<string>();
  for (const t of titles) {
    const hasConsole = t.devices.some((d) => CONSOLE_DEVICES.includes(d));
    if (!t.pfn && !hasConsole) continue;
    const mins = minutes.get(t.titleId) ?? null;
    const achievements = t.achievements ? { ...t.achievements, recent: [] } : null;
    const pfn = t.pfn?.toLowerCase();
    const match = pfn ? local.find((g) => g.platform === 'xbox' && !used.has(g.id) && pfn.startsWith(`${g.platformId.toLowerCase()}_`)) : undefined;
    if (match) {
      used.add(match.id);
      out.set(match.id, {
        ...match,
        playtimeMinutes: mins ?? match.playtimeMinutes,
        lastPlayed: later(match.lastPlayed, t.lastPlayed),
        achievements: achievements ?? match.achievements,
        art: match.art.cover || !t.image ? match.art : { ...match.art, cover: t.image },
        xbox: { titleId: t.titleId, ...(t.gamerscore ? { gamerscore: t.gamerscore } : {}) },
      });
      continue;
    }
    const consoleOnly = hasConsole && !t.devices.some((d) => PC_DEVICES.has(d));
    const launch: GameLaunch = {};
    if (!consoleOnly && t.productId && STORE_ID.test(t.productId)) {
      launch.install = { url: `msxbox://game/?productId=${t.productId}` };
      launch.store = `https://www.xbox.com/games/store/-/${t.productId}`;
    }
    const g = storeGame('xbox', `t${t.titleId}`, t.name, {
      installed: false,
      playtimeMinutes: mins,
      lastPlayed: t.lastPlayed,
      achievements,
      art: t.image ? { cover: t.image } : {},
      xbox: { titleId: t.titleId, ...(t.gamerscore ? { gamerscore: t.gamerscore } : {}), ...(consoleOnly ? { consoleOnly: true } : {}) },
      ...(launch.install ? { launch } : {}),
    });
    if (!out.has(g.id)) out.set(g.id, g);
  }
  return [...out.values()];
}

/** Ajoute les jeux du compte au résultat des connecteurs ; `xboxAccount: false` : compte absent (déconnecté). */
export function withXboxAccount(res: StoreLoadResult, account: { titles: XboxTitle[]; minutes: Map<string, number> } | null): StoreLoadResult {
  if (!account) return { ...res, xboxAccount: false };
  const status = res.status.find((s) => s.platform === 'xbox');
  if (!status?.enabled || status.error) return { ...res, xboxAccount: true };
  const xbox = xboxAccountGames(account.titles, account.minutes, res.games.filter((g) => g.platform === 'xbox'));
  return {
    ...res,
    games: [...res.games.filter((g) => g.platform !== 'xbox'), ...xbox],
    status: res.status.map((s) => (s.platform === 'xbox' ? { ...s, games: xbox.length } : s)),
    xboxAccount: true,
  };
}

import type { FriendsOverview, Game } from './types';
import { t } from './i18n';

/**
 * N° 78 : recommandations personnalisées sur l'Accueil (« Parce que tu as aimé … »).
 * Logique pure, zéro appel réseau : croise les jeux notés 4–5★, les genres les plus joués
 * et les jeux que les amis possèdent / jouent sans que l'utilisateur les possède.
 */

export interface Recommendation {
  id: string;
  kind: 'library' | 'store';
  title: string;
  reason: string;
  score: number;
  game?: Game;
  steamAppId?: string;
  image?: string;
  url?: string;
}

export interface RecommendationsResult {
  headline: string;
  items: Recommendation[];
}

function gameGenres(g: Game): string[] {
  return (g.meta?.genres ?? []).map((x) => x.trim()).filter(Boolean);
}

/** Construit la rangée de recommandations personnalisées pour l'Accueil. */
export function buildRecommendations(
  games: readonly Game[],
  friendsOverview?: FriendsOverview | null,
  limit = 10,
): RecommendationsResult {
  const visible = games.filter((g) => !g.hidden);
  if (visible.length === 0) return { headline: t('Recommandé pour toi'), items: [] };

  // 1. Jeux aimés (note 4-5★, favoris, ou très joués) pour le titre d'ancre et les genres favoris
  const ratedHigh = visible
    .filter((g) => (g.userRating ?? 0) >= 4)
    .sort((a, b) => (b.userRating ?? 0) - (a.userRating ?? 0) || (b.playtimeMinutes ?? 0) - (a.playtimeMinutes ?? 0));

  const mostPlayed = [...visible]
    .filter((g) => (g.playtimeMinutes ?? 0) >= 120)
    .sort((a, b) => (b.playtimeMinutes ?? 0) - (a.playtimeMinutes ?? 0));

  const anchor = ratedHigh[0] ?? mostPlayed[0] ?? null;
  const anchorGenres = anchor ? new Set(gameGenres(anchor).map((x) => x.toLowerCase())) : new Set<string>();

  const genreWeights = new Map<string, { label: string; weight: number }>();
  for (const g of visible) {
    const mins = g.playtimeMinutes ?? 0;
    const ratingBoost = (g.userRating ?? 0) >= 4 ? 300 * (g.userRating! - 2) : 0;
    const favBoost = g.favorite ? 180 : 0;
    const weight = Math.min(mins, 3000) + ratingBoost + favBoost;
    if (weight <= 0) continue;
    for (const genre of gameGenres(g)) {
      const key = genre.toLowerCase();
      const prev = genreWeights.get(key);
      genreWeights.set(key, { label: prev?.label ?? genre, weight: (prev?.weight ?? 0) + weight });
    }
  }
  const topGenres = [...genreWeights.entries()]
    .sort((a, b) => b[1].weight - a[1].weight)
    .slice(0, 4);
  const topGenreKeys = new Map(topGenres.map(([k, v], i) => [k, { label: v.label, rank: i }]));

  const out: Recommendation[] = [];

  // 2. Suggestions dans la bibliothèque (jamais ou peu lancées)
  for (const g of visible) {
    if (anchor && g.id === anchor.id) continue;
    if (g.status === 'completed' || g.status === '100%' || g.status === 'abandoned' || g.status === 'playing') continue;
    if ((g.playtimeMinutes ?? 0) >= 120) continue;

    const genres = gameGenres(g);
    const sharedWithAnchor = genres.filter((x) => anchorGenres.has(x.toLowerCase()));
    const matchedTop = genres
      .map((x) => topGenreKeys.get(x.toLowerCase()))
      .filter((x): x is { label: string; rank: number } => Boolean(x))
      .sort((a, b) => a.rank - b.rank);

    if (sharedWithAnchor.length === 0 && matchedTop.length === 0) continue;

    const critic = g.meta?.criticScore ?? 70;
    const score =
      sharedWithAnchor.length * 35 +
      matchedTop.length * 20 +
      (critic >= 80 ? 20 : critic >= 70 ? 10 : 0) +
      ((g.playtimeMinutes ?? 0) === 0 ? 12 : 0);

    let reason: string;
    if (anchor && sharedWithAnchor.length > 0) {
      reason = t('Proche de {title} ({join})', { title: anchor.title, join: sharedWithAnchor.slice(0, 2).join(', ') });
    } else {
      reason = t('Dans ton genre favori : {label}', { label: matchedTop[0].label });
    }

    out.push({
      id: `lib:${g.id}`,
      kind: 'library',
      title: g.title,
      reason,
      score,
      game: g,
    });
  }

  // 3. Suggestions issues des jeux possédés / joués par les amis et absents de la bibliothèque
  if (friendsOverview?.status === 'ok') {
    const ownedSteam = new Set(
      games.filter((g) => g.platform === 'steam').map((g) => g.platformId),
    );
    const byApp = new Map<
      string,
      { name: string; friends: Map<string, number>; totalMinutes: number }
    >();

    // Noms connus via recent et events
    const knownNames = new Map<string, string>();
    for (const ev of friendsOverview.events) {
      if (ev.appId && ev.name) knownNames.set(ev.appId, ev.name);
    }
    for (const f of friendsOverview.friends) {
      if (Array.isArray(f.recent)) {
        for (const r of f.recent) {
          if (r.appId && r.name) knownNames.set(r.appId, r.name);
        }
      }
    }

    for (const f of friendsOverview.friends) {
      const friendName = f.presence.name;
      if (Array.isArray(f.recent)) {
        for (const r of f.recent) {
          if (!r.appId || ownedSteam.has(r.appId)) continue;
          const entry = byApp.get(r.appId) ?? { name: r.name, friends: new Map(), totalMinutes: 0 };
          const prevMin = entry.friends.get(friendName) ?? 0;
          const mins = Math.max(prevMin, r.playtimeMinutes || r.minutes2Weeks);
          entry.friends.set(friendName, mins);
          entry.totalMinutes += r.minutes2Weeks + Math.min(r.playtimeMinutes, 600);
          byApp.set(r.appId, entry);
        }
      }
      if (Array.isArray(f.games)) {
        for (const [appId, mins] of f.games) {
          if (!appId || ownedSteam.has(appId) || mins < 180) continue;
          const name = knownNames.get(appId);
          if (!name) continue;
          const entry = byApp.get(appId) ?? { name, friends: new Map(), totalMinutes: 0 };
          if (!entry.friends.has(friendName)) {
            entry.friends.set(friendName, mins);
            entry.totalMinutes += Math.min(mins, 600);
            byApp.set(appId, entry);
          }
        }
      }
    }

    for (const [appId, info] of byApp) {
      const names = [...info.friends.keys()];
      if (names.length === 0) continue;
      const reason =
        names.length === 1
          ? t('Joué par {names}', { names: names[0] })
          : t('Joué par {length} amis ({join})', { length: names.length, join: names.slice(0, 2).join(', ') });
      const score = 45 + names.length * 30 + Math.min(30, Math.round(info.totalMinutes / 120));
      out.push({
        id: `friend:${appId}`,
        kind: 'store',
        title: info.name,
        reason,
        score,
        steamAppId: appId,
        image: `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${appId}/header.jpg`,
        url: `https://store.steampowered.com/app/${appId}/`,
      });
    }
  }

  out.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title, 'fr'));
  const items = out.slice(0, limit);
  const headline = anchor ? t('Parce que tu as aimé {title}', { title: anchor.title }) : t('Recommandé pour toi');
  return { headline, items };
}

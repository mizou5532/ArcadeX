import type { GameLink, Platform } from './types';
import { t } from './i18n';

export const MAX_LINKS = 20;

/** N° 52 : nettoie une liste de liens perso (https seulement, titre court, sans doublon). */
export function cleanLinks(raw: unknown): GameLink[] {
  if (!Array.isArray(raw)) return [];
  const out: GameLink[] = [];
  const seen = new Set<string>();
  for (const r of raw) {
    if (typeof r !== 'object' || r === null) continue;
    const { title, url } = r as Record<string, unknown>;
    if (typeof url !== 'string') continue;
    let u: URL;
    try {
      u = new URL(url.trim());
    } catch {
      continue;
    }
    if (u.protocol !== 'https:' || seen.has(u.href)) continue;
    seen.add(u.href);
    const t = typeof title === 'string' && title.trim() ? title.trim().slice(0, 80) : u.hostname.replace(/^www\./, '');
    out.push({ title: t, url: u.href });
    if (out.length >= MAX_LINKS) break;
  }
  return out;
}

/** N° 52 : liens utiles calculés pour un jeu (Steam : par AppID ; sinon recherche par titre). */
export function usefulLinks(g: { platform: Platform; platformId: string; title: string }): GameLink[] {
  const q = encodeURIComponent(g.title);
  const common: GameLink[] = [
    { title: 'HowLongToBeat', url: `https://howlongtobeat.com/?q=${q}` },
    { title: 'IsThereAnyDeal', url: `https://isthereanydeal.com/search/?q=${q}` },
    { title: 'Wiki (Fandom)', url: `https://community.fandom.com/wiki/Special:Search?query=${q}&scope=cross-wiki` },
    { title: 'YouTube', url: `https://www.youtube.com/results?search_query=${q}` },
  ];
  if (g.platform === 'steam' && /^\d+$/.test(g.platformId)) {
    const id = g.platformId;
    return [
      { title: 'Guides', url: `https://steamcommunity.com/app/${id}/guides/` },
      { title: 'Discussions', url: `https://steamcommunity.com/app/${id}/discussions/` },
      { title: t('Communauté'), url: `https://steamcommunity.com/app/${id}` },
      { title: 'DLC', url: `https://store.steampowered.com/dlc/${id}` },
      { title: 'PCGamingWiki', url: `https://www.pcgamingwiki.com/api/appid.php?appid=${id}` },
      { title: 'SteamDB', url: `https://steamdb.info/app/${id}/` },
      { title: 'ProtonDB', url: `https://www.protondb.com/app/${id}` },
      ...common,
    ];
  }
  return [{ title: 'PCGamingWiki', url: `https://www.pcgamingwiki.com/w/index.php?search=${q}` }, ...common];
}

import { editionKey } from '@shared/store';
import { isAllowedImageUrl } from './image-cache';

/**
 * Images des cartes de la Boutique (jeux hors Steam surtout), sources publiques et officielles sans clé :
 * - adresses agrandies quand la boutique le permet (GOG, Ubisoft, vieilles images Steam) ;
 * - image Steam du même jeu (titre sans l'édition) quand il existe aussi sur Steam ;
 * - catalogue public de Microsoft (displaycatalog) : grande image officielle des jeux aussi vendus sur Xbox / PC.
 * La boutique Epic n'est jamais interrogée (elle refuse les robots).
 */

/**
 * Note d'une image pour une carte 460 × 215 : 0 aucune · 1 petite vignette (floue une fois agrandie) ·
 * 2 grande mais en portrait (rognée dans la carte) · 3 grande et en paysage.
 */
export type StoreArtScore = 0 | 1 | 2 | 3;

const STEAM_SMALL_CAPSULE = /\/capsule_(?:231x87|184x69|sm_120|120x45)(?:_alt_assets_\d+)?\.jpg(?:\?.*)?$/;
const GOG_IMAGE = /^https:\/\/images(?:-\d)?\.gog-statics\.com\/([0-9a-f]{32,64})(_[a-z0-9_]+)?\.(?:jpg|jpeg|png|webp)$/i;
/** Suffixes des petites vignettes GOG (tuiles de produit, tailles en pixels). */
const GOG_SMALL_SUFFIX = /^_(?:product_tile_[a-z0-9_]+|\d{2,3}(?:_2x)?|glx_square_icon[a-z0-9_]*)$/i;
const GOG_LARGE_SUFFIX = '_product_card_v2_mobile_slider_639.jpg';
const UBISOFT_IMAGE = /^https:\/\/store\.ubisoft\.com\/dw\/image\//;
const UBISOFT_WIDTH = 600;

/** Agrandit une vignette connue (même image, plus grande) ; toute autre adresse est rendue telle quelle. */
export function upgradeStoreImage(url: string): string {
  // Vieilles images Steam (dossier sans empreinte) : l'en-tête 460 × 215 est toujours à côté de la petite capsule.
  const steam = /^(https:\/\/[a-z0-9.-]+\.steamstatic\.com\/store_item_assets\/steam\/(?:apps|subs|bundles)\/\d+\/)capsule_[a-z0-9_]+\.jpg(?:\?.*)?$/i.exec(url);
  if (steam && STEAM_SMALL_CAPSULE.test(url)) return `${steam[1]}header.jpg`;

  const gog = GOG_IMAGE.exec(url);
  if (gog && gog[2] && GOG_SMALL_SUFFIX.test(gog[2])) return url.replace(/_[a-z0-9_]+\.(?:jpg|jpeg|png|webp)$/i, GOG_LARGE_SUFFIX);

  if (UBISOFT_IMAGE.test(url)) {
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      return url;
    }
    const sw = Number(u.searchParams.get('sw'));
    const sh = Number(u.searchParams.get('sh'));
    if (Number.isFinite(sw) && sw > 0 && sw < UBISOFT_WIDTH) {
      u.searchParams.set('sw', String(UBISOFT_WIDTH));
      if (Number.isFinite(sh) && sh > 0) u.searchParams.set('sh', String(Math.round((sh * UBISOFT_WIDTH) / sw)));
      return u.toString();
    }
  }
  return url;
}

/** Note d'une adresse d'image (voir `StoreArtScore`). Inconnue mais permise : supposée bonne. */
export function storeArtScore(url: string | null | undefined): StoreArtScore {
  if (!url || !isAllowedImageUrl(url)) return 0;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return 0;
  }
  const host = u.hostname.toLowerCase();
  const path = u.pathname;
  if (host.endsWith('steamstatic.com') || host.endsWith('steampowered.com')) {
    return STEAM_SMALL_CAPSULE.test(path) ? 1 : 3;
  }
  // Vignettes de revendeurs (178 × 237, 180 × 259…) : on ne sait pas les agrandir.
  if (host === 'images.greenmangaming.com' || host === 'sttc.gamersgate.com' || host === 'www.cheapshark.com') return 1;
  if (host.endsWith('gog-statics.com')) {
    const m = GOG_IMAGE.exec(url);
    return m?.[2] && GOG_SMALL_SUFFIX.test(m[2]) ? 1 : 3;
  }
  if (host === 'store.ubisoft.com') {
    const sw = Number(u.searchParams.get('sw'));
    return Number.isFinite(sw) && sw > 0 && sw < 300 ? 1 : 2;
  }
  if (host.endsWith('epicgames.com') || host.endsWith('unrealengine.com')) {
    // Jaquettes Epic « S2 » / 1200 × 1600 : grandes mais en portrait.
    return /1200x1600|[_-]s2[_-]|portrait|tall/i.test(path) ? 2 : 3;
  }
  return 3;
}

/** Meilleure des deux images (la première si égalité). */
export function betterStoreArt(a: string | undefined, b: string | undefined): string | undefined {
  return storeArtScore(b) > storeArtScore(a) ? b : a;
}

// ---- Microsoft (displaycatalog, public, sans clé) ----------------------------------------------

const MS_CATALOG = 'https://displaycatalog.mp.microsoft.com/v7.0';
const MS_PRODUCT_ID = /^[A-Z0-9]{12}$/;
/** Grande image en paysage d'abord (avec le titre), puis sans titre, puis la jaquette carrée. */
const MS_IMAGE_ORDER = ['TitledHeroArt', 'SuperHeroArt', 'BoxArt', 'Poster'];
/** Largeur demandée au service d'images de Microsoft (l'original fait jusqu'à 3840 px). */
const MS_IMAGE_WIDTH = 640;
export const MS_ART_BATCH_MAX = 20;

export function msArtSearchUrl(title: string): string {
  return `${MS_CATALOG}/productFamilies/autosuggest?market=CA&languages=en-CA&query=${encodeURIComponent(title.trim().slice(0, 120))}&productFamilyNames=Games&mediaType=games`;
}

export function msArtProductsUrl(ids: readonly string[]): string {
  return `${MS_CATALOG}/products?bigIds=${ids.filter((id) => MS_PRODUCT_ID.test(id)).slice(0, MS_ART_BATCH_MAX).join(',')}&market=CA&languages=en-CA`;
}

/**
 * Identifiant Microsoft du jeu cherché (même titre sans l'édition), ou null. Les extensions (« Durable »),
 * les objets et les autres jeux de la série sont écartés ; l'édition standard passe avant les autres.
 */
export function parseMsArtSearch(raw: unknown, title: string): string | null {
  const results = (raw as { Results?: { Products?: { ProductId?: unknown; Title?: unknown; Type?: unknown }[] }[] } | null)?.Results;
  if (!Array.isArray(results)) return null;
  const key = editionKey(title);
  if (!key) return null;
  let fallback: string | null = null;
  for (const r of results) {
    for (const p of Array.isArray(r?.Products) ? r.Products : []) {
      if (p?.Type !== 'Game' || typeof p.ProductId !== 'string' || typeof p.Title !== 'string') continue;
      if (!MS_PRODUCT_ID.test(p.ProductId) || editionKey(p.Title) !== key) continue;
      if (p.Title.trim().toLowerCase() === title.trim().toLowerCase()) return p.ProductId;
      fallback ??= p.ProductId;
    }
  }
  return fallback;
}

interface RawMsImage {
  ImagePurpose?: unknown;
  Uri?: unknown;
  Width?: unknown;
  Height?: unknown;
}

/** Réponse `products?bigIds=` → identifiant → grande image officielle (adresse https, largeur réduite). */
export function parseMsArtProducts(raw: unknown): Map<string, string> {
  const out = new Map<string, string>();
  const products = (raw as { Products?: { ProductId?: unknown; LocalizedProperties?: { Images?: RawMsImage[] }[] }[] } | null)?.Products;
  if (!Array.isArray(products)) return out;
  for (const p of products) {
    if (typeof p?.ProductId !== 'string' || !MS_PRODUCT_ID.test(p.ProductId)) continue;
    const images = (Array.isArray(p.LocalizedProperties) ? p.LocalizedProperties : []).flatMap((lp) => (Array.isArray(lp?.Images) ? lp.Images : []));
    for (const purpose of MS_IMAGE_ORDER) {
      const im = images.find((i) => i?.ImagePurpose === purpose && typeof i.Uri === 'string');
      if (!im) continue;
      const uri = (im.Uri as string).startsWith('//') ? `https:${im.Uri as string}` : (im.Uri as string);
      if (!/^https:\/\/store-images\.s-microsoft\.com\/image\/[\w.-]+$/.test(uri)) continue;
      const url = `${uri}?w=${MS_IMAGE_WIDTH}`;
      if (!isAllowedImageUrl(url)) continue;
      out.set(p.ProductId, url);
      break;
    }
  }
  return out;
}

import { useCallback, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { EyeOff, ExternalLink } from 'lucide-react';
import { isAtHistoryLow, type StoreOffer } from '@shared/store';
import { plural, t } from '@shared/i18n';
import { ArtImage, titleGradient } from './ArtImage';
import { formatShortDay, formatStoreCents, formatStoreRegular } from './StoreShared';

// Boutique « Nuit bleue » (maquette H choisie le 21 déc.) : grandes jaquettes verticales avec les infos posées
// dessus (fin de l'offre, « Plus bas », plaque de prix givrée), titre et boutiques en dessous.

const STEAM_ASSETS = 'https://shared.fastly.steamstatic.com/store_item_assets/steam/apps';

/** Jaquette verticale Steam (600 × 900). Absente pour certains jeux (404) : la carte passe alors à l'image large. */
export const steamPoster = (appId: string) => `${STEAM_ASSETS}/${appId}/library_600x900.jpg`;
/** Grande image Steam (1920 × 620) pour l'offre vedette. */
export const steamHero = (appId: string) => `${STEAM_ASSETS}/${appId}/library_hero.jpg`;
/** Logo Steam détouré, posé sur l'offre vedette. */
export const steamLogo = (appId: string) => `${STEAM_ASSETS}/${appId}/logo.png`;

/** AppID Steam d'un jeu de la boutique : champ appId, identifiant `steam:<id>` ou adresse d'image Steam. */
export function storeAppId(g: { id?: string; appId?: string; image?: string }): string | undefined {
  if (g.appId && /^\d+$/.test(g.appId)) return g.appId;
  if (g.id?.startsWith('steam:') && /^\d+$/.test(g.id.slice(6))) return g.id.slice(6);
  const m = g.image?.match(/steam(?:static\.com|cdn[^/]*)\/.*?\/apps\/(\d+)\//);
  return m?.[1];
}

/** Nom court d'une boutique sous la jaquette (« Epic Games Store » → « Epic »). */
export function shortShopName(shop: string): string {
  const s = shop.toLowerCase();
  if (s.includes('gog')) return 'GOG';
  if (s.includes('epic')) return 'Epic';
  if (s.includes('microsoft') || s.includes('xbox')) return 'Microsoft';
  if (s.includes('ubisoft') || s.includes('uplay')) return 'Ubisoft';
  if (s.includes('battle.net') || s.includes('blizzard')) return 'Battle.net';
  if (s === 'ea store' || s.includes('origin') || s === 'ea app') return 'EA';
  return shop;
}

/** Couleur (jeton de thème) du petit carré d'une boutique. */
function shopDot(shop: string): string {
  const s = shop.toLowerCase();
  if (s.includes('steam')) return 'var(--steam)';
  if (s.includes('epic')) return 'var(--epic)';
  if (s.includes('gog')) return 'var(--gog)';
  if (s.includes('microsoft') || s.includes('xbox')) return 'var(--xbox)';
  if (s.includes('ubisoft') || s.includes('uplay')) return 'var(--ubisoft)';
  if (s.includes('battle') || s.includes('blizzard')) return 'var(--battlenet)';
  if (s.startsWith('ea') || s.includes('origin')) return 'var(--ea)';
  return 'var(--muted)';
}

/** Boutiques qui vendent le jeu, sous la jaquette (au plus 3, puis « +N autres »). */
export function ShopDots({ shops, extra = 0 }: { shops: readonly string[]; extra?: number }) {
  const unique = [...new Set(shops.map(shortShopName))];
  const shown = unique.slice(0, 3);
  const more = unique.length - shown.length + Math.max(0, extra);
  if (shown.length === 0) return null;
  return (
    <p className="m-0 mt-1 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 text-[11.5px] font-semibold text-subtle">
      {shown.map((s) => (
        <span key={s} className="inline-flex items-center gap-1.5">
          <span aria-hidden className="store-dot" style={{ ['--dot' as string]: shopDot(s) }} />
          {s}
        </span>
      ))}
      {more > 0 && <span>{plural(more, '+{n} autre', '+{n} autres')}</span>}
    </p>
  );
}

/** Image de repli (hors jaquette verticale Steam) : portrait plein cadre, ou paysage entier sur fond flou. */
function FallbackPoster({ image, titleFallback }: { image: string; titleFallback: ReactNode }) {
  const [portraitSrc, setPortraitSrc] = useState<string | null>(null);
  const onDimensions = useCallback(
    (w: number, h: number) => {
      setPortraitSrc(h >= w * 0.9 ? image : null);
    },
    [image],
  );
  if (portraitSrc === image) {
    return (
      <div className="absolute inset-0" data-testid="poster-portrait">
        <ArtImage srcs={[image]} alt="" fallback={titleFallback} className="absolute inset-0 h-full w-full object-cover" />
      </div>
    );
  }
  return (
    <div className="absolute inset-0" data-testid="poster-landscape">
      <ArtImage
        srcs={[image]}
        alt=""
        fallback={titleFallback}
        onDimensions={onDimensions}
        className="store-poster-blur absolute inset-0 h-full w-full object-cover"
      />
      <ArtImage
        srcs={[image]}
        alt=""
        fallback={null}
        className="absolute inset-x-0 top-[22%] w-full object-cover shadow-[0_10px_30px_rgba(0,0,0,.45)]"
      />
    </div>
  );
}

/**
 * Image d'une carte : jaquette verticale Steam d'abord ; sinon l'image du jeu (portrait plein cadre,
 * ou paysage entier posé sur une copie floue) ; sans aucune image, un dégradé avec le titre.
 */
export function PosterArt({ appId, image, title }: { appId?: string; image?: string; title: string }) {
  const titleFallback = (
    <div style={{ background: titleGradient(title || '?') }} className="absolute inset-0 flex items-end p-3.5 pb-20">
      <span className="line-clamp-3 font-display text-base font-extrabold leading-tight text-on-art">{title}</span>
    </div>
  );
  const fallback = image ? <FallbackPoster image={image} titleFallback={titleFallback} /> : titleFallback;
  if (!appId) return fallback;
  return <ArtImage srcs={[steamPoster(appId)]} alt="" fallback={fallback} className="absolute inset-0 h-full w-full object-cover" />;
}

/** Ce qu'il faut pour dessiner une carte de jeu en solde. */
export interface PosterGame {
  title: string;
  appId?: string;
  image?: string;
  best?: Pick<StoreOffer, 'price' | 'regular' | 'cut' | 'currency' | 'shop'> & { estimated?: boolean; expiry?: string | null } | null;
  historyLow?: number | null;
}

type PrefetchHandlers = Partial<Record<'onMouseEnter' | 'onMouseLeave' | 'onFocus' | 'onBlur' | 'onPointerDown', () => void>>;

/** Fin d'une offre en clair (« Finit mer. 23 déc. »), ou null si la boutique ne la donne pas. */
export function endLabel(expiry: string | null | undefined): string | null {
  const day = formatShortDay(expiry);
  return day ? t('Finit {date}', { date: day }) : null;
}

/** Vrai si le prix actuel (exact) est au plus bas historique. */
export function atHistoryLow(g: PosterGame): boolean {
  return Boolean(g.best && !g.best.estimated && isAtHistoryLow(g.best.price, g.historyLow ?? null));
}

/** Carte « jaquette » d'un jeu en solde (rangées et grille de la Boutique). */
export function PosterCard({
  game,
  to,
  prefetch,
  footer,
  onHide,
}: {
  game: PosterGame;
  to: string | null;
  prefetch?: PrefetchHandlers;
  footer?: ReactNode;
  onHide?: () => void;
}) {
  const best = game.best;
  const ends = endLabel(best?.expiry);
  const low = atHistoryLow(game);
  const price = best ? formatStoreCents(best.price, best.currency, best.estimated) : null;
  const regular = best ? formatStoreRegular(best) : '';
  const label = [game.title, best && best.cut > 0 ? `−${best.cut} %` : null, price, ends, low ? t('Plus bas') : null]
    .filter(Boolean)
    .join(', ');

  const body = (
    <>
      <div className="store-poster">
        <PosterArt appId={game.appId} image={game.image} title={game.title} />
        {(ends || low) && (
          <div className="pointer-events-none absolute inset-x-2 top-2 flex flex-wrap items-start justify-between gap-1.5 @[170px]:inset-x-2.5 @[170px]:top-2.5">
            {ends && (
              <span className="store-chip max-w-full truncate rounded-full px-2 py-1 text-[11px] font-semibold @[170px]:px-2.5">
                {ends}
              </span>
            )}
            {low && (
              <span className="store-chip store-chip-low ml-auto shrink-0 rounded-full px-2 py-1 text-[11px] font-bold @[170px]:px-2.5">
                {t('Plus bas')}
              </span>
            )}
          </div>
        )}
        {best && price && (
          <div
            className={`store-plate absolute inset-x-1.5 bottom-1.5 grid items-center rounded-xl px-2 py-1.5 tabular-nums @[165px]:inset-x-2 @[165px]:bottom-2 @[165px]:px-2.5 @[165px]:py-2 @[205px]:px-3 @[205px]:py-2.5 ${
              best.cut > 0
                ? 'grid-cols-1 gap-y-1 @[155px]:grid-cols-[auto_minmax(0,1fr)] @[155px]:gap-x-1.5 @[155px]:gap-y-0 @[165px]:gap-x-2 @[205px]:gap-x-2.5'
                : 'grid-cols-1'
            }`}
          >
            {best.cut > 0 && (
              <span className="store-cut justify-self-start whitespace-nowrap rounded-full px-1.5 py-0.5 text-[11px] font-extrabold @[155px]:py-1 @[165px]:px-2 @[165px]:py-1.5 @[165px]:text-xs">
                −{best.cut} %
              </span>
            )}
            <span className="flex min-w-0 flex-col justify-center">
              {regular && <s className="truncate text-[11px] leading-none opacity-70">{regular}</s>}
              {/* « Voir le prix » (prix canadien non publié) : plus petit, sur deux lignes au besoin, jamais coupé. */}
              <b
                className={
                  best.estimated
                    ? 'text-[11.5px] font-bold leading-tight @[165px]:text-[13px]'
                    : 'truncate text-[13.5px] font-extrabold leading-tight tracking-tight @[165px]:text-[15.5px] @[205px]:text-[17px]'
                }
              >
                {price}
              </b>
            </span>
          </div>
        )}
      </div>
      <div className={`mt-3 min-w-0 ${onHide ? 'pr-10' : ''}`}>
        <h3 className={`m-0 truncate font-sans text-sm font-bold text-text ${to ? 'group-hover:underline' : ''}`}>{game.title}</h3>
        {footer}
      </div>
    </>
  );

  return (
    <div className="group @container relative min-w-0">
      {to ? (
        <Link to={to} data-focus-card="" aria-label={label} className="store-card block rounded-[18px]" {...prefetch}>
          {body}
        </Link>
      ) : (
        <div aria-label={label} role="group" className="store-card block">
          {body}
        </div>
      )}
      {onHide && (
        <button
          type="button"
          onClick={onHide}
          title={t('Ne plus me montrer')}
          aria-label={t('Ne plus me montrer {title}', { title: game.title })}
          className="absolute bottom-0 right-0 inline-flex size-9 cursor-pointer items-center justify-center rounded-full border border-fg/15 bg-surface text-soft opacity-0 transition-opacity duration-150 hover:text-text focus:opacity-100 focus-visible:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
        >
          <EyeOff size={15} aria-hidden />
        </button>
      )}
    </div>
  );
}

/** Squelette de la grille de jaquettes pendant le chargement. */
export function PosterGridSkeleton({ count = 10 }: { count?: number }) {
  return (
    <div aria-busy="true" aria-label={t('Chargement en cours')} className={POSTER_GRID}>
      {Array.from({ length: count }).map((_, i) => (
        <div key={i}>
          <div className="aspect-[2/3] animate-pulse rounded-[18px] bg-surface-2" />
          <div className="mt-3 h-3 w-3/4 animate-pulse rounded bg-surface-2" />
        </div>
      ))}
    </div>
  );
}

/** Grille des jaquettes : 2 colonnes sur un petit écran, puis autant de colonnes d'au moins 190 px que possible. */
export const POSTER_GRID =
  'grid grid-cols-2 gap-x-3.5 gap-y-7 sm:grid-cols-[repeat(auto-fill,minmax(190px,1fr))] sm:gap-x-6 sm:gap-y-8';

/** Rangée défilante de jaquettes (marge autour pour le soulèvement au survol et le contour clavier). */
export const POSTER_ROW =
  'm-0 -mx-1.5 grid list-none grid-flow-col auto-cols-[minmax(146px,46%)] gap-x-3.5 overflow-x-auto px-1.5 pb-3 pt-3 [scroll-snap-type:x_mandatory] sm:auto-cols-[200px] sm:gap-x-6';
export const POSTER_ROW_BIG =
  'm-0 -mx-1.5 grid list-none grid-flow-col auto-cols-[minmax(150px,58%)] gap-x-3.5 overflow-x-auto px-1.5 pb-3 pt-3 [scroll-snap-type:x_mandatory] sm:auto-cols-[230px] sm:gap-x-7';

/** Offre vedette : grande bannière Steam, prix et boutiques à gauche, deux boutons. */
export function FeaturedDeal({
  game,
  to,
  prefetch,
  offerCount,
  onOpenOffer,
}: {
  game: PosterGame & { url?: string };
  to: string;
  prefetch?: PrefetchHandlers;
  offerCount?: number;
  onOpenOffer?: () => void;
}) {
  const best = game.best;
  const day = formatShortDay(best?.expiry);
  const low = atHistoryLow(game);
  const others = Math.max(0, (offerCount ?? 1) - 1);
  return (
    <article aria-labelledby="store-featured-title" className="store-feature flex min-h-[340px] flex-col justify-end md:min-h-[400px] md:justify-center">
      <div className="absolute inset-0 -z-[2]">
        <ArtImage
          srcs={[game.appId ? steamHero(game.appId) : undefined, game.image]}
          alt=""
          loading="eager"
          fallback={<div style={{ background: titleGradient(game.title) }} className="h-full w-full" />}
          className="h-full w-full object-cover"
        />
      </div>
      {game.appId && (
        <div className="pointer-events-none absolute bottom-9 right-10 hidden h-[120px] w-[32%] items-end justify-end md:flex">
          <ArtImage
            srcs={[steamLogo(game.appId)]}
            alt=""
            fallback={null}
            className="max-h-full max-w-full object-contain drop-shadow-[0_6px_20px_rgba(0,0,0,.6)]"
          />
        </div>
      )}
      <div className="relative flex flex-col gap-3 p-5 sm:p-7 md:w-[min(440px,50%)] md:p-10">
        <span className="store-feature-tag self-start rounded-full px-3 py-1.5 text-xs font-bold">
          {day ? t('En vedette · finit {date}', { date: day }) : t('En vedette')}
        </span>
        <h3 id="store-featured-title" className="m-0 font-display text-2xl font-extrabold leading-tight tracking-tight md:text-[28px]">
          <Link to={to} className="hover:underline" {...prefetch}>
            {game.title}
          </Link>
        </h3>
        {best && (
          <p className="store-feature-soft m-0 text-sm">
            {low ? t('Son plus bas prix jamais vu, chez {shop}.', { shop: best.shop }) : t('Le meilleur prix en ce moment, chez {shop}.', { shop: best.shop })}
          </p>
        )}
        {best && (
          <div className="flex flex-wrap items-baseline gap-3 tabular-nums">
            {best.cut > 0 && <span className="store-cut self-center rounded-full px-3 py-1 text-[15px] font-extrabold">−{best.cut} %</span>}
            {formatStoreRegular(best) && <s className="store-feature-soft text-sm">{formatStoreRegular(best)}</s>}
            <b
              className={
                best.estimated
                  ? 'text-2xl font-extrabold leading-none tracking-tight md:text-[28px]'
                  : 'text-[34px] font-extrabold leading-none tracking-tight md:text-[38px]'
              }
            >
              {formatStoreCents(best.price, best.currency, best.estimated)}
            </b>
          </div>
        )}
        {best && (
          <ul className="m-0 grid list-none gap-1.5 p-0 text-[13px]">
            <li className="store-feature-row flex items-center justify-between gap-3 rounded-[10px] px-3 py-2">
              <span className="inline-flex items-center gap-2">
                <span aria-hidden className="store-dot" style={{ ['--dot' as string]: shopDot(best.shop) }} />
                {best.shop}
              </span>
              <span className="font-semibold tabular-nums">{formatStoreCents(best.price, best.currency, best.estimated)}</span>
            </li>
            {others > 0 && (
              <li className="store-feature-row store-feature-soft rounded-[10px] px-3 py-2">
                {plural(others, 'Et {n} autre boutique à comparer sur la fiche', 'Et {n} autres boutiques à comparer sur la fiche')}
              </li>
            )}
          </ul>
        )}
        <div className="flex flex-wrap gap-2.5 pt-1">
          {onOpenOffer && game.url && (
            <button
              type="button"
              onClick={onOpenOffer}
              className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-[10px] bg-accent px-5 text-sm font-bold text-on-accent"
            >
              {t('Voir l’offre')}
              <ExternalLink size={14} aria-hidden />
            </button>
          )}
          <Link to={to} className="store-feature-ghost inline-flex h-11 items-center rounded-[10px] px-5 text-sm font-bold" {...prefetch}>
            {t('Fiche du jeu')}
          </Link>
        </div>
      </div>
    </article>
  );
}

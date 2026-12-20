import { Link } from 'react-router-dom';
import { AlertCircle, Info, RefreshCw } from 'lucide-react';
import { formatPrice } from '@shared/money';
import { timeLeft } from '@shared/store';
import { dateFormat, t } from '@shared/i18n';
import { ArtImage, titleGradient } from './ArtImage';

/**
 * Formate un montant en centimes avec la devise donnée, ou « — » si inconnu.
 * Prix estimé (pas de prix canadien publié par la boutique) : « Voir le prix », jamais un montant approximatif.
 */
export function formatStoreCents(cents: number | null | undefined, currency = 'CAD', estimated = false): string {
  if (cents == null || !Number.isFinite(cents)) return '—';
  if (estimated && cents > 0) return t('Voir le prix');
  return formatPrice({
    currency,
    initial: cents,
    final: cents,
    discount: 0,
    ...(cents === 0 ? { free: true } : {}),
  });
}

/** Prix normal barré : rien si le prix est estimé (on n'affiche pas de montant approximatif). */
export function formatStoreRegular(o: { regular: number; currency: string; cut: number; estimated?: boolean }): string {
  return o.cut > 0 && !o.estimated ? formatStoreCents(o.regular, o.currency) : '';
}

/** Formate le temps restant avant la fin d'une offre (« 4 j 8 h », « 10 h », « 25 min »). */
export function formatTimeLeft(endIso: string | null | undefined, nowMs = Date.now()): string | null {
  const left = timeLeft(endIso, nowMs);
  if (!left) return null;
  if (left.days > 0) return t('{d} j {h} h', { d: left.days, h: left.hours });
  if (left.hours > 0) return t('{h} h', { h: left.hours });
  return t('{min} min', { min: Math.max(1, left.minutes) });
}

/** Date et heure lisible (« jeu. 25 déc., 11:00 »). */
export function formatShortDateTime(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return null;
  const d = new Date(ms);
  const datePart = dateFormat({ weekday: 'short', day: 'numeric', month: 'short' }).format(d);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${datePart}, ${hh}:${mm}`;
}

/** Jour seulement (« dim. 20 déc. »), pour une heure de fin approximative. */
export function formatShortDay(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return null;
  return dateFormat({ weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(ms));
}

/** Date simple (« 25 sept. 2025 »). */
export function formatReleaseDate(raw: string | null | undefined): string {
  if (!raw) return '—';
  if (/^\d{4}$/.test(raw.trim())) return raw.trim();
  const ms = Date.parse(raw);
  if (Number.isNaN(ms)) return raw;
  return dateFormat({ day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(ms));
}

/** Ancienneté d'un relevé de prix (« à l’instant », « il y a 2 h »). */
export function formatCheckedAgo(iso: string | null | undefined, nowMs = Date.now()): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return null;
  const min = Math.max(0, Math.floor((nowMs - ms) / 60_000));
  if (min < 2) return t('À l’instant');
  if (min < 60) return t('Il y a {min} min', { min });
  const h = Math.floor(min / 60);
  if (h < 24) return t('Il y a {h} h', { h });
  return t('Il y a {d} j', { d: Math.floor(h / 24) });
}

/** Retourne les initiales et la classe de couleur de jeton d'une boutique officielle. */
function shopToken(shop: string): { abbr: string; cls: string } {
  const s = shop.toLowerCase();
  if (s.includes('steam')) return { abbr: 'S', cls: 'bg-steam/20 text-steam' };
  if (s.includes('epic')) return { abbr: 'E', cls: 'bg-fg/12 text-text' };
  if (s.includes('gog')) return { abbr: 'G', cls: 'bg-gog/20 text-gog' };
  if (s.includes('ubisoft')) return { abbr: 'U', cls: 'bg-ubisoft/20 text-ubisoft' };
  if (s.includes('microsoft') || s.includes('xbox')) return { abbr: 'M', cls: 'bg-xbox/20 text-xbox' };
  if (s.includes('ea ') || s === 'ea') return { abbr: 'EA', cls: 'bg-ea/20 text-ea' };
  if (s.includes('humble')) return { abbr: 'H', cls: 'bg-accent/20 text-accent-ink' };
  if (s.includes('fanatical')) return { abbr: 'F', cls: 'bg-accent/20 text-accent-ink' };
  if (s.includes('green man') || s.includes('greenman')) return { abbr: 'GM', cls: 'bg-recent/20 text-recent' };
  const abbr = shop
    .split(/\s+/)
    .map((w) => w.charAt(0).toUpperCase())
    .join('')
    .slice(0, 2) || '?';
  return { abbr, cls: 'bg-fg/10 text-soft' };
}

export function ShopBadge({ shop, compact = false }: { shop: string; compact?: boolean }) {
  const { abbr, cls } = shopToken(shop);
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold text-soft" title={shop}>
      <span
        aria-hidden
        className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[11px] font-extrabold ${cls}`}
      >
        {abbr}
      </span>
      {!compact && <span className="truncate">{shop}</span>}
    </span>
  );
}

/** Illustration 460/215 d'un jeu de la boutique, chargée à l'écran avec dégradé de secours propre. */
export function StoreArt({
  src,
  title,
  className = '',
}: {
  src?: string;
  title: string;
  className?: string;
}) {
  return (
    <div className={`relative overflow-hidden bg-surface-2 ${className}`}>
      <ArtImage
        srcs={[src]}
        alt={title}
        fallback={
          <div
            style={{ background: titleGradient(title || '?') }}
            className="flex h-full w-full items-end p-3"
          >
            <span className="line-clamp-2 font-display text-sm font-extrabold leading-tight text-on-art">
              {title}
            </span>
          </div>
        }
        className="block h-full w-full object-cover"
      />
    </div>
  );
}

/** Bandeau discret affiché quand la clé IsThereAnyDeal n'est pas encore configurée. */
export function StoreNoKeyBanner({ detail }: { detail?: string }) {
  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-3 rounded-[18px] border border-accent/25 bg-accent/10 px-4 py-3 text-sm text-text"
    >
      <div className="flex min-w-0 flex-1 items-start gap-2.5">
        <Info size={17} className="mt-0.5 shrink-0 text-accent-ink" aria-hidden />
        <span className="leading-snug">
          {detail ??
            t('Ajoute ta clé gratuite IsThereAnyDeal dans les Réglages pour comparer les boutiques des lanceurs (Steam, GOG, Epic, Ubisoft, EA…), voir les bundles et les plus bas prix historiques.')}
        </span>
      </div>
      <Link
        to="/settings#itad"
        className="inline-flex h-9 shrink-0 items-center rounded-full bg-accent px-4 text-xs font-bold text-on-accent"
      >
        {t('Configurer dans les Réglages →')}
      </Link>
    </div>
  );
}

/** Encadré d'erreur doux (sans couleur agressive) avec bouton Réessayer. */
export function StoreErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-[18px] border border-fg/12 bg-surface p-4 text-sm text-soft"
    >
      <div className="flex items-center gap-2.5">
        <AlertCircle size={18} className="shrink-0 text-accent-ink" aria-hidden />
        <span>{message}</span>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="ghost inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full border border-fg/15 px-3.5 text-xs font-semibold text-text"
        >
          <RefreshCw size={13} aria-hidden />
          {t('Réessayer')}
        </button>
      )}
    </div>
  );
}

/** Squelettes Vitrine pendant le chargement. */
export function StoreGridSkeleton({ count = 8 }: { count?: number }) {
  return (
    <div
      aria-busy="true"
      aria-label={t('Chargement en cours')}
      className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
    >
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="overflow-hidden rounded-[20px] border border-fg/[.06] bg-surface">
          <div className="aspect-[460/215] animate-pulse bg-surface-2" />
          <div className="flex flex-col gap-2 p-3.5">
            <div className="h-4 w-3/4 animate-pulse rounded bg-surface-2" />
            <div className="h-4 w-1/2 animate-pulse rounded bg-surface-2" />
          </div>
        </div>
      ))}
    </div>
  );
}

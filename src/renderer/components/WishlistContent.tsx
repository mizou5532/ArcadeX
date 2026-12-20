import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Bell, Calendar, ExternalLink, Package, Plus, RefreshCw, Tag, Trash2, TrendingDown } from 'lucide-react';
import { formatPrice } from '@shared/money';
import { upcomingSoonSale } from '@shared/steam-sales';
import { isAtHistoryLow } from '@shared/store';
import type { Platform, Price, WishlistItem, WishlistSnapshot } from '@shared/types';
import {
  DEFAULT_WISHLIST_SETTINGS,
  bestWishlistStorePrice,
  isThereAnyDealUrl,
  isWishlistAlert,
  maxWishlistDiscount,
} from '@shared/wishlist';
import { api } from '../bridge';
import { ArtImage, titleGradient } from './ArtImage';
import { Chip } from './Chip';
import { ShopBadge, formatStoreCents } from './StoreShared';
import { storeGamePath, useHistoricalLows, useStoreNavOn, useWishlist } from '../hooks';
import { actionErrorMessage, emitToast } from '../toast';
import { markWishlistAlertsSeen } from '../wishlist-seen';
import { plural, t } from '@shared/i18n';

type FilterMode = 'all' | 'deals' | 'alerts';
const THRESHOLDS = [25, 50, 75] as const;

function PriceCell({
  label,
  price,
  url,
  highlight = false,
}: {
  label: string;
  price?: Price | null;
  url?: string;
  highlight?: boolean;
}) {
  const open = () => {
    if (!url) return;
    void api.openExternalUrl(url).catch((e) => emitToast(actionErrorMessage(e)));
  };
  return (
    <div
      className={`flex min-w-[138px] flex-col gap-0.5 rounded-xl border px-3 py-2 ${
        highlight ? 'border-accent/40 bg-accent/10' : 'border-fg/[.08] bg-surface-2/60'
      }`}
    >
      <span className="truncate text-[11px] font-semibold uppercase tracking-[0.05em] text-subtle">{label}</span>
      {price ? (
        <div className="flex items-baseline gap-1.5 tabular-nums">
          {price.discount > 0 && (
            <span className="rounded bg-accent px-1.5 py-0.5 text-[11px] font-bold text-on-accent">
              −{price.discount} %
            </span>
          )}
          <span className="text-sm font-bold text-text">{formatPrice(price)}</span>
          {price.discount > 0 && (
            <span className="text-xs text-muted line-through">
              {formatPrice({ ...price, final: price.initial })}
            </span>
          )}
        </div>
      ) : (
        <span className="text-sm text-muted">—</span>
      )}
      {url && (
        <button
          type="button"
          onClick={open}
          className="mt-0.5 inline-flex cursor-pointer items-center gap-1 self-start text-[11px] font-semibold text-soft hover:text-fg"
        >
          {t('Ouvrir')}
          <ExternalLink size={11} aria-hidden />
        </button>
      )}
    </div>
  );
}

/** Lien vers la fiche Boutique d'un jeu suivi (si identifiant ITAD ou AppID Steam disponible). */
function wishlistStoreLink(item: WishlistItem): string | null {
  if (item.itadId) return storeGamePath(item.itadId);
  if (item.platform === 'steam' && /^\d+$/.test(item.platformId)) return storeGamePath(`steam:${item.platformId}`);
  return null;
}

export function WishlistContent({
  embedded = false,
  onOpenBundles,
}: {
  embedded?: boolean;
  onOpenBundles?: () => void;
}) {
  const queryClient = useQueryClient();
  const { data: snapshot, isLoading } = useWishlist();
  const storeOn = useStoreNavOn();
  const autoEnrichedRef = useRef(false);

  const [autoEnriching, setAutoEnriching] = useState(false);

  // Dès que l'utilisateur consulte la liste de souhaits, les alertes actuelles sont marquées comme vues.
  useEffect(() => {
    if (snapshot && !isLoading) markWishlistAlertsSeen(snapshot);
  }, [snapshot, isLoading]);

  // Si la liste vient du démarrage (sans enrichissement Boutique pour ne pas interroger la Boutique avant ouverture),
  // charge les prix multi-boutiques et les bundles une seule fois à l'ouverture de l'écran.
  useEffect(() => {
    if (autoEnrichedRef.current || !storeOn || isLoading || !snapshot || snapshot.items.length === 0) return;
    if (snapshot.items.some((i) => i.offerCount != null)) {
      autoEnrichedRef.current = true;
      return;
    }
    autoEnrichedRef.current = true;
    setAutoEnriching(true);
    void api
      .refreshWishlist()
      .then((next) => queryClient.setQueryData(['wishlist'], next))
      .catch(() => undefined)
      .finally(() => setAutoEnriching(false));
  }, [storeOn, isLoading, snapshot, queryClient]);

  const [filter, setFilter] = useState<FilterMode>('all');
  const [refreshing, setRefreshing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [platform, setPlatform] = useState<Platform>('steam');
  const [platformId, setPlatformId] = useState('');
  const [targetEur, setTargetEur] = useState('');
  const [editingTarget, setEditingTarget] = useState<{ id: string; value: string } | null>(null);

  const settings = snapshot?.settings ?? DEFAULT_WISHLIST_SETTINGS;
  const items = snapshot?.items ?? [];
  const soonSale = useMemo(() => upcomingSoonSale(), []);
  // N'interroge ItadLowService que pour les jeux qui n'ont pas déjà leur plus bas historique via la Boutique
  // et attend la fin de l'enrichissement initial pour ne pas doubler les requêtes CheapShark / Banque du Canada.
  const steamAppIds = useMemo(
    () =>
      autoEnriching
        ? []
        : items.filter((i) => i.platform === 'steam' && /^\d+$/.test(i.platformId) && i.historyLow == null).map((i) => i.platformId),
    [autoEnriching, items],
  );
  const { data: historicalLows = {} } = useHistoricalLows(steamAppIds);

  const updateCache = (next: WishlistSnapshot) => {
    queryClient.setQueryData(['wishlist'], next);
  };

  const visible = useMemo(() => {
    let list = items;
    if (filter === 'deals') list = list.filter((i) => maxWishlistDiscount(i) > 0);
    else if (filter === 'alerts') list = list.filter((i) => isWishlistAlert(i, settings));
    return [...list].sort((a, b) => {
      const alertDiff = Number(isWishlistAlert(b, settings)) - Number(isWishlistAlert(a, settings));
      if (alertDiff !== 0) return alertDiff;
      const discDiff = maxWishlistDiscount(b) - maxWishlistDiscount(a);
      if (discDiff !== 0) return discDiff;
      return a.title.localeCompare(b.title, 'fr');
    });
  }, [items, filter, settings]);

  const dealsCount = useMemo(() => items.filter((i) => maxWishlistDiscount(i) > 0).length, [items]);
  const alertCount = snapshot?.alertCount ?? 0;

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      updateCache(await api.refreshWishlist());
    } catch (e) {
      emitToast(actionErrorMessage(e));
    } finally {
      setRefreshing(false);
    }
  };

  const handleThreshold = async (threshold: number) => {
    try {
      updateCache(await api.setWishlistSettings({ defaultDiscountThreshold: threshold }));
    } catch (e) {
      emitToast(actionErrorMessage(e));
    }
  };

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) return;
    const parsedTarget = Number.parseFloat(targetEur.replace(',', '.'));
    const targetPrice = Number.isFinite(parsedTarget) && parsedTarget > 0 ? Math.round(parsedTarget * 100) : undefined;
    try {
      updateCache(
        await api.addWishlistItem({
          title: cleanTitle,
          platform,
          platformId: platformId.trim() || undefined,
          targetPrice,
        }),
      );
      setTitle('');
      setPlatformId('');
      setTargetEur('');
      setAdding(false);
    } catch (err) {
      emitToast(actionErrorMessage(err));
    }
  };

  const handleRemove = async (id: string) => {
    try {
      updateCache(await api.removeWishlistItem(id));
    } catch (e) {
      emitToast(actionErrorMessage(e));
    }
  };

  const saveTarget = async (item: WishlistItem, raw: string) => {
    const trimmed = raw.trim();
    const parsed = Number.parseFloat(trimmed.replace(',', '.'));
    const cents = trimmed === '' ? null : Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 100) : null;
    try {
      updateCache(await api.updateWishlistTarget(item.id, cents));
    } catch (e) {
      emitToast(actionErrorMessage(e));
    } finally {
      setEditingTarget(null);
    }
  };

  const Heading = embedded ? 'h2' : 'h1';

  return (
    <div className={embedded ? 'flex flex-col gap-6' : 'mx-auto flex max-w-[1280px] flex-col gap-6 px-6 py-8 pb-20 sm:px-10'}>
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <Heading className="m-0 font-display text-3xl font-extrabold tracking-tight text-text [text-wrap:balance]">
            {t('Liste de souhaits')}
          </Heading>
          <p className="m-0 text-sm text-subtle">
            {plural(items.length, '{n} jeu suivi', '{n} jeux suivis')} {t('· {dealsCount} en rabais', { dealsCount })}
            {alertCount > 0 ? ` · ${plural(alertCount, '{n} alerte', '{n} alertes')}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setAdding((a) => !a)}
            className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-full bg-accent px-4 text-sm font-bold text-on-accent"
          >
            <Plus size={15} aria-hidden />
            {t('Ajouter un jeu')}
          </button>
          <button
            type="button"
            disabled={refreshing}
            onClick={() => void handleRefresh()}
            className="ghost inline-flex h-10 cursor-pointer items-center gap-2 rounded-full border border-border bg-surface px-4 text-sm font-semibold text-text disabled:opacity-60"
          >
            <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} aria-hidden />
            {t('Actualiser')}
          </button>
        </div>
      </header>

      {adding && (
        <form
          onSubmit={(e) => void handleAdd(e)}
          className="flex flex-wrap items-end gap-3 rounded-[18px] border border-fg/12 bg-surface p-5"
        >
          <label className="flex min-w-[200px] flex-1 flex-col gap-1 text-xs font-semibold text-subtle">
            {t('Titre du jeu')}
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t('Ex. Hades II')}
              className="h-10 rounded-xl border border-fg/15 bg-bg px-3 text-sm font-normal text-text outline-none focus:border-accent"
            />
          </label>
          <label className="flex w-[140px] flex-col gap-1 text-xs font-semibold text-subtle">
            {t('Plateforme')}
            <select
              value={platform}
              onChange={(e) => setPlatform(e.target.value as Platform)}
              className="h-10 rounded-xl border border-fg/15 bg-bg px-3 text-sm font-normal text-text outline-none focus:border-accent"
            >
              <option value="steam">Steam</option>
              <option value="epic">Epic Games</option>
              <option value="gog">GOG</option>
            </select>
          </label>
          <label className="flex w-[160px] flex-col gap-1 text-xs font-semibold text-subtle">
            {platform === 'steam' ? t('AppID Steam (facultatif)') : t('Identifiant (facultatif)')}
            <input
              value={platformId}
              onChange={(e) => setPlatformId(e.target.value)}
              placeholder={platform === 'steam' ? '1145350' : 'alan-wake-2'}
              className="h-10 rounded-xl border border-fg/15 bg-bg px-3 text-sm font-normal text-text outline-none focus:border-accent"
            />
          </label>
          <label className="flex w-[130px] flex-col gap-1 text-xs font-semibold text-subtle">
            {t('Prix cible ($ CAD)')}
            <input
              value={targetEur}
              onChange={(e) => setTargetEur(e.target.value)}
              placeholder="25"
              inputMode="decimal"
              className="h-10 rounded-xl border border-fg/15 bg-bg px-3 text-sm font-normal text-text outline-none focus:border-accent"
            />
          </label>
          <button
            type="submit"
            className="h-10 cursor-pointer rounded-full bg-accent px-5 text-sm font-bold text-on-accent"
          >
            {t('Suivre')}
          </button>
        </form>
      )}

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2" role="toolbar" aria-label={t('Filtres wishlist')}>
          <Chip active={filter === 'all'} onClick={() => setFilter('all')}>
            {t('Tous ({length})', { length: items.length })}
          </Chip>
          <Chip active={filter === 'deals'} onClick={() => setFilter('deals')}>
            {t('En promo ({dealsCount})', { dealsCount })}
          </Chip>
          <Chip active={filter === 'alerts'} onClick={() => setFilter('alerts')}>
            {t('Alertes ({alertCount})', { alertCount })}
          </Chip>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-subtle">
          <Bell size={14} className="text-accent-ink" aria-hidden />
          <span>{t('Alerte dès :')}</span>
          {THRESHOLDS.map((pct) => (
            <button
              key={pct}
              type="button"
              aria-pressed={settings.defaultDiscountThreshold === pct}
              onClick={() => void handleThreshold(pct)}
              className={`cursor-pointer rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                settings.defaultDiscountThreshold === pct
                  ? 'border-accent bg-accent text-on-accent'
                  : 'border-border bg-surface text-text hover:border-accent/50'
              }`}
            >
              −{pct} %
            </button>
          ))}
        </div>
      </div>

      {isLoading && !snapshot ? (
        <div className="h-48 animate-pulse rounded-[18px] bg-surface/50" />
      ) : visible.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-[22px] border border-fg/[.08] bg-surface p-10 text-center">
          <Tag size={28} className="text-subtle" aria-hidden />
          <p className="m-0 text-base font-semibold text-text">
            {items.length === 0
              ? t('Ta liste de souhaits est vide')
              : t('Aucun jeu ne correspond à ce filtre')}
          </p>
          <p className="m-0 max-w-md text-sm text-subtle">
            {t('Ta wishlist Steam publique est importée automatiquement ; tu peux aussi suivre un jeu depuis la Boutique ou l’ajouter à la main.')}
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {visible.map((item) => {
            const alert = isWishlistAlert(item, settings);
            const discount = maxWishlistDiscount(item);
            const best = bestWishlistStorePrice(item);
            const isEditing = editingTarget?.id === item.id;
            const sheetLink = wishlistStoreLink(item);
            const atLow =
              (best != null &&
                (!item.historyLow?.currency || best.price.currency === item.historyLow.currency) &&
                isAtHistoryLow(best.price.final, item.historyLow?.price)) ||
              (item.platform === 'steam' && Boolean(historicalLows[item.platformId]?.isCurrentLow));
            const bestShopLower = best?.shop.toLowerCase() ?? '';
            const shownInSteamCell = bestShopLower === 'steam' && item.steamPrice != null;
            const shownInEpicCell = bestShopLower.includes('epic') && item.epicPrice != null;
            const bestIsOtherShop = item.bestStoreOffer != null && best != null && !shownInSteamCell && !shownInEpicCell;

            return (
              <article
                key={item.id}
                className={`flex flex-wrap items-center justify-between gap-4 rounded-[20px] border bg-surface p-4 ${
                  alert ? 'border-accent/50' : 'border-fg/[.08]'
                }`}
              >
                <div className="flex min-w-0 flex-1 items-center gap-4">
                  <div className="cover-frame relative h-[68px] w-[146px] shrink-0 overflow-hidden rounded-xl bg-surface-2">
                    <ArtImage
                      srcs={[item.image]}
                      alt={item.title}
                      fallback={
                        <div
                          style={{ background: titleGradient(item.title) }}
                          className="flex h-full w-full items-end p-2"
                        >
                          <span className="truncate font-display text-xs font-bold text-on-art">{item.title}</span>
                        </div>
                      }
                      className="block h-full w-full object-cover"
                    />
                  </div>
                  <div className="flex min-w-0 flex-col gap-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      {sheetLink ? (
                        <h3 className="m-0 truncate text-base font-bold text-text">
                          <Link to={sheetLink} className="text-text hover:underline">
                            {item.title}
                          </Link>
                        </h3>
                      ) : (
                        <h3 className="m-0 truncate text-base font-bold text-text">{item.title}</h3>
                      )}
                      {alert && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-accent px-2 py-0.5 text-[11px] font-bold text-on-accent">
                          <Bell size={11} aria-hidden />
                          {t('Alerte rabais')}
                        </span>
                      )}
                      {atLow && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-recent/35 bg-recent/15 px-2 py-0.5 text-[11px] font-bold text-recent">
                          <TrendingDown size={11} aria-hidden />
                          {t('Plus bas historique')}
                        </span>
                      )}
                      {item.inBundles && item.inBundles.length > 0 && (
                        onOpenBundles ? (
                          <button
                            type="button"
                            onClick={onOpenBundles}
                            className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-accent/35 bg-accent/15 px-2 py-0.5 text-[11px] font-bold text-accent-ink hover:bg-accent/25"
                          >
                            <Package size={11} aria-hidden />
                            {t('Dans un bundle')}
                          </button>
                        ) : (
                          <Link
                            to="/store?tab=bundles"
                            className="inline-flex items-center gap-1 rounded-full border border-accent/35 bg-accent/15 px-2 py-0.5 text-[11px] font-bold text-accent-ink hover:bg-accent/25"
                          >
                            <Package size={11} aria-hidden />
                            {t('Dans un bundle')}
                          </Link>
                        )
                      )}
                    </div>

                    {best && item.otherOffers && item.otherOffers.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2 text-xs text-subtle">
                        <ShopBadge shop={best.shop} />
                        <span>·</span>
                        <span>
                          {t('ensuite {list}', {
                            list: item.otherOffers
                              .slice(0, 2)
                              .map((o) => `${o.shop} ${formatStoreCents(o.price, o.currency, o.estimated)}`)
                              .join(', '),
                          })}
                        </span>
                        {item.offerCount && item.offerCount > 1 && (
                          <span>· {plural(item.offerCount, '{n} boutique suivie', '{n} boutiques suivies')}</span>
                        )}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-3 text-xs text-subtle">
                      {isEditing ? (
                        <form
                          className="inline-flex items-center gap-1.5"
                          onSubmit={(e) => {
                            e.preventDefault();
                            void saveTarget(item, editingTarget.value);
                          }}
                        >
                          <input
                            autoFocus
                            aria-label={t('Prix cible pour {title}', { title: item.title })}
                            value={editingTarget.value}
                            onChange={(e) => setEditingTarget({ id: item.id, value: e.target.value })}
                            placeholder={t('Ex. 25')}
                            className="h-7 w-20 rounded-lg border border-fg/20 bg-bg px-2 text-xs text-text outline-none focus:border-accent"
                          />
                          <button type="submit" className="cursor-pointer font-semibold text-accent-ink">
                            OK
                          </button>
                        </form>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            setEditingTarget({
                              id: item.id,
                              value: item.targetPrice ? String(item.targetPrice / 100) : '',
                            })
                          }
                          className="cursor-pointer text-xs font-medium text-subtle hover:text-text"
                        >
                          {item.targetPrice
                            ? t('Cible : ≤ {price}', {
                                price: formatPrice({
                                  currency: best?.price.currency ?? item.steamPrice?.currency ?? item.epicPrice?.currency ?? 'CAD',
                                  initial: item.targetPrice,
                                  final: item.targetPrice,
                                  discount: 0,
                                }),
                              })
                            : t('Définir un prix cible')}
                        </button>
                      )}
                      {sheetLink && (
                        <Link to={sheetLink} className="text-xs font-semibold text-accent-ink hover:underline">
                          {t('Comparer les boutiques')}
                        </Link>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          void api
                            .openExternalUrl(isThereAnyDealUrl(item.title))
                            .catch((e) => emitToast(actionErrorMessage(e)))
                        }
                        className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-soft hover:text-fg"
                      >
                        {t('Historique IsThereAnyDeal')}
                        <ExternalLink size={11} aria-hidden />
                      </button>
                    </div>
                    {discount === 0 && soonSale && (
                      <span className="inline-flex items-center gap-1 text-xs text-accent-ink">
                        <Calendar size={12} aria-hidden />
                        {t('{name} dans {daysUntil} jours — pense à attendre', { name: soonSale.sale.name, daysUntil: soonSale.daysUntil })}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  {bestIsOtherShop && best && (
                    <PriceCell label={best.shop} price={best.price} url={best.url} highlight />
                  )}
                  <PriceCell
                    label="Steam"
                    price={item.steamPrice}
                    url={item.steamUrl}
                    highlight={!bestIsOtherShop && best?.shop === 'Steam'}
                  />
                  <PriceCell
                    label="Epic Games"
                    price={item.epicPrice}
                    url={item.epicUrl}
                    highlight={!bestIsOtherShop && best?.shop.toLowerCase().includes('epic')}
                  />
                  <button
                    type="button"
                    aria-label={t('Retirer {title} de la liste de souhaits', { title: item.title })}
                    onClick={() => void handleRemove(item.id)}
                    className="ghost flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-fg/10 text-subtle hover:text-text"
                  >
                    <Trash2 size={15} aria-hidden />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

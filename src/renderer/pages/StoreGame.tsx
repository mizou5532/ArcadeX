import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Bell,
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Heart,
  Package,
  Search,
  TrendingDown,
  Users,
  X,
} from 'lucide-react';
import { formatPlaytime } from '@shared/format';
import {
  bestOffer,
  isAtHistoryLow,
  isNearHistoryLow,
  normalizeStoreTitle,
} from '@shared/store';
import { plural, t } from '@shared/i18n';
import { api } from '../bridge';
import { ArtImage, titleGradient } from '../components/ArtImage';
import { FriendAvatar } from '../components/FriendsButton';
import {
  ShopBadge,
  StoreErrorBox,
  StoreNoKeyBanner,
  formatCheckedAgo,
  formatReleaseDate,
  formatStoreCents, formatStoreRegular,
} from '../components/StoreShared';
import {
  friendPath,
  gamePath,
  useFriendsOverview,
  useGameFriends,
  useLibrary,
  useStoreGameDetail,
  useStoreGamePreview,
  useWishlist,
} from '../hooks';
import { imageSrc } from '../image-src';
import { useAppearance } from '../appearance';

/** Grande image Steam du jeu (1920 × 620), nette sur toute la largeur de la bannière. */
const steamHeroImage = (appId: string) =>
  /^\d+$/.test(appId) ? `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${appId}/library_hero.jpg` : undefined;
import { actionErrorMessage, emitToast } from '../toast';

const openExternal = (url: string) => {
  void api.openExternalUrl(url).catch((e) => emitToast(actionErrorMessage(e)));
};

function safeDecode(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export default function StoreGame() {
  const { id: rawId = '' } = useParams();
  const id = safeDecode(rawId);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { storePalette } = useAppearance();

  const { data: detail, isLoading, partial, refetch } = useStoreGameDetail(id);
  const preview = useStoreGamePreview(id);
  const { data: library } = useLibrary();
  const { data: wishlistSnap } = useWishlist();
  const { data: friendsOverview } = useFriendsOverview();
  const { data: gameFriends } = useGameFriends(detail?.appId ?? null, false);

  const [targetPreset, setTargetPreset] = useState<'below' | 'low' | 'any' | 'custom'>('low');
  const [customTarget, setCustomTarget] = useState('');
  const [savingWish, setSavingWish] = useState(false);
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);

  const ownedGame = useMemo(() => {
    if (!detail || !library?.games) return null;
    const norm = normalizeStoreTitle(detail.title);
    return (
      library.games.find(
        (g) =>
          (detail.appId && g.platform === 'steam' && g.platformId === detail.appId) ||
          (norm && normalizeStoreTitle(g.title) === norm),
      ) ?? null
    );
  }, [detail, library?.games]);

  const wishlistMatch = useMemo(() => {
    if (!detail || !wishlistSnap?.items) return null;
    const norm = normalizeStoreTitle(detail.title);
    return (
      wishlistSnap.items.find(
        (w) =>
          w.itadId === detail.id ||
          (detail.appId && w.platform === 'steam' && w.platformId === detail.appId) ||
          (norm && normalizeStoreTitle(w.title) === norm),
      ) ?? null
    );
  }, [detail, wishlistSnap?.items]);

  const best = useMemo(() => (detail ? bestOffer(detail.offers) : null), [detail]);
  const currency = best?.currency ?? detail?.historyLow?.currency ?? 'CAD';
  // Plus bas estimé depuis l'USD (toutes boutiques confondues) : pas affiché, on ne montre que des prix exacts.
  const lowCents = detail?.historyLow && !detail.historyLow.estimated ? detail.historyLow.price : null;
  const lowCurrency = detail?.historyLow?.currency ?? currency;
  // Comparaisons avec le plus bas et cible suggérée : seulement sur un prix exact (jamais sur une estimation).
  const lowSameCurrency = best != null && !best.estimated && (!detail?.historyLow?.currency || best.currency === detail.historyLow.currency);
  const atLow = lowSameCurrency && isAtHistoryLow(best.price, lowCents);
  const nearLow = lowSameCurrency && isNearHistoryLow(best.price, lowCents);

  // Cible rapide arrondie sous le prix actuel (ex. 30,34 $ → 25 $).
  const suggestedBelowCents = useMemo(() => {
    if (!best || best.estimated || best.price <= 500) return null;
    const dollars = Math.floor(best.price / 100);
    const step = dollars >= 40 ? 10 : 5;
    const target = Math.max(5, Math.floor((dollars - 1) / step) * step);
    return target * 100;
  }, [best]);

  // Réinitialise l'état local lorsqu'on passe à une autre fiche jeu.
  useEffect(() => {
    setCustomTarget('');
    setLightboxIdx(null);
    setTargetPreset('low');
  }, [id]);

  const lowPresetEligible = lowCents != null && lowCents > 0 && lowCurrency === 'CAD';

  // Si le préréglage « plus bas » n'existe pas sur cette fiche (ou est en USD), bascule sur un choix visible.
  useEffect(() => {
    if (targetPreset === 'low' && !lowPresetEligible) {
      setTargetPreset(suggestedBelowCents != null ? 'below' : 'any');
    }
  }, [targetPreset, lowPresetEligible, suggestedBelowCents]);

  useEffect(() => {
    if (lightboxIdx === null || !detail || detail.screenshots.length === 0) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxIdx(null);
      else if (e.key === 'ArrowRight') setLightboxIdx((i) => (i == null ? null : (i + 1) % detail.screenshots.length));
      else if (e.key === 'ArrowLeft')
        setLightboxIdx((i) => (i == null ? null : (i - 1 + detail.screenshots.length) % detail.screenshots.length));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxIdx, detail]);

  const chosenTargetCents = (): number | undefined => {
    if (targetPreset === 'any') return undefined;
    if (targetPreset === 'low') return lowPresetEligible ? lowCents : undefined;
    if (targetPreset === 'below') return suggestedBelowCents ?? undefined;
    if (targetPreset === 'custom') {
      const parsed = Number.parseFloat(customTarget.replace(',', '.'));
      return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 100) : undefined;
    }
    return undefined;
  };

  const handleFollow = async () => {
    if (!detail || !detail.title) return;
    setSavingWish(true);
    try {
      const targetPrice = chosenTargetCents();
      const steamOffer = detail.offers.find((o) => o.shop.toLowerCase().includes('steam'));
      const epicOffer = detail.offers.find((o) => o.shop.toLowerCase().includes('epic'));
      const next = await api.addWishlistItem({
        title: detail.title,
        platform: detail.appId ? 'steam' : epicOffer ? 'epic' : 'manual',
        platformId: detail.appId ?? detail.id,
        itadId: detail.id.startsWith('steam:') ? undefined : detail.id,
        image: detail.image,
        bestStoreOffer: best,
        otherOffers: detail.offers.slice(1, 4),
        offerCount: detail.offers.length,
        historyLow: detail.historyLow ?? null,
        steamUrl: steamOffer?.url ?? (detail.appId ? `https://store.steampowered.com/app/${detail.appId}` : undefined),
        epicUrl: epicOffer?.url,
        targetPrice,
      });
      queryClient.setQueryData(['wishlist'], next);
      emitToast(t('{title} ajouté à ta liste de souhaits', { title: detail.title }));
    } catch (e) {
      emitToast(actionErrorMessage(e));
    } finally {
      setSavingWish(false);
    }
  };

  const handleUnfollow = async () => {
    if (!wishlistMatch) return;
    setSavingWish(true);
    try {
      const next = await api.removeWishlistItem(wishlistMatch.id);
      queryClient.setQueryData(['wishlist'], next);
      emitToast(t('{title} retiré de ta liste de souhaits', { title: wishlistMatch.title }));
    } catch (e) {
      emitToast(actionErrorMessage(e));
    } finally {
      setSavingWish(false);
    }
  };

  const totalFriends = friendsOverview?.friends.length ?? 0;
  const owners = gameFriends?.owners ?? [];
  const nonOwners = Math.max(0, totalFriends - owners.length);

  const mainReview = detail?.reviews[0];
  const checkedAgo = formatCheckedAgo(detail?.checkedAt);

  return (
    // Même habillage que la Boutique (couleurs choisies dans Réglages › Apparence).
    <div className="store-skin mx-auto flex max-w-[1280px] flex-col gap-6 px-5 py-7 pb-20 sm:px-8 lg:px-10" data-store-palette={storePalette}>
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => navigate(-1)}
          className="ghost inline-flex h-10 cursor-pointer items-center gap-2 rounded-full border border-fg/12 bg-surface px-4 text-sm font-semibold text-text"
        >
          <ArrowLeft size={16} aria-hidden />
          {t('Retour')}
        </button>
        <Link to="/store" className="text-sm font-medium text-subtle hover:text-text hover:underline">
          {t('Boutique')}
        </Link>
      </div>

      {isLoading ? (
        <div className="flex flex-col gap-5" aria-busy="true" aria-label={t('Chargement de la fiche')}>
          {preview ? (
            // La carte cliquée connaît déjà le titre et l'image : on les montre tout de suite, les prix suivent.
            <div data-testid="store-game-preview" className="relative flex min-h-[240px] items-end overflow-hidden rounded-[22px] bg-surface">
              <div className="absolute inset-0">
                <ArtImage
                  srcs={[preview.appId ? steamHeroImage(preview.appId) : undefined, preview.image]}
                  alt=""
                  fallback={<div style={{ background: titleGradient(preview.title) }} className="h-full w-full" />}
                  className="h-full w-full object-cover"
                />
                <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/55 to-black/20" />
              </div>
              <div className="relative z-10 flex flex-col gap-2 p-6 sm:p-8">
                <h1 className="m-0 font-display text-3xl font-extrabold leading-tight tracking-tight text-on-art [text-wrap:balance] sm:text-4xl">
                  {preview.title}
                </h1>
                <span className="text-sm font-medium text-on-art/80">{t('Recherche des prix dans les boutiques…')}</span>
              </div>
            </div>
          ) : (
            <div className="h-[240px] animate-pulse rounded-[22px] bg-surface" />
          )}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
            <div className="h-[260px] animate-pulse rounded-[22px] bg-surface" />
            <div className="h-[260px] animate-pulse rounded-[22px] bg-surface" />
          </div>
        </div>
      ) : !detail || detail.status === 'error' ? (
        <StoreErrorBox
          message={t('Impossible de charger la fiche de ce jeu pour l’instant.')}
          onRetry={() => void refetch()}
        />
      ) : !detail.title && detail.status === 'no-key' ? (
        <StoreNoKeyBanner />
      ) : !detail.title ? (
        <div className="flex flex-col items-center gap-3 rounded-[22px] border border-dashed border-fg/18 p-10 text-center">
          <Search size={28} className="text-subtle" aria-hidden />
          <p className="m-0 text-base font-bold text-text">{t('Jeu introuvable dans la boutique')}</p>
          <Link to="/store" className="inline-flex h-10 items-center rounded-full bg-accent px-5 text-sm font-bold text-on-accent">
            {t('Retour à la Boutique')}
          </Link>
        </div>
      ) : (
        <>
          {/* Bannière Vitrine */}
          <section
            aria-label={detail.title}
            className="relative flex min-h-[240px] items-end overflow-hidden rounded-[22px] border border-fg/[.08] bg-surface-2"
          >
            <div className="absolute inset-0">
              <ArtImage
                // Image large d'abord (1920 × 620 de Steam, puis une capture plein écran) : la vignette de la liste,
                // étirée sur toute la bannière, était floue.
                srcs={[detail.appId ? steamHeroImage(detail.appId) : undefined, detail.screenshots[0], detail.image]}
                alt=""
                fallback={<div style={{ background: titleGradient(detail.title) }} className="h-full w-full" />}
                className="h-full w-full object-cover"
              />
              <div
                aria-hidden
                className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/55 to-black/20"
              />
            </div>

            <div className="relative z-10 flex w-full flex-wrap items-end justify-between gap-5 p-6 sm:p-8">
              <div className="flex min-w-0 flex-1 basis-full flex-col gap-2 sm:basis-auto">
                <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-on-art/80">
                  {detail.tags.slice(0, 3).join(' · ')}
                  {detail.developers[0] ? ` · ${detail.developers[0]}` : ''}
                  {detail.releaseDate ? ` · ${formatReleaseDate(detail.releaseDate)}` : ''}
                </div>
                <h1 className="m-0 font-display text-3xl font-extrabold leading-tight tracking-tight text-on-art [text-wrap:balance] sm:text-4xl">
                  {detail.title}
                </h1>
                {best ? (
                  <div className="mt-1 flex flex-wrap items-center gap-2.5 tabular-nums">
                    {best.cut > 0 && (
                      <span className="whitespace-nowrap rounded-md bg-accent px-2 py-0.5 text-xs font-extrabold text-on-accent">
                        −{best.cut} %
                      </span>
                    )}
                    <span className="font-display text-2xl font-extrabold text-on-art">
                      {formatStoreCents(best.price, best.currency, best.estimated)}
                    </span>
                    <span className="whitespace-nowrap text-sm text-on-art/85">{t('chez {shop}', { shop: best.shop })}</span>
                    {atLow && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-recent/25 px-2.5 py-0.5 text-xs font-bold text-on-art">
                        <TrendingDown size={12} aria-hidden />
                        {t('Plus bas historique')}
                      </span>
                    )}
                    {nearLow && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-recent/20 px-2.5 py-0.5 text-xs font-bold text-on-art">
                        <TrendingDown size={12} aria-hidden />
                        {t('Proche du plus bas')}
                      </span>
                    )}
                  </div>
                ) : (
                  <span className="text-sm text-on-art/80">{t('Aucune offre active en ce moment')}</span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {ownedGame ? (
                  <Link
                    to={gamePath(ownedGame.id)}
                    className="inline-flex h-11 items-center gap-2 rounded-full bg-recent px-5 text-sm font-bold text-on-light"
                  >
                    <Check size={16} aria-hidden />
                    {t('Déjà dans ta bibliothèque')}
                  </Link>
                ) : (
                  best && (
                    <button
                      type="button"
                      onClick={() => openExternal(best.url)}
                      className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-full bg-accent px-5 text-sm font-bold text-on-accent transition-transform hover:scale-[1.02]"
                    >
                      <span>{t('Acheter chez {shop}', { shop: best.shop })}</span>
                      <ExternalLink size={15} aria-hidden />
                    </button>
                  )
                )}
              </div>
            </div>
          </section>

          {/* Corps en deux colonnes */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
            {/* Colonne principale : Prix, Bundles, Images, En bref */}
            <div className="flex flex-col gap-5">
              {/* Prix dans toutes les boutiques */}
              <section
                aria-label={t('Comparer les prix')}
                className="flex flex-col gap-4 rounded-[22px] border border-fg/[.07] bg-surface p-3.5 sm:p-5"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="m-0 font-display text-lg font-extrabold text-text">
                    {detail.offers.length > 0
                      ? plural(detail.offers.length, 'Prix dans {n} boutique', 'Prix dans {n} boutiques')
                      : t('Prix dans les boutiques')}
                  </h2>
                  {lowCents != null && (
                    <span className="text-xs text-subtle tabular-nums">
                      {t('Plus bas jamais vu : {price}', {
                        price: formatStoreCents(
                          lowCents,
                          detail.historyLow?.currency ?? currency,
                          detail.historyLow?.estimated,
                        ),
                      })}
                    </span>
                  )}
                </div>

                {partial && (
                  <p role="status" className="m-0 flex items-center gap-2 text-xs font-medium text-subtle" data-testid="store-offers-pending">
                    <span aria-hidden className="h-3 w-3 animate-spin rounded-full border-2 border-fg/20 border-t-accent" />
                    {t('Recherche des prix dans les boutiques…')}
                  </p>
                )}
                {detail.offers.length === 0 && partial ? null : detail.offers.length === 0 ? (
                  <div className="flex flex-col items-center gap-2 rounded-[16px] border border-dashed border-fg/15 p-6 text-center text-sm text-subtle">
                    <p className="m-0 font-semibold text-text">{t('Ce jeu n’est vendu nulle part en ce moment')}</p>
                    <p className="m-0 text-xs">{t('Tu peux quand même le suivre : on te prévient s’il revient en vente.')}</p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-sm">
                      <thead className="sr-only">
                        <tr>
                          <th scope="col">{t('Boutique')}</th>
                          <th scope="col">{t('Rabais')}</th>
                          <th scope="col" className="hidden sm:table-cell">{t('Prix normal')}</th>
                          <th scope="col">{t('Prix')}</th>
                          <th scope="col">{t('Ouvrir')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {detail.offers.map((o, idx) => (
                          <tr
                            key={`${o.shopId}-${o.url}`}
                            className={`border-t border-fg/[.07] first:border-t-0 ${idx === 0 ? 'bg-accent/[.06]' : ''}`}
                          >
                            <td className="py-2.5 pl-1.5 pr-1 sm:pl-2 sm:pr-3">
                              <div className="flex flex-wrap items-center gap-2">
                                <ShopBadge shop={o.shop} />
                                {o.edition && (
                                  <span className="basis-full truncate text-[11px] text-subtle" title={o.edition}>
                                    {o.edition}
                                  </span>
                                )}
                                {idx === 0 && (
                                  <span className="hidden rounded-full bg-recent/15 px-2 py-0.5 text-[11px] font-bold text-recent min-[420px]:inline">
                                    {t('Meilleur prix')}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="px-1 py-2.5 text-right tabular-nums sm:px-2">
                              {o.cut > 0 && (
                                <span className="whitespace-nowrap rounded-md bg-accent px-1.5 py-0.5 text-xs font-extrabold text-on-accent">
                                  −{o.cut} %
                                </span>
                              )}
                            </td>
                            <td className="hidden px-2 py-2.5 text-right text-xs text-muted line-through tabular-nums sm:table-cell">
                              {formatStoreRegular(o)}
                            </td>
                            <td className="whitespace-nowrap px-1 py-2.5 text-right font-bold text-text tabular-nums sm:px-2">
                              {formatStoreCents(o.price, o.currency, o.estimated)}
                            </td>
                            <td className="py-2.5 pl-1 pr-1 text-right sm:pl-3 sm:pr-2">
                              <button
                                type="button"
                                aria-label={t('Acheter chez {shop}', { shop: o.shop })}
                                onClick={() => openExternal(o.url)}
                                className="ghost inline-flex h-9 cursor-pointer items-center gap-1 rounded-full border border-fg/12 px-2.5 text-xs font-semibold text-text sm:px-3"
                              >
                                <span className="hidden sm:inline">{t('Ouvrir')}</span>
                                <ExternalLink size={12} aria-hidden />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-subtle">
                  <span>
                    {lowCents != null
                      ? t('Plus bas prix jamais vu : {price}', {
                          price: formatStoreCents(
                            lowCents,
                            detail.historyLow?.currency ?? currency,
                            detail.historyLow?.estimated,
                          ),
                        })
                      : t('Plus bas prix jamais vu : —')}
                  </span>
                  {checkedAgo && <span>{t('Prix vérifiés : {ago}', { ago: checkedAgo })}</span>}
                </div>
                {(detail.offers.some((o) => o.estimated) || detail.historyLow?.estimated) && (
                  <p className="m-0 text-[11px] text-subtle">
                    {t('« Voir le prix » : cette boutique ne publie pas son prix canadien, ouvre-la pour le voir.')}
                  </p>
                )}
              </section>

              {/* Bundles actifs qui contiennent ce jeu */}
              {detail.bundles.length > 0 && (
                <section
                  aria-label={t('Inclus dans un bundle')}
                  className="flex flex-col gap-3 rounded-[22px] border border-accent/40 bg-surface p-5"
                >
                  <h2 className="m-0 inline-flex items-center gap-2 font-display text-lg font-extrabold text-text">
                    <Package size={18} className="text-accent-ink" aria-hidden />
                    {t('Inclus dans un bundle en cours')}
                  </h2>
                  <ul className="m-0 flex list-none flex-col gap-2 p-0">
                    {detail.bundles.map((b) => (
                      <li
                        key={b.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-surface-2 px-3.5 py-2.5"
                      >
                        <div className="flex min-w-0 flex-col">
                          <span className="truncate text-sm font-bold text-text">{b.title}</span>
                          <span className="text-xs text-subtle">{b.shop}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => openExternal(b.url)}
                          className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full bg-accent px-3.5 text-xs font-bold text-on-accent"
                        >
                          {t('Voir le bundle')}
                          <ExternalLink size={12} aria-hidden />
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {/* Captures d'écran */}
              {detail.screenshots.length > 0 && (
                <section
                  aria-label={t('Images')}
                  className="flex flex-col gap-3 rounded-[22px] border border-fg/[.07] bg-surface p-5"
                >
                  <h2 className="m-0 font-display text-lg font-extrabold text-text">{t('Images')}</h2>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {detail.screenshots.map((url, idx) => (
                      <button
                        key={url}
                        type="button"
                        aria-label={t('Agrandir l’image {n}', { n: idx + 1 })}
                        onClick={() => setLightboxIdx(idx)}
                        className="aspect-video cursor-pointer overflow-hidden rounded-xl border border-fg/[.07] bg-surface-2 transition-transform hover:scale-[1.02]"
                      >
                        <img
                          src={imageSrc(url)}
                          alt=""
                          loading="lazy"
                          className="h-full w-full object-cover"
                        />
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {/* En bref */}
              <section
                aria-label={t('En bref')}
                className="flex flex-col gap-4 rounded-[22px] border border-fg/[.07] bg-surface p-5"
              >
                <h2 className="m-0 font-display text-lg font-extrabold text-text">{t('En bref')}</h2>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="flex flex-col gap-0.5 rounded-xl bg-surface-2 px-3 py-2.5">
                    <span className="text-[11px] font-medium text-subtle">{mainReview?.source ?? t('Avis')}</span>
                    <span className="text-sm font-bold text-text tabular-nums">
                      {mainReview ? t('{score} % positifs', { score: mainReview.score }) : '—'}
                    </span>
                  </div>
                  <div className="flex flex-col gap-0.5 rounded-xl bg-surface-2 px-3 py-2.5">
                    <span className="text-[11px] font-medium text-subtle">{t('Sortie')}</span>
                    <span className="text-sm font-bold text-text">{formatReleaseDate(detail.releaseDate)}</span>
                  </div>
                  <div className="flex flex-col gap-0.5 rounded-xl bg-surface-2 px-3 py-2.5">
                    <span className="text-[11px] font-medium text-subtle">{t('Studio')}</span>
                    <span className="truncate text-sm font-bold text-text">{detail.developers[0] ?? '—'}</span>
                  </div>
                  <div className="flex flex-col gap-0.5 rounded-xl bg-surface-2 px-3 py-2.5">
                    <span className="text-[11px] font-medium text-subtle">{t('Éditeur')}</span>
                    <span className="truncate text-sm font-bold text-text">{detail.publishers[0] ?? '—'}</span>
                  </div>
                </div>
                {detail.description && (
                  <p className="m-0 text-sm leading-relaxed text-soft">{detail.description}</p>
                )}
              </section>
            </div>

            {/* Colonne secondaire : Amis & Suivre le prix */}
            <aside className="flex flex-col gap-5">
              {/* Suivre le prix */}
              <section
                aria-label={t('Suivre le prix')}
                className="flex flex-col gap-4 rounded-[22px] border border-fg/[.07] bg-surface p-5"
              >
                <h2 className="m-0 inline-flex items-center gap-2 font-display text-lg font-extrabold text-text">
                  <Bell size={18} className="text-accent-ink" aria-hidden />
                  {t('Suivre le prix')}
                </h2>

                {wishlistMatch ? (
                  <div className="flex flex-col gap-3">
                    <p className="m-0 text-sm text-soft">
                      {wishlistMatch.targetPrice
                        ? t('Ce jeu est dans ta liste de souhaits (cible : ≤ {price}).', {
                            price: formatStoreCents(wishlistMatch.targetPrice, currency),
                          })
                        : t('Ce jeu est dans ta liste de souhaits : on surveille les rabais sur toutes les boutiques.')}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Link
                        to="/store?tab=wishlist"
                        className="inline-flex h-10 items-center rounded-full bg-accent px-4 text-xs font-bold text-on-accent"
                      >
                        {t('Voir ma liste de souhaits')}
                      </Link>
                      <button
                        type="button"
                        disabled={savingWish}
                        onClick={() => void handleUnfollow()}
                        className="ghost h-10 cursor-pointer rounded-full border border-fg/15 px-4 text-xs font-semibold text-subtle hover:text-text disabled:opacity-60"
                      >
                        {t('Ne plus suivre')}
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <p className="m-0 text-xs leading-relaxed text-subtle">
                      {detail.offers.length > 0
                        ? t('On surveille {shops}. Tu es averti dès qu’une boutique passe sous ta cible.', {
                            shops: plural(detail.offers.length, '{n} boutique', '{n} boutiques'),
                          })
                        : t('Tu es averti dès que le jeu revient en vente ou passe sous ta cible.')}
                    </p>
                    <div className="flex flex-wrap gap-2" role="group" aria-label={t('Prix cible')}>
                      {suggestedBelowCents && (
                        <button
                          type="button"
                          aria-pressed={targetPreset === 'below'}
                          onClick={() => setTargetPreset('below')}
                          className={`h-9 cursor-pointer rounded-full border px-3 text-xs font-semibold transition-colors tabular-nums ${
                            targetPreset === 'below'
                              ? 'border-accent bg-accent/15 text-text'
                              : 'border-fg/12 bg-bg text-soft hover:border-fg/25'
                          }`}
                        >
                          {t('Sous {price}', { price: formatStoreCents(suggestedBelowCents, currency) })}
                        </button>
                      )}
                      {lowPresetEligible && (
                        <button
                          type="button"
                          aria-pressed={targetPreset === 'low'}
                          onClick={() => setTargetPreset('low')}
                          className={`h-9 cursor-pointer rounded-full border px-3 text-xs font-semibold transition-colors tabular-nums ${
                            targetPreset === 'low'
                              ? 'border-accent bg-accent/15 text-text'
                              : 'border-fg/12 bg-bg text-soft hover:border-fg/25'
                          }`}
                        >
                          {t('Sous {price} (plus bas)', {
                            price: formatStoreCents(lowCents, lowCurrency, detail.historyLow?.estimated),
                          })}
                        </button>
                      )}
                      <button
                        type="button"
                        aria-pressed={targetPreset === 'any'}
                        onClick={() => setTargetPreset('any')}
                        className={`h-9 cursor-pointer rounded-full border px-3 text-xs font-semibold transition-colors ${
                          targetPreset === 'any'
                            ? 'border-accent bg-accent/15 text-text'
                            : 'border-fg/12 bg-bg text-soft hover:border-fg/25'
                        }`}
                      >
                        {t('Tout rabais')}
                      </button>
                      <button
                        type="button"
                        aria-pressed={targetPreset === 'custom'}
                        onClick={() => setTargetPreset('custom')}
                        className={`h-9 cursor-pointer rounded-full border px-3 text-xs font-semibold transition-colors ${
                          targetPreset === 'custom'
                            ? 'border-accent bg-accent/15 text-text'
                            : 'border-fg/12 bg-bg text-soft hover:border-fg/25'
                        }`}
                      >
                        {t('Autre prix')}
                      </button>
                    </div>
                    {targetPreset === 'custom' && (
                      <label className="flex flex-col gap-1 text-xs font-semibold text-subtle">
                        {t('Prix cible ($ CAD)')}
                        <input
                          value={customTarget}
                          onChange={(e) => setCustomTarget(e.target.value)}
                          placeholder="25"
                          inputMode="decimal"
                          className="h-10 rounded-xl border border-fg/15 bg-bg px-3 text-sm font-normal text-text outline-none focus:border-accent"
                        />
                      </label>
                    )}
                    <button
                      type="button"
                      disabled={savingWish}
                      onClick={() => void handleFollow()}
                      className="inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-full bg-accent px-5 text-sm font-bold text-on-accent disabled:opacity-60"
                    >
                      <Heart size={15} aria-hidden />
                      {t('Ajouter à ma liste de souhaits')}
                    </button>
                  </>
                )}
              </section>

              {/* Tes amis */}
              <section
                aria-label={t('Tes amis')}
                className="flex flex-col gap-3 rounded-[22px] border border-fg/[.07] bg-surface p-5"
              >
                <h2 className="m-0 inline-flex items-center gap-2 font-display text-lg font-extrabold text-text">
                  <Users size={18} className="text-accent-ink" aria-hidden />
                  {t('Tes amis')}
                </h2>

                {!detail.appId || gameFriends?.status === 'unavailable' ? (
                  <p className="m-0 text-xs text-subtle">
                    {t('Connecte ton compte Steam pour voir lesquels de tes amis ont ce jeu.')}
                  </p>
                ) : gameFriends?.status === 'loading-games' ? (
                  <div className="h-14 animate-pulse rounded-xl bg-surface-2" />
                ) : owners.length === 0 ? (
                  <p className="m-0 text-sm text-subtle">
                    {t('Aucun de tes amis Steam n’a encore ce jeu.')}
                  </p>
                ) : (
                  <>
                    <ul className="m-0 flex list-none flex-col divide-y divide-fg/[.07] p-0">
                      {owners.map((f) => (
                        <li key={f.steamId} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
                          <Link to={friendPath(f.steamId)} aria-label={t('Profil de {name}', { name: f.name })}>
                            <FriendAvatar name={f.name} url={f.avatarUrl} size={34} />
                          </Link>
                          <div className="flex min-w-0 flex-1 flex-col">
                            <Link to={friendPath(f.steamId)} className="truncate text-sm font-semibold text-text hover:underline">
                              {f.name}
                            </Link>
                            <span className="text-xs text-subtle">
                              {f.playtimeMinutes > 0
                                ? t('{time} de jeu', { time: formatPlaytime(f.playtimeMinutes) })
                                : t('Jamais lancé')}
                            </span>
                          </div>
                          <span className="rounded-full bg-recent/15 px-2.5 py-0.5 text-[11px] font-bold text-recent">
                            {t('L’a')}
                          </span>
                        </li>
                      ))}
                    </ul>
                    {nonOwners > 0 && (
                      <span className="text-xs text-subtle">
                        {plural(nonOwners, 'Et {n} autre ami ne l’a pas encore.', 'Et {n} autres amis ne l’ont pas encore.')}
                      </span>
                    )}
                  </>
                )}
              </section>
            </aside>
          </div>
        </>
      )}

      {/* Lightbox images */}
      {lightboxIdx !== null && detail && detail.screenshots[lightboxIdx] && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t('Capture d’écran')}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-6 backdrop-blur-sm"
          onMouseDown={(e) => e.target === e.currentTarget && setLightboxIdx(null)}
        >
          <button
            type="button"
            aria-label={t('Fermer')}
            onClick={() => setLightboxIdx(null)}
            className="absolute right-5 top-5 flex h-11 w-11 cursor-pointer items-center justify-center rounded-full bg-surface/90 text-text"
          >
            <X size={20} />
          </button>
          {detail.screenshots.length > 1 && (
            <button
              type="button"
              aria-label={t('Image précédente')}
              onClick={() =>
                setLightboxIdx((lightboxIdx - 1 + detail.screenshots.length) % detail.screenshots.length)
              }
              className="absolute left-5 flex h-11 w-11 cursor-pointer items-center justify-center rounded-full bg-surface/90 text-text"
            >
              <ChevronLeft size={22} />
            </button>
          )}
          <img
            src={imageSrc(detail.screenshots[lightboxIdx])}
            alt=""
            className="max-h-[85vh] max-w-[90vw] rounded-2xl object-contain"
          />
          {detail.screenshots.length > 1 && (
            <button
              type="button"
              aria-label={t('Image suivante')}
              onClick={() => setLightboxIdx((lightboxIdx + 1) % detail.screenshots.length)}
              className="absolute right-5 flex h-11 w-11 cursor-pointer items-center justify-center rounded-full bg-surface/90 text-text"
            >
              <ChevronRight size={22} />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

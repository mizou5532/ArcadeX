import { useEffect, useState } from 'react';
import { BarChart3, Heart, Home, Library, Settings, ShoppingBag, Tag, Tv, Users } from 'lucide-react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import { isFriendsPath, isStorePath, useFriendsNavOn, useLibrary, useSettings, useStoreNavOn, useWishlist } from '../hooks';
import { imageSrc } from '../image-src';
import { api } from '../bridge';
import { useUnseenWishlistAlerts } from '../wishlist-seen';
import { plural, t } from '@shared/i18n';

/**
 * Colonne latérale douce du thème « Brume du Matin » :
 * navigation aérée à gauche (Accueil, Mes jeux, Favoris, Statistiques, Boutique, Amis, Réglages)
 * et résumé discret de la bibliothèque en bas.
 */
export function BrumeSidebar() {
  const { pathname, state } = useLocation();
  const navigate = useNavigate();
  const { data } = useLibrary();
  const { data: settings } = useSettings();
  const { data: wishlistSnap } = useWishlist();
  const wishlistAlerts = useUnseenWishlistAlerts(wishlistSnap);
  const friendsOn = useFriendsNavOn();
  const storeOn = useStoreNavOn();
  const [avatarFailed, setAvatarFailed] = useState(false);

  const avatarUrl = !data?.demo ? settings?.steam.avatarUrl : undefined;
  useEffect(() => {
    setAvatarFailed(false);
  }, [avatarUrl]);

  const count = data?.games.filter((g) => !g.hidden).length ?? 0;
  const persona = settings?.steam.personaName || t('Mon profil');
  const navState = state as { favorites?: boolean } | null;
  const favoritesActive = pathname.startsWith('/library') && navState?.favorites === true;
  const libraryActive =
    (pathname.startsWith('/library') && !favoritesActive) || pathname.startsWith('/game/');

  const syncLabel = data?.demo
    ? t('Mode démo')
    : [settings?.steam.configured ? 'Steam' : null, settings?.epic.loggedIn ? 'Epic' : null]
        .filter(Boolean)
        .join(' & ') || t('Aucun compte');

  const itemCls = (active: boolean) =>
    `no-drag flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm transition-colors ${
      active
        ? 'bg-surface-2 font-semibold text-accent-ink'
        : 'font-medium text-subtle hover:bg-surface-2/60 hover:text-text'
    }`;

  return (
    <aside
      aria-label={t('Barre latérale')}
      data-testid="brume-sidebar"
      className={`drag z-20 flex w-[224px] shrink-0 flex-col justify-between border-r border-fg/[.08] bg-popover px-4 pb-4 ${api.platform() === 'darwin' ? 'pt-12' : 'pt-5'}`}
    >
      <div className="flex flex-col gap-6">
        <button
          type="button"
          onClick={() => navigate('/')}
          className="no-drag flex cursor-pointer items-center gap-2.5 px-2 text-left"
        >
          <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-accent" aria-hidden />
          <span className="font-display text-base font-bold tracking-tight text-text">ArcadeX</span>
        </button>

        <nav aria-label={t('Navigation')} className="flex flex-col gap-1">
          <NavLink to="/" end className={({ isActive }) => itemCls(isActive)}>
            <Home size={16} aria-hidden />
            <span>{t('Accueil')}</span>
          </NavLink>
          <NavLink
            to="/library"
            state={{ favorites: false }}
            className={itemCls(libraryActive)}
          >
            <Library size={16} aria-hidden />
            <span>{t('Mes jeux')}</span>
          </NavLink>
          <NavLink
            to="/library"
            state={{ favorites: true }}
            className={itemCls(favoritesActive)}
          >
            <Heart size={16} aria-hidden />
            <span>{t('Favoris')}</span>
          </NavLink>
          <NavLink to="/stats" className={({ isActive }) => itemCls(isActive)}>
            <BarChart3 size={16} aria-hidden />
            <span>{t('Statistiques')}</span>
          </NavLink>
          {storeOn && (
            <NavLink to="/store" className={itemCls(isStorePath(pathname))}>
              <ShoppingBag size={16} aria-hidden />
              <span>{t('Boutique')}</span>
            </NavLink>
          )}
          {friendsOn && (
            <NavLink to="/friends" className={itemCls(isFriendsPath(pathname))}>
              <Users size={16} aria-hidden />
              <span>{t('Amis')}</span>
            </NavLink>
          )}
          <NavLink to="/wishlist" className={({ isActive }) => itemCls(isActive)}>
            <Tag size={16} aria-hidden />
            <span className="flex-1">{t('Souhaits')}</span>
            {wishlistAlerts > 0 && (
              <span className="rounded-full bg-accent px-1.5 py-0.5 text-[11px] font-bold text-on-accent tabular-nums">
                {wishlistAlerts}
              </span>
            )}
          </NavLink>
          <NavLink to="/salon" className={({ isActive }) => itemCls(isActive)}>
            <Tv size={16} aria-hidden />
            <span>{t('Mode salon')}</span>
          </NavLink>
          <NavLink to="/settings" className={({ isActive }) => itemCls(isActive)}>
            <Settings size={16} aria-hidden />
            <span>{t('Réglages')}</span>
          </NavLink>
        </nav>
      </div>

      <div className="no-drag flex flex-col gap-2.5">
        <div className="rounded-2xl bg-surface-2/75 px-3.5 py-3">
          <div className="text-xs font-semibold text-text">
            {plural(count, '{n} jeu', '{n} jeux')}
          </div>
          <div className="mt-0.5 text-[11px] text-subtle">{syncLabel}</div>
        </div>

        <button
          type="button"
          aria-label={t('Réglages')}
          onClick={() => navigate('/settings')}
          className="ghost flex cursor-pointer items-center gap-2.5 rounded-xl px-2 py-2 text-left text-xs font-semibold text-text"
        >
          {avatarUrl && !avatarFailed ? (
            <img
              src={imageSrc(avatarUrl)}
              alt=""
              onError={() => setAvatarFailed(true)}
              className="h-7 w-7 shrink-0 rounded-full object-cover"
            />
          ) : (
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-surface-3 text-[12px] text-text">
              {persona.charAt(0).toUpperCase()}
            </span>
          )}
          <span className="min-w-0 flex-1 truncate">{persona}</span>
        </button>
      </div>
    </aside>
  );
}

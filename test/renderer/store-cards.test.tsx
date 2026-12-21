// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import {
  FeaturedDeal,
  PosterArt,
  PosterCard,
  ShopDots,
  atHistoryLow,
  endLabel,
  shortShopName,
  storeAppId,
} from '../../src/renderer/components/StoreCards';
import { resetArtCache } from '../../src/renderer/components/ArtImage';
import { demoStoreDeals } from '@shared/demo-store';

afterEach(() => {
  cleanup();
  resetArtCache();
});

describe('StoreCards : helpers', () => {
  it('raccourcit les noms des boutiques officielles', () => {
    expect(shortShopName('Steam')).toBe('Steam');
    expect(shortShopName('GOG')).toBe('GOG');
    expect(shortShopName('GOG.com')).toBe('GOG');
    expect(shortShopName('Epic Games Store')).toBe('Epic');
    expect(shortShopName('Microsoft Store')).toBe('Microsoft');
    expect(shortShopName('Ubisoft Store')).toBe('Ubisoft');
    expect(shortShopName('Battle.net')).toBe('Battle.net');
    expect(shortShopName('Blizzard')).toBe('Battle.net');
    expect(shortShopName('EA Store')).toBe('EA');
  });

  it('retrouve l’AppID Steam depuis appId, id steam: ou adresse d’image', () => {
    expect(storeAppId({ appId: '1091500' })).toBe('1091500');
    expect(storeAppId({ id: 'steam:1426210' })).toBe('1426210');
    expect(storeAppId({ image: 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/1245620/header.jpg' })).toBe('1245620');
    expect(storeAppId({ id: 'cs:99', image: 'https://images.gog-statics.com/abc.jpg' })).toBeUndefined();
  });

  it('ne marque « Plus bas » que pour un prix canadien exact', () => {
    expect(atHistoryLow({ title: 'A', best: { price: 1999, regular: 5999, cut: 67, currency: 'CAD', shop: 'Steam' }, historyLow: 1999 })).toBe(true);
    expect(atHistoryLow({ title: 'A', best: { price: 1999, regular: 5999, cut: 67, currency: 'CAD', shop: 'Epic Games Store', estimated: true }, historyLow: 1999 })).toBe(false);
    expect(atHistoryLow({ title: 'A', best: { price: 2999, regular: 5999, cut: 50, currency: 'CAD', shop: 'Steam' }, historyLow: 1999 })).toBe(false);
  });

  it('formate la date de fin ou retourne null sans date valide', () => {
    expect(endLabel('2026-12-25T18:00:00Z')).toMatch(/^Finit /);
    expect(endLabel(null)).toBeNull();
    expect(endLabel('invalide')).toBeNull();
  });

  it('demoStoreDeals conserve les dates de fin pour les cartes et l’offre vedette', () => {
    const page = demoStoreDeals();
    expect(page.games.some((g) => Boolean(g.best?.expiry))).toBe(true);
  });
});

describe('StoreCards : PosterCard et PosterArt', () => {
  it('affiche la jaquette, la date de fin, « Plus bas », le prix exact et les boutiques', () => {
    const onHide = vi.fn();
    render(
      <MemoryRouter>
        <PosterCard
          game={{
            title: 'Cyberpunk 2077',
            appId: '1091500',
            best: {
              price: 2799,
              regular: 7999,
              cut: 65,
              currency: 'CAD',
              shop: 'GOG',
              expiry: '2026-12-25T18:00:00Z',
            },
            historyLow: 2799,
          }}
          to="/store/game/cp2077"
          footer={<ShopDots shops={['GOG', 'Steam', 'Epic Games Store', 'Microsoft Store']} />}
          onHide={onHide}
        />
      </MemoryRouter>,
    );

    const link = screen.getByRole('link', { name: /Cyberpunk 2077/ });
    expect(link).toHaveAttribute('href', '/store/game/cp2077');
    expect(screen.getByText('Plus bas')).toBeInTheDocument();
    expect(screen.getByText(/^Finit /)).toBeInTheDocument();
    expect(screen.getByText('−65 %')).toBeInTheDocument();
    expect(screen.getByText(/27,99/)).toBeInTheDocument();
    expect(screen.getByText(/79,99/)).toBeInTheDocument();
    expect(screen.getByText('GOG')).toBeInTheDocument();
    expect(screen.getByText('Steam')).toBeInTheDocument();
    expect(screen.getByText('Epic')).toBeInTheDocument();
    expect(screen.getByText('+1 autre')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Ne plus me montrer Cyberpunk 2077' }));
    expect(onHide).toHaveBeenCalledTimes(1);
  });

  it('affiche « Voir le prix » sans « ~ », sans prix barré et sans « Plus bas » si estimé (Epic)', () => {
    render(
      <MemoryRouter>
        <PosterCard
          game={{
            title: 'Alan Wake 2',
            best: {
              price: 3499,
              regular: 6999,
              cut: 50,
              currency: 'CAD',
              shop: 'Epic Games Store',
              estimated: true,
            },
            historyLow: 3499,
          }}
          to={null}
          footer={<ShopDots shops={['Epic Games Store']} />}
        />
      </MemoryRouter>,
    );

    expect(screen.getByRole('group', { name: /Alan Wake 2/ })).toBeInTheDocument();
    expect(screen.getByText('Voir le prix')).toBeInTheDocument();
    expect(screen.getByText('−50 %')).toBeInTheDocument();
    expect(screen.queryByText(/~/)).toBeNull();
    expect(screen.queryByText(/69,99/)).toBeNull();
    expect(screen.queryByText('Plus bas')).toBeNull();
  });

  it('n’affiche pas de pastille de rabais quand cut vaut 0', () => {
    render(
      <MemoryRouter>
        <PosterCard
          game={{
            title: 'Hades II',
            best: { price: 3899, regular: 3899, cut: 0, currency: 'CAD', shop: 'Steam' },
          }}
          to="/store/game/hades2"
        />
      </MemoryRouter>,
    );
    expect(screen.getByText(/38,99/)).toBeInTheDocument();
    expect(screen.queryByText(/−\d/)).toBeNull();
  });

  it('passe en portrait plein cadre si l’image de repli est verticale, puis revient en paysage si l’image change', () => {
    const { container, rerender } = render(<PosterArt image="https://store.ubisoft.com/dw/image/cover.jpg?sw=600&sh=800" title="Assassin" />);
    expect(screen.getByTestId('poster-landscape')).toBeInTheDocument();
    const img = container.querySelector('img')!;
    Object.defineProperty(img, 'naturalWidth', { value: 600, configurable: true });
    Object.defineProperty(img, 'naturalHeight', { value: 800, configurable: true });
    fireEvent.load(img);
    expect(screen.getByTestId('poster-portrait')).toBeInTheDocument();

    rerender(<PosterArt image="https://images.gog-statics.com/landscape.jpg" title="Other" />);
    expect(screen.getByTestId('poster-landscape')).toBeInTheDocument();
  });
});

describe('StoreCards : FeaturedDeal', () => {
  it('affiche la bannière vedette, le prix exact, le nombre d’autres boutiques et les deux actions', () => {
    const onOpenOffer = vi.fn();
    render(
      <MemoryRouter>
        <FeaturedDeal
          game={{
            title: 'Baldur’s Gate 3',
            appId: '1086940',
            url: 'https://store.steampowered.com/app/1086940',
            best: {
              price: 6399,
              regular: 7999,
              cut: 20,
              currency: 'CAD',
              shop: 'Steam',
              expiry: '2026-12-28T18:00:00Z',
            },
            historyLow: 6399,
          }}
          to="/store/game/bg3"
          offerCount={3}
          onOpenOffer={onOpenOffer}
        />
      </MemoryRouter>,
    );

    expect(screen.getByRole('heading', { name: 'Baldur’s Gate 3' })).toBeInTheDocument();
    expect(screen.getByText(/Son plus bas prix jamais vu, chez Steam/)).toBeInTheDocument();
    expect(screen.getByText('Et 2 autres boutiques à comparer sur la fiche')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Fiche du jeu' })).toHaveAttribute('href', '/store/game/bg3');
    fireEvent.click(screen.getByRole('button', { name: 'Voir l’offre' }));
    expect(onOpenOffer).toHaveBeenCalledTimes(1);
  });
});

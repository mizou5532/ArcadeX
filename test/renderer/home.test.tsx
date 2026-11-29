// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Home from '../../src/renderer/pages/Home';

function PathProbe() {
  return <div data-testid="path">{decodeURIComponent(useLocation().pathname)}</div>;
}

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="*" element={<PathProbe />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(cleanup);

describe('page Accueil', () => {
  it('affiche le jeu le plus récent dans le hero sans le répéter dans Reprendre et ouvre sa fiche', async () => {
    const user = userEvent.setup();
    setup();

    const hero = await screen.findByTestId('hero');
    expect(within(hero).getByAltText('Hollow Knight: Silksong')).toBeInTheDocument();
    expect(within(hero).getByText(/REPRENDRE ·/)).toBeInTheDocument();

    const resumeSection = screen.getByRole('region', { name: 'Reprendre' });
    expect(within(resumeSection).queryByText('Hollow Knight: Silksong')).toBeNull();
    expect(within(resumeSection).getByText('Balatro')).toBeInTheDocument();
    expect(within(resumeSection).getByRole('link', { name: /Tous les 30 jeux/ })).toBeInTheDocument();

    await user.click(within(hero).getByRole('button', { name: 'Fiche du jeu' }));
    expect(await screen.findByTestId('path')).toHaveTextContent('/game/steam:1030300');
  });

  it('affiche les rangées Mises à jour disponibles et Mieux notés, jamais lancés', async () => {
    setup();

    const updatesSection = await screen.findByRole('region', { name: 'Mises à jour disponibles' });
    expect(within(updatesSection).getByText('Hades')).toBeInTheDocument();
    expect(within(updatesSection).getByText('DREDGE')).toBeInTheDocument();

    const topUnplayed = screen.getByRole('region', { name: 'Mieux notés, jamais lancés' });
    expect(within(topUnplayed).getByText('Hades II')).toBeInTheDocument();
    expect(within(topUnplayed).getByText('Outer Wilds')).toBeInTheDocument();
  });

  it('affiche flèches et fondu au bord et fait défiler horizontalement à la molette (n° 16)', async () => {
    const user = userEvent.setup();
    setup();

    const resumeSection = await screen.findByRole('region', { name: 'Reprendre' });
    const track = within(resumeSection).getByTestId('row-track');

    // Simuler une rangée qui déborde (scrollWidth > clientWidth)
    let scrollLeft = 0;
    Object.defineProperty(track, 'clientWidth', { configurable: true, value: 600 });
    Object.defineProperty(track, 'scrollWidth', { configurable: true, value: 1800 });
    Object.defineProperty(track, 'scrollLeft', {
      configurable: true,
      get: () => scrollLeft,
      set: (v: number) => {
        scrollLeft = v;
      },
    });
    const scrollBySpy = (opts: ScrollToOptions | number) => {
      const dx = typeof opts === 'number' ? opts : (opts.left ?? 0);
      scrollLeft = Math.max(0, Math.min(1200, scrollLeft + dx));
      track.dispatchEvent(new Event('scroll'));
    };
    track.scrollBy = scrollBySpy as typeof track.scrollBy;

    // Déclencher la mesure initiale
    track.dispatchEvent(new Event('scroll'));

    const rightBtn = await within(resumeSection).findByRole('button', { name: /Reprendre.*droite/i });
    expect(rightBtn).toBeInTheDocument();
    expect(within(resumeSection).queryByRole('button', { name: /Reprendre.*gauche/i })).toBeNull();
    expect(within(resumeSection).getByTestId('row-fade-right')).toBeInTheDocument();

    // Clic sur la flèche droite → défile et fait apparaître la flèche gauche
    await user.click(rightBtn);
    expect(scrollLeft).toBeGreaterThan(0);
    expect(await within(resumeSection).findByRole('button', { name: /Reprendre.*gauche/i })).toBeInTheDocument();

    // Molette verticale → défilement horizontal (preventDefault actif)
    const before = scrollLeft;
    // La molette verticale normale ne capture PAS la rangée : elle laisse défiler la page
    const normalWheel = new WheelEvent('wheel', { deltaY: 120, cancelable: true });
    track.dispatchEvent(normalWheel);
    expect(normalWheel.defaultPrevented).toBe(false);
    expect(scrollLeft).toBe(before);

    // Maj + molette fait défiler la rangée horizontalement
    const shiftWheel = new WheelEvent('wheel', { deltaY: 120, shiftKey: true, cancelable: true });
    track.dispatchEvent(shiftWheel);
    expect(shiftWheel.defaultPrevented).toBe(true);
    expect(scrollLeft).toBe(before + 120);

    // Au bord droit, Maj + molette vers le bas laisse défiler la page
    scrollLeft = 1200;
    track.dispatchEvent(new Event('scroll'));
    const wheelEnd = new WheelEvent('wheel', { deltaY: 120, shiftKey: true, cancelable: true });
    track.dispatchEvent(wheelEnd);
    expect(wheelEnd.defaultPrevented).toBe(false);
  });

  it('affiche les jeux gratuits Epic en cours et les prochains gratuits avec leur date (n° 84)', async () => {
    setup();

    const freeSection = await screen.findByRole('region', { name: 'Gratuit sur Epic cette semaine' });
    expect(within(freeSection).getAllByText('Control Ultimate Edition').length).toBeGreaterThanOrEqual(1);
    expect(within(freeSection).getAllByText('Celeste').length).toBeGreaterThanOrEqual(1);
    expect(within(freeSection).getAllByText('Gratuit').length).toBeGreaterThanOrEqual(1);
    expect(within(freeSection).getAllByText('À venir').length).toBeGreaterThanOrEqual(1);
    expect(within(freeSection).getAllByText(/Gratuit dès /).length).toBeGreaterThanOrEqual(1);
  });

  it('affiche la rangée DLC de tes jeux en promo avec rabais et prix (n° 85)', async () => {
    setup();

    const dlcSection = await screen.findByRole('region', { name: 'DLC de tes jeux en promo' });
    expect(within(dlcSection).getAllByText('Cyberpunk 2077: Phantom Liberty').length).toBeGreaterThanOrEqual(1);
    expect(within(dlcSection).getByText('−50 %')).toBeInTheDocument();
    expect(within(dlcSection).getByText('−35 %')).toBeInTheDocument();
  });

  it('affiche le bandeau compte à rebours des grandes soldes Steam (n° 87)', async () => {
    setup();

    const saleSection = await screen.findByRole('region', { name: 'Calendrier des soldes Steam' });
    expect(within(saleSection).getByText(/Soldes .* Steam/i)).toBeInTheDocument();
  });

  it('affiche la rangée Souvenirs tirée de l’historique démo (n° 90)', async () => {
    setup();

    const memoriesSection = await screen.findByRole('region', { name: 'Souvenirs' });
    expect(within(memoriesSection).getByText(/Ton plus gros mois/i)).toBeInTheDocument();
  });

  it('affiche les Meilleures offres du moment en CAD avec seuil réglable (n° 82)', async () => {
    const user = userEvent.setup();
    setup();

    const specialsSection = await screen.findByRole('region', { name: 'Meilleures offres du moment' });
    expect(within(specialsSection).getByText('Mass Effect™ Édition Légendaire')).toBeInTheDocument();
    expect(within(specialsSection).getByText('Sekiro™: Shadows Die Twice')).toBeInTheDocument();

    await user.click(within(specialsSection).getByRole('button', { name: '−75 %+' }));
    expect(within(specialsSection).queryByText('Sekiro™: Shadows Die Twice')).toBeNull();
    expect(within(specialsSection).getByText('Mass Effect™ Édition Légendaire')).toBeInTheDocument();
  });

  it('affiche la rangée Ta wishlist en promo triée par rabais (n° 83)', async () => {
    setup();

    const wlSection = await screen.findByRole('region', { name: 'Ta wishlist en promo' });
    expect(within(wlSection).getByText('Red Dead Redemption 2')).toBeInTheDocument();
    expect(within(wlSection).getByText('−67 %')).toBeInTheDocument();
    expect(within(wlSection).queryByText('Monster Hunter Wilds')).toBeNull();
  });
});

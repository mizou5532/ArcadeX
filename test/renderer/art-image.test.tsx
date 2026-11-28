// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { DEMO_GAMES } from '@shared/demo';
import type { Game } from '@shared/types';
import { ArtImage, resetArtCache } from '../../src/renderer/components/ArtImage';
import { GameCover } from '../../src/renderer/components/GameCover';

afterEach(() => {
  cleanup();
  resetArtCache();
});

describe('ArtImage', () => {
  it('essaie la source suivante sur erreur puis affiche le repli si toutes échouent', () => {
    render(
      <ArtImage
        srcs={['https://example.com/1.jpg', undefined, 'https://example.com/2.jpg']}
        alt="Jaquette"
        fallback={<div data-testid="fallback">Repli</div>}
      />,
    );

    const img = screen.getByRole('img', { name: 'Jaquette' });
    expect(img).toHaveAttribute('src', 'https://example.com/1.jpg');
    expect(img).toHaveAttribute('loading', 'lazy');

    fireEvent.error(img);
    expect(screen.getByRole('img', { name: 'Jaquette' })).toHaveAttribute('src', 'https://example.com/2.jpg');

    fireEvent.error(screen.getByRole('img', { name: 'Jaquette' }));
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByTestId('fallback')).toHaveTextContent('Repli');
  });

  it('affiche directement le repli quand aucune source valide n’est fournie', () => {
    render(<ArtImage srcs={[undefined, '']} alt="Vide" fallback={<span>Aucun visuel</span>} />);
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.getByText('Aucun visuel')).toBeInTheDocument();
  });
});

describe('GameCover', () => {
  it('affiche le badge « Mise à jour » pour un jeu avec update available', () => {
    const updatable = DEMO_GAMES.find((g) => g.update?.status === 'available')!;
    const onOpen = vi.fn();
    const onAction = vi.fn();

    render(<GameCover game={updatable} onOpen={onOpen} onAction={onAction} />);

    expect(screen.getByText('Mise à jour')).toBeInTheDocument();
    expect(screen.getByText(updatable.title)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: new RegExp(`Mettre à jour ${updatable.title}`) }));
    expect(onAction).toHaveBeenCalledWith('update', updatable);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('affiche le bouton Installer pour un jeu non installé et ouvre la fiche au clic sur la carte', () => {
    const uninstalled: Game = {
      ...DEMO_GAMES.find((g) => !g.installed)!,
      title: 'Outer Wilds',
    };
    const onOpen = vi.fn();
    const onAction = vi.fn();

    render(<GameCover game={uninstalled} onOpen={onOpen} onAction={onAction} />);

    expect(screen.queryByText('Mise à jour')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Installer Outer Wilds/ }));
    expect(onAction).toHaveBeenCalledWith('install', uninstalled);
    expect(onOpen).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText('Outer Wilds'));
    expect(onOpen).toHaveBeenCalledWith(uninstalled);
  });
});

describe('ArtImage : images déjà vues (n° 3)', () => {
  it('une image déjà chargée réapparaît opaque, sans rejouer le fondu', () => {
    const first = render(<ArtImage srcs={['https://example.com/vu.jpg']} alt="Vu" fallback={null} />);
    const img = screen.getByRole('img', { name: 'Vu' });
    expect(img).toHaveClass('opacity-0');
    fireEvent.load(img);
    first.unmount();

    render(<ArtImage srcs={['https://example.com/vu.jpg']} alt="Vu" fallback={null} />);
    expect(screen.getByRole('img', { name: 'Vu' })).toHaveClass('opacity-100');
  });

  it("une source en échec n'est pas réessayée au montage suivant", () => {
    const first = render(
      <ArtImage srcs={['https://example.com/404.jpg', 'https://example.com/ok.jpg']} alt="Repli" fallback={null} />,
    );
    fireEvent.error(screen.getByRole('img', { name: 'Repli' }));
    first.unmount();

    render(<ArtImage srcs={['https://example.com/404.jpg', 'https://example.com/ok.jpg']} alt="Repli" fallback={null} />);
    expect(screen.getByRole('img', { name: 'Repli' })).toHaveAttribute('src', 'https://example.com/ok.jpg');
  });
});

describe('jaquette absente (n° 5)', () => {
  it('compose une jaquette avec la bannière entière au lieu de la recadrer', () => {
    const game = DEMO_GAMES[0];
    render(<GameCover game={game} onOpen={vi.fn()} onAction={vi.fn()} />);
    fireEvent.error(screen.getByRole('img', { name: game.title }));

    const composed = screen.getByTestId('header-cover');
    const banner = within(composed).getByRole('img', { name: game.title });
    expect(banner).toHaveAttribute('src', game.art.header);
    expect(banner).toHaveClass('object-contain');
    expect(banner).not.toHaveClass('object-cover');
  });
});

// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DEMO_GAMES } from '@shared/demo';
import type { Game } from '@shared/types';
import { Hero } from '../../src/renderer/components/Hero';
import { DEFAULT_APPEARANCE, resetAppearanceStore, setAppearance } from '../../src/renderer/appearance';

afterEach(() => {
  cleanup();
  localStorage.clear();
  resetAppearanceStore();
  vi.useRealTimers();
});

const gameWithTrailer = (): Game => ({
  ...DEMO_GAMES[0],
  meta: {
    ...DEMO_GAMES[0].meta!,
    trailerUrl: 'https://video.akamai.steamstatic.com/store_trailers/1030300/movie480.mp4',
  },
});

describe('bande-annonce en fond de fiche (n° 24)', () => {
  it('démarre la vidéo muette en boucle après 2 s sur la fiche, et permet pause/son', async () => {
    vi.useFakeTimers();
    const { container } = render(
      <Hero game={gameWithTrailer()} variant="detail" onAction={vi.fn()} />,
    );

    // Pas encore lancée avant 2 s
    expect(container.querySelector('video')).toBeNull();

    act(() => {
      vi.advanceTimersByTime(2000);
    });

    const video = container.querySelector('video') as HTMLVideoElement | null;
    expect(video).not.toBeNull();
    expect(video!.src).toContain('movie480.mp4');
    expect(video!.muted).toBe(true);
    expect(video!.loop).toBe(true);

    vi.useRealTimers();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Mettre en pause la bande-annonce/ }));
    expect(container.querySelector('video')).toBeNull();
    expect(screen.getByRole('button', { name: /Lire la bande-annonce/ })).toBeInTheDocument();
  });

  it('ne lance pas la vidéo quand l’option est désactivée ou sur l’accueil', () => {
    vi.useFakeTimers();
    setAppearance({ ...DEFAULT_APPEARANCE, trailers: false });
    const { container, rerender } = render(
      <Hero game={gameWithTrailer()} variant="detail" onAction={vi.fn()} />,
    );
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(container.querySelector('video')).toBeNull();

    setAppearance({ ...DEFAULT_APPEARANCE, trailers: true });
    rerender(<Hero game={gameWithTrailer()} variant="home" onAction={vi.fn()} />);
    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(container.querySelector('video')).toBeNull();
  });
});

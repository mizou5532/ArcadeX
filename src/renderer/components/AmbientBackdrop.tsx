import { useMemo } from 'react';
import { sortGames } from '@shared/library';
import type { Game } from '@shared/types';
import { useAppearance } from '../appearance';
import { ArtImage } from './ArtImage';

/**
 * N° 32 : fond ambiant des pages Bibliothèque et Stats : l'illustration du dernier jeu joué, très
 * floutée et discrète, qui se fond dans la page. Suit le réglage « Ambiance aux couleurs du jeu » et
 * disparaît avec « Flou et transparence » désactivé (le flou d'une grande image coûte cher).
 * Le parent doit être `relative isolate` : le fond est placé derrière son contenu (-z-10).
 */
export function AmbientBackdrop({ games }: { games: Game[] }) {
  const { ambient, blur } = useAppearance();
  const game = useMemo(() => sortGames(games, 'recent')[0], [games]);
  if (!ambient || !blur || !game) return null;
  return (
    <div data-testid="ambient-backdrop" aria-hidden className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[620px] overflow-hidden">
      <ArtImage
        srcs={[game.art.hero, game.art.header]}
        alt=""
        fallback={null}
        className="h-full w-full scale-110 object-cover opacity-[0.22] blur-3xl saturate-150"
      />
      <div className="absolute inset-0" style={{ background: 'linear-gradient(180deg, transparent 0%, var(--page-bg) 92%)' }} />
    </div>
  );
}

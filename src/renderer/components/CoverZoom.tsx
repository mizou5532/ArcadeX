import { useEffect, useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'framer-motion';
import { useReducedMotionPref } from '../appearance';
import { peekCoverTransition, takeCoverTransition, type CoverRect } from '../cover-transition';
import { imageSrc } from '../image-src';

/** Hauteur de la bannière de la fiche (Hero, variante « detail »). */
const HERO_HEIGHT = 700;

/**
 * N° 8 : une copie de la jaquette cliquée grandit depuis sa position jusqu'à la bannière de la fiche,
 * puis s'efface. L'image reste en `object-cover` (recadrée, jamais déformée). Rendue dans <body> :
 * la page est dans un conteneur animé (transform) qui fausserait le `position: fixed`.
 */
export function CoverZoom({ gameId }: { gameId: string }) {
  const reduced = useReducedMotionPref();
  const [start] = useState(() => peekCoverTransition(gameId));
  // Consommé après le rendu : une autre fiche ne rejouera pas cette transition.
  useEffect(() => {
    takeCoverTransition(gameId);
  }, [gameId]);
  const [done, setDone] = useState(false);
  const [target, setTarget] = useState<CoverRect | null>(null);

  useLayoutEffect(() => {
    const main = document.querySelector('main');
    const r = main?.getBoundingClientRect();
    setTarget({ left: r?.left ?? 0, top: r?.top ?? 0, width: r?.width || window.innerWidth, height: HERO_HEIGHT });
  }, []);

  if (!start || reduced || done || !target) return null;
  return createPortal(
    <motion.div
      data-testid="cover-zoom"
      aria-hidden
      className="pointer-events-none fixed z-30 overflow-hidden"
      initial={{ ...start.rect, borderRadius: 16, opacity: 1 }}
      animate={{ ...target, borderRadius: 0, opacity: [1, 1, 0] }}
      transition={{ duration: 0.45, ease: [0.2, 0.8, 0.2, 1], opacity: { duration: 0.45, times: [0, 0.7, 1] } }}
      onAnimationComplete={() => setDone(true)}
    >
      <img src={imageSrc(start.src)} alt="" className="h-full w-full object-cover" />
    </motion.div>,
    document.body,
  );
}

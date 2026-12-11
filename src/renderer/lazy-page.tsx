import { lazy, useState, type ComponentType } from 'react';

/** Page chargée à la demande (n° 19), qu'on peut aussi charger d'avance avec `preload()`. */
export type LazyPage = ComponentType & { preload: () => Promise<unknown> };

/**
 * Comme React.lazy, mais une page déjà chargée (preload) s'affiche tout de suite, sans passer par
 * l'écran d'attente du Suspense (React le garde affiché jusqu'à ~300 ms : un flash vide inutile).
 * Le choix est fait une fois par affichage, pour ne jamais remonter la page en cours de route.
 */
export function lazyPage(load: () => Promise<{ default: ComponentType }>): LazyPage {
  let loaded: ComponentType | null = null;
  let pending: Promise<{ default: ComponentType }> | null = null;
  const preload = () => {
    pending ??= load().then(
      (mod) => {
        loaded = mod.default;
        return mod;
      },
      (err: unknown) => {
        pending = null; // un échec (fichier illisible) pourra être réessayé par un autre preload()
        throw err;
      },
    );
    return pending;
  };
  const Lazy = lazy(preload);
  function Page() {
    const [Component] = useState<ComponentType>(() => loaded ?? Lazy);
    return <Component />;
  }
  return Object.assign(Page, { preload });
}

import { useAppearance } from '../appearance';

/**
 * Décor animé des thèmes immersifs (styles dans styles.css) : derrière le contenu (`theme-backdrop`)
 * et, pour le terminal, des lignes d'écran cathodique par-dessus (`theme-overlay`, sans clic).
 * Rien pour les thèmes classiques. Les animations suivent le réglage Animations.
 */
export function ThemeBackdrop() {
  const { theme } = useAppearance();
  if (theme === 'arcade') {
    return (
      <div className="theme-backdrop" data-testid="theme-backdrop" aria-hidden>
        <div className="arcade-floor" />
        <div className="arcade-sweep" />
      </div>
    );
  }
  if (theme === 'terminal') {
    return (
      <>
        <div className="theme-backdrop" data-testid="theme-backdrop" aria-hidden>
          <div className="crt-glow" />
        </div>
        <div className="theme-overlay crt-lines" aria-hidden />
      </>
    );
  }
  if (theme === 'holo') {
    return (
      <div className="theme-backdrop" data-testid="theme-backdrop" aria-hidden>
        <div className="holo-felt" />
      </div>
    );
  }
  if (theme === 'brume') {
    return (
      <div className="theme-backdrop" data-testid="theme-backdrop" aria-hidden>
        <div className="brume-mist" />
      </div>
    );
  }
  return null;
}

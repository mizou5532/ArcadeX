// Habillage commun des graphiques Recharts (page Stats) : infobulles lisibles, survol discret.
// Couleurs via les jetons de styles.css (n° 28) : les thèmes s'appliquent aussi aux graphiques.

/** `color-mix` raccourci : la couleur du jeton `token` à `pct` % d'opacité. */
export const tint = (token: string, pct: number) => `color-mix(in srgb, var(${token}) ${pct}%, transparent)`;

export const TOOLTIP_PROPS = {
  contentStyle: {
    backgroundColor: tint('--surface', 96),
    border: `1px solid ${tint('--fg', 12)}`,
    borderRadius: '12px',
    color: 'var(--text)',
    fontSize: '13px',
  },
  // Sans ces styles, Recharts écrit les valeurs dans sa couleur par défaut (noir) : illisible sur fond sombre.
  itemStyle: { color: 'var(--text)', padding: 0 },
  labelStyle: { color: 'var(--subtle)', marginBottom: 4 },
};

/** Survol des barres : léger voile, sans le cadre que Recharts dessine sinon. */
export const BAR_CURSOR = { fill: tint('--fg', 4), stroke: 'none' };

/** Couleurs des axes et de la grille. */
export const AXIS = { muted: 'var(--muted)', subtle: 'var(--subtle)', soft: 'var(--soft)', grid: tint('--fg', 6) };

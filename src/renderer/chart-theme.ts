// Habillage commun des graphiques Recharts (page Stats) : infobulles lisibles, survol discret.

export const TOOLTIP_PROPS = {
  contentStyle: {
    backgroundColor: 'rgba(18,20,27,.96)',
    border: '1px solid rgba(255,255,255,.12)',
    borderRadius: '12px',
    color: '#f4f5f7',
    fontSize: '13px',
  },
  // Sans ces styles, Recharts écrit les valeurs dans sa couleur par défaut (noir) : illisible sur fond sombre.
  itemStyle: { color: '#f4f5f7', padding: 0 },
  labelStyle: { color: '#a3a8b8', marginBottom: 4 },
};

/** Survol des barres : léger voile, sans le cadre que Recharts dessine sinon. */
export const BAR_CURSOR = { fill: 'rgba(255,255,255,.04)', stroke: 'none' };

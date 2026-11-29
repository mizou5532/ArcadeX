import type { Game, Price } from './types';

/** N° 66 : affichage d'un prix en euros (centimes → « 14,79 € »), « Gratuit » si gratuit. */
export function formatPrice(p: Price | null | undefined): string {
  if (!p) return '—';
  if (p.free || p.final === 0) return 'Gratuit';
  return new Intl.NumberFormat('fr-FR', { style: 'currency', currency: p.currency || 'EUR' }).format(p.final / 100);
}

export interface MoneyInsights {
  currency: string;
  /** Valeur de la bibliothèque au prix actuel (centimes). */
  value: number;
  priced: number;
  free: number;
  unknown: number;
  /** Coût par heure jouée (centimes / heure) sur les jeux au prix connu. */
  perHour: number | null;
  /** Valeur des jeux jamais lancés (centimes). */
  sleeping: number;
  best: { game: Game; perHour: number }[];
  worst: { game: Game; perHour: number }[];
}

export function computeMoney(games: Game[]): MoneyInsights {
  const rows = games.filter((g) => g.meta?.price);
  const currency = rows.find((g) => !g.meta!.price!.free)?.meta!.price!.currency ?? 'EUR';
  const paid = rows.filter((g) => !g.meta!.price!.free && g.meta!.price!.final > 0 && g.meta!.price!.currency === currency);
  const value = paid.reduce((s, g) => s + g.meta!.price!.final, 0);
  const minutes = paid.reduce((s, g) => s + (g.playtimeMinutes ?? 0), 0);
  const ratio = paid
    .filter((g) => (g.playtimeMinutes ?? 0) >= 60)
    .map((g) => ({ game: g, perHour: Math.round(g.meta!.price!.final / ((g.playtimeMinutes ?? 0) / 60)) }));
  return {
    currency,
    value,
    priced: paid.length,
    free: rows.filter((g) => g.meta!.price!.free || g.meta!.price!.final === 0).length,
    unknown: games.length - rows.length,
    perHour: minutes >= 60 ? Math.round(value / (minutes / 60)) : null,
    sleeping: paid.filter((g) => g.playtimeMinutes === 0).reduce((s, g) => s + g.meta!.price!.final, 0),
    best: [...ratio].sort((a, b) => a.perHour - b.perHour).slice(0, 3),
    worst: paid
      .filter((g) => (g.playtimeMinutes ?? 0) > 0)
      .map((g) => ({ game: g, perHour: Math.round(g.meta!.price!.final / Math.max(1, (g.playtimeMinutes ?? 0) / 60)) }))
      .sort((a, b) => b.perHour - a.perHour)
      .slice(0, 3),
  };
}

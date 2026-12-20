import type { Game, Price } from './types';
import { getLanguage, t } from './i18n';

/** N° 66 : affichage d'un prix (centimes → « 19,79 $ » en CAD, « ~14,20 $ » si estimé, « Gratuit » si gratuit). */
export function formatPrice(p: Price | null | undefined): string {
  if (!p) return '—';
  if (p.free || p.final === 0) return t('Gratuit');
  const currency = p.currency || 'CAD';
  const fr = getLanguage() === 'fr';
  const locale = currency === 'CAD' ? (fr ? 'fr-CA' : 'en-CA') : fr ? 'fr-FR' : 'en-IE';
  const formatted = new Intl.NumberFormat(locale, { style: 'currency', currency }).format(p.final / 100);
  return p.estimated ? `~${formatted}` : formatted;
}

export interface MoneyInsights {
  currency: string;
  /** Valeur de la bibliothèque au prix actuel de la boutique (centimes). */
  value: number;
  /** N° 80 : total réellement dépensé (centimes : prix payé quand renseigné, sinon prix actuel). */
  spent: number;
  /** N° 80 : nombre de jeux dont le prix réellement payé a été saisi. */
  customPaidCount: number;
  priced: number;
  free: number;
  unknown: number;
  /** Coût par heure jouée (centimes / heure) sur les jeux au prix connu (prix payé prioritaire). */
  perHour: number | null;
  /** Valeur des jeux jamais lancés (centimes, prix payé prioritaire). */
  sleeping: number;
  best: { game: Game; perHour: number }[];
  worst: { game: Game; perHour: number }[];
}

/** Prix effectif d'un jeu (centimes) : prix réellement payé s'il est saisi, sinon prix boutique. */
export function effectiveGameCost(g: Game, currency: string): number | null {
  if (typeof g.paidPrice === 'number' && g.paidPrice >= 0) return g.paidPrice;
  const p = g.meta?.price;
  if (!p) return null;
  if (p.free || p.final === 0) return 0;
  return p.currency === currency ? p.final : null;
}

export function computeMoney(games: Game[]): MoneyInsights {
  const rows = games.filter((g) => g.meta?.price);
  const currency = rows.find((g) => !g.meta!.price!.free)?.meta!.price!.currency ?? 'CAD';
  const paidStore = rows.filter((g) => !g.meta!.price!.free && g.meta!.price!.final > 0 && g.meta!.price!.currency === currency);
  const value = paidStore.reduce((s, g) => s + g.meta!.price!.final, 0);

  const withEffective = games
    .map((g) => ({ game: g, cost: effectiveGameCost(g, currency) }))
    .filter((x): x is { game: Game; cost: number } => x.cost !== null);

  const customPaidCount = games.filter((g) => typeof g.paidPrice === 'number' && g.paidPrice >= 0).length;
  const paidEffective = withEffective.filter((x) => x.cost > 0);
  const spent = paidEffective.reduce((s, x) => s + x.cost, 0);
  const minutes = paidEffective.reduce((s, x) => s + (x.game.playtimeMinutes ?? 0), 0);

  const ratio = paidEffective
    .filter((x) => (x.game.playtimeMinutes ?? 0) >= 60)
    .map((x) => ({ game: x.game, perHour: Math.round(x.cost / ((x.game.playtimeMinutes ?? 0) / 60)) }));

  return {
    currency,
    value,
    spent,
    customPaidCount,
    priced: paidEffective.length,
    free: withEffective.filter((x) => x.cost === 0).length,
    unknown: games.length - withEffective.length,
    perHour: minutes >= 60 ? Math.round(spent / (minutes / 60)) : null,
    sleeping: paidEffective
      .filter((x) => x.game.playtimeMinutes === 0)
      .reduce((s, x) => s + x.cost, 0),
    best: [...ratio].sort((a, b) => a.perHour - b.perHour).slice(0, 3),
    worst: paidEffective
      .filter((x) => (x.game.playtimeMinutes ?? 0) > 0)
      .map((x) => ({ game: x.game, perHour: Math.round(x.cost / ((x.game.playtimeMinutes ?? 0) / 60)) }))
      .sort((a, b) => b.perHour - a.perHour)
      .slice(0, 3),
  };
}

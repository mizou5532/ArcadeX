import { dateFormat, plural, t } from './i18n';
const DAY_MS = 86_400_000;
const dayMonth = () => dateFormat({ day: 'numeric', month: 'long' });

export interface SteamSale {
  id: string;
  /** Nom en français (ex. « Soldes d'hiver Steam »). */
  name: string;
  /** Date de début inclusive (YYYY-MM-DD). */
  start: string;
  /** Date de fin inclusive (YYYY-MM-DD). */
  end: string;
}

export type SteamSaleStatus =
  | { state: 'active'; sale: SteamSale; daysLeft: number }
  | { state: 'upcoming'; sale: SteamSale; daysUntil: number; soon: boolean };

/**
 * Dates publiques des 4 grandes soldes saisonnières Steam (aucune requête réseau).
 * Pour les années au-delà de 2027, des dates saisonnières approximatives sont générées.
 */
const KNOWN_SALES: SteamSale[] = [
  { id: '2025-spring', get name() { return t('Soldes de printemps Steam'); }, start: '2025-03-13', end: '2025-03-20' },
  { id: '2025-summer', get name() { return t("Soldes d'été Steam"); }, start: '2025-06-26', end: '2025-07-10' },
  { id: '2025-autumn', get name() { return t("Soldes d'automne Steam"); }, start: '2025-09-29', end: '2025-10-06' },
  { id: '2025-winter', get name() { return t("Soldes d'hiver Steam"); }, start: '2025-12-18', end: '2026-01-05' },
  { id: '2026-spring', get name() { return t('Soldes de printemps Steam'); }, start: '2026-03-19', end: '2026-03-26' },
  { id: '2026-summer', get name() { return t("Soldes d'été Steam"); }, start: '2026-06-25', end: '2026-07-09' },
  { id: '2026-autumn', get name() { return t("Soldes d'automne Steam"); }, start: '2026-10-01', end: '2026-10-08' },
  { id: '2026-winter', get name() { return t("Soldes d'hiver Steam"); }, start: '2026-12-17', end: '2027-01-04' },
  { id: '2027-spring', get name() { return t('Soldes de printemps Steam'); }, start: '2027-03-18', end: '2027-03-25' },
  { id: '2027-summer', get name() { return t("Soldes d'été Steam"); }, start: '2027-06-24', end: '2027-07-08' },
  { id: '2027-autumn', get name() { return t("Soldes d'automne Steam"); }, start: '2027-09-30', end: '2027-10-07' },
  { id: '2027-winter', get name() { return t("Soldes d'hiver Steam"); }, start: '2027-12-16', end: '2028-01-03' },
];

function fallbackSalesForYear(year: number): SteamSale[] {
  return [
    { id: `${year}-spring`, name: t('Soldes de printemps Steam'), start: `${year}-03-18`, end: `${year}-03-25` },
    { id: `${year}-summer`, name: t("Soldes d'été Steam"), start: `${year}-06-25`, end: `${year}-07-09` },
    { id: `${year}-autumn`, get name() { return t("Soldes d'automne Steam"); }, start: `${year}-10-01`, end: `${year}-10-08` },
    { id: `${year}-winter`, get name() { return t("Soldes d'hiver Steam"); }, start: `${year}-12-17`, end: `${year + 1}-01-04` },
  ];
}

function parseYmdLocal(ymd: string): number {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
}

function startOfLocalDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

function salesCatalogFor(year: number): SteamSale[] {
  if (year <= 2027) return KNOWN_SALES;
  return [...KNOWN_SALES, ...fallbackSalesForYear(year), ...fallbackSalesForYear(year + 1)];
}

/** Retourne la grande solde Steam en cours ou la prochaine à venir (n° 87). */
export function getSteamSaleStatus(now: Date = new Date()): SteamSaleStatus {
  const today = startOfLocalDay(now);
  const catalog = salesCatalogFor(now.getFullYear());

  for (const sale of catalog) {
    const start = parseYmdLocal(sale.start);
    const end = parseYmdLocal(sale.end);
    if (today >= start && today <= end) {
      const daysLeft = Math.max(0, Math.round((end - today) / DAY_MS));
      return { state: 'active', sale, daysLeft };
    }
  }

  for (const sale of catalog) {
    const start = parseYmdLocal(sale.start);
    if (start > today) {
      const daysUntil = Math.max(1, Math.round((start - today) / DAY_MS));
      return { state: 'upcoming', sale, daysUntil, soon: daysUntil <= 21 };
    }
  }

  // Filet de sécurité théorique (ne devrait jamais être atteint grâce au générateur).
  const next = fallbackSalesForYear(now.getFullYear() + 1)[0];
  const daysUntil = Math.max(1, Math.round((parseYmdLocal(next.start) - today) / DAY_MS));
  return { state: 'upcoming', sale: next, daysUntil, soon: daysUntil <= 21 };
}

/** Formate la plage de dates d'une solde (« 17 décembre – 4 janvier »). */
export function formatSteamSaleRange(sale: SteamSale): string {
  const s = new Date(parseYmdLocal(sale.start));
  const e = new Date(parseYmdLocal(sale.end));
  return `${dayMonth().format(s)} – ${dayMonth().format(e)}`;
}

/** Texte principal affiché dans le bandeau compte à rebours (n° 87). */
export function formatSteamSaleHeadline(status: SteamSaleStatus): string {
  if (status.state === 'active') {
    if (status.daysLeft === 0) return t('{name} en cours · dernier jour', { name: status.sale.name });
    return plural(status.daysLeft, '{name} en cours · encore {n} jour', '{name} en cours · encore {n} jours', { name: status.sale.name });
  }
  if (status.daysUntil === 1) return t('{name} dès demain', { name: status.sale.name });
  return t('Prochaine grosse solde Steam : {name} dans {daysUntil} jours', { name: status.sale.name, daysUntil: status.daysUntil });
}

/** N° 87 + 72/83 : indique s'il vaut mieux attendre une grosse solde imminente (≤ 21 jours). */
export function upcomingSoonSale(now: Date = new Date()): { sale: SteamSale; daysUntil: number } | null {
  const st = getSteamSaleStatus(now);
  return st.state === 'upcoming' && st.soon ? { sale: st.sale, daysUntil: st.daysUntil } : null;
}

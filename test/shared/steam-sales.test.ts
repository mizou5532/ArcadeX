import { describe, expect, it } from 'vitest';
import {
  formatSteamSaleHeadline,
  formatSteamSaleRange,
  getSteamSaleStatus,
  upcomingSoonSale,
} from '@shared/steam-sales';

describe('calendrier des grandes soldes Steam (n° 87)', () => {
  it('calcule le compte à rebours avant une grande solde et signale quand elle approche (≤ 21 j)', () => {
    const status = getSteamSaleStatus(new Date('2026-11-29T12:00:00'));
    expect(status).toEqual({
      state: 'upcoming',
      sale: { id: '2026-winter', name: "Soldes d'hiver Steam", start: '2026-12-17', end: '2027-01-04' },
      daysUntil: 18,
      soon: true,
    });
    expect(formatSteamSaleHeadline(status)).toBe("Prochaine grosse solde Steam : Soldes d'hiver Steam dans 18 jours");
    expect(formatSteamSaleRange(status.sale)).toBe('17 décembre – 4 janvier');
    expect(upcomingSoonSale(new Date('2026-11-29T12:00:00'))?.daysUntil).toBe(18);
  });

  it('détecte une grande solde en cours et son dernier jour', () => {
    const mid = getSteamSaleStatus(new Date('2026-12-20T12:00:00'));
    expect(mid.state).toBe('active');
    expect(formatSteamSaleHeadline(mid)).toBe("Soldes d'hiver Steam en cours · encore 15 jours");

    const lastDay = getSteamSaleStatus(new Date('2027-01-04T12:00:00'));
    expect(lastDay.state).toBe('active');
    expect(formatSteamSaleHeadline(lastDay)).toBe("Soldes d'hiver Steam en cours · dernier jour");
  });

  it('génère des dates saisonnières au-delà de 2027 sans jamais échouer', () => {
    const future = getSteamSaleStatus(new Date('2030-05-01T12:00:00'));
    expect(future.state).toBe('upcoming');
    expect(future.sale.name).toBe("Soldes d'été Steam");
  });
});

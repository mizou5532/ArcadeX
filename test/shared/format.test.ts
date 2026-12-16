import { afterEach, describe, expect, it } from 'vitest';
import { setLanguage } from '@shared/i18n';
import { formatBytes, formatLastPlayed, formatPlaytime, isRecentlyPlayed } from '@shared/format';
import { formatRefreshedAt, formatUpcomingFreeDate } from '@shared/format';

const now = new Date('2026-11-28T12:00:00');

describe('formatPlaytime', () => {
  it('formats null, minutes and hours', () => {
    expect(formatPlaytime(null)).toBe('—');
    expect(formatPlaytime(35)).toBe('35 min');
    expect(formatPlaytime(2406)).toContain('40,1');
    expect(formatPlaytime(2406)).toMatch(/h$/);
    expect(formatPlaytime(0)).toMatch(/^0\sh$/);
  });
});

describe('formatLastPlayed', () => {
  it('formats relative and absolute dates', () => {
    expect(formatLastPlayed('2026-11-28T09:00:00', 10, now)).toBe("Joué aujourd'hui");
    expect(formatLastPlayed('2026-11-27T09:00:00', 10, now)).toBe('Joué hier');
    expect(formatLastPlayed('2026-11-24T09:00:00', 10, now)).toBe('Joué il y a 4 jours');
    expect(formatLastPlayed('2026-07-03T09:00:00', 10, now)).toBe('Joué en juillet');
    expect(formatLastPlayed('2024-04-10T09:00:00', 10, now)).toBe('Joué en avril 2024');
    expect(formatLastPlayed(null, 0, now)).toBe('Jamais joué');
    expect(formatLastPlayed(null, null, now)).toBe('—');
  });
  it('uses month and year for a previous year even when recent', () => {
    expect(formatLastPlayed('2025-12-30T09:00:00', 10, new Date('2026-01-02T12:00:00'))).toBe('Joué il y a 3 jours');
    expect(formatLastPlayed('2025-11-01T09:00:00', 10, now)).toBe('Joué en novembre 2025');
  });
  it('returns — for an unparsable date instead of throwing', () => {
    expect(formatLastPlayed('pas-une-date', 10, now)).toBe('—');
  });
});

describe('formatBytes', () => {
  it('formats in Go with French decimals', () => {
    expect(formatBytes(12.4 * 1024 ** 3)).toContain('12,4');
    expect(formatBytes(12.4 * 1024 ** 3)).toContain('Go');
    expect(formatBytes(512 * 1024 ** 2)).toContain('Mo');
  });
});

describe('isRecentlyPlayed', () => {
  it('is true within 14 days', () => {
    expect(isRecentlyPlayed('2026-11-14T12:00:00', now)).toBe(true);
    expect(isRecentlyPlayed('2026-11-13T11:00:00', now)).toBe(false);
    expect(isRecentlyPlayed(null, now)).toBe(false);
  });
  it('is false for a future date, even a far one (audit m10)', () => {
    expect(isRecentlyPlayed('2027-06-01T12:00:00', now)).toBe(false);
  });
});

describe('formatRefreshedAt (n° 10)', () => {
  const now = new Date('2026-11-28T12:00:00');
  it('dit depuis quand la bibliothèque est actualisée', () => {
    expect(formatRefreshedAt(null, now)).toBe('Jamais actualisée');
    expect(formatRefreshedAt('2026-11-28T11:59:40', now)).toBe("Actualisée à l'instant");
    expect(formatRefreshedAt('2026-11-28T11:57:00', now)).toBe('Actualisée il y a 3 min');
    expect(formatRefreshedAt('2026-11-28T09:30:00', now)).toBe('Actualisée il y a 2 h');
    expect(formatRefreshedAt('2026-11-26T09:30:00', now)).toBe('Actualisée le 26 novembre');
    expect(formatRefreshedAt('pas une date', now)).toBe('Jamais actualisée');
  });
});

describe('formatUpcomingFreeDate (n° 84)', () => {
  const ref = new Date('2026-11-28T12:00:00'); // samedi
  it('formate aujourd’hui, demain, le jour de la semaine et les dates plus lointaines', () => {
    expect(formatUpcomingFreeDate(undefined, ref)).toBe('Bientôt gratuit');
    expect(formatUpcomingFreeDate('invalide', ref)).toBe('Bientôt gratuit');
    expect(formatUpcomingFreeDate('2026-11-28T16:00:00', ref)).toBe("Gratuit dès aujourd'hui");
    expect(formatUpcomingFreeDate('2026-11-29T16:00:00', ref)).toBe('Gratuit dès demain');
    expect(formatUpcomingFreeDate('2026-12-03T16:00:00', ref)).toBe('Gratuit dès jeudi');
    expect(formatUpcomingFreeDate('2026-12-10T16:00:00', ref)).toBe('Gratuit dès le 10 décembre');
  });
});

describe('formats en anglais', () => {
  const now = new Date(2026, 11, 6, 15, 0);
  afterEach(() => setLanguage('fr'));
  it('écrit durées, tailles et dates relatives en anglais', () => {
    setLanguage('en');
    expect(formatPlaytime(35)).toBe('35 min');
    expect(formatPlaytime(2406).replace(/\s/g, ' ')).toBe('40.1 h');
    expect(formatBytes(1536 * 1024 * 1024).replace(/\s/g, ' ')).toBe('1.5 GB');
    expect(formatLastPlayed(null, 0, now)).toBe('Never played');
    expect(formatLastPlayed(new Date(2026, 11, 6, 9).toISOString(), 10, now)).toBe('Played today');
    expect(formatLastPlayed(new Date(2026, 11, 5, 9).toISOString(), 10, now)).toBe('Played yesterday');
    expect(formatLastPlayed(new Date(2026, 11, 3, 9).toISOString(), 10, now)).toBe('Played 3 days ago');
    expect(formatLastPlayed(new Date(2026, 2, 3, 9).toISOString(), 10, now)).toBe('Played in March');
    expect(formatLastPlayed(new Date(2025, 2, 3, 9).toISOString(), 10, now)).toBe('Played in March 2025');
    expect(formatRefreshedAt(null, now)).toBe('Never refreshed');
    expect(formatRefreshedAt(new Date(2026, 11, 6, 14, 57).toISOString(), now)).toBe('Refreshed 3 min ago');
    expect(formatRefreshedAt(new Date(2026, 11, 1, 14).toISOString(), now)).toBe('Refreshed on December 1');
    expect(formatUpcomingFreeDate(new Date(2026, 11, 7, 17).toISOString(), now)).toBe('Free from tomorrow');
    expect(formatUpcomingFreeDate(new Date(2026, 11, 20, 17).toISOString(), now)).toBe('Free from December 20');
  });
});

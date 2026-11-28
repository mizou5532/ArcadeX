import { describe, expect, it } from 'vitest';
import { DEMO_GAMES } from '@shared/demo';
import { buildActivityCalendar, dayKey } from '@shared/activity';

describe('historique et calendrier d’activité (n° 41)', () => {
  it('extrait une clé YYYY-MM-DD valide', () => {
    expect(dayKey('2026-11-28T14:00:00.000Z')).toBe('2026-11-28');
    expect(dayKey('invalide')).toBeNull();
  });

  it('combine les deltas enregistrés et les dates passées (lastPlayed + succès) et calcule les séries', () => {
    const now = new Date('2026-11-28T18:00:00.000Z');
    const recorded = [
      { date: '2026-11-28', minutes: 90, games: ['steam:1030300'] },
      { date: '2026-11-27', minutes: 45, games: ['steam:2379780'] },
      { date: '2026-11-26', minutes: 120, games: ['steam:1030300'] },
    ];
    const cal = buildActivityCalendar(DEMO_GAMES, recorded, now, 12);
    expect(cal.days.length).toBeGreaterThanOrEqual(77);
    expect(cal.activeDays).toBeGreaterThanOrEqual(3);
    expect(cal.currentStreak).toBeGreaterThanOrEqual(3);
    expect(cal.bestStreak).toBeGreaterThanOrEqual(cal.currentStreak);
    const today = cal.days.find((d) => d.date === '2026-11-28');
    expect(today?.minutes).toBe(90);
    expect(today?.level).toBeGreaterThan(0);
  });
});

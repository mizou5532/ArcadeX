import { describe, expect, it } from 'vitest';
import { summarizeGameHistory, weekStart } from '../../src/shared/game-history';

const NOW = new Date('2026-11-28T12:00:00Z'); // samedi

describe('historique d’un jeu (n° 54)', () => {
  it('trouve le lundi de la semaine', () => {
    expect(weekStart(NOW).toISOString()).toBe('2026-11-23T00:00:00.000Z');
  });

  it('résume jours et sessions', () => {
    const s = summarizeGameHistory(
      {
        days: [
          { date: '2026-10-02', minutes: 60 },
          { date: '2026-11-03', minutes: 30 },
          { date: '2026-11-24', minutes: 90 },
        ],
        sessions: [
          { start: '2026-10-02T20:00:00Z', minutes: 60, live: true },
          { start: '2026-11-03T20:00:00Z', minutes: 30 },
          { start: '2026-11-24T21:00:00Z', minutes: 90, live: true },
        ],
      },
      NOW,
    );
    expect(s).toMatchObject({ firstPlayed: '2026-10-02', lastPlayed: '2026-11-24', sessions: 3, averageMinutes: 60, totalRecorded: 180, weekMinutes: 90, monthMinutes: 120 });
    expect(s.longest?.minutes).toBe(90);
    expect(s.weeks).toHaveLength(26);
    expect(s.weeks.at(-1)).toEqual({ week: '2026-11-23', minutes: 90 });
    expect(s.recent[0].start).toBe('2026-11-24T21:00:00Z');
  });

  it('reste vide sans historique', () => {
    expect(summarizeGameHistory(undefined, NOW)).toMatchObject({ firstPlayed: null, sessions: 0, averageMinutes: null, totalRecorded: 0 });
  });
});

import { describe, expect, it } from 'vitest';
import { shouldPollNow } from '../../src/main/poll-throttle';

describe('shouldPollNow (m-4)', () => {
  it('garde la cadence rapide quand la fenêtre est visible ou qu’un travail est actif', () => {
    expect(
      shouldPollNow({ now: 10_000, lastAt: 0, windowVisible: true, activeWork: false, visibleIntervalMs: 10_000, hiddenIntervalMs: 30_000 }),
    ).toBe(true);
    expect(
      shouldPollNow({ now: 10_000, lastAt: 0, windowVisible: false, activeWork: true, visibleIntervalMs: 10_000, hiddenIntervalMs: 30_000 }),
    ).toBe(true);
  });

  it('espace les sondages quand la fenêtre est cachée et qu’aucun jeu ni téléchargement ne tourne', () => {
    expect(
      shouldPollNow({ now: 10_000, lastAt: 0, windowVisible: false, activeWork: false, visibleIntervalMs: 10_000, hiddenIntervalMs: 30_000 }),
    ).toBe(false);
    expect(
      shouldPollNow({ now: 30_000, lastAt: 0, windowVisible: false, activeWork: false, visibleIntervalMs: 10_000, hiddenIntervalMs: 30_000 }),
    ).toBe(true);
  });
});

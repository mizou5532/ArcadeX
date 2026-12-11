// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { Game } from '../../src/shared/types';
import { setLanguage } from '../../src/shared/i18n';
import { UpdatesPanel } from '../../src/renderer/components/UpdatesPanel';

// N° 20 (audit du 11 déc.) : en anglais, la date d'une mise à jour planifiée disait encore
// « aujourd'hui » / « demain ».
afterEach(() => {
  cleanup();
  setLanguage('fr');
});

const scheduled = (id: string, at: Date): Game => ({
  id, platform: 'steam', platformId: id.split(':')[1], title: `Jeu ${id}`, installed: true, playtimeMinutes: 0, lastPlayed: null,
  achievements: null, art: {}, meta: null, collections: [], favorite: false,
  update: { status: 'available', bytesTotal: 1_000_000, scheduledAt: at.toISOString() },
});

function laterToday(): Date {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59);
}
function tomorrow(): Date {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 9, 0);
}

describe('mise à jour planifiée : aujourd’hui / demain traduits (n° 20)', () => {
  it('en anglais : « today » et « tomorrow »', () => {
    setLanguage('en');
    render(<UpdatesPanel onClose={() => undefined} games={[scheduled('steam:1', laterToday()), scheduled('steam:2', tomorrow())]} />);
    expect(screen.getByText(/^Scheduled: today /)).toBeInTheDocument();
    expect(screen.getByText(/^Scheduled: tomorrow /)).toBeInTheDocument();
    expect(screen.queryByText(/aujourd|demain/)).toBeNull();
  });

  it('en français : « aujourd’hui » et « demain »', () => {
    render(<UpdatesPanel onClose={() => undefined} games={[scheduled('steam:1', laterToday()), scheduled('steam:2', tomorrow())]} />);
    expect(screen.getByText(/^Planifiée : aujourd'hui /)).toBeInTheDocument();
    expect(screen.getByText(/^Planifiée : demain /)).toBeInTheDocument();
  });
});

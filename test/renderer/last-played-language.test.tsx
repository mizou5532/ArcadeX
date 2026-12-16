// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { setLanguage } from '@shared/i18n';
import type { Game } from '@shared/types';
import { StatTiles } from '../../src/renderer/components/StatTiles';

// Audit 16 déc. 2026, M9 : la date de dernière session ne doit pas être tronquée en anglais
// (le préfixe traduit « Played » fait 7 caractères, pas 5 comme « Joué »).
const game = (lastPlayed: string): Game => ({
  id: 'epic:X',
  platform: 'epic',
  platformId: 'X',
  title: 'X',
  installed: true,
  playtimeMinutes: 120,
  lastPlayed,
  achievements: null,
  art: {},
  meta: { genres: [], tags: [], screenshots: [], fetchedAt: '2026-11-28T10:00:00Z' },
  collections: [],
  favorite: false,
  update: { status: 'up-to-date' },
});

afterEach(() => {
  cleanup();
  setLanguage('fr');
});

describe('StatTiles — dernière session selon la langue', () => {
  it('en anglais : « Today » et « 3 days ago », jamais « Ed … »', () => {
    setLanguage('en');
    const now = new Date();
    render(<StatTiles game={game(now.toISOString())} />);
    expect(screen.getByText('Today')).toBeInTheDocument();
    cleanup();
    const threeDaysAgo = new Date(now.getTime() - 3 * 86_400_000);
    render(<StatTiles game={game(threeDaysAgo.toISOString())} />);
    expect(screen.getByText('3 days ago')).toBeInTheDocument();
    expect(screen.queryByText(/^Ed /)).toBeNull();
  });

  it("en français : inchangé (« Aujourd'hui »)", () => {
    setLanguage('fr');
    render(<StatTiles game={game(new Date().toISOString())} />);
    expect(screen.getByText("Aujourd'hui")).toBeInTheDocument();
  });
});

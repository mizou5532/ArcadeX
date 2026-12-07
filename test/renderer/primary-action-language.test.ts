// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEMO_GAMES } from '@shared/demo';
import { setLanguage } from '@shared/i18n';
import type { Game } from '@shared/types';
import { api } from '../../src/renderer/bridge';
import { primaryGameAction } from '../../src/renderer/components/GameCover';

afterEach(() => {
  setLanguage('fr');
  vi.restoreAllMocks();
});

describe('bouton principal d’un jeu en anglais', () => {
  it('dit Play / Install / Windows only / Installing… en anglais', () => {
    setLanguage('en');
    const installed = { ...DEMO_GAMES.find((g) => g.installed)!, update: null } as Game;
    const notInstalled = { ...DEMO_GAMES.find((g) => !g.installed && g.platform === 'steam')!, update: null } as Game;
    expect(primaryGameAction(installed).label).toBe('Play');
    expect(primaryGameAction(notInstalled).label).toBe('Install');
    expect(primaryGameAction({ ...notInstalled, update: { status: 'downloading' } } as Game).label).toBe('Installing…');
    vi.spyOn(api, 'platform').mockReturnValue('darwin');
    expect(primaryGameAction({ ...notInstalled, macSupport: false } as Game).label).toBe('Windows only');
  });
});

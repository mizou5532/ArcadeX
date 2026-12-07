import { afterEach, describe, expect, it } from 'vitest';
import { setLanguage } from '../../src/shared/i18n';
import { DEMO_GAMES, demoDetails, localizeDemoGame } from '../../src/shared/demo';
import { demoFriendProfileExtras, demoFriends } from '../../src/shared/demo-friends';

afterEach(() => setLanguage('fr'));

const FRENCH = /[éèêàùçœ]|(^|\s)(le|la|les|des|un|une|dans|ton|ta|tes|et|du)\s/i;

describe('mode démo en anglais', () => {
  it('traduit description, genres, tags et avis de chaque jeu', () => {
    setLanguage('en');
    const hk = localizeDemoGame(DEMO_GAMES.find((g) => g.id === 'steam:367520')!);
    expect(hk.meta!.description).toBe('Explore a ruined kingdom of insects, fight corrupted creatures and unravel the mysteries of Hallownest.');
    expect(hk.meta!.genres).toEqual(['Metroidvania', 'Action', 'Indie']);
    expect(hk.meta!.tags).toEqual(['Single-player']);
    expect(hk.meta!.steamReviews!.label).toMatch(/^(Overwhelmingly|Very|Mostly) Positive$/);
    for (const g of DEMO_GAMES.map(localizeDemoGame)) {
      expect(g.meta!.description, g.title).not.toMatch(FRENCH);
      for (const x of [...g.meta!.genres, ...g.meta!.tags]) expect(x, g.title).not.toMatch(FRENCH);
    }
  });

  it('laisse les jeux en français quand la langue est le français', () => {
    setLanguage('fr');
    const hk = DEMO_GAMES.find((g) => g.id === 'steam:367520')!;
    expect(localizeDemoGame(hk)).toBe(hk);
  });

  it('traduit succès et actualités de la fiche', () => {
    setLanguage('en');
    const d = demoDetails('steam:367520');
    expect(d.game.meta!.genres).toContain('Indie');
    expect(d.achievements![0].name).toBe('First Steps');
    expect(d.achievements![0].description).toBe('Achievement #1 of Hollow Knight.');
    expect(d.news![0].title).toBe('Patch 1.0.3: fixes and balancing');
    for (const n of d.news!) expect(n.excerpt ?? '', n.title).not.toMatch(FRENCH);
    setLanguage('fr');
    expect(demoDetails('steam:367520').achievements![0].name).toBe('Premiers pas');
  });

  it('traduit les genres des amis de démo', () => {
    setLanguage('en');
    const genres = demoFriends().flatMap((f) => Object.values(demoFriendProfileExtras(f.steamId, []).genres).flat());
    expect(genres).toContain('Adventure');
    expect(genres.filter((g) => FRENCH.test(g) || /Aventure|Stratégie|Indépendant/.test(g))).toEqual([]);
  });
});

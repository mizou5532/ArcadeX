import { afterEach, describe, expect, it, vi } from 'vitest';
import { setLanguage } from '../../src/shared/i18n';
import { reviewLabel } from '../../src/shared/reviews';
import { RateLimiter } from '../../src/main/http';
import { getAppDetails, translateReviewDesc } from '../../src/main/steam/api';
import { needsEnrichment } from '../../src/main/enrich';
import { epicLocale, steamLanguage } from '../../src/main/content-language';
import type { Game, GameMeta } from '../../src/shared/types';

afterEach(() => {
  setLanguage('fr');
  vi.unstubAllGlobals();
});

const now = new Date('2026-11-28T00:00:00Z');
const meta = (o: Partial<GameMeta> = {}): GameMeta => ({ genres: [], tags: [], screenshots: [], fetchedAt: now.toISOString(), ...o });
const game = (m: GameMeta | null): Game => ({
  id: 'steam:1', platform: 'steam', platformId: '1', title: 'T', installed: false, playtimeMinutes: 0, lastPlayed: null,
  achievements: null, art: {}, meta: m, collections: [], favorite: false, update: null,
});

describe('contenu en ligne dans la langue choisie', () => {
  it('demande Steam et Epic dans la langue de l’appli', () => {
    setLanguage('en');
    expect(steamLanguage()).toBe('english');
    expect(epicLocale()).toBe('en-US');
    setLanguage('fr');
    expect(steamLanguage()).toBe('french');
    expect(epicLocale()).toBe('fr');
  });

  it('passe l=english à la boutique Steam en anglais', async () => {
    setLanguage('en');
    const fetchFn = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', fetchFn);
    await getAppDetails('220', new RateLimiter(0));
    const store = fetchFn.mock.calls.map((c) => String((c as unknown[])[0])).find((u) => u.includes('appdetails'));
    expect(store).toContain('l=english');
  });

  it('marque à rafraîchir les données récupérées dans une autre langue', () => {
    setLanguage('en');
    expect(needsEnrichment(game(meta({ lang: 'fr' })), now)).toBe(true);
    expect(needsEnrichment(game(meta()), now)).toBe(true); // ancien cache : en français
    expect(needsEnrichment(game(meta({ lang: 'en' })), now)).toBe(false);
    setLanguage('fr');
    expect(needsEnrichment(game(meta()), now)).toBe(false);
    expect(needsEnrichment(game(meta({ lang: 'en' })), now)).toBe(true);
  });

  it('affiche les avis Steam dans la langue choisie, quel que soit le cache', () => {
    setLanguage('en');
    expect(reviewLabel('Très positives')).toBe('Very Positive');
    expect(reviewLabel('Very Positive')).toBe('Very Positive');
    expect(translateReviewDesc('Mixed')).toBe('Mixed');
    setLanguage('fr');
    expect(reviewLabel('Very Positive')).toBe('Très positives');
    expect(reviewLabel('Inconnu')).toBe('Inconnu');
  });
});

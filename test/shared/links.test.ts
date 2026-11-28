import { describe, expect, it } from 'vitest';
import { cleanLinks, usefulLinks } from '../../src/shared/links';

describe('liens (n° 52)', () => {
  it('garde seulement les liens https, sans doublon, avec un titre par défaut', () => {
    expect(cleanLinks([
      { title: ' Carte ', url: 'https://mapgenie.io/elden-ring' },
      { title: 'x', url: 'javascript:alert(1)' },
      { title: 'y', url: 'http://insecure.example' },
      { url: 'https://www.youtube.com/watch?v=1' },
      { title: 'double', url: 'https://mapgenie.io/elden-ring' },
      'nope',
    ])).toEqual([
      { title: 'Carte', url: 'https://mapgenie.io/elden-ring' },
      { title: 'youtube.com', url: 'https://www.youtube.com/watch?v=1' },
    ]);
  });

  it('propose les liens Steam par AppID et des recherches par titre pour Epic', () => {
    const steam = usefulLinks({ platform: 'steam', platformId: '1030300', title: 'Silksong' });
    expect(steam.find((l) => l.title === 'SteamDB')!.url).toBe('https://steamdb.info/app/1030300/');
    const epic = usefulLinks({ platform: 'epic', platformId: 'Calluna', title: 'Alan Wake 2' });
    expect(epic.find((l) => l.title === 'PCGamingWiki')!.url).toContain('search=Alan%20Wake%202');
    expect(epic.every((l) => l.url.startsWith('https://'))).toBe(true);
  });
});

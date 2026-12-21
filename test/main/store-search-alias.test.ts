import { describe, expect, it } from 'vitest';
import { searchAlias } from '../../src/main/store-service';

// Vu le 21 déc. : « fifa » ne donnait aucun jeu (la série s'appelle EA SPORTS FC depuis 2023).
describe('recherche de la Boutique : anciens noms de séries', () => {
  it('cherche sous le nom actuel', () => {
    expect(searchAlias('fifa')).toBe('EA SPORTS FC');
    expect(searchAlias('FIFA 26')).toBe('EA SPORTS FC 26');
    expect(searchAlias('gta v')).toBe('Grand Theft Auto v');
    expect(searchAlias('rdr2')).toBe('Red Dead Redemption 2');
  });

  it('ne touche pas une autre recherche', () => {
    expect(searchAlias('fifas')).toBe('fifas');
    expect(searchAlias('hollow knight')).toBe('hollow knight');
    expect(searchAlias('the gta clone')).toBe('the gta clone');
  });
});

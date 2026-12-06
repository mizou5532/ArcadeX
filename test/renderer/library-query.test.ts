// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { EMPTY_QUERY } from '@shared/library';
import { loadQuery, saveQuery } from '../../src/renderer/library-query';

afterEach(() => localStorage.clear());

describe('filtres gardés sur ce PC (connecteurs)', () => {
  it('garde un filtre Riot ou Xbox d’un lancement à l’autre', () => {
    saveQuery({ ...EMPTY_QUERY, platforms: ['riot', 'xbox'] });
    expect(loadQuery().platforms).toEqual(['riot', 'xbox']);
  });

  it('écarte une plateforme inconnue ou un nom hérité des objets', () => {
    localStorage.setItem('steammm.library.query', JSON.stringify({ platforms: ['riot', 'origin', 'toString'] }));
    expect(loadQuery().platforms).toEqual(['riot']);
  });
});

import { describe, expect, it } from 'vitest';
import { DEFAULT_DETAIL_LAYOUT, moveSection, normalizeDetailLayout, sectionsOf } from '../../src/renderer/detail-layout';

describe('disposition de la fiche (n° 50)', () => {
  it('replie captures et actus par défaut', () => {
    expect(DEFAULT_DETAIL_LAYOUT.filter((p) => p.collapsed).map((p) => p.id)).toEqual(['screenshots', 'news']);
  });

  it('relit une disposition en ignorant l’inconnu et en ajoutant les nouvelles sections', () => {
    const l = normalizeDetailLayout([{ id: 'news', visible: false }, { id: 'zzz' }, { id: 'news' }, 'x']);
    expect(l[0]).toEqual({ id: 'news', visible: false, collapsed: true });
    expect(l).toHaveLength(DEFAULT_DETAIL_LAYOUT.length);
  });

  it('insère « Tes amis » juste après « Succès » dans une disposition enregistrée', () => {
    const saved = DEFAULT_DETAIL_LAYOUT.filter((p) => p.id !== 'friends').reverse();
    const l = normalizeDetailLayout(saved);
    const ids = l.map((p) => p.id);
    expect(ids.indexOf('friends')).toBe(ids.indexOf('achievements') + 1);
    expect(l.find((p) => p.id === 'friends')).toEqual({ id: 'friends', visible: true, collapsed: false });
  });

  it('déplace une section seulement parmi celles de sa colonne', () => {
    const moved = moveSection(DEFAULT_DETAIL_LAYOUT, 'achievements', 1);
    expect(sectionsOf(moved, 'side').map((p) => p.id).slice(0, 2)).toEqual(['friends', 'achievements']);
    expect(moveSection(DEFAULT_DETAIL_LAYOUT, 'about', -1)).toBe(DEFAULT_DETAIL_LAYOUT);
    expect(moveSection(DEFAULT_DETAIL_LAYOUT, 'news', 1)).toBe(DEFAULT_DETAIL_LAYOUT);
  });
});

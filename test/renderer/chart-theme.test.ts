import { describe, expect, it } from 'vitest';
import { BAR_CURSOR, TOOLTIP_PROPS } from '../../src/renderer/chart-theme';

describe('infobulles des graphiques (n° 4)', () => {
  it('écrivent valeurs et libellés en clair sur le fond sombre', () => {
    expect(TOOLTIP_PROPS.contentStyle.backgroundColor).toContain('var(--surface)');
    expect(TOOLTIP_PROPS.itemStyle.color).toBe('var(--text)');
    expect(TOOLTIP_PROPS.labelStyle.color).toBe('var(--subtle)');
  });

  it('survol des barres discret, sans cadre', () => {
    expect(BAR_CURSOR.stroke).toBe('none');
  });
});

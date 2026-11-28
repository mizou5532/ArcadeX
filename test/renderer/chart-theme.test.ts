import { describe, expect, it } from 'vitest';
import { BAR_CURSOR, TOOLTIP_PROPS } from '../../src/renderer/chart-theme';

describe('infobulles des graphiques (n° 4)', () => {
  it('écrivent valeurs et libellés en clair sur le fond sombre', () => {
    expect(TOOLTIP_PROPS.contentStyle.backgroundColor).toMatch(/rgba\(18,20,27/);
    expect(TOOLTIP_PROPS.itemStyle.color).toBe('#f4f5f7');
    expect(TOOLTIP_PROPS.labelStyle.color).toBe('#a3a8b8');
  });

  it('survol des barres discret, sans cadre', () => {
    expect(BAR_CURSOR.stroke).toBe('none');
  });
});

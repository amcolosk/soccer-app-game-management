import { describe, it, expect } from 'vitest';
import { PREFERRED_POSITION_MARK, formatPreferredPositionLabel } from './preferredPositionDisplay';

describe('preferredPositionDisplay', () => {
  it('PREFERRED_POSITION_MARK has exactly the two expected glyphs', () => {
    expect(PREFERRED_POSITION_MARK).toEqual({ 'hand-set': '★', 'learned': '☆' });
  });

  it('formatPreferredPositionLabel formats the hand-set branch as "(ABBR)"', () => {
    expect(formatPreferredPositionLabel('LB', 'hand-set')).toBe('(LB)');
  });

  it('formatPreferredPositionLabel formats the learned branch as "(usual ABBR)"', () => {
    expect(formatPreferredPositionLabel('LB', 'learned')).toBe('(usual LB)');
  });
});

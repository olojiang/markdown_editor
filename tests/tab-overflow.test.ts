import { describe, expect, it } from 'vitest';
import {
  computeTabOverflowState,
  nextTabScrollLeft,
  tabScrollLeftForWheel,
} from '@/renderer/lib/tab-overflow';

describe('tab overflow helpers', () => {
  it('reports no overflow when tabs fit within the track', () => {
    expect(computeTabOverflowState({ scrollLeft: 0, clientWidth: 600, scrollWidth: 600 }))
      .toEqual({ hasOverflow: false, canScrollLeft: false, canScrollRight: false });
  });

  it('reports edge scroll affordances while tabs overflow', () => {
    expect(computeTabOverflowState({ scrollLeft: 0, clientWidth: 400, scrollWidth: 900 }))
      .toEqual({ hasOverflow: true, canScrollLeft: false, canScrollRight: true });
    expect(computeTabOverflowState({ scrollLeft: 250, clientWidth: 400, scrollWidth: 900 }))
      .toEqual({ hasOverflow: true, canScrollLeft: true, canScrollRight: true });
    expect(computeTabOverflowState({ scrollLeft: 500, clientWidth: 400, scrollWidth: 900 }))
      .toEqual({ hasOverflow: true, canScrollLeft: true, canScrollRight: false });
  });

  it('treats sub-pixel leftovers as fully scrolled', () => {
    expect(computeTabOverflowState({ scrollLeft: 299.5, clientWidth: 400, scrollWidth: 700 }))
      .toEqual({ hasOverflow: true, canScrollLeft: true, canScrollRight: false });
    expect(computeTabOverflowState({ scrollLeft: 0, clientWidth: 400, scrollWidth: 400.5 }))
      .toEqual({ hasOverflow: false, canScrollLeft: false, canScrollRight: false });
  });

  it('scrolls by a viewport fraction and clamps to track bounds', () => {
    expect(nextTabScrollLeft(0, 400, 900, 1)).toBe(280);
    expect(nextTabScrollLeft(280, 400, 900, 1)).toBe(500);
    expect(nextTabScrollLeft(500, 400, 900, 1)).toBe(500);
    expect(nextTabScrollLeft(280, 400, 900, -1)).toBe(0);
    expect(nextTabScrollLeft(0, 400, 900, -1)).toBe(0);
    expect(nextTabScrollLeft(0, 100, 900, 1)).toBe(80);
  });

  it('uses the dominant wheel axis and clamps to track bounds', () => {
    expect(tabScrollLeftForWheel(0, 400, 900, 0, 120)).toBe(120);
    expect(tabScrollLeftForWheel(100, 400, 900, -160, 20)).toBe(0);
    expect(tabScrollLeftForWheel(450, 400, 900, 0, 200)).toBe(500);
    expect(tabScrollLeftForWheel(200, 400, 400, 0, 120)).toBe(0);
  });
});

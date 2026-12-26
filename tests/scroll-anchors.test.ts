import { describe, expect, it } from 'vitest';
import { interpolateLineFromAnchors, interpolateTopFromAnchors } from '@/renderer/lib/scroll-anchors';

const anchors = [
  { line: 1, top: 0 },
  { line: 11, top: 100 },
  { line: 21, top: 300 },
];

describe('scroll anchor interpolation', () => {
  it('interpolates between anchors and extrapolates past the last anchor', () => {
    expect(interpolateLineFromAnchors(50, anchors)).toBeCloseTo(6);
    expect(interpolateLineFromAnchors(200, anchors)).toBeCloseTo(16);
    expect(interpolateLineFromAnchors(-100, anchors)).toBe(1);
    expect(interpolateLineFromAnchors(400, anchors)).toBeCloseTo(26);
  });

  it('interpolates top offsets from line numbers and extrapolates past the last anchor', () => {
    expect(interpolateTopFromAnchors(6, anchors)).toBeCloseTo(50);
    expect(interpolateTopFromAnchors(16, anchors)).toBeCloseTo(200);
    expect(interpolateTopFromAnchors(-9, anchors)).toBe(0);
    expect(interpolateTopFromAnchors(26, anchors)).toBeCloseTo(400);
  });

  it('returns the first anchor for single-anchor lists', () => {
    expect(interpolateLineFromAnchors(120, [{ line: 4, top: 80 }])).toBe(4);
    expect(interpolateTopFromAnchors(12, [{ line: 4, top: 80 }])).toBe(80);
  });
});

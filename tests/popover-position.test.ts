import { describe, expect, it } from 'vitest';
import { computeAnchoredPopoverStyle } from '@/renderer/lib/popover-position';

const viewport = { height: 768, width: 1024 };

describe('computeAnchoredPopoverStyle', () => {
  it('anchors the popover below the trigger aligned to its start edge', () => {
    const style = computeAnchoredPopoverStyle(
      { bottom: 100, left: 300, right: 334 },
      viewport,
      { align: 'start', width: 208 },
    );

    expect(style).toEqual({ left: '300px', maxHeight: '320px', top: '106px' });
  });

  it('aligns the popover to the trigger end edge when requested', () => {
    const style = computeAnchoredPopoverStyle(
      { bottom: 100, left: 600, right: 760 },
      viewport,
      { align: 'end', width: 248 },
    );

    expect(style.left).toBe('512px');
    expect(style.top).toBe('106px');
  });

  it('clamps the popover inside both horizontal viewport edges', () => {
    const left = computeAnchoredPopoverStyle(
      { bottom: 100, left: 0, right: 30 },
      viewport,
      { align: 'start', width: 208 },
    );
    const right = computeAnchoredPopoverStyle(
      { bottom: 100, left: 1000, right: 1034 },
      viewport,
      { align: 'start', width: 208 },
    );

    expect(left.left).toBe('12px');
    expect(right.left).toBe('804px');
  });

  it('limits the popover height to the remaining viewport space', () => {
    const style = computeAnchoredPopoverStyle(
      { bottom: 740, left: 100, right: 134 },
      viewport,
      { align: 'start', maxHeight: 320, width: 208 },
    );

    expect(style.top).toBe('746px');
    expect(style.maxHeight).toBe('120px');
  });
});

import { describe, expect, it } from 'vitest';
import {
  cursorPositionFromOffset,
  offsetFromCursorPosition,
} from '@/renderer/lib/editor-cursor-offset';

describe('editor cursor offset helpers', () => {
  it('converts offsets to 1-based cursor positions and clamps out-of-range offsets', () => {
    const value = 'first\nsecond\nthird';

    expect(cursorPositionFromOffset(value, 0)).toEqual({ lineNumber: 1, column: 1 });
    expect(cursorPositionFromOffset(value, 6)).toEqual({ lineNumber: 2, column: 1 });
    expect(cursorPositionFromOffset(value, 10)).toEqual({ lineNumber: 2, column: 5 });
    expect(cursorPositionFromOffset(value, -5)).toEqual({ lineNumber: 1, column: 1 });
    expect(cursorPositionFromOffset(value, 999)).toEqual({ lineNumber: 3, column: 6 });
  });

  it('converts cursor positions to offsets and clamps invalid line and column values', () => {
    const value = 'first\nsecond\nthird';

    expect(offsetFromCursorPosition(value, { lineNumber: 1, column: 1 })).toBe(0);
    expect(offsetFromCursorPosition(value, { lineNumber: 2, column: 1 })).toBe(6);
    expect(offsetFromCursorPosition(value, { lineNumber: 3, column: 6 })).toBe(value.length);
    expect(offsetFromCursorPosition(value, { lineNumber: 0, column: 0 })).toBe(0);
    expect(offsetFromCursorPosition(value, { lineNumber: 99, column: 99 })).toBe(value.length);
  });
});

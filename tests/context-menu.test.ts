import { describe, expect, it } from 'vitest';
import { clampContextMenuPosition } from '@/renderer/lib/context-menu';

const viewport = { viewportWidth: 1000, viewportHeight: 700, menuWidth: 220, menuHeight: 360 };

describe('context menu position helpers', () => {
  it('keeps the menu at the pointer when it fits inside the viewport', () => {
    expect(clampContextMenuPosition({ ...viewport, x: 120, y: 80 })).toEqual({ x: 120, y: 80 });
  });

  it('shifts the menu left and up when it overflows the right or bottom edge', () => {
    expect(clampContextMenuPosition({ ...viewport, x: 960, y: 680 })).toEqual({ x: 772, y: 332 });
  });

  it('clamps to the margin when the pointer is outside the viewport', () => {
    expect(clampContextMenuPosition({ ...viewport, x: -40, y: -10 })).toEqual({ x: 8, y: 8 });
  });

  it('pins to the margin when the menu is larger than the viewport', () => {
    expect(clampContextMenuPosition({
      x: 50,
      y: 50,
      menuWidth: 1200,
      menuHeight: 900,
      viewportWidth: 1000,
      viewportHeight: 700,
    })).toEqual({ x: 8, y: 8 });
  });
});

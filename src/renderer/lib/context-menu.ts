export interface ContextMenuPosition {
  x: number;
  y: number;
}

export interface ClampContextMenuInput extends ContextMenuPosition {
  menuWidth: number;
  menuHeight: number;
  viewportWidth: number;
  viewportHeight: number;
}

const VIEWPORT_MARGIN = 8;

function clampAxis(value: number, size: number, viewportSize: number): number {
  const max = Math.max(VIEWPORT_MARGIN, viewportSize - size - VIEWPORT_MARGIN);
  return Math.min(Math.max(value, VIEWPORT_MARGIN), max);
}

export function clampContextMenuPosition(input: ClampContextMenuInput): ContextMenuPosition {
  return {
    x: clampAxis(input.x, input.menuWidth, input.viewportWidth),
    y: clampAxis(input.y, input.menuHeight, input.viewportHeight),
  };
}

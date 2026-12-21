export interface TabOverflowState {
  hasOverflow: boolean;
  canScrollLeft: boolean;
  canScrollRight: boolean;
}

export interface TabScrollMetrics {
  scrollLeft: number;
  clientWidth: number;
  scrollWidth: number;
}

const EDGE_TOLERANCE = 1;
const MIN_SCROLL_STEP = 80;
const VIEWPORT_SCROLL_RATIO = 0.7;

export const NO_TAB_OVERFLOW: TabOverflowState = {
  hasOverflow: false,
  canScrollLeft: false,
  canScrollRight: false,
};

function maxScrollLeft(metrics: TabScrollMetrics): number {
  return Math.max(0, metrics.scrollWidth - metrics.clientWidth);
}

function clampScrollLeft(value: number, max: number): number {
  return Math.min(max, Math.max(0, value));
}

export function computeTabOverflowState(metrics: TabScrollMetrics): TabOverflowState {
  const max = maxScrollLeft(metrics);
  const hasOverflow = max > EDGE_TOLERANCE;
  return {
    hasOverflow,
    canScrollLeft: hasOverflow && metrics.scrollLeft > EDGE_TOLERANCE,
    canScrollRight: hasOverflow && metrics.scrollLeft < max - EDGE_TOLERANCE,
  };
}

export function nextTabScrollLeft(
  scrollLeft: number,
  clientWidth: number,
  scrollWidth: number,
  direction: -1 | 1,
): number {
  const max = Math.max(0, scrollWidth - clientWidth);
  const step = Math.max(MIN_SCROLL_STEP, Math.round(clientWidth * VIEWPORT_SCROLL_RATIO));
  return clampScrollLeft(scrollLeft + direction * step, max);
}

export function tabScrollLeftForWheel(
  scrollLeft: number,
  clientWidth: number,
  scrollWidth: number,
  deltaX: number,
  deltaY: number,
): number {
  const max = Math.max(0, scrollWidth - clientWidth);
  const delta = Math.abs(deltaX) > Math.abs(deltaY) ? deltaX : deltaY;
  return clampScrollLeft(scrollLeft + delta, max);
}

export function sameTabOverflowState(first: TabOverflowState, second: TabOverflowState): boolean {
  return first.hasOverflow === second.hasOverflow
    && first.canScrollLeft === second.canScrollLeft
    && first.canScrollRight === second.canScrollRight;
}

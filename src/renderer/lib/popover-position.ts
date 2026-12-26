export interface PopoverViewport {
  height: number;
  width: number;
}

export interface PopoverAnchorRect {
  bottom: number;
  left: number;
  right: number;
}

export interface AnchoredPopoverOptions {
  align: 'start' | 'end';
  gap?: number;
  margin?: number;
  maxHeight?: number;
  minHeight?: number;
  width: number;
}

export interface AnchoredPopoverStyle {
  left: string;
  maxHeight: string;
  top: string;
}

export function computeAnchoredPopoverStyle(
  anchor: PopoverAnchorRect,
  viewport: PopoverViewport,
  options: AnchoredPopoverOptions,
): AnchoredPopoverStyle {
  const gap = options.gap ?? 6;
  const margin = options.margin ?? 12;
  const preferredMaxHeight = options.maxHeight ?? 320;
  const minHeight = options.minHeight ?? 120;
  const maxLeft = Math.max(margin, viewport.width - options.width - margin);
  const rawLeft = options.align === 'end' ? anchor.right - options.width : anchor.left;
  const left = Math.min(Math.max(margin, rawLeft), maxLeft);
  const top = anchor.bottom + gap;
  const availableHeight = viewport.height - top - margin;

  return {
    left: `${Math.round(left)}px`,
    maxHeight: `${Math.max(minHeight, Math.min(preferredMaxHeight, availableHeight))}px`,
    top: `${Math.round(top)}px`,
  };
}

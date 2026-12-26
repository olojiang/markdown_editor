export interface EditorCursorPosition {
  column: number;
  lineNumber: number;
}

export function cursorPositionFromOffset(value: string, offset: number): EditorCursorPosition {
  const safeOffset = Math.min(Math.max(0, offset), value.length);
  const lines = value.slice(0, safeOffset).split('\n');
  return {
    column: lines[lines.length - 1].length + 1,
    lineNumber: lines.length,
  };
}

export function offsetFromCursorPosition(value: string, position: EditorCursorPosition): number {
  const lines = value.split('\n');
  const lineIndex = Math.min(Math.max(1, position.lineNumber), lines.length) - 1;
  const beforeLines = lines.slice(0, lineIndex).join('\n');
  const lineOffset = lineIndex === 0 ? 0 : beforeLines.length + 1;
  const columnOffset = Math.min(Math.max(1, position.column), lines[lineIndex].length + 1) - 1;

  return lineOffset + columnOffset;
}

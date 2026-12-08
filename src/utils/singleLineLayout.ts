import type { WordToken } from '../types/reader';

export interface SingleLineWindow {
  /** Inclusive local start index within activeChunk.tokens */
  start: number;
  /** Inclusive local end index within activeChunk.tokens */
  end: number;
}

/**
 * Splits a chunk's tokens into discrete single-line windows that each fit inside
 * `maxWidthPx` without horizontal scrolling or sliding transforms.
 * Words stay completely stationary within each window while the active highlight
 * steps across them, swapping cleanly to the next window only at the window boundary.
 */
export function computeSingleLineWindows(
  tokens: readonly WordToken[],
  maxWidthPx: number,
  measureTokenWidth: (token: WordToken) => number,
  spaceWidthPx: number
): SingleLineWindow[] {
  const count = tokens.length;
  if (count === 0) {
    return [];
  }

  const safeMaxWidth = Math.max(120, maxWidthPx);
  const windows: SingleLineWindow[] = [];

  let winStart = 0;
  let winWidth = 0;

  for (let i = 0; i < count; i += 1) {
    const tokenWidth = measureTokenWidth(tokens[i]);
    const needed = i === winStart ? tokenWidth : spaceWidthPx + tokenWidth;

    if (i > winStart && winWidth + needed > safeMaxWidth) {
      windows.push({ start: winStart, end: i - 1 });
      winStart = i;
      winWidth = tokenWidth;
    } else {
      winWidth += needed;
    }
  }

  windows.push({ start: winStart, end: count - 1 });
  return windows;
}

export function findSingleLineWindow(
  windows: readonly SingleLineWindow[],
  localTokenIndex: number
): SingleLineWindow | null {
  if (windows.length === 0) {
    return null;
  }

  const clamped = Math.max(0, localTokenIndex);
  for (let i = 0; i < windows.length; i += 1) {
    const win = windows[i];
    if (clamped >= win.start && clamped <= win.end) {
      return win;
    }
  }

  return windows[windows.length - 1];
}

import type { ActiveChunk, ChunkRange, DisplayMode, WordToken } from '../types/reader';

export function buildChunks(tokens: WordToken[], displayMode: DisplayMode): ChunkRange[] {
  if (tokens.length === 0) {
    return [];
  }

  const ranges: ChunkRange[] = [];

  if (displayMode === '1-word') {
    for (let i = 0; i < tokens.length; i += 1) {
      ranges.push({ startWordIndex: i, endWordIndex: i });
    }
    return ranges;
  }

  if (displayMode === '3-words') {
    let i = 0;
    while (i < tokens.length) {
      const start = i;
      const startParagraph = tokens[i].paragraphIndex;
      let end = i;

      while (
        end + 1 < tokens.length &&
        end - start + 1 < 3 &&
        tokens[end + 1].paragraphIndex === startParagraph
      ) {
        end += 1;
      }

      ranges.push({ startWordIndex: start, endWordIndex: end });
      i = end + 1;
    }
    return ranges;
  }

  if (displayMode === '1-sentence') {
    let start = 0;
    for (let i = 1; i < tokens.length; i += 1) {
      if (tokens[i].sentenceIndex !== tokens[start].sentenceIndex) {
        ranges.push({ startWordIndex: start, endWordIndex: i - 1 });
        start = i;
      }
    }
    ranges.push({ startWordIndex: start, endWordIndex: tokens.length - 1 });
    return ranges;
  }

  if (displayMode === '3-sentences') {
    const sentenceRanges = buildChunks(tokens, '1-sentence');
    for (let i = 0; i < sentenceRanges.length; i += 3) {
      const first = sentenceRanges[i];
      const last = sentenceRanges[Math.min(i + 2, sentenceRanges.length - 1)];
      ranges.push({
        startWordIndex: first.startWordIndex,
        endWordIndex: last.endWordIndex,
      });
    }
    return ranges;
  }

  // '1-paragraph'
  let start = 0;
  for (let i = 1; i < tokens.length; i += 1) {
    if (tokens[i].paragraphIndex !== tokens[start].paragraphIndex) {
      ranges.push({ startWordIndex: start, endWordIndex: i - 1 });
      start = i;
    }
  }
  ranges.push({ startWordIndex: start, endWordIndex: tokens.length - 1 });
  return ranges;
}

export function findChunkIndexForWord(chunks: ChunkRange[], wordIndex: number): number {
  if (chunks.length === 0) {
    return 0;
  }

  const clampedWord = Math.max(0, wordIndex);
  let low = 0;
  let high = chunks.length - 1;

  while (low <= high) {
    const mid = (low + high) >> 1;
    const range = chunks[mid];
    if (clampedWord < range.startWordIndex) {
      high = mid - 1;
    } else if (clampedWord > range.endWordIndex) {
      low = mid + 1;
    } else {
      return mid;
    }
  }

  return chunks.length - 1;
}

export function getActiveChunk(
  tokens: WordToken[],
  chunks: ChunkRange[],
  currentWordIndex: number
): ActiveChunk | null {
  if (tokens.length === 0 || chunks.length === 0) {
    return null;
  }

  const chunkIndex = findChunkIndexForWord(chunks, currentWordIndex);
  const range = chunks[chunkIndex];

  return {
    chunkIndex,
    totalChunks: chunks.length,
    startWordIndex: range.startWordIndex,
    endWordIndex: range.endWordIndex,
    tokens: tokens.slice(range.startWordIndex, range.endWordIndex + 1),
  };
}

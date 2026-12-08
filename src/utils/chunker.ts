import type {
  ActiveChunk,
  DisplayMode,
  DocumentBoundaries,
  WordToken,
} from '../types/reader';

export interface ChunkableDocument extends DocumentBoundaries {
  id: string;
  tokens: WordToken[];
}

interface ModeCacheEntry {
  totalChunks: number;
  /** Cumulative 3-word chunk counts before each paragraph (length = paragraphStarts.length + 1) */
  threeWordParagraphOffsets?: Int32Array;
  /** Cumulative 3-sentence chunk counts before each paragraph (length = paragraphStarts.length + 1) */
  threeSentenceParagraphOffsets?: Int32Array;
  /** Starting word index of each full-page block */
  fullPageStarts?: Int32Array;
}

const FULL_PAGE_TARGET_WORDS = 200;
const FULL_PAGE_MAX_WORDS = 260;

// Bounded lazy cache keyed by active documentId -> displayMode so switching modes
// or playing at 600 WPM never re-scans 500k+ word documents or leaks old documents.
let cachedDocumentId: string | null = null;
const modeCache = new Map<DisplayMode, ModeCacheEntry>();

function buildFullPageStarts(doc: ChunkableDocument): Int32Array {
  const tokenCount = doc.tokens.length;
  if (tokenCount === 0) {
    return new Int32Array(0);
  }

  const paragraphCount = doc.paragraphStarts.length;
  const sentenceCount = doc.sentenceStarts.length;
  const starts: number[] = [];

  let currentPageStart = -1;
  let currentPageWords = 0;

  const commitPage = (startWord: number, wordCount: number) => {
    if (currentPageStart === -1) {
      currentPageStart = startWord;
      starts.push(startWord);
      currentPageWords = wordCount;
      return;
    }

    if (currentPageWords + wordCount > FULL_PAGE_TARGET_WORDS) {
      currentPageStart = startWord;
      starts.push(startWord);
      currentPageWords = wordCount;
    } else {
      currentPageWords += wordCount;
    }
  };

  for (let p = 0; p < paragraphCount; p += 1) {
    const pStart = doc.paragraphStarts[p];
    const pEnd = p + 1 < paragraphCount ? doc.paragraphStarts[p + 1] - 1 : tokenCount - 1;
    const pLen = pEnd - pStart + 1;

    if (pLen <= FULL_PAGE_MAX_WORDS) {
      commitPage(pStart, pLen);
      continue;
    }

    // Split unusually long paragraphs cleanly on sentence boundaries (falling back to word slices)
    const firstSentence = doc.tokens[pStart].sentenceIndex;
    const lastSentence = doc.tokens[pEnd].sentenceIndex;

    for (let s = firstSentence; s <= lastSentence; s += 1) {
      const sStart = Math.max(pStart, doc.sentenceStarts[s]);
      const rawEnd = s + 1 < sentenceCount ? doc.sentenceStarts[s + 1] - 1 : tokenCount - 1;
      const sEnd = Math.min(pEnd, rawEnd);
      const sLen = sEnd - sStart + 1;

      if (sLen <= FULL_PAGE_MAX_WORDS) {
        commitPage(sStart, sLen);
      } else {
        for (let offset = sStart; offset <= sEnd; offset += FULL_PAGE_TARGET_WORDS) {
          const sliceLen = Math.min(FULL_PAGE_TARGET_WORDS, sEnd - offset + 1);
          commitPage(offset, sliceLen);
        }
      }
    }
  }

  return Int32Array.from(starts);
}

function findFullPageIndex(pageStarts: Int32Array, wordIndex: number): number {
  let lo = 0;
  let hi = pageStarts.length - 1;
  let result = 0;

  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (pageStarts[mid] <= wordIndex) {
      result = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  return result;
}

function getParagraphSentenceBounds(
  doc: ChunkableDocument,
  paragraphIndex: number
): { firstSentence: number; lastSentence: number } {
  const { start, end } = getParagraphBounds(doc, paragraphIndex);
  return {
    firstSentence: doc.tokens[start].sentenceIndex,
    lastSentence: doc.tokens[end].sentenceIndex,
  };
}

function getOrComputeModeCache(
  doc: ChunkableDocument,
  displayMode: DisplayMode
): ModeCacheEntry {
  if (cachedDocumentId !== doc.id) {
    modeCache.clear();
    cachedDocumentId = doc.id;
  }

  const existing = modeCache.get(displayMode);
  if (existing) {
    return existing;
  }

  const tokenCount = doc.tokens.length;
  const sentenceCount = doc.sentenceStarts.length;
  const paragraphCount = doc.paragraphStarts.length;

  let entry: ModeCacheEntry;

  if (tokenCount === 0) {
    entry = { totalChunks: 0 };
  } else if (displayMode === '1-word') {
    entry = { totalChunks: tokenCount };
  } else if (displayMode === '1-sentence') {
    entry = { totalChunks: sentenceCount };
  } else if (displayMode === '3-sentences') {
    // Group at most 3 sentences within each paragraph so 3 Sentences never crosses
    // paragraph breaks or produces a larger block than 1 Paragraph.
    const offsets = new Int32Array(paragraphCount + 1);
    let runningChunks = 0;

    for (let p = 0; p < paragraphCount; p += 1) {
      offsets[p] = runningChunks;
      const { firstSentence, lastSentence } = getParagraphSentenceBounds(doc, p);
      const sentenceCountInParagraph = lastSentence - firstSentence + 1;
      runningChunks += Math.ceil(sentenceCountInParagraph / 3);
    }
    offsets[paragraphCount] = runningChunks;

    entry = {
      totalChunks: runningChunks,
      threeSentenceParagraphOffsets: offsets,
    };
  } else if (displayMode === '1-paragraph') {
    entry = { totalChunks: paragraphCount };
  } else if (displayMode === 'full-page') {
    const fullPageStarts = buildFullPageStarts(doc);
    entry = {
      totalChunks: fullPageStarts.length,
      fullPageStarts,
    };
  } else {
    // '3-words': compute compact Int32Array of prefix chunk counts per paragraph in O(P)
    const offsets = new Int32Array(paragraphCount + 1);
    let runningChunks = 0;

    for (let p = 0; p < paragraphCount; p += 1) {
      offsets[p] = runningChunks;
      const pStart = doc.paragraphStarts[p];
      const pEnd = p + 1 < paragraphCount ? doc.paragraphStarts[p + 1] - 1 : tokenCount - 1;
      const pLen = pEnd - pStart + 1;
      runningChunks += Math.ceil(pLen / 3);
    }
    offsets[paragraphCount] = runningChunks;

    entry = {
      totalChunks: runningChunks,
      threeWordParagraphOffsets: offsets,
    };
  }

  modeCache.set(displayMode, entry);
  return entry;
}

export function clearChunkCache(): void {
  cachedDocumentId = null;
  modeCache.clear();
}

export function getTotalChunks(doc: ChunkableDocument, displayMode: DisplayMode): number {
  return getOrComputeModeCache(doc, displayMode).totalChunks;
}

function getParagraphBounds(
  doc: ChunkableDocument,
  paragraphIndex: number
): { start: number; end: number } {
  const paragraphCount = doc.paragraphStarts.length;
  const start = doc.paragraphStarts[paragraphIndex];
  const end =
    paragraphIndex + 1 < paragraphCount
      ? doc.paragraphStarts[paragraphIndex + 1] - 1
      : doc.tokens.length - 1;
  return { start, end };
}

function getSentenceBounds(
  doc: ChunkableDocument,
  sentenceIndex: number
): { start: number; end: number } {
  const sentenceCount = doc.sentenceStarts.length;
  const start = doc.sentenceStarts[sentenceIndex];
  const end =
    sentenceIndex + 1 < sentenceCount
      ? doc.sentenceStarts[sentenceIndex + 1] - 1
      : doc.tokens.length - 1;
  return { start, end };
}

export function resolveActiveChunk(
  doc: ChunkableDocument,
  displayMode: DisplayMode,
  currentWordIndex: number
): ActiveChunk | null {
  const tokenCount = doc.tokens.length;
  if (tokenCount === 0) {
    return null;
  }

  const clampedWord = Math.min(Math.max(0, currentWordIndex), tokenCount - 1);
  const cacheEntry = getOrComputeModeCache(doc, displayMode);
  const token = doc.tokens[clampedWord];

  let chunkIndex: number;
  let startWordIndex: number;
  let endWordIndex: number;

  if (displayMode === '1-word') {
    chunkIndex = clampedWord;
    startWordIndex = clampedWord;
    endWordIndex = clampedWord;
  } else if (displayMode === '3-words') {
    const p = token.paragraphIndex;
    const { start: pStart, end: pEnd } = getParagraphBounds(doc, p);
    const localChunk = Math.floor((clampedWord - pStart) / 3);
    const baseOffset = cacheEntry.threeWordParagraphOffsets
      ? cacheEntry.threeWordParagraphOffsets[p]
      : 0;

    chunkIndex = baseOffset + localChunk;
    startWordIndex = pStart + localChunk * 3;
    endWordIndex = Math.min(pEnd, startWordIndex + 2);
  } else if (displayMode === '1-sentence') {
    const s = token.sentenceIndex;
    const bounds = getSentenceBounds(doc, s);
    chunkIndex = s;
    startWordIndex = bounds.start;
    endWordIndex = bounds.end;
  } else if (displayMode === '3-sentences') {
    const p = token.paragraphIndex;
    const { firstSentence: pFirstSentence, lastSentence: pLastSentence } =
      getParagraphSentenceBounds(doc, p);
    const localChunk = Math.floor((token.sentenceIndex - pFirstSentence) / 3);
    const baseOffset = cacheEntry.threeSentenceParagraphOffsets
      ? cacheEntry.threeSentenceParagraphOffsets[p]
      : 0;

    const firstSentence = pFirstSentence + localChunk * 3;
    const lastSentence = Math.min(firstSentence + 2, pLastSentence);

    chunkIndex = baseOffset + localChunk;
    startWordIndex = doc.sentenceStarts[firstSentence];
    endWordIndex = getSentenceBounds(doc, lastSentence).end;
  } else if (displayMode === 'full-page') {
    const pageStarts = cacheEntry.fullPageStarts!;
    chunkIndex = findFullPageIndex(pageStarts, clampedWord);
    startWordIndex = pageStarts[chunkIndex];
    endWordIndex =
      chunkIndex + 1 < pageStarts.length ? pageStarts[chunkIndex + 1] - 1 : tokenCount - 1;
  } else {
    // '1-paragraph'
    const p = token.paragraphIndex;
    const bounds = getParagraphBounds(doc, p);
    chunkIndex = p;
    startWordIndex = bounds.start;
    endWordIndex = bounds.end;
  }

  return {
    chunkIndex,
    totalChunks: cacheEntry.totalChunks,
    startWordIndex,
    endWordIndex,
    tokens: doc.tokens.slice(startWordIndex, endWordIndex + 1),
  };
}

export function getNextChunkWordIndex(
  doc: ChunkableDocument,
  displayMode: DisplayMode,
  currentWordIndex: number
): number | null {
  const tokenCount = doc.tokens.length;
  if (tokenCount === 0) {
    return null;
  }

  const clampedWord = Math.min(Math.max(0, currentWordIndex), tokenCount - 1);
  const token = doc.tokens[clampedWord];

  if (displayMode === '1-word') {
    return clampedWord + 1 < tokenCount ? clampedWord + 1 : null;
  }

  if (displayMode === '3-words') {
    const p = token.paragraphIndex;
    const { start: pStart, end: pEnd } = getParagraphBounds(doc, p);
    const localChunk = Math.floor((clampedWord - pStart) / 3);
    const chunkEnd = Math.min(pEnd, pStart + localChunk * 3 + 2);
    if (chunkEnd + 1 <= pEnd) {
      return chunkEnd + 1;
    }
    return p + 1 < doc.paragraphStarts.length ? doc.paragraphStarts[p + 1] : null;
  }

  if (displayMode === '1-sentence') {
    const nextSentence = token.sentenceIndex + 1;
    return nextSentence < doc.sentenceStarts.length ? doc.sentenceStarts[nextSentence] : null;
  }

  if (displayMode === '3-sentences') {
    const p = token.paragraphIndex;
    const { firstSentence: pFirstSentence, lastSentence: pLastSentence } =
      getParagraphSentenceBounds(doc, p);
    const localChunk = Math.floor((token.sentenceIndex - pFirstSentence) / 3);
    const nextGroupSentence = pFirstSentence + (localChunk + 1) * 3;
    if (nextGroupSentence <= pLastSentence) {
      return doc.sentenceStarts[nextGroupSentence];
    }
    return p + 1 < doc.paragraphStarts.length ? doc.paragraphStarts[p + 1] : null;
  }

  if (displayMode === 'full-page') {
    const pageStarts = getOrComputeModeCache(doc, 'full-page').fullPageStarts;
    if (!pageStarts || pageStarts.length === 0) {
      return null;
    }
    const pageIdx = findFullPageIndex(pageStarts, clampedWord);
    return pageIdx + 1 < pageStarts.length ? pageStarts[pageIdx + 1] : null;
  }

  // '1-paragraph'
  const nextParagraph = token.paragraphIndex + 1;
  return nextParagraph < doc.paragraphStarts.length ? doc.paragraphStarts[nextParagraph] : null;
}

export function getPrevChunkWordIndex(
  doc: ChunkableDocument,
  displayMode: DisplayMode,
  currentWordIndex: number
): number | null {
  const tokenCount = doc.tokens.length;
  if (tokenCount === 0) {
    return null;
  }

  const clampedWord = Math.min(Math.max(0, currentWordIndex), tokenCount - 1);
  const token = doc.tokens[clampedWord];

  if (displayMode === '1-word') {
    return clampedWord > 0 ? clampedWord - 1 : null;
  }

  if (displayMode === '3-words') {
    const p = token.paragraphIndex;
    const { start: pStart } = getParagraphBounds(doc, p);
    const localChunk = Math.floor((clampedWord - pStart) / 3);
    if (localChunk > 0) {
      return pStart + (localChunk - 1) * 3;
    }
    if (p > 0) {
      const prevBounds = getParagraphBounds(doc, p - 1);
      const prevLen = prevBounds.end - prevBounds.start + 1;
      const lastLocalChunk = Math.floor((prevLen - 1) / 3);
      return prevBounds.start + lastLocalChunk * 3;
    }
    return null;
  }

  if (displayMode === '1-sentence') {
    const prevSentence = token.sentenceIndex - 1;
    return prevSentence >= 0 ? doc.sentenceStarts[prevSentence] : null;
  }

  if (displayMode === '3-sentences') {
    const p = token.paragraphIndex;
    const { firstSentence: pFirstSentence } = getParagraphSentenceBounds(doc, p);
    const localChunk = Math.floor((token.sentenceIndex - pFirstSentence) / 3);
    if (localChunk > 0) {
      return doc.sentenceStarts[pFirstSentence + (localChunk - 1) * 3];
    }
    if (p > 0) {
      const { firstSentence: prevFirst, lastSentence: prevLast } = getParagraphSentenceBounds(
        doc,
        p - 1
      );
      const prevSentenceCount = prevLast - prevFirst + 1;
      const lastLocalChunk = Math.floor((prevSentenceCount - 1) / 3);
      return doc.sentenceStarts[prevFirst + lastLocalChunk * 3];
    }
    return null;
  }

  if (displayMode === 'full-page') {
    const pageStarts = getOrComputeModeCache(doc, 'full-page').fullPageStarts;
    if (!pageStarts || pageStarts.length === 0) {
      return null;
    }
    const pageIdx = findFullPageIndex(pageStarts, clampedWord);
    return pageIdx > 0 ? pageStarts[pageIdx - 1] : null;
  }

  // '1-paragraph'
  const prevParagraph = token.paragraphIndex - 1;
  return prevParagraph >= 0 ? doc.paragraphStarts[prevParagraph] : null;
}

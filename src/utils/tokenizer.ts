import type {
  DocumentFigure,
  DocumentFormat,
  TokenizedDocument,
  WordToken,
} from '../types/reader';

const ABBREVIATIONS = new Set([
  'mr.',
  'mrs.',
  'ms.',
  'dr.',
  'prof.',
  'sr.',
  'jr.',
  'e.g.',
  'i.e.',
  'etc.',
  'vs.',
  'fig.',
  'figs.',
  'supp.',
  'eq.',
  'eqs.',
]);

interface StyledText {
  text: string;
  bold: boolean[];
  italic: boolean[];
  code: boolean[];
}

interface TextSpan {
  start: number;
  end: number;
}

interface FigureLookupIndex {
  exactMap: Map<string, string[]>;
  baseMap: Map<string, string[]>;
  fallbackMap: Map<string, string[]>;
  hasFigures: boolean;
}

interface FigureCalloutSpan {
  start: number;
  end: number;
  figureIds: string[];
}

export interface TokenizeDocumentResult extends TokenizedDocument {
  figures: Record<string, DocumentFigure>;
}

const FENCE_RE = /^\s*(?:`{3,}|~{3,})/;
const HR_RE = /^\s*(?:-\s*-\s*-[-\s]*|\*\s*\*\s*\*[\*\s]*|_\s*_\s*_[_\s]*)$/;
const MD_IMAGE_RE = /!\[([^\]]*)\]\(([^)]+)\)/g;
const ALT_FIGURE_PREFIX_RE =
  /^((?:(?:supplementary|supp\.?|extended\s+data)\s+)?fig(?:ure)?\.?\s+[Ss]?\d+(?:\.\d+)?(?:\s*\(?[a-zA-Z]\)?)?)\s*(?:[:.\-–—]\s*(.*))?$/i;
const FIGURE_CALLOUT_PREFILTER_RE = /\bfig/i;
const FIGURE_CALLOUT_RE =
  /\b(?:(?:supplementary|supp\.?|extended\s+data)\s+)?fig(?:ure)?s?\.?\s+[Ss]?\d+(?:\.\d+)?(?:\s*\([a-zA-Z]\)|[a-zA-Z]\b)?(?:\s*[-–—]\s*(?:\([a-zA-Z]\)|[a-zA-Z]\b))?(?:\s*(?:[-–—]|,|&|\band\b)\s*[Ss]?\d+(?:\.\d+)?(?:\s*\([a-zA-Z]\)|[a-zA-Z]\b)?(?:\s*[-–—]\s*(?:\([a-zA-Z]\)|[a-zA-Z]\b))?)*/gi;

function isSafeImageUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return false;
  }
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('https://') ||
    lower.startsWith('http://') ||
    lower.startsWith('blob:') ||
    lower.startsWith('/') ||
    lower.startsWith('./') ||
    lower.startsWith('../')
  ) {
    return true;
  }
  return /^data:image\/(?:png|jpeg|jpg|gif|webp|avif);/i.test(lower);
}

function parseMarkdownImageTarget(rawTarget: string): { url: string; title: string } | null {
  const trimmed = rawTarget.trim();
  if (!trimmed) {
    return null;
  }

  let url = '';
  let rest = '';

  if (trimmed.startsWith('<')) {
    const closeAngle = trimmed.indexOf('>');
    if (closeAngle <= 1) {
      return null;
    }
    url = trimmed.slice(1, closeAngle).trim();
    rest = trimmed.slice(closeAngle + 1).trim();
  } else {
    const spaceMatch = trimmed.match(/^(\S+)(?:\s+([\s\S]*))?$/);
    if (!spaceMatch) {
      return null;
    }
    url = spaceMatch[1].trim();
    rest = (spaceMatch[2] ?? '').trim();
  }

  if (!isSafeImageUrl(url)) {
    return null;
  }

  let title = '';
  if (
    (rest.startsWith('"') && rest.endsWith('"') && rest.length >= 2) ||
    (rest.startsWith("'") && rest.endsWith("'") && rest.length >= 2)
  ) {
    title = rest.slice(1, -1).trim();
  }

  return { url, title };
}

function appendUniqueIds(target: string[], additions: readonly string[]): void {
  for (const id of additions) {
    if (!target.includes(id)) {
      target.push(id);
    }
  }
}

function addMapEntry(map: Map<string, string[]>, key: string, figureId: string): void {
  if (!key) {
    return;
  }
  const existing = map.get(key);
  if (existing) {
    if (!existing.includes(figureId)) {
      existing.push(figureId);
    }
  } else {
    map.set(key, [figureId]);
  }
}

function normalizeFallbackLabel(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\bfigures?\b/g, 'fig')
    .replace(/\bfigs?\b/g, 'fig')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function normalizeFigureLabelKeys(rawLabel: string): {
  exactKey: string | null;
  baseKey: string | null;
  fallbackKey: string;
} {
  const cleaned = rawLabel.trim().replace(/[.,;:)\]]+$/, '');
  const fallbackKey = normalizeFallbackLabel(cleaned);

  const match = cleaned.match(
    /^(?:(supplementary|supp\.?|extended\s+data)\s+)?fig(?:ure)?s?\.?\s*([Ss]?)(\d+(?:\.\d+)?)(?:\s*\(?([a-zA-Z])\)?)?$/i
  );
  if (!match) {
    return { exactKey: null, baseKey: null, fallbackKey };
  }

  const qualifierRaw = (match[1] ?? '').toLowerCase();
  const sPrefix = match[2] ? 's' : '';
  const numberPart = match[3];
  const subPanel = (match[4] ?? '').toLowerCase();

  let namespace = sPrefix;
  if (qualifierRaw.startsWith('supp')) {
    namespace = 's';
  } else if (qualifierRaw.startsWith('extended')) {
    namespace = 'ed';
  }

  const baseKey = `fig:${namespace}${numberPart}`;
  const exactKey = subPanel ? `${baseKey}${subPanel}` : baseKey;

  return { exactKey, baseKey, fallbackKey };
}

function buildFigureLookupIndex(figures: Record<string, DocumentFigure>): FigureLookupIndex {
  const exactMap = new Map<string, string[]>();
  const baseMap = new Map<string, string[]>();
  const fallbackMap = new Map<string, string[]>();
  let count = 0;

  for (const figure of Object.values(figures)) {
    if (!figure || !figure.id) {
      continue;
    }
    count += 1;
    const { exactKey, baseKey, fallbackKey } = normalizeFigureLabelKeys(figure.label);
    if (exactKey) {
      addMapEntry(exactMap, exactKey, figure.id);
    }
    if (baseKey) {
      addMapEntry(baseMap, baseKey, figure.id);
    }
    if (fallbackKey) {
      addMapEntry(fallbackMap, fallbackKey, figure.id);
    }
  }

  return {
    exactMap,
    baseMap,
    fallbackMap,
    hasFigures: count > 0,
  };
}

function expandCalloutReferenceKeys(
  calloutText: string
): Array<{ exactKey: string; baseKey: string }> {
  const headerMatch = calloutText.match(
    /^(?:(supplementary|supp\.?|extended\s+data)\s+)?fig(?:ure)?s?\.?\s+([\s\S]+)$/i
  );
  if (!headerMatch) {
    return [];
  }

  const qualifierRaw = (headerMatch[1] ?? '').toLowerCase();
  const body = headerMatch[2].trim();

  let defaultNamespace = '';
  if (qualifierRaw.startsWith('supp')) {
    defaultNamespace = 's';
  } else if (qualifierRaw.startsWith('extended')) {
    defaultNamespace = 'ed';
  }

  const results: Array<{ exactKey: string; baseKey: string }> = [];
  const parts = body.split(/\s*(?:,|&|\band\b)\s*/i).filter(Boolean);

  for (const rawPart of parts) {
    const part = rawPart.trim();

    // Numeric range: e.g., `1-2`, `1–3`, `S1–S3`
    const rangeMatch = part.match(/^([Ss]?)(\d+)\s*[-–—]\s*([Ss]?)(\d+)$/);
    if (rangeMatch) {
      const ns = rangeMatch[1] || rangeMatch[3] ? 's' : defaultNamespace;
      const startNum = Number.parseInt(rangeMatch[2], 10);
      const endNum = Number.parseInt(rangeMatch[4], 10);
      if (Number.isFinite(startNum) && Number.isFinite(endNum) && endNum >= startNum) {
        const cappedEnd = Math.min(endNum, startNum + 11);
        for (let num = startNum; num <= cappedEnd; num += 1) {
          const key = `fig:${ns}${num}`;
          results.push({ exactKey: key, baseKey: key });
        }
        continue;
      }
    }

    // Single figure with optional sub-panel or sub-panel range: e.g., `2a`, `2(b)`, `2a–c`, `S1`, `1.2`
    const singleMatch = part.match(
      /^([Ss]?)(\d+(?:\.\d+)?)(?:\s*\(?([a-zA-Z])\)?(?:\s*[-–—]\s*\(?([a-zA-Z])\)?)?)?$/
    );
    if (singleMatch) {
      const ns = singleMatch[1] ? 's' : defaultNamespace;
      const numStr = singleMatch[2];
      const panelStart = singleMatch[3]?.toLowerCase();
      const panelEnd = singleMatch[4]?.toLowerCase();
      const baseKey = `fig:${ns}${numStr}`;

      if (panelStart && panelEnd && panelEnd.charCodeAt(0) >= panelStart.charCodeAt(0)) {
        const startCode = panelStart.charCodeAt(0);
        const cappedEndCode = Math.min(panelEnd.charCodeAt(0), startCode + 7);
        for (let code = startCode; code <= cappedEndCode; code += 1) {
          results.push({
            exactKey: `${baseKey}${String.fromCharCode(code)}`,
            baseKey,
          });
        }
      } else if (panelStart) {
        results.push({ exactKey: `${baseKey}${panelStart}`, baseKey });
      } else {
        results.push({ exactKey: baseKey, baseKey });
      }
    }
  }

  return results;
}

function resolveCalloutFigureIds(calloutText: string, index: FigureLookupIndex): string[] {
  const matchedIds: string[] = [];
  const refKeys = expandCalloutReferenceKeys(calloutText);

  for (const { exactKey, baseKey } of refKeys) {
    const exactHits = index.exactMap.get(exactKey);
    if (exactHits && exactHits.length > 0) {
      appendUniqueIds(matchedIds, exactHits);
      continue;
    }

    const baseExactHits = index.exactMap.get(baseKey);
    if (baseExactHits && baseExactHits.length > 0) {
      appendUniqueIds(matchedIds, baseExactHits);
      continue;
    }

    const baseFallbackHits = index.baseMap.get(baseKey);
    if (baseFallbackHits && baseFallbackHits.length > 0) {
      appendUniqueIds(matchedIds, baseFallbackHits);
    }
  }

  if (matchedIds.length === 0) {
    const fallbackKey = normalizeFallbackLabel(calloutText);
    const fallbackHits = index.fallbackMap.get(fallbackKey);
    if (fallbackHits && fallbackHits.length > 0) {
      appendUniqueIds(matchedIds, fallbackHits);
    }
  }

  return matchedIds;
}

function findFigureCalloutSpans(
  plainText: string,
  index: FigureLookupIndex
): FigureCalloutSpan[] {
  if (!index.hasFigures || !FIGURE_CALLOUT_PREFILTER_RE.test(plainText)) {
    return [];
  }

  const spans: FigureCalloutSpan[] = [];
  FIGURE_CALLOUT_RE.lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = FIGURE_CALLOUT_RE.exec(plainText)) !== null) {
    const figureIds = resolveCalloutFigureIds(match[0], index);
    if (figureIds.length > 0) {
      spans.push({
        start: match.index,
        end: match.index + match[0].length,
        figureIds,
      });
    }
  }

  return spans;
}

function extractMarkdownImagesByLine(
  rawLines: string[],
  mergedFigures: Record<string, DocumentFigure>
): Map<number, string[]> {
  const lineFigureMap = new Map<number, string[]>();
  let inFencedCodeBlock = false;
  let mdImageCount = 0;

  for (let lineIdx = 0; lineIdx < rawLines.length; lineIdx += 1) {
    const rawLine = rawLines[lineIdx];
    if (FENCE_RE.test(rawLine)) {
      inFencedCodeBlock = !inFencedCodeBlock;
      continue;
    }
    if (inFencedCodeBlock || !rawLine.includes('![')) {
      continue;
    }

    MD_IMAGE_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = MD_IMAGE_RE.exec(rawLine)) !== null) {
      const altText = match[1].trim();
      const target = parseMarkdownImageTarget(match[2]);
      if (!target) {
        continue;
      }

      mdImageCount += 1;
      const figId = `md-fig-${mdImageCount}`;
      let label = `Figure ${mdImageCount}`;
      let caption = altText || target.title;

      const altPrefixMatch = altText.match(ALT_FIGURE_PREFIX_RE);
      if (altPrefixMatch) {
        label = altPrefixMatch[1].trim();
        caption = (altPrefixMatch[2]?.trim() || target.title || '').trim();
      }

      mergedFigures[figId] = {
        id: figId,
        label,
        caption,
        imageDataUrlOrBlob: target.url,
      };

      const existing = lineFigureMap.get(lineIdx);
      if (existing) {
        existing.push(figId);
      } else {
        lineFigureMap.set(lineIdx, [figId]);
      }
    }
  }

  return lineFigureMap;
}

function createSentenceSegmenter(): Intl.Segmenter | null {
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    return new Intl.Segmenter('en', { granularity: 'sentence' });
  }
  return null;
}

function stripLineMarkdownStructure(line: string): string {
  let result = line;

  // Strip blockquote markers (including nested `> > `)
  result = result.replace(/^\s*(?:>\s*)+/, '');

  // Strip ATX heading markers (`# `, `## `, etc.) and optional closing `#`s
  if (/^\s*#{1,6}\s+/.test(result)) {
    result = result.replace(/^\s*#{1,6}\s+/, '').replace(/\s+#+\s*$/, '');
  }

  // Strip unordered & ordered list markers (and task list checkboxes)
  result = result.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '');
  result = result.replace(/^\[[ xX]\]\s+/, '');

  // Convert Markdown images `![alt](url)` -> `alt` and links `[label](url)` -> `label`
  result = result.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1');
  result = result.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');

  return result;
}

function isWordChar(ch: string | undefined): boolean {
  return ch !== undefined && /[A-Za-z0-9]/.test(ch);
}

function findClosingDelimiter(
  input: string,
  fromIndex: number,
  delimiter: string,
  requireBoundaryAfter: boolean
): number {
  let idx = fromIndex;
  while (idx < input.length) {
    if (input[idx] === '\\') {
      idx += 2;
      continue;
    }
    if (input.startsWith(delimiter, idx)) {
      const charBefore = idx > 0 ? input[idx - 1] : undefined;
      const charAfter = idx + delimiter.length < input.length ? input[idx + delimiter.length] : undefined;
      // Avoid closing right after whitespace for emphasis markers
      if (delimiter !== '`' && charBefore !== undefined && /\s/.test(charBefore)) {
        idx += 1;
        continue;
      }
      if (requireBoundaryAfter && isWordChar(charAfter)) {
        idx += 1;
        continue;
      }
      return idx;
    }
    idx += 1;
  }
  return -1;
}

function parseInlineMarkdown(input: string): StyledText {
  const chars: string[] = [];
  const bold: boolean[] = [];
  const italic: boolean[] = [];
  const code: boolean[] = [];

  const pushStyled = (text: string, isBold: boolean, isItalic: boolean, isCode: boolean) => {
    for (let i = 0; i < text.length; i += 1) {
      chars.push(text[i]);
      bold.push(isBold);
      italic.push(isItalic);
      code.push(isCode);
    }
  };

  const walk = (segment: string, isBold: boolean, isItalic: boolean) => {
    let i = 0;
    while (i < segment.length) {
      const ch = segment[i];

      // Escaped markdown punctuation
      if (ch === '\\' && i + 1 < segment.length && /[\\`*_{}[\]()#+\-.!>]/.test(segment[i + 1])) {
        pushStyled(segment[i + 1], isBold, isItalic, false);
        i += 2;
        continue;
      }

      // Inline code span: `...`
      if (ch === '`') {
        const closeIdx = findClosingDelimiter(segment, i + 1, '`', false);
        if (closeIdx > i + 1) {
          pushStyled(segment.slice(i + 1, closeIdx), isBold, isItalic, true);
          i = closeIdx + 1;
          continue;
        }
      }

      // Bold + Italic: ***...*** or ___...___
      if (segment.startsWith('***', i) || segment.startsWith('___', i)) {
        const delim = segment.slice(i, i + 3);
        const nextChar = segment[i + 3];
        const prevChar = i > 0 ? segment[i - 1] : undefined;
        const canOpen =
          nextChar !== undefined &&
          !/\s/.test(nextChar) &&
          (delim !== '___' || !isWordChar(prevChar));
        if (canOpen) {
          const closeIdx = findClosingDelimiter(segment, i + 3, delim, delim === '___');
          if (closeIdx > i + 3) {
            walk(segment.slice(i + 3, closeIdx), true, true);
            i = closeIdx + 3;
            continue;
          }
        }
      }

      // Bold: **...** or __...__
      if (segment.startsWith('**', i) || segment.startsWith('__', i)) {
        const delim = segment.slice(i, i + 2);
        const nextChar = segment[i + 2];
        const prevChar = i > 0 ? segment[i - 1] : undefined;
        const canOpen =
          nextChar !== undefined &&
          !/\s/.test(nextChar) &&
          (delim !== '__' || !isWordChar(prevChar));
        if (canOpen) {
          const closeIdx = findClosingDelimiter(segment, i + 2, delim, delim === '__');
          if (closeIdx > i + 2) {
            walk(segment.slice(i + 2, closeIdx), true, isItalic);
            i = closeIdx + 2;
            continue;
          }
        }
      }

      // Italic: *...* or _..._
      if (ch === '*' || ch === '_') {
        const nextChar = segment[i + 1];
        const prevChar = i > 0 ? segment[i - 1] : undefined;
        const canOpen =
          nextChar !== undefined &&
          !/\s/.test(nextChar) &&
          nextChar !== ch &&
          (ch !== '_' || !isWordChar(prevChar));
        if (canOpen) {
          const closeIdx = findClosingDelimiter(segment, i + 1, ch, ch === '_');
          if (closeIdx > i + 1) {
            walk(segment.slice(i + 1, closeIdx), isBold, true);
            i = closeIdx + 1;
            continue;
          }
        }
      }

      pushStyled(ch, isBold, isItalic, false);
      i += 1;
    }
  };

  walk(input, false, false);
  return { text: chars.join(''), bold, italic, code };
}

function endsWithAbbreviation(sentenceText: string): boolean {
  const trimmed = sentenceText.trimEnd();
  if (!trimmed) {
    return false;
  }

  // Extract the final whitespace-delimited token and strip leading opening punctuation
  const match = trimmed.match(/(\S+)$/);
  if (!match) {
    return false;
  }

  const candidate = match[1].replace(/^["'([{\u201C\u2018]+/, '').toLowerCase();
  return ABBREVIATIONS.has(candidate);
}

function segmentSentences(paragraphText: string, segmenter: Intl.Segmenter | null): TextSpan[] {
  const rawSpans: TextSpan[] = [];

  if (segmenter) {
    for (const part of segmenter.segment(paragraphText)) {
      const start = part.index;
      const end = part.index + part.segment.length;
      if (paragraphText.slice(start, end).trim().length > 0) {
        rawSpans.push({ start, end });
      }
    }
  } else {
    // Graceful fallback only if Intl.Segmenter is unavailable
    const regex = /[^.!?]+(?:[.!?]+["')\]]*|$)/g;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(paragraphText)) !== null) {
      if (match[0].trim().length > 0) {
        rawSpans.push({ start: match.index, end: match.index + match[0].length });
      }
    }
  }

  if (rawSpans.length <= 1) {
    return rawSpans;
  }

  // Post-pass stitcher for abbreviations (e.g., Mr., Dr., e.g., i.e., etc., vs., Fig., Figs.)
  const stitched: TextSpan[] = [];
  for (const span of rawSpans) {
    const previous = stitched[stitched.length - 1];
    if (previous && endsWithAbbreviation(paragraphText.slice(previous.start, previous.end))) {
      previous.end = span.end;
    } else {
      stitched.push({ ...span });
    }
  }

  return stitched;
}

function hasMajorityFlag(flags: boolean[], start: number, end: number, text: string): boolean {
  let relevantCount = 0;
  let activeCount = 0;

  for (let i = start; i < end; i += 1) {
    if (/[A-Za-z0-9]/.test(text[i])) {
      relevantCount += 1;
      if (flags[i]) {
        activeCount += 1;
      }
    }
  }

  if (relevantCount > 0) {
    return activeCount * 2 >= relevantCount;
  }

  // Punctuation-only token fallback
  let totalActive = 0;
  for (let i = start; i < end; i += 1) {
    if (flags[i]) {
      totalActive += 1;
    }
  }
  return totalActive * 2 >= end - start;
}

export function tokenizeDocument(
  content: string,
  format: DocumentFormat = 'markdown',
  existingFigures?: Record<string, DocumentFigure>
): TokenizeDocumentResult {
  const normalized = content.replace(/\r\n?/g, '\n');
  const rawLines = normalized.split('\n');
  const parseMarkdown = format === 'markdown';
  const segmenter = createSentenceSegmenter();

  const mergedFigures: Record<string, DocumentFigure> = existingFigures
    ? { ...existingFigures }
    : {};

  // Pre-extract Markdown `![alt](src)` figures so forward & backward `Fig. N` callouts match
  const lineMarkdownFigureMap =
    parseMarkdown && normalized.includes('![')
      ? extractMarkdownImagesByLine(rawLines, mergedFigures)
      : null;

  const figureIndex = buildFigureLookupIndex(mergedFigures);

  const tokens: WordToken[] = [];
  const sentenceStarts: number[] = [];
  const paragraphStarts: number[] = [];
  const paragraphFigureIds: Record<number, string[]> = {};
  const pendingLeadingFigureIds: string[] = [];

  const attachParagraphFigures = (targetParagraphIdx: number, figureIds: readonly string[]) => {
    if (figureIds.length === 0) {
      return;
    }
    const existing = paragraphFigureIds[targetParagraphIdx];
    if (existing) {
      appendUniqueIds(existing, figureIds);
    } else {
      paragraphFigureIds[targetParagraphIdx] = [...figureIds];
    }
  };

  let paragraphIndex = 0;
  let sentenceIndex = 0;
  let inFencedCodeBlock = false;

  for (let lineIdx = 0; lineIdx < rawLines.length; lineIdx += 1) {
    const rawLine = rawLines[lineIdx];

    if (parseMarkdown && FENCE_RE.test(rawLine)) {
      inFencedCodeBlock = !inFencedCodeBlock;
      continue;
    }

    if (parseMarkdown && !inFencedCodeBlock && HR_RE.test(rawLine)) {
      continue;
    }

    const lineInlineFigureIds = lineMarkdownFigureMap?.get(lineIdx) ?? null;

    const cleanedLine =
      parseMarkdown && !inFencedCodeBlock ? stripLineMarkdownStructure(rawLine) : rawLine;

    if (!cleanedLine.trim()) {
      // Standalone image with empty alt text (`![](url)`): attach to preceding or next paragraph
      if (lineInlineFigureIds && lineInlineFigureIds.length > 0) {
        if (paragraphIndex > 0) {
          attachParagraphFigures(paragraphIndex - 1, lineInlineFigureIds);
        } else {
          appendUniqueIds(pendingLeadingFigureIds, lineInlineFigureIds);
        }
      }
      continue;
    }

    const useFastPath = !parseMarkdown || inFencedCodeBlock;
    const styled = useFastPath ? null : parseInlineMarkdown(cleanedLine);
    const plainText = styled ? styled.text : cleanedLine;

    if (!plainText.trim()) {
      if (lineInlineFigureIds && lineInlineFigureIds.length > 0) {
        if (paragraphIndex > 0) {
          attachParagraphFigures(paragraphIndex - 1, lineInlineFigureIds);
        } else {
          appendUniqueIds(pendingLeadingFigureIds, lineInlineFigureIds);
        }
      }
      continue;
    }

    const calloutSpans = findFigureCalloutSpans(plainText, figureIndex);
    const sentenceSpans = segmentSentences(plainText, segmenter);
    let paragraphStartRecorded = false;
    const paragraphLinkedIds: string[] = [];

    if (pendingLeadingFigureIds.length > 0) {
      appendUniqueIds(paragraphLinkedIds, pendingLeadingFigureIds);
      pendingLeadingFigureIds.length = 0;
    }
    if (lineInlineFigureIds && lineInlineFigureIds.length > 0) {
      appendUniqueIds(paragraphLinkedIds, lineInlineFigureIds);
    }

    let calloutCursor = 0;

    for (let spanIdx = 0; spanIdx < sentenceSpans.length; spanIdx += 1) {
      const span = sentenceSpans[spanIdx];
      const sentenceSlice = plainText.slice(span.start, span.end);
      const wordRegex = /\S+/g;
      const sentenceFirstTokenIndex = tokens.length;
      let match: RegExpExecArray | null;

      while ((match = wordRegex.exec(sentenceSlice)) !== null) {
        const wordText = match[0];
        const absStart = span.start + match.index;
        const absEnd = absStart + wordText.length;

        if (!paragraphStartRecorded) {
          paragraphStarts.push(tokens.length);
          paragraphStartRecorded = true;
        }

        let tokenFigureIds: string[] | undefined;
        if (calloutSpans.length > 0) {
          while (
            calloutCursor < calloutSpans.length &&
            calloutSpans[calloutCursor].end <= absStart
          ) {
            calloutCursor += 1;
          }
          for (
            let cIdx = calloutCursor;
            cIdx < calloutSpans.length && calloutSpans[cIdx].start < absEnd;
            cIdx += 1
          ) {
            const callout = calloutSpans[cIdx];
            if (callout.end > absStart) {
              if (!tokenFigureIds) {
                tokenFigureIds = [];
              }
              appendUniqueIds(tokenFigureIds, callout.figureIds);
              appendUniqueIds(paragraphLinkedIds, callout.figureIds);
            }
          }
        }

        const token: WordToken = {
          index: tokens.length,
          text: wordText,
          sentenceIndex,
          paragraphIndex,
          isBold: styled ? hasMajorityFlag(styled.bold, absStart, absEnd, plainText) : false,
          isItalic: styled ? hasMajorityFlag(styled.italic, absStart, absEnd, plainText) : false,
          isCode: inFencedCodeBlock
            ? true
            : styled
              ? hasMajorityFlag(styled.code, absStart, absEnd, plainText)
              : false,
          endsSentence: false,
        };

        if (tokenFigureIds && tokenFigureIds.length > 0) {
          token.figureIds = tokenFigureIds;
        }

        tokens.push(token);
      }

      if (tokens.length > sentenceFirstTokenIndex) {
        sentenceStarts.push(sentenceFirstTokenIndex);
        tokens[tokens.length - 1].endsSentence = true;
        sentenceIndex += 1;
      }
    }

    if (paragraphStartRecorded) {
      if (paragraphLinkedIds.length > 0) {
        attachParagraphFigures(paragraphIndex, paragraphLinkedIds);
      }
      paragraphIndex += 1;
    }
  }

  return {
    tokens,
    sentenceStarts,
    paragraphStarts,
    paragraphFigureIds,
    figures: mergedFigures,
  };
}

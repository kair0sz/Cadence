import type { DocumentFormat, WordToken } from '../types/reader';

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

const FENCE_RE = /^\s*(?:`{3,}|~{3,})/;
const HR_RE = /^\s*(?:-\s*-\s*-[-\s]*|\*\s*\*\s*\*[\*\s]*|_\s*_\s*_[_\s]*)$/;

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

function parseInlineMarkdown(
  input: string,
  forceCode: boolean,
  parseMarkdown: boolean
): StyledText {
  const chars: string[] = [];
  const bold: boolean[] = [];
  const italic: boolean[] = [];
  const code: boolean[] = [];

  if (!parseMarkdown || forceCode) {
    for (let i = 0; i < input.length; i += 1) {
      chars.push(input[i]);
      bold.push(false);
      italic.push(false);
      code.push(forceCode);
    }
    return { text: chars.join(''), bold, italic, code };
  }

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

function segmentSentences(paragraphText: string): TextSpan[] {
  const rawSpans: TextSpan[] = [];

  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    const segmenter = new Intl.Segmenter('en', { granularity: 'sentence' });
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

  // Post-pass stitcher for abbreviations (e.g., Mr., Dr., e.g., i.e., etc., vs.)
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

export function tokenizeDocument(content: string, format: DocumentFormat = 'markdown'): WordToken[] {
  const normalized = content.replace(/\r\n?/g, '\n');
  const rawLines = normalized.split('\n');
  const parseMarkdown = format === 'markdown';

  const tokens: WordToken[] = [];
  let paragraphIndex = 0;
  let sentenceIndex = 0;
  let inFencedCodeBlock = false;

  for (const rawLine of rawLines) {
    if (parseMarkdown && FENCE_RE.test(rawLine)) {
      inFencedCodeBlock = !inFencedCodeBlock;
      continue;
    }

    if (parseMarkdown && !inFencedCodeBlock && HR_RE.test(rawLine)) {
      continue;
    }

    const cleanedLine =
      parseMarkdown && !inFencedCodeBlock ? stripLineMarkdownStructure(rawLine) : rawLine;

    if (!cleanedLine.trim()) {
      continue;
    }

    const styled = parseInlineMarkdown(cleanedLine, inFencedCodeBlock, parseMarkdown);
    if (!styled.text.trim()) {
      continue;
    }

    const sentenceSpans = segmentSentences(styled.text);
    let emittedInParagraph = false;

    for (const span of sentenceSpans) {
      const sentenceSlice = styled.text.slice(span.start, span.end);
      const wordRegex = /\S+/g;
      const sentenceTokens: WordToken[] = [];
      let match: RegExpExecArray | null;

      while ((match = wordRegex.exec(sentenceSlice)) !== null) {
        const wordText = match[0];
        const absStart = span.start + match.index;
        const absEnd = absStart + wordText.length;

        sentenceTokens.push({
          index: tokens.length + sentenceTokens.length,
          text: wordText,
          sentenceIndex,
          paragraphIndex,
          isBold: hasMajorityFlag(styled.bold, absStart, absEnd, styled.text),
          isItalic: hasMajorityFlag(styled.italic, absStart, absEnd, styled.text),
          isCode: hasMajorityFlag(styled.code, absStart, absEnd, styled.text),
          endsSentence: false,
        });
      }

      if (sentenceTokens.length > 0) {
        sentenceTokens[sentenceTokens.length - 1].endsSentence = true;
        tokens.push(...sentenceTokens);
        sentenceIndex += 1;
        emittedInParagraph = true;
      }
    }

    if (emittedInParagraph) {
      paragraphIndex += 1;
    }
  }

  return tokens;
}

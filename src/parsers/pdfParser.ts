import {
  getDocument,
  GlobalWorkerOptions,
  Util,
  type PDFDocumentProxy,
} from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { DocumentFigure } from '../types/reader';
import type {
  DocumentParser,
  NormalizedBox,
  ParsedDocument,
  PdfFigureRegion,
  PdfParseOptions,
} from './types';

let workerConfigured = false;

export function ensurePdfWorker(): void {
  if (!workerConfigured) {
    GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
    workerConfigured = true;
  }
}

export interface LoadedPdfHandle {
  pdf: PDFDocumentProxy;
  destroy: () => Promise<void>;
}

export async function loadPdfDocument(file: File): Promise<LoadedPdfHandle> {
  ensurePdfWorker();
  const data = new Uint8Array(await file.arrayBuffer());
  const loadingTask = getDocument({ data });
  const pdf = await loadingTask.promise;
  return {
    pdf,
    destroy: () => loadingTask.destroy(),
  };
}

function stripPdfExtension(filename: string): string {
  const cleaned = filename.replace(/\.pdf$/i, '').trim();
  return cleaned || 'Untitled PDF';
}

export async function inspectPdfMetadata(
  file: File
): Promise<{ pageCount: number; title: string }> {
  const handle = await loadPdfDocument(file);
  try {
    return {
      pageCount: handle.pdf.numPages,
      title: stripPdfExtension(file.name),
    };
  } finally {
    await handle.destroy();
  }
}

interface PositionedItem {
  str: string;
  x0: number;
  x1: number;
  yCenter: number;
  heightNorm: number;
  fontSizePt: number;
}

interface VisualLine {
  text: string;
  x0: number;
  x1: number;
  yCenter: number;
  heightNorm: number;
}

const DEFAULT_PDF_OPTIONS: PdfParseOptions = {
  stripBackMatter: true,
  autoStripMargins: true,
};

const AUTO_TOP_MARGIN = 0.08;
const AUTO_BOTTOM_MARGIN = 0.92;

// Standalone academic back-matter section headings (optional numbering + optional colon)
const BACK_MATTER_HEADING_RE =
  /^(?:(?:\d+(?:\.\d+)*|[IVXLCDM]+)\.?\s+)?(references|bibliography|works\s+cited|acknowledgements?|funding|conflicts?\s+of\s+interest|competing\s+interests?|author\s+contributions?|supplementary\s+material)s?\s*:?$/i;

const STANDALONE_PAGE_NUMBER_RE =
  /^(?:page\s+\d+(?:\s+of\s+\d+)?|\d{1,4}|[ivxlcdm]{1,6}|[-–—]\s*\d{1,4}\s*[-–—])$/i;

function isPointInsideBox(x: number, y: number, box: NormalizedBox): boolean {
  return x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height;
}

function getMedian(values: number[], fallback: number): number {
  if (values.length === 0) {
    return fallback;
  }
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function clusterItemsIntoLines(items: PositionedItem[]): VisualLine[] {
  if (items.length === 0) {
    return [];
  }

  const medianHeight = getMedian(
    items.map((item) => item.heightNorm),
    0.012
  );
  const yTolerance = Math.max(0.004, medianHeight * 0.55);

  const sortedByY = [...items].sort((a, b) => a.yCenter - b.yCenter || a.x0 - b.x0);
  const clusters: PositionedItem[][] = [];

  for (const item of sortedByY) {
    const lastCluster = clusters[clusters.length - 1];
    if (!lastCluster) {
      clusters.push([item]);
      continue;
    }

    const clusterAvgY =
      lastCluster.reduce((sum, entry) => sum + entry.yCenter, 0) / lastCluster.length;
    if (Math.abs(item.yCenter - clusterAvgY) <= yTolerance) {
      lastCluster.push(item);
    } else {
      clusters.push([item]);
    }
  }

  const lines: VisualLine[] = [];

  for (const cluster of clusters) {
    cluster.sort((a, b) => a.x0 - b.x0);

    let lineText = '';
    let prevX1 = cluster[0].x0;
    let prevStr = '';

    for (let i = 0; i < cluster.length; i += 1) {
      const item = cluster[i];
      const text = item.str;
      if (!text) {
        continue;
      }

      if (i > 0 && lineText.length > 0) {
        const gap = item.x0 - prevX1;
        const spaceThreshold = Math.max(0.0025, item.heightNorm * 0.14);
        const alreadySpaced = /\s$/.test(prevStr) || /^\s/.test(text);
        if (!alreadySpaced && gap > spaceThreshold) {
          lineText += ' ';
        }
      }

      lineText += text;
      prevX1 = Math.max(prevX1, item.x1);
      prevStr = text;
    }

    const cleaned = lineText.replace(/\s+/g, ' ').trim();
    if (!cleaned) {
      continue;
    }

    const yCenter = cluster.reduce((sum, entry) => sum + entry.yCenter, 0) / cluster.length;
    const heightNorm = Math.max(...cluster.map((entry) => entry.heightNorm));
    const x0 = Math.min(...cluster.map((entry) => entry.x0));
    const x1 = Math.max(...cluster.map((entry) => entry.x1));

    lines.push({
      text: cleaned,
      x0,
      x1,
      yCenter,
      heightNorm,
    });
  }

  return lines.sort((a, b) => a.yCenter - b.yCenter);
}

function detectTwoColumnGutter(items: PositionedItem[]): number | null {
  if (items.length < 16) {
    return null;
  }

  let bestGutter: number | null = null;
  let bestScore = -1;

  for (let g = 0.42; g <= 0.58; g += 0.01) {
    let leftCount = 0;
    let rightCount = 0;
    let spanningCount = 0;

    for (const item of items) {
      if (item.x1 <= g + 0.008) {
        leftCount += 1;
      } else if (item.x0 >= g - 0.008) {
        rightCount += 1;
      } else {
        spanningCount += 1;
      }
    }

    if (leftCount < 6 || rightCount < 6) {
      continue;
    }

    const nonSpanningRatio = (leftCount + rightCount) / items.length;
    if (nonSpanningRatio < 0.6) {
      continue;
    }

    // Prefer balanced columns with minimal text crossing the center gutter
    const score = Math.min(leftCount, rightCount) - spanningCount * 1.5;
    if (score > bestScore) {
      bestScore = score;
      bestGutter = g;
    }
  }

  return bestGutter;
}

function orderPageItemsIntoColumnBands(items: PositionedItem[]): VisualLine[][] {
  if (items.length === 0) {
    return [];
  }

  const gutter = detectTwoColumnGutter(items);
  if (gutter === null) {
    const lines = clusterItemsIntoLines(items);
    return lines.length > 0 ? [lines] : [];
  }

  const spanningItems: PositionedItem[] = [];
  const columnItems: PositionedItem[] = [];

  for (const item of items) {
    if (item.x0 < gutter - 0.01 && item.x1 > gutter + 0.01) {
      spanningItems.push(item);
    } else {
      columnItems.push(item);
    }
  }

  const spanningLines = clusterItemsIntoLines(spanningItems);
  const bands: VisualLine[][] = [];

  let cursorY = -1;

  const flushTwoColumnSlice = (minY: number, maxY: number) => {
    const sliceItems = columnItems.filter(
      (item) => item.yCenter > minY && item.yCenter <= maxY
    );
    if (sliceItems.length === 0) {
      return;
    }

    const leftItems = sliceItems.filter((item) => (item.x0 + item.x1) / 2 < gutter);
    const rightItems = sliceItems.filter((item) => (item.x0 + item.x1) / 2 >= gutter);

    const leftLines = clusterItemsIntoLines(leftItems);
    const rightLines = clusterItemsIntoLines(rightItems);

    if (leftLines.length > 0) {
      bands.push(leftLines);
    }
    if (rightLines.length > 0) {
      bands.push(rightLines);
    }
  };

  for (const spanLine of spanningLines) {
    const bandTop = spanLine.yCenter - spanLine.heightNorm * 0.7;
    flushTwoColumnSlice(cursorY, bandTop);
    bands.push([spanLine]);
    cursorY = spanLine.yCenter + spanLine.heightNorm * 0.7;
  }

  flushTwoColumnSlice(cursorY, 2);

  return bands;
}

function joinLineWithDehyphenation(accumulated: string, nextLineText: string): string {
  if (!accumulated) {
    return nextLineText;
  }

  // De-hyphenate wrapped words (`word-\nwrap` -> `wordwrap`)
  if (/[A-Za-z][-\u00AD\u2010]$/.test(accumulated) && /^[a-z]/.test(nextLineText)) {
    return accumulated.slice(0, -1) + nextLineText;
  }

  // Keep explicit hyphen before capitalized compound terms without extra space (`non-\nEuclidean`)
  if (/[A-Za-z]-$/.test(accumulated) && /^[A-Z0-9]/.test(nextLineText)) {
    return accumulated + nextLineText;
  }

  return `${accumulated} ${nextLineText}`;
}

interface BackMatterContext {
  pageNumber: number;
  totalPages: number;
  priorBodyWordCount: number;
}

function countLineWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) {
    return 0;
  }
  return trimmed.split(/\s+/).length;
}

export function isStandaloneBackMatterHeading(
  lines: VisualLine[],
  lineIndex: number,
  medianSpacing: number,
  medianHeight: number,
  currentParagraph: string,
  context: BackMatterContext
): boolean {
  const line = lines[lineIndex];
  const trimmed = line.text.trim();

  // Back-matter headings are short standalone section labels, never long prose lines
  if (!trimmed || trimmed.length > 52 || !BACK_MATTER_HEADING_RE.test(trimmed)) {
    return false;
  }

  // Never truncate in the opening page / abstract header area of a multi-page paper
  if (context.totalPages > 1) {
    if (context.pageNumber <= 1) {
      return false;
    }
    // Require meaningful body text before stopping on back-matter
    if (context.priorBodyWordCount < 60 && context.pageNumber <= Math.floor(context.totalPages * 0.4)) {
      return false;
    }
  } else {
    // Single-page PDF: only allow back-matter well below the opening abstract/header area
    if (line.yCenter < 0.5 || context.priorBodyWordCount < 80) {
      return false;
    }
  }

  // Reject matches embedded inside a wrapped prose paragraph
  if (lineIndex > 0 && currentParagraph.trim().length > 0) {
    const prevLine = lines[lineIndex - 1];
    const verticalGap = line.yCenter - prevLine.yCenter;
    const prevEndsTerminally = /[.!?:]["')\]]*$/.test(prevLine.text.trim());
    const hasHeadingGap = verticalGap > medianSpacing * 1.28;
    const isLargerThanBody = line.heightNorm > medianHeight * 1.08;
    const isAllCapsHeading =
      trimmed === trimmed.toUpperCase() && /[A-Z]/.test(trimmed);

    if (!prevEndsTerminally && !hasHeadingGap && !isLargerThanBody && !isAllCapsHeading) {
      return false;
    }
  }

  // Reject lowercase inline fragment continuing directly into the next prose line
  if (lineIndex + 1 < lines.length) {
    const nextLine = lines[lineIndex + 1];
    const nextGap = nextLine.yCenter - line.yCenter;
    const isTightContinuation = nextGap <= medianSpacing * 1.25;
    const isAllLowercase = trimmed === trimmed.toLowerCase();
    const nextStartsLowercase = /^[a-z]/.test(nextLine.text.trim());
    if (isTightContinuation && (isAllLowercase || nextStartsLowercase)) {
      return false;
    }
  }

  return true;
}

function linesToParagraphs(
  lines: VisualLine[],
  stripBackMatter: boolean,
  pageNumber: number,
  totalPages: number,
  priorBodyWordCount: number
): { paragraphs: string[]; hitBackMatter: boolean; addedWords: number } {
  if (lines.length === 0) {
    return { paragraphs: [], hitBackMatter: false, addedWords: 0 };
  }

  const spacings: number[] = [];
  for (let i = 1; i < lines.length; i += 1) {
    const diff = lines[i].yCenter - lines[i - 1].yCenter;
    if (diff > 0.002 && diff < 0.08) {
      spacings.push(diff);
    }
  }

  const medianSpacing = getMedian(spacings, lines[0].heightNorm * 1.35);
  const medianHeight = getMedian(
    lines.map((line) => line.heightNorm),
    lines[0].heightNorm
  );
  const columnLeftX = Math.min(...lines.map((line) => line.x0));
  const columnWidth = Math.max(...lines.map((line) => line.x1)) - columnLeftX;

  const paragraphs: string[] = [];
  let currentParagraph = '';
  let addedWords = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];

    // Check for standalone academic back-matter section headings before merging into prose
    if (
      stripBackMatter &&
      isStandaloneBackMatterHeading(lines, i, medianSpacing, medianHeight, currentParagraph, {
        pageNumber,
        totalPages,
        priorBodyWordCount: priorBodyWordCount + addedWords,
      })
    ) {
      if (currentParagraph.trim()) {
        paragraphs.push(currentParagraph.trim());
      }
      return { paragraphs, hitBackMatter: true, addedWords };
    }

    if (!currentParagraph) {
      currentParagraph = line.text;
      addedWords += countLineWords(line.text);
      continue;
    }

    const prevLine = lines[i - 1];
    const verticalGap = line.yCenter - prevLine.yCenter;
    const isLargeGap = verticalGap > medianSpacing * 1.48;
    const prevEndsSentence = /[.!?:]["')\]]*$/.test(prevLine.text);
    const isIndentedNewParagraph =
      prevEndsSentence && line.x0 - columnLeftX > Math.max(0.014, columnWidth * 0.04);
    const prevWasShortHeading =
      prevLine.text.length < 72 &&
      !/[-,;]$/.test(prevLine.text) &&
      prevLine.x1 - prevLine.x0 < columnWidth * 0.65 &&
      verticalGap > medianSpacing * 1.15;

    if (isLargeGap || isIndentedNewParagraph || prevWasShortHeading) {
      paragraphs.push(currentParagraph.trim());
      currentParagraph = line.text;
    } else {
      currentParagraph = joinLineWithDehyphenation(currentParagraph, line.text);
    }

    addedWords += countLineWords(line.text);
  }

  if (currentParagraph.trim()) {
    paragraphs.push(currentParagraph.trim());
  }

  return { paragraphs, hitBackMatter: false, addedWords };
}

async function extractCroppedFigures(
  pdf: PDFDocumentProxy,
  regions: PdfFigureRegion[],
  excludedPageSet: ReadonlySet<number>
): Promise<Record<string, DocumentFigure>> {
  const figures: Record<string, DocumentFigure> = {};
  if (regions.length === 0) {
    return figures;
  }

  // Group regions by pageNumber so each non-excluded page is rendered only once
  const regionsByPage = new Map<number, PdfFigureRegion[]>();
  for (const region of regions) {
    if (
      region.pageNumber < 1 ||
      region.pageNumber > pdf.numPages ||
      excludedPageSet.has(region.pageNumber)
    ) {
      continue;
    }
    const existing = regionsByPage.get(region.pageNumber);
    if (existing) {
      existing.push(region);
    } else {
      regionsByPage.set(region.pageNumber, [region]);
    }
  }

  for (const [pageNumber, pageRegions] of regionsByPage.entries()) {
    const page = await pdf.getPage(pageNumber);
    const baseViewport = page.getViewport({ scale: 1 });

    // Render at 2.25x scale (within 2x-2.5x target), clamped safely for very large pages
    const maxCanvasDim = 4096;
    const scale = Math.min(
      2.25,
      maxCanvasDim / Math.max(baseViewport.width, baseViewport.height, 1)
    );
    const viewport = page.getViewport({ scale: Math.max(1, scale) });

    const pageCanvas = document.createElement('canvas');
    pageCanvas.width = Math.max(1, Math.round(viewport.width));
    pageCanvas.height = Math.max(1, Math.round(viewport.height));

    const pageCtx = pageCanvas.getContext('2d');
    if (!pageCtx) {
      page.cleanup();
      continue;
    }

    await page.render({ canvas: pageCanvas, canvasContext: pageCtx, viewport }).promise;

    for (const region of pageRegions) {
      const clampedX = Math.min(1, Math.max(0, region.box.x));
      const clampedY = Math.min(1, Math.max(0, region.box.y));
      const clampedW = Math.min(1 - clampedX, Math.max(0.01, region.box.width));
      const clampedH = Math.min(1 - clampedY, Math.max(0.01, region.box.height));

      const sx = Math.round(clampedX * pageCanvas.width);
      const sy = Math.round(clampedY * pageCanvas.height);
      const sw = Math.max(1, Math.round(clampedW * pageCanvas.width));
      const sh = Math.max(1, Math.round(clampedH * pageCanvas.height));

      const cropCanvas = document.createElement('canvas');
      cropCanvas.width = sw;
      cropCanvas.height = sh;

      const cropCtx = cropCanvas.getContext('2d');
      if (!cropCtx) {
        continue;
      }

      cropCtx.drawImage(pageCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
      const pngDataUrl = cropCanvas.toDataURL('image/png');

      figures[region.id] = {
        id: region.id,
        label: region.label.trim() || 'Figure',
        caption: region.caption?.trim() ?? '',
        imageDataUrlOrBlob: pngDataUrl,
        ...(region.rotation ? { rotation: region.rotation } : {}),
        ...(region.hidden ? { hidden: true } : {}),
      };
    }

    page.cleanup();
  }

  return figures;
}

export const pdfParser: DocumentParser<PdfParseOptions> = {
  extensions: ['.pdf'],

  async parse(file: File, options?: PdfParseOptions): Promise<ParsedDocument> {
    const resolvedOptions: PdfParseOptions = {
      ...DEFAULT_PDF_OPTIONS,
      ...options,
    };

    const pageCutoffs = resolvedOptions.pageCutoffs ?? {};
    const excludedPageSet = new Set(
      (resolvedOptions.excludedPages ?? []).filter(
        (pageNum) => Number.isInteger(pageNum) && pageNum >= 1
      )
    );
    const figureRegions = resolvedOptions.figureRegions ?? [];

    const handle = await loadPdfDocument(file);
    const { pdf } = handle;

    try {
      let includedPagesCount = 0;
      for (let pageNum = 1; pageNum <= pdf.numPages; pageNum += 1) {
        if (!excludedPageSet.has(pageNum)) {
          includedPagesCount += 1;
        }
      }
      if (includedPagesCount === 0) {
        throw new Error(
          'All pages in this PDF are excluded. Restore at least one page in Crop / Inspect Pages before importing.'
        );
      }

      const allParagraphs: string[] = [];
      let totalBodyWords = 0;
      let stopForBackMatter = false;

      for (let pageNum = 1; pageNum <= pdf.numPages; pageNum += 1) {
        if (stopForBackMatter) {
          break;
        }

        if (excludedPageSet.has(pageNum)) {
          continue;
        }

        const pageOverride = pageCutoffs[pageNum];
        const effectiveTopCutoff =
          pageOverride?.topCutoffRatio !== undefined
            ? pageOverride.topCutoffRatio
            : resolvedOptions.topCutoffRatio !== undefined
              ? resolvedOptions.topCutoffRatio
              : resolvedOptions.autoStripMargins
                ? AUTO_TOP_MARGIN
                : 0;

        const effectiveBottomCutoff =
          pageOverride?.bottomCutoffRatio !== undefined
            ? pageOverride.bottomCutoffRatio
            : resolvedOptions.bottomCutoffRatio !== undefined
              ? resolvedOptions.bottomCutoffRatio
              : resolvedOptions.autoStripMargins
                ? AUTO_BOTTOM_MARGIN
                : 1;

        const pageHasCustomCutoffs =
          pageOverride?.topCutoffRatio !== undefined ||
          pageOverride?.bottomCutoffRatio !== undefined ||
          resolvedOptions.topCutoffRatio !== undefined ||
          resolvedOptions.bottomCutoffRatio !== undefined;

        const page = await pdf.getPage(pageNum);
        const viewport = page.getViewport({ scale: 1 });
        const textContent = await page.getTextContent();
        const pageFigureBoxes = figureRegions
          .filter((region) => region.pageNumber === pageNum)
          .map((region) => region.box);

        const positionedItems: PositionedItem[] = [];

        for (const rawItem of textContent.items) {
          if (!('str' in rawItem) || !rawItem.str || !rawItem.str.trim()) {
            continue;
          }

          const tx = Util.transform(viewport.transform, rawItem.transform);
          const fontSizePt = Math.hypot(tx[2], tx[3]) || rawItem.height || 10;
          const x0 = tx[4] / viewport.width;
          const itemWidthPx = Math.max(0, rawItem.width * viewport.scale);
          const x1 = (tx[4] + itemWidthPx) / viewport.width;
          const yCenter = (tx[5] - fontSizePt * 0.35) / viewport.height;
          const heightNorm = fontSizePt / viewport.height;

          // Exclude items outside top/bottom header & footer cutoff bounds
          if (yCenter < effectiveTopCutoff || yCenter > effectiveBottomCutoff) {
            continue;
          }

          // Exclude noisy chart/diagram labels inside user-selected figure boxes
          const xCenter = (x0 + x1) / 2;
          if (pageFigureBoxes.some((box) => isPointInsideBox(xCenter, yCenter, box))) {
            continue;
          }

          positionedItems.push({
            str: rawItem.str,
            x0,
            x1,
            yCenter,
            heightNorm,
            fontSizePt,
          });
        }

        page.cleanup();

        const columnBands = orderPageItemsIntoColumnBands(positionedItems);

        for (const bandLines of columnBands) {
          // Strip standalone page numbers near top/bottom edge when autoStripMargins is active
          const filteredLines =
            resolvedOptions.autoStripMargins && !pageHasCustomCutoffs
              ? bandLines.filter((line) => {
                  const isNearEdge = line.yCenter < 0.13 || line.yCenter > 0.87;
                  return !(isNearEdge && STANDALONE_PAGE_NUMBER_RE.test(line.text));
                })
              : bandLines;

          const { paragraphs, hitBackMatter, addedWords } = linesToParagraphs(
            filteredLines,
            resolvedOptions.stripBackMatter,
            pageNum,
            pdf.numPages,
            totalBodyWords
          );

          for (const para of paragraphs) {
            allParagraphs.push(para);
          }
          totalBodyWords += addedWords;

          if (hitBackMatter) {
            stopForBackMatter = true;
            break;
          }
        }
      }

      const figures = await extractCroppedFigures(pdf, figureRegions, excludedPageSet);

      return {
        title: stripPdfExtension(file.name),
        content: allParagraphs.join('\n\n'),
        format: 'plain',
        figures,
      };
    } finally {
      await handle.destroy();
    }
  },
};

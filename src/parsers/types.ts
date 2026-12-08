import type {
  DocumentFigure,
  DocumentFormat,
  FigureRotation,
  PdfPageCutoffsMap,
} from '../types/reader';

export interface NormalizedBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PdfFigureRegion {
  id: string;
  label: string;
  caption?: string;
  pageNumber: number;
  box: NormalizedBox;
  rotation?: FigureRotation;
  hidden?: boolean;
}

export interface PdfParseOptions {
  stripBackMatter: boolean;
  autoStripMargins: boolean;
  topCutoffRatio?: number;
  bottomCutoffRatio?: number;
  pageCutoffs?: PdfPageCutoffsMap;
  excludedPages?: number[];
  figureRegions?: PdfFigureRegion[];
}

export interface ParsedDocument {
  title: string;
  content: string;
  format: DocumentFormat;
  figures?: Record<string, DocumentFigure>;
}

export interface DocumentParser<TOptions = unknown> {
  extensions: string[];
  parse(file: File, options?: TOptions): Promise<ParsedDocument>;
}

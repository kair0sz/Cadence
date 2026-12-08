export type DocumentFormat = 'plain' | 'markdown';

export interface WordToken {
  index: number;
  text: string;
  sentenceIndex: number;
  paragraphIndex: number;
  isBold: boolean;
  isItalic: boolean;
  isCode: boolean;
  endsSentence: boolean;
  figureIds?: string[];
}

export type DisplayMode =
  | '1-word'
  | '3-words'
  | '1-sentence'
  | '3-sentences'
  | '1-paragraph'
  | 'full-page';

export type FigureRotation = 0 | 90 | 180 | 270;

export type FontSize = 'small' | 'medium' | 'large';

export type FontFamily = 'sans' | 'serif' | 'atkinson';

export type ThemeMode = 'light' | 'dark' | 'sepia';

export type KeybindingAction =
  | 'playPause'
  | 'nextChunk'
  | 'prevChunk'
  | 'speedUp'
  | 'speedDown'
  | 'exit';

export type Keybindings = Record<KeybindingAction, string>;

export interface ReaderSettings {
  displayMode: DisplayMode;
  singleLineMode: boolean;
  dimSurroundingLines: boolean;
  dimIntensity: number;
  showLinkedFigures: boolean;
  pacerEnabled: boolean;
  keepHighlightOffOnPlay: boolean;
  autoAdvance: boolean;
  wpm: number;
  fontSize: FontSize;
  fontFamily: FontFamily;
  theme: ThemeMode;
  keybindings: Keybindings;
}

export interface DocumentFigure {
  id: string;
  label: string;
  caption: string;
  imageDataUrlOrBlob: string | Blob;
  rotation?: FigureRotation;
  hidden?: boolean;
}

export interface PdfPageCutoff {
  topCutoffRatio?: number;
  bottomCutoffRatio?: number;
}

export type PdfPageCutoffsMap = Record<number, PdfPageCutoff>;

export interface DocumentBoundaries {
  sentenceStarts: number[];
  paragraphStarts: number[];
}

export interface TokenizedDocument extends DocumentBoundaries {
  tokens: WordToken[];
  paragraphFigureIds: Record<number, string[]>;
}

export interface StoredDocument extends TokenizedDocument {
  id: string;
  title: string;
  content: string;
  format: DocumentFormat;
  figures: Record<string, DocumentFigure>;
  updatedAt: number;
}

export interface ChunkRange {
  startWordIndex: number;
  endWordIndex: number;
}

export interface ActiveChunk {
  chunkIndex: number;
  totalChunks: number;
  startWordIndex: number;
  endWordIndex: number;
  tokens: WordToken[];
}

export const WPM_MIN = 100;
export const WPM_MAX = 600;
export const WPM_STEP = 25;

export const DIM_INTENSITY_MIN = 0;
export const DIM_INTENSITY_MAX = 85;
export const DIM_INTENSITY_STEP = 5;

export const DEFAULT_KEYBINDINGS: Keybindings = {
  playPause: 'Space',
  nextChunk: 'ArrowRight',
  prevChunk: 'ArrowLeft',
  speedUp: 'ArrowUp',
  speedDown: 'ArrowDown',
  exit: 'Escape',
};

export const DEFAULT_READER_SETTINGS: ReaderSettings = {
  displayMode: '1-sentence',
  singleLineMode: true,
  dimSurroundingLines: true,
  dimIntensity: 55,
  showLinkedFigures: true,
  pacerEnabled: true,
  keepHighlightOffOnPlay: false,
  autoAdvance: true,
  wpm: 250,
  fontSize: 'medium',
  fontFamily: 'atkinson',
  theme: 'light',
  keybindings: DEFAULT_KEYBINDINGS,
};

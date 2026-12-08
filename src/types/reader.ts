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
}

export type DisplayMode =
  | '1-word'
  | '3-words'
  | '1-sentence'
  | '3-sentences'
  | '1-paragraph';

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
  pacerEnabled: boolean;
  keepHighlightOffOnPlay: boolean;
  autoAdvance: boolean;
  wpm: number;
  fontSize: FontSize;
  fontFamily: FontFamily;
  theme: ThemeMode;
  keybindings: Keybindings;
}

export interface StoredDocument {
  title: string;
  content: string;
  format: DocumentFormat;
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
  pacerEnabled: true,
  keepHighlightOffOnPlay: false,
  autoAdvance: true,
  wpm: 250,
  fontSize: 'medium',
  fontFamily: 'atkinson',
  theme: 'light',
  keybindings: DEFAULT_KEYBINDINGS,
};

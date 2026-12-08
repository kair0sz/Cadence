import {
  DEFAULT_KEYBINDINGS,
  DEFAULT_READER_SETTINGS,
  WPM_MAX,
  WPM_MIN,
  WPM_STEP,
  type DisplayMode,
  type FontFamily,
  type FontSize,
  type Keybindings,
  type ReaderSettings,
  type StoredDocument,
  type ThemeMode,
} from '../types/reader';

export interface StorageBackend {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const STORAGE_KEYS = {
  documentText: 'cadence:documentText',
  readerSettings: 'cadence:readerSettings',
  currentWordIndex: 'cadence:currentWordIndex',
} as const;

const browserLocalStorageBackend: StorageBackend = {
  getItem(key: string): string | null {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  setItem(key: string, value: string): void {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // Ignore quota or privacy mode errors gracefully
    }
  },
  removeItem(key: string): void {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // Ignore storage errors gracefully
    }
  },
};

const VALID_DISPLAY_MODES: ReadonlySet<DisplayMode> = new Set([
  '1-word',
  '3-words',
  '1-sentence',
  '3-sentences',
  '1-paragraph',
]);
const VALID_FONT_SIZES: ReadonlySet<FontSize> = new Set(['small', 'medium', 'large']);
const VALID_FONT_FAMILIES: ReadonlySet<FontFamily> = new Set(['sans', 'serif', 'atkinson']);
const VALID_THEMES: ReadonlySet<ThemeMode> = new Set(['light', 'dark', 'sepia']);

function clampWpm(value: unknown): number {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return DEFAULT_READER_SETTINGS.wpm;
  }
  const snapped = Math.round(value / WPM_STEP) * WPM_STEP;
  return Math.min(WPM_MAX, Math.max(WPM_MIN, snapped));
}

function sanitizeKeybindings(raw: unknown): Keybindings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_KEYBINDINGS };
  }
  const record = raw as Record<string, unknown>;
  return {
    playPause:
      typeof record.playPause === 'string' && record.playPause
        ? record.playPause
        : DEFAULT_KEYBINDINGS.playPause,
    nextChunk:
      typeof record.nextChunk === 'string' && record.nextChunk
        ? record.nextChunk
        : DEFAULT_KEYBINDINGS.nextChunk,
    prevChunk:
      typeof record.prevChunk === 'string' && record.prevChunk
        ? record.prevChunk
        : DEFAULT_KEYBINDINGS.prevChunk,
    speedUp:
      typeof record.speedUp === 'string' && record.speedUp
        ? record.speedUp
        : DEFAULT_KEYBINDINGS.speedUp,
    speedDown:
      typeof record.speedDown === 'string' && record.speedDown
        ? record.speedDown
        : DEFAULT_KEYBINDINGS.speedDown,
    exit:
      typeof record.exit === 'string' && record.exit ? record.exit : DEFAULT_KEYBINDINGS.exit,
  };
}

class ReaderStorage {
  private backend: StorageBackend;
  private wordIndexTimer: number | null = null;
  private pendingWordIndex: number | null = null;

  constructor(backend: StorageBackend) {
    this.backend = backend;
  }

  // Swappable adapter hook for future Tauri filesystem or IndexedDB persistence
  setBackend(backend: StorageBackend): void {
    this.backend = backend;
  }

  loadDocument(): StoredDocument | null {
    const raw = this.backend.getItem(STORAGE_KEYS.documentText);
    if (!raw) {
      return null;
    }

    try {
      const parsed = JSON.parse(raw) as Partial<StoredDocument>;
      if (typeof parsed.content !== 'string' || !parsed.content.trim()) {
        return null;
      }
      return {
        title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title : 'Pasted Text',
        content: parsed.content,
        format: parsed.format === 'plain' ? 'plain' : 'markdown',
        updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
      };
    } catch {
      return null;
    }
  }

  saveDocument(doc: StoredDocument): void {
    this.backend.setItem(STORAGE_KEYS.documentText, JSON.stringify(doc));
  }

  clearDocument(): void {
    this.backend.removeItem(STORAGE_KEYS.documentText);
    this.clearWordIndex();
  }

  loadSettings(): ReaderSettings {
    const raw = this.backend.getItem(STORAGE_KEYS.readerSettings);
    if (!raw) {
      return { ...DEFAULT_READER_SETTINGS, keybindings: { ...DEFAULT_KEYBINDINGS } };
    }

    try {
      const parsed = JSON.parse(raw) as Partial<ReaderSettings>;
      return {
        displayMode:
          parsed.displayMode && VALID_DISPLAY_MODES.has(parsed.displayMode)
            ? parsed.displayMode
            : DEFAULT_READER_SETTINGS.displayMode,
        singleLineMode:
          typeof parsed.singleLineMode === 'boolean'
            ? parsed.singleLineMode
            : DEFAULT_READER_SETTINGS.singleLineMode,
        pacerEnabled:
          typeof parsed.pacerEnabled === 'boolean'
            ? parsed.pacerEnabled
            : DEFAULT_READER_SETTINGS.pacerEnabled,
        keepHighlightOffOnPlay:
          typeof parsed.keepHighlightOffOnPlay === 'boolean'
            ? parsed.keepHighlightOffOnPlay
            : DEFAULT_READER_SETTINGS.keepHighlightOffOnPlay,
        autoAdvance:
          typeof parsed.autoAdvance === 'boolean'
            ? parsed.autoAdvance
            : DEFAULT_READER_SETTINGS.autoAdvance,
        wpm: clampWpm(parsed.wpm),
        fontSize:
          parsed.fontSize && VALID_FONT_SIZES.has(parsed.fontSize)
            ? parsed.fontSize
            : DEFAULT_READER_SETTINGS.fontSize,
        fontFamily:
          parsed.fontFamily && VALID_FONT_FAMILIES.has(parsed.fontFamily)
            ? parsed.fontFamily
            : DEFAULT_READER_SETTINGS.fontFamily,
        theme:
          parsed.theme && VALID_THEMES.has(parsed.theme)
            ? parsed.theme
            : DEFAULT_READER_SETTINGS.theme,
        keybindings: sanitizeKeybindings(parsed.keybindings),
      };
    } catch {
      return { ...DEFAULT_READER_SETTINGS, keybindings: { ...DEFAULT_KEYBINDINGS } };
    }
  }

  saveSettings(settings: ReaderSettings): void {
    this.backend.setItem(STORAGE_KEYS.readerSettings, JSON.stringify(settings));
  }

  loadWordIndex(): number {
    const raw = this.backend.getItem(STORAGE_KEYS.currentWordIndex);
    if (!raw) {
      return 0;
    }
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
  }

  scheduleWordIndexSave(wordIndex: number, delayMs = 600): void {
    this.pendingWordIndex = Math.max(0, Math.floor(wordIndex));
    if (this.wordIndexTimer !== null) {
      window.clearTimeout(this.wordIndexTimer);
    }
    this.wordIndexTimer = window.setTimeout(() => {
      this.flushWordIndex();
    }, delayMs);
  }

  saveWordIndexImmediate(wordIndex: number): void {
    if (this.wordIndexTimer !== null) {
      window.clearTimeout(this.wordIndexTimer);
      this.wordIndexTimer = null;
    }
    const safeIndex = Math.max(0, Math.floor(wordIndex));
    this.pendingWordIndex = null;
    this.backend.setItem(STORAGE_KEYS.currentWordIndex, String(safeIndex));
  }

  flushWordIndex(): void {
    if (this.wordIndexTimer !== null) {
      window.clearTimeout(this.wordIndexTimer);
      this.wordIndexTimer = null;
    }
    if (this.pendingWordIndex !== null) {
      const value = this.pendingWordIndex;
      this.pendingWordIndex = null;
      this.backend.setItem(STORAGE_KEYS.currentWordIndex, String(value));
    }
  }

  clearWordIndex(): void {
    if (this.wordIndexTimer !== null) {
      window.clearTimeout(this.wordIndexTimer);
      this.wordIndexTimer = null;
    }
    this.pendingWordIndex = null;
    this.backend.removeItem(STORAGE_KEYS.currentWordIndex);
  }
}

export const readerStorage = new ReaderStorage(browserLocalStorageBackend);

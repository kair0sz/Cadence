import {
  DEFAULT_KEYBINDINGS,
  DEFAULT_READER_SETTINGS,
  DIM_INTENSITY_MAX,
  DIM_INTENSITY_MIN,
  DIM_INTENSITY_STEP,
  WPM_MAX,
  WPM_MIN,
  WPM_STEP,
  type DisplayMode,
  type DocumentFigure,
  type FigureRotation,
  type FontFamily,
  type FontSize,
  type Keybindings,
  type ReaderSettings,
  type StoredDocument,
  type ThemeMode,
} from '../types/reader';
import { tokenizeDocument } from './tokenizer';

export interface StorageBackend {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface DocumentStorageBackend {
  getDocument(key: string): Promise<StoredDocument | null>;
  setDocument(key: string, value: StoredDocument): Promise<void>;
  deleteDocument(key: string): Promise<void>;
}

const STORAGE_KEYS = {
  legacyDocumentText: 'cadence:documentText',
  readerSettings: 'cadence:readerSettings',
  currentWordIndex: 'cadence:currentWordIndex',
} as const;

const IDB_CONFIG = {
  dbName: 'cadence-storage',
  version: 1,
  storeName: 'documents',
  activeDocumentKey: 'activeDocument',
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

function createIndexedDbDocumentBackend(): DocumentStorageBackend {
  let dbPromise: Promise<IDBDatabase> | null = null;
  const memoryFallback = new Map<string, StoredDocument>();

  const isIndexedDbAvailable = (): boolean =>
    typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';

  const openDb = (): Promise<IDBDatabase> => {
    if (dbPromise) {
      return dbPromise;
    }

    dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      try {
        const request = window.indexedDB.open(IDB_CONFIG.dbName, IDB_CONFIG.version);

        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(IDB_CONFIG.storeName)) {
            db.createObjectStore(IDB_CONFIG.storeName);
          }
        };

        request.onsuccess = () => {
          resolve(request.result);
        };

        request.onerror = () => {
          dbPromise = null;
          reject(request.error ?? new Error('Failed to open IndexedDB'));
        };
      } catch (error) {
        dbPromise = null;
        reject(error);
      }
    });

    return dbPromise;
  };

  return {
    async getDocument(key: string): Promise<StoredDocument | null> {
      if (!isIndexedDbAvailable()) {
        return memoryFallback.get(key) ?? null;
      }

      try {
        const db = await openDb();
        return await new Promise<StoredDocument | null>((resolve, reject) => {
          const tx = db.transaction(IDB_CONFIG.storeName, 'readonly');
          const store = tx.objectStore(IDB_CONFIG.storeName);
          const req = store.get(key);

          req.onsuccess = () => {
            resolve((req.result as StoredDocument | undefined) ?? null);
          };
          req.onerror = () => {
            reject(req.error ?? new Error('Failed to read document from IndexedDB'));
          };
        });
      } catch {
        return memoryFallback.get(key) ?? null;
      }
    },

    async setDocument(key: string, value: StoredDocument): Promise<void> {
      if (!isIndexedDbAvailable()) {
        memoryFallback.set(key, value);
        return;
      }

      try {
        const db = await openDb();
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(IDB_CONFIG.storeName, 'readwrite');
          const store = tx.objectStore(IDB_CONFIG.storeName);
          store.put(value, key);

          tx.oncomplete = () => resolve();
          tx.onerror = () =>
            reject(tx.error ?? new Error('Failed to write document to IndexedDB'));
          tx.onabort = () =>
            reject(tx.error ?? new Error('IndexedDB document write aborted'));
        });
      } catch {
        memoryFallback.set(key, value);
      }
    },

    async deleteDocument(key: string): Promise<void> {
      memoryFallback.delete(key);
      if (!isIndexedDbAvailable()) {
        return;
      }

      try {
        const db = await openDb();
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(IDB_CONFIG.storeName, 'readwrite');
          const store = tx.objectStore(IDB_CONFIG.storeName);
          store.delete(key);

          tx.oncomplete = () => resolve();
          tx.onerror = () =>
            reject(tx.error ?? new Error('Failed to delete document from IndexedDB'));
          tx.onabort = () =>
            reject(tx.error ?? new Error('IndexedDB document delete aborted'));
        });
      } catch {
        // Ignore deletion errors gracefully
      }
    },
  };
}

const VALID_DISPLAY_MODES: ReadonlySet<DisplayMode> = new Set([
  '1-word',
  '3-words',
  '1-sentence',
  '3-sentences',
  '1-paragraph',
  'full-page',
]);
const VALID_FONT_SIZES: ReadonlySet<FontSize> = new Set(['small', 'medium', 'large']);
const VALID_FONT_FAMILIES: ReadonlySet<FontFamily> = new Set(['sans', 'serif', 'atkinson']);
const VALID_THEMES: ReadonlySet<ThemeMode> = new Set(['light', 'dark', 'sepia']);
const VALID_ROTATIONS: ReadonlySet<FigureRotation> = new Set([0, 90, 180, 270]);

function clampWpm(value: unknown): number {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return DEFAULT_READER_SETTINGS.wpm;
  }
  const snapped = Math.round(value / WPM_STEP) * WPM_STEP;
  return Math.min(WPM_MAX, Math.max(WPM_MIN, snapped));
}

function clampDimIntensity(value: unknown): number {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return DEFAULT_READER_SETTINGS.dimIntensity;
  }
  const snapped = Math.round(value / DIM_INTENSITY_STEP) * DIM_INTENSITY_STEP;
  return Math.min(DIM_INTENSITY_MAX, Math.max(DIM_INTENSITY_MIN, snapped));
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

function generateDocumentId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `doc-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function sanitizeFigures(raw: unknown): Record<string, DocumentFigure> {
  if (!raw || typeof raw !== 'object') {
    return {};
  }
  const result: Record<string, DocumentFigure> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!value || typeof value !== 'object') {
      continue;
    }
    const candidate = value as Partial<DocumentFigure>;
    const hasValidImage =
      typeof candidate.imageDataUrlOrBlob === 'string' ||
      (typeof Blob !== 'undefined' && candidate.imageDataUrlOrBlob instanceof Blob);
    if (typeof candidate.id === 'string' && hasValidImage) {
      const rotation =
        typeof candidate.rotation === 'number' &&
        VALID_ROTATIONS.has(candidate.rotation as FigureRotation)
          ? (candidate.rotation as FigureRotation)
          : undefined;
      result[key] = {
        id: candidate.id,
        label: typeof candidate.label === 'string' ? candidate.label : '',
        caption: typeof candidate.caption === 'string' ? candidate.caption : '',
        imageDataUrlOrBlob: candidate.imageDataUrlOrBlob as string | Blob,
        ...(rotation ? { rotation } : {}),
        ...(candidate.hidden === true ? { hidden: true } : {}),
      };
    }
  }
  return result;
}

function sanitizeParagraphFigureIds(raw: unknown): Record<number, string[]> {
  if (!raw || typeof raw !== 'object') {
    return {};
  }
  const result: Record<number, string[]> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const paragraphIdx = Number.parseInt(key, 10);
    if (!Number.isFinite(paragraphIdx) || paragraphIdx < 0 || !Array.isArray(value)) {
      continue;
    }
    const ids = value.filter((item): item is string => typeof item === 'string' && item.length > 0);
    if (ids.length > 0) {
      result[paragraphIdx] = ids;
    }
  }
  return result;
}

function hydrateStoredDocument(raw: Partial<StoredDocument> | null): StoredDocument | null {
  if (!raw || typeof raw.content !== 'string' || !raw.content.trim()) {
    return null;
  }

  const format = raw.format === 'plain' ? 'plain' : 'markdown';
  const existingFigures = sanitizeFigures(raw.figures);
  const hasValidTokens =
    Array.isArray(raw.tokens) &&
    raw.tokens.length > 0 &&
    Array.isArray(raw.sentenceStarts) &&
    raw.sentenceStarts.length > 0 &&
    Array.isArray(raw.paragraphStarts) &&
    raw.paragraphStarts.length > 0 &&
    raw.paragraphFigureIds !== undefined &&
    typeof raw.paragraphFigureIds === 'object';

  const tokenized = hasValidTokens
    ? {
        tokens: raw.tokens!,
        sentenceStarts: raw.sentenceStarts!,
        paragraphStarts: raw.paragraphStarts!,
        paragraphFigureIds: sanitizeParagraphFigureIds(raw.paragraphFigureIds),
        figures: existingFigures,
      }
    : tokenizeDocument(raw.content, format, existingFigures);

  if (tokenized.tokens.length === 0) {
    return null;
  }

  return {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id : generateDocumentId(),
    title: typeof raw.title === 'string' && raw.title.trim() ? raw.title : 'Pasted Text',
    content: raw.content,
    format,
    tokens: tokenized.tokens,
    sentenceStarts: tokenized.sentenceStarts,
    paragraphStarts: tokenized.paragraphStarts,
    paragraphFigureIds: tokenized.paragraphFigureIds,
    figures: tokenized.figures,
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : Date.now(),
  };
}

class ReaderStorage {
  private syncBackend: StorageBackend;
  private documentBackend: DocumentStorageBackend;
  private wordIndexTimer: number | null = null;
  private pendingWordIndex: number | null = null;

  constructor(syncBackend: StorageBackend, documentBackend: DocumentStorageBackend) {
    this.syncBackend = syncBackend;
    this.documentBackend = documentBackend;
  }

  // Swappable adapter hooks for future Tauri filesystem / Capacitor storage
  setBackend(backend: StorageBackend): void {
    this.syncBackend = backend;
  }

  setDocumentBackend(backend: DocumentStorageBackend): void {
    this.documentBackend = backend;
  }

  async loadDocument(): Promise<StoredDocument | null> {
    const stored = await this.documentBackend.getDocument(IDB_CONFIG.activeDocumentKey);
    const hydrated = hydrateStoredDocument(stored);
    if (hydrated) {
      return hydrated;
    }

    // One-time migration from legacy v1 localStorage document key if present
    const legacyRaw = this.syncBackend.getItem(STORAGE_KEYS.legacyDocumentText);
    if (!legacyRaw) {
      return null;
    }

    try {
      const parsed = JSON.parse(legacyRaw) as Partial<StoredDocument>;
      const migrated = hydrateStoredDocument(parsed);
      this.syncBackend.removeItem(STORAGE_KEYS.legacyDocumentText);
      if (migrated) {
        await this.documentBackend.setDocument(IDB_CONFIG.activeDocumentKey, migrated);
      }
      return migrated;
    } catch {
      this.syncBackend.removeItem(STORAGE_KEYS.legacyDocumentText);
      return null;
    }
  }

  async saveDocument(doc: StoredDocument): Promise<void> {
    this.syncBackend.removeItem(STORAGE_KEYS.legacyDocumentText);
    await this.documentBackend.setDocument(IDB_CONFIG.activeDocumentKey, doc);
  }

  async clearDocument(): Promise<void> {
    this.syncBackend.removeItem(STORAGE_KEYS.legacyDocumentText);
    this.clearWordIndex();
    await this.documentBackend.deleteDocument(IDB_CONFIG.activeDocumentKey);
  }

  loadSettings(): ReaderSettings {
    const raw = this.syncBackend.getItem(STORAGE_KEYS.readerSettings);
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
        dimSurroundingLines:
          typeof parsed.dimSurroundingLines === 'boolean'
            ? parsed.dimSurroundingLines
            : DEFAULT_READER_SETTINGS.dimSurroundingLines,
        dimIntensity: clampDimIntensity(parsed.dimIntensity),
        showLinkedFigures:
          typeof parsed.showLinkedFigures === 'boolean'
            ? parsed.showLinkedFigures
            : DEFAULT_READER_SETTINGS.showLinkedFigures,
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
    this.syncBackend.setItem(STORAGE_KEYS.readerSettings, JSON.stringify(settings));
  }

  loadWordIndex(): number {
    const raw = this.syncBackend.getItem(STORAGE_KEYS.currentWordIndex);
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
    this.syncBackend.setItem(STORAGE_KEYS.currentWordIndex, String(safeIndex));
  }

  flushWordIndex(): void {
    if (this.wordIndexTimer !== null) {
      window.clearTimeout(this.wordIndexTimer);
      this.wordIndexTimer = null;
    }
    if (this.pendingWordIndex !== null) {
      const value = this.pendingWordIndex;
      this.pendingWordIndex = null;
      this.syncBackend.setItem(STORAGE_KEYS.currentWordIndex, String(value));
    }
  }

  clearWordIndex(): void {
    if (this.wordIndexTimer !== null) {
      window.clearTimeout(this.wordIndexTimer);
      this.wordIndexTimer = null;
    }
    this.pendingWordIndex = null;
    this.syncBackend.removeItem(STORAGE_KEYS.currentWordIndex);
  }
}

export const readerStorage = new ReaderStorage(
  browserLocalStorageBackend,
  createIndexedDbDocumentBackend()
);

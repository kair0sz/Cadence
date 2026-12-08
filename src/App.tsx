import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { InputView } from './components/InputView';
import { ReaderView } from './components/ReaderView';
import { SettingsModal } from './components/SettingsModal';
import { useKeybindings } from './hooks/useKeybindings';
import { useWordPacer } from './hooks/useWordPacer';
import {
  WPM_MAX,
  WPM_MIN,
  WPM_STEP,
  type DocumentFigure,
  type DocumentFormat,
  type ReaderSettings,
  type StoredDocument,
} from './types/reader';
import {
  getNextChunkWordIndex,
  getPrevChunkWordIndex,
  resolveActiveChunk,
} from './utils/chunker';
import { readerStorage } from './utils/storage';
import { tokenizeDocument } from './utils/tokenizer';

type AppView = 'input' | 'reader';

function createDocumentId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `doc-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function App() {
  const [settings, setSettings] = useState<ReaderSettings>(() => readerStorage.loadSettings());
  const [savedDocument, setSavedDocument] = useState<StoredDocument | null>(null);
  const [currentWordIndex, setCurrentWordIndex] = useState<number>(() =>
    readerStorage.loadWordIndex()
  );

  const [draftTitle, setDraftTitle] = useState<string>('');
  const [draftContent, setDraftContent] = useState<string>('');
  const [draftFormat, setDraftFormat] = useState<DocumentFormat>('markdown');

  const [view, setView] = useState<AppView>('input');
  const [isPlaying, setIsPlaying] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isFigureLightboxOpen, setIsFigureLightboxOpen] = useState(false);

  const currentWordIndexRef = useRef(currentWordIndex);
  currentWordIndexRef.current = currentWordIndex;

  const hasEditedDraftRef = useRef(false);

  // Hydrate active document payload asynchronously from IndexedDB
  useEffect(() => {
    let active = true;

    readerStorage
      .loadDocument()
      .then((doc) => {
        if (!active || !doc) {
          return;
        }
        setSavedDocument(doc);
        if (!hasEditedDraftRef.current) {
          setDraftTitle(doc.title);
          setDraftContent(doc.content);
          setDraftFormat(doc.format);
        }
      })
      .catch(() => {
        // Ignore IndexedDB hydration errors gracefully
      });

    return () => {
      active = false;
    };
  }, []);

  // Apply selected theme to document root for CSS custom properties and Tailwind dark variant
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', settings.theme);
    root.classList.toggle('dark', settings.theme === 'dark');
  }, [settings.theme]);

  // Flush reading position immediately on tab unload or visibility change
  useEffect(() => {
    const handleBeforeUnload = () => {
      readerStorage.saveWordIndexImmediate(currentWordIndexRef.current);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        readerStorage.saveWordIndexImmediate(currentWordIndexRef.current);
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  const tokens = savedDocument?.tokens ?? [];

  const safeWordIndex =
    tokens.length > 0 ? Math.min(Math.max(0, currentWordIndex), tokens.length - 1) : 0;

  // Lazily resolve only the active chunk window around safeWordIndex (zero full-doc chunk allocation)
  const activeChunk = useMemo(
    () =>
      savedDocument ? resolveActiveChunk(savedDocument, settings.displayMode, safeWordIndex) : null,
    [savedDocument, settings.displayMode, safeWordIndex]
  );

  // Map each document figure ID to its first referenced token index for instant gallery jumps
  const figureFirstTokenIndex = useMemo<Record<string, number>>(() => {
    const map: Record<string, number> = {};
    if (!savedDocument || Object.keys(savedDocument.figures).length === 0) {
      return map;
    }

    for (const token of savedDocument.tokens) {
      if (!token.figureIds) {
        continue;
      }
      for (const figId of token.figureIds) {
        if (map[figId] === undefined) {
          map[figId] = token.index;
        }
      }
    }

    for (const [paragraphKey, figIds] of Object.entries(savedDocument.paragraphFigureIds)) {
      const pIdx = Number.parseInt(paragraphKey, 10);
      const startWord = savedDocument.paragraphStarts[pIdx];
      if (startWord === undefined) {
        continue;
      }
      for (const figId of figIds) {
        if (map[figId] === undefined) {
          map[figId] = startWord;
        }
      }
    }

    return map;
  }, [savedDocument]);

  const updateSettings = useCallback((patch: Partial<ReaderSettings>) => {
    setSettings((previous) => {
      const next: ReaderSettings = {
        ...previous,
        ...patch,
        keybindings: patch.keybindings
          ? { ...previous.keybindings, ...patch.keybindings }
          : previous.keybindings,
      };
      readerStorage.saveSettings(next);
      return next;
    });
  }, []);

  const handleDraftChange = useCallback(
    (title: string, content: string, format: DocumentFormat) => {
      hasEditedDraftRef.current = true;
      setDraftTitle(title);
      setDraftContent(content);
      setDraftFormat(format);
    },
    []
  );

  const handleStartReading = useCallback(
    (
      title: string,
      content: string,
      format: DocumentFormat,
      figures?: Record<string, DocumentFigure>
    ) => {
      const tokenized = tokenizeDocument(content, format, figures);
      if (tokenized.tokens.length === 0) {
        return;
      }

      const nextDoc: StoredDocument = {
        id: createDocumentId(),
        title: title.trim() || 'Pasted Text',
        content,
        format,
        tokens: tokenized.tokens,
        sentenceStarts: tokenized.sentenceStarts,
        paragraphStarts: tokenized.paragraphStarts,
        paragraphFigureIds: tokenized.paragraphFigureIds,
        figures: tokenized.figures,
        updatedAt: Date.now(),
      };

      hasEditedDraftRef.current = true;
      readerStorage.saveWordIndexImmediate(0);
      void readerStorage.saveDocument(nextDoc).catch(() => {
        // Ignore IndexedDB persistence failures without interrupting reading
      });

      setSavedDocument(nextDoc);
      setCurrentWordIndex(0);
      setIsPlaying(false);
      setView('reader');
    },
    []
  );

  const handleResumeReading = useCallback(() => {
    if (!savedDocument || tokens.length === 0) {
      return;
    }
    const clampedIndex = Math.min(Math.max(0, currentWordIndexRef.current), tokens.length - 1);
    setCurrentWordIndex(clampedIndex);
    setIsPlaying(false);
    setView('reader');
  }, [savedDocument, tokens.length]);

  const handlePause = useCallback(() => {
    setIsPlaying(false);
    readerStorage.saveWordIndexImmediate(currentWordIndexRef.current);
  }, []);

  const handleAdvanceWord = useCallback((nextWordIndex: number) => {
    setCurrentWordIndex(nextWordIndex);
    readerStorage.scheduleWordIndexSave(nextWordIndex);
  }, []);

  const handleTogglePlay = useCallback(() => {
    if (isPlaying) {
      handlePause();
      return;
    }

    if (!activeChunk || tokens.length === 0) {
      return;
    }

    // Re-enable pacer highlight on Play unless user opted to keep highlighting off
    if (
      !settings.pacerEnabled &&
      !settings.keepHighlightOffOnPlay &&
      settings.displayMode !== '1-word'
    ) {
      updateSettings({ pacerEnabled: true });
    }

    const effectiveAutoAdvance = settings.displayMode === '1-word' || settings.autoAdvance;

    if (!effectiveAutoAdvance && safeWordIndex >= activeChunk.endWordIndex) {
      setCurrentWordIndex(activeChunk.startWordIndex);
      readerStorage.saveWordIndexImmediate(activeChunk.startWordIndex);
    } else if (effectiveAutoAdvance && safeWordIndex >= tokens.length - 1) {
      setCurrentWordIndex(0);
      readerStorage.saveWordIndexImmediate(0);
    }

    setIsPlaying(true);
  }, [
    isPlaying,
    handlePause,
    activeChunk,
    tokens.length,
    settings.pacerEnabled,
    settings.keepHighlightOffOnPlay,
    settings.displayMode,
    settings.autoAdvance,
    safeWordIndex,
    updateSettings,
  ]);

  const handleNextChunk = useCallback(() => {
    if (!savedDocument) {
      return;
    }
    const nextWordIdx = getNextChunkWordIndex(savedDocument, settings.displayMode, safeWordIndex);
    if (nextWordIdx === null) {
      return;
    }
    setCurrentWordIndex(nextWordIdx);
    readerStorage.saveWordIndexImmediate(nextWordIdx);
  }, [savedDocument, settings.displayMode, safeWordIndex]);

  const handlePrevChunk = useCallback(() => {
    if (!savedDocument) {
      return;
    }
    const prevWordIdx = getPrevChunkWordIndex(savedDocument, settings.displayMode, safeWordIndex);
    if (prevWordIdx === null) {
      return;
    }
    setCurrentWordIndex(prevWordIdx);
    readerStorage.saveWordIndexImmediate(prevWordIdx);
  }, [savedDocument, settings.displayMode, safeWordIndex]);

  const handleSelectWord = useCallback((wordIndex: number) => {
    setCurrentWordIndex(wordIndex);
    readerStorage.saveWordIndexImmediate(wordIndex);
  }, []);

  const handleIncreaseSpeed = useCallback(() => {
    setSettings((previous) => {
      const nextWpm = Math.min(WPM_MAX, previous.wpm + WPM_STEP);
      if (nextWpm === previous.wpm) {
        return previous;
      }
      const next = { ...previous, wpm: nextWpm };
      readerStorage.saveSettings(next);
      return next;
    });
  }, []);

  const handleDecreaseSpeed = useCallback(() => {
    setSettings((previous) => {
      const nextWpm = Math.max(WPM_MIN, previous.wpm - WPM_STEP);
      if (nextWpm === previous.wpm) {
        return previous;
      }
      const next = { ...previous, wpm: nextWpm };
      readerStorage.saveSettings(next);
      return next;
    });
  }, []);

  const handleExitToText = useCallback(() => {
    setIsPlaying(false);
    readerStorage.saveWordIndexImmediate(currentWordIndexRef.current);
    setView('input');
  }, []);

  const handleUpdateFigure = useCallback(
    (figureId: string, patch: Partial<Pick<DocumentFigure, 'rotation' | 'hidden'>>) => {
      setSavedDocument((previous) => {
        if (!previous || !previous.figures[figureId]) {
          return previous;
        }
        const updatedFigure: DocumentFigure = {
          ...previous.figures[figureId],
          ...patch,
        };
        if (!updatedFigure.rotation) {
          delete updatedFigure.rotation;
        }
        if (!updatedFigure.hidden) {
          delete updatedFigure.hidden;
        }
        const nextDoc: StoredDocument = {
          ...previous,
          figures: {
            ...previous.figures,
            [figureId]: updatedFigure,
          },
          updatedAt: Date.now(),
        };
        void readerStorage.saveDocument(nextDoc).catch(() => {
          // Ignore IndexedDB persistence errors without interrupting reading
        });
        return nextDoc;
      });
    },
    []
  );

  // Intentional Phase 3 TTS stub prop (wired to disabled TTS button in ReaderView)
  const handleSpeakChunk = useCallback((_text: string) => {}, []);

  useWordPacer({
    isPlaying: view === 'reader' && isPlaying,
    wpm: settings.wpm,
    displayMode: settings.displayMode,
    autoAdvance: settings.autoAdvance,
    totalTokens: tokens.length,
    currentWordIndex: safeWordIndex,
    activeChunk,
    onAdvanceWord: handleAdvanceWord,
    onPause: handlePause,
  });

  useKeybindings({
    enabled: view === 'reader' && !isSettingsOpen && !isFigureLightboxOpen,
    keybindings: settings.keybindings,
    handlers: {
      playPause: handleTogglePlay,
      nextChunk: handleNextChunk,
      prevChunk: handlePrevChunk,
      speedUp: handleIncreaseSpeed,
      speedDown: handleDecreaseSpeed,
      exit: handleExitToText,
    },
  });

  return (
    <>
      {view === 'reader' && activeChunk && savedDocument ? (
        <ReaderView
          documentId={savedDocument.id}
          activeChunk={activeChunk}
          currentWordIndex={safeWordIndex}
          figures={savedDocument.figures}
          paragraphFigureIds={savedDocument.paragraphFigureIds}
          figureFirstTokenIndex={figureFirstTokenIndex}
          isPlaying={isPlaying}
          settings={settings}
          onTogglePlay={handleTogglePlay}
          onPause={handlePause}
          onNextChunk={handleNextChunk}
          onPrevChunk={handlePrevChunk}
          onSelectWord={handleSelectWord}
          onIncreaseSpeed={handleIncreaseSpeed}
          onDecreaseSpeed={handleDecreaseSpeed}
          onUpdateSettings={updateSettings}
          onUpdateFigure={handleUpdateFigure}
          onExit={handleExitToText}
          onOpenSettings={() => setIsSettingsOpen(true)}
          onLightboxOpenChange={setIsFigureLightboxOpen}
          onSpeakChunk={handleSpeakChunk}
        />
      ) : (
        <InputView
          draftTitle={draftTitle}
          draftContent={draftContent}
          draftFormat={draftFormat}
          savedDocument={savedDocument}
          savedWordIndex={safeWordIndex}
          savedTotalWords={tokens.length}
          wpm={settings.wpm}
          onDraftChange={handleDraftChange}
          onStartReading={handleStartReading}
          onResumeReading={handleResumeReading}
          onOpenSettings={() => setIsSettingsOpen(true)}
        />
      )}

      <SettingsModal
        isOpen={isSettingsOpen}
        settings={settings}
        onUpdateSettings={updateSettings}
        onClose={() => setIsSettingsOpen(false)}
      />
    </>
  );
}

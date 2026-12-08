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
  type DocumentFormat,
  type ReaderSettings,
  type StoredDocument,
} from './types/reader';
import { buildChunks, getActiveChunk } from './utils/chunker';
import { readerStorage } from './utils/storage';
import { tokenizeDocument } from './utils/tokenizer';

type AppView = 'input' | 'reader';

export default function App() {
  const [settings, setSettings] = useState<ReaderSettings>(() => readerStorage.loadSettings());
  const [savedDocument, setSavedDocument] = useState<StoredDocument | null>(() =>
    readerStorage.loadDocument()
  );
  const [currentWordIndex, setCurrentWordIndex] = useState<number>(() =>
    readerStorage.loadWordIndex()
  );

  const [draftTitle, setDraftTitle] = useState<string>(() => savedDocument?.title ?? '');
  const [draftContent, setDraftContent] = useState<string>(() => savedDocument?.content ?? '');
  const [draftFormat, setDraftFormat] = useState<DocumentFormat>(
    () => savedDocument?.format ?? 'markdown'
  );

  const [view, setView] = useState<AppView>('input');
  const [isPlaying, setIsPlaying] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);

  const currentWordIndexRef = useRef(currentWordIndex);
  currentWordIndexRef.current = currentWordIndex;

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

  // Parse active saved document ONCE into the canonical flat WordToken array
  const tokens = useMemo(() => {
    if (!savedDocument) {
      return [];
    }
    return tokenizeDocument(savedDocument.content, savedDocument.format);
  }, [savedDocument]);

  // Derive chunk boundaries and active chunk purely from tokens + displayMode + currentWordIndex
  const chunks = useMemo(
    () => buildChunks(tokens, settings.displayMode),
    [tokens, settings.displayMode]
  );

  const safeWordIndex =
    tokens.length > 0 ? Math.min(Math.max(0, currentWordIndex), tokens.length - 1) : 0;

  const activeChunk = useMemo(
    () => getActiveChunk(tokens, chunks, safeWordIndex),
    [tokens, chunks, safeWordIndex]
  );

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
      setDraftTitle(title);
      setDraftContent(content);
      setDraftFormat(format);
    },
    []
  );

  const handleStartReading = useCallback(
    (title: string, content: string, format: DocumentFormat) => {
      const parsedTokens = tokenizeDocument(content, format);
      if (parsedTokens.length === 0) {
        return;
      }

      const nextDoc: StoredDocument = {
        title: title.trim() || 'Pasted Text',
        content,
        format,
        updatedAt: Date.now(),
      };

      readerStorage.saveDocument(nextDoc);
      readerStorage.saveWordIndexImmediate(0);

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
    if (!activeChunk) {
      return;
    }
    const nextChunkIdx = activeChunk.chunkIndex + 1;
    if (nextChunkIdx >= chunks.length) {
      return;
    }
    const nextWordIdx = chunks[nextChunkIdx].startWordIndex;
    setCurrentWordIndex(nextWordIdx);
    readerStorage.saveWordIndexImmediate(nextWordIdx);
  }, [activeChunk, chunks]);

  const handlePrevChunk = useCallback(() => {
    if (!activeChunk) {
      return;
    }
    const prevChunkIdx = activeChunk.chunkIndex - 1;
    if (prevChunkIdx < 0) {
      return;
    }
    const prevWordIdx = chunks[prevChunkIdx].startWordIndex;
    setCurrentWordIndex(prevWordIdx);
    readerStorage.saveWordIndexImmediate(prevWordIdx);
  }, [activeChunk, chunks]);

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
    enabled: view === 'reader' && !isSettingsOpen,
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
      {view === 'reader' && activeChunk ? (
        <ReaderView
          activeChunk={activeChunk}
          currentWordIndex={safeWordIndex}
          isPlaying={isPlaying}
          settings={settings}
          onTogglePlay={handleTogglePlay}
          onNextChunk={handleNextChunk}
          onPrevChunk={handlePrevChunk}
          onSelectWord={handleSelectWord}
          onIncreaseSpeed={handleIncreaseSpeed}
          onDecreaseSpeed={handleDecreaseSpeed}
          onExit={handleExitToText}
          onOpenSettings={() => setIsSettingsOpen(true)}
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

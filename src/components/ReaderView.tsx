import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type WheelEvent } from 'react';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Minus,
  Pause,
  Play,
  Plus,
  SlidersHorizontal,
  Volume2,
} from 'lucide-react';
import { useSwipeNavigation } from '../hooks/useSwipeNavigation';
import {
  WPM_MAX,
  WPM_MIN,
  type ActiveChunk,
  type DisplayMode,
  type FontFamily,
  type FontSize,
  type ReaderSettings,
  type WordToken,
} from '../types/reader';

interface ReaderViewProps {
  activeChunk: ActiveChunk;
  currentWordIndex: number;
  isPlaying: boolean;
  settings: ReaderSettings;
  onTogglePlay: () => void;
  onNextChunk: () => void;
  onPrevChunk: () => void;
  onSelectWord: (wordIndex: number) => void;
  onIncreaseSpeed: () => void;
  onDecreaseSpeed: () => void;
  onExit: () => void;
  onOpenSettings: () => void;
  onSpeakChunk: (text: string) => void;
}

function getFontFamilyClass(fontFamily: FontFamily): string {
  switch (fontFamily) {
    case 'serif':
      return 'font-reader-serif';
    case 'atkinson':
      return 'font-reader-atkinson';
    case 'sans':
    default:
      return 'font-reader-sans';
  }
}

function getFontSizeClass(fontSize: FontSize, displayMode: DisplayMode): string {
  if (displayMode === '1-word') {
    switch (fontSize) {
      case 'small':
        return 'text-3xl sm:text-4xl leading-tight';
      case 'large':
        return 'text-5xl sm:text-6xl leading-tight';
      case 'medium':
      default:
        return 'text-4xl sm:text-5xl leading-tight';
    }
  }

  if (displayMode === '3-words') {
    switch (fontSize) {
      case 'small':
        return 'text-2xl sm:text-3xl leading-[1.55]';
      case 'large':
        return 'text-3xl sm:text-5xl leading-[1.45]';
      case 'medium':
      default:
        return 'text-3xl sm:text-4xl leading-[1.5]';
    }
  }

  switch (fontSize) {
    case 'small':
      return 'text-lg sm:text-xl leading-[1.75]';
    case 'large':
      return 'text-2xl sm:text-[1.875rem] leading-[1.68]';
    case 'medium':
    default:
      return 'text-xl sm:text-2xl leading-[1.75]';
  }
}

function getContainerLayoutClass(displayMode: DisplayMode): string {
  switch (displayMode) {
    case '1-word':
      return 'max-w-xl text-center';
    case '3-words':
      return 'max-w-2xl text-center';
    case '1-sentence':
      return 'max-w-2xl text-left';
    case '3-sentences':
    case '1-paragraph':
    default:
      return 'max-w-2xl text-left';
  }
}

function groupTokensByParagraph(tokens: WordToken[]): WordToken[][] {
  const groups: WordToken[][] = [];
  for (const token of tokens) {
    const lastGroup = groups[groups.length - 1];
    if (!lastGroup || lastGroup[0].paragraphIndex !== token.paragraphIndex) {
      groups.push([token]);
    } else {
      lastGroup.push(token);
    }
  }
  return groups;
}

export function ReaderView({
  activeChunk,
  currentWordIndex,
  isPlaying,
  settings,
  onTogglePlay,
  onNextChunk,
  onPrevChunk,
  onSelectWord,
  onIncreaseSpeed,
  onDecreaseSpeed,
  onExit,
  onOpenSettings,
  onSpeakChunk,
}: ReaderViewProps) {
  const swipeHandlers = useSwipeNavigation({
    onSwipeLeft: onNextChunk,
    onSwipeRight: onPrevChunk,
    thresholdPx: 50,
  });

  const singleLineViewportRef = useRef<HTMLDivElement | null>(null);
  const singleLineTrackRef = useRef<HTMLElement | null>(null);
  const activeWordRef = useRef<HTMLSpanElement | null>(null);
  const prevChunkIdentityRef = useRef<string>('');
  const panBoundsRef = useRef<{ minPan: number; maxPan: number }>({ minPan: 0, maxPan: 0 });

  const [trackState, setTrackState] = useState<{
    offsetX: number;
    isOverflowing: boolean;
    animate: boolean;
  }>({ offsetX: 0, isOverflowing: false, animate: false });
  const [manualPanX, setManualPanX] = useState(0);
  const [resizeTick, setResizeTick] = useState(0);

  const paragraphGroups = useMemo(
    () => groupTokensByParagraph(activeChunk.tokens),
    [activeChunk.tokens]
  );

  const chunkPlainText = useMemo(
    () => activeChunk.tokens.map((t) => t.text).join(' '),
    [activeChunk.tokens]
  );

  const progressRatio =
    activeChunk.totalChunks > 0
      ? Math.min(1, Math.max(0, (activeChunk.chunkIndex + 1) / activeChunk.totalChunks))
      : 0;

  const isFirstChunk = activeChunk.chunkIndex === 0;
  const isLastChunk = activeChunk.chunkIndex >= activeChunk.totalChunks - 1;
  const showWordHighlight = settings.pacerEnabled && settings.displayMode !== '1-word';

  const fontFamilyClass = getFontFamilyClass(settings.fontFamily);
  const fontSizeClass = getFontSizeClass(settings.fontSize, settings.displayMode);
  const containerLayoutClass = getContainerLayoutClass(settings.displayMode);

  // Reset manual wheel pan whenever the active word or chunk changes
  useEffect(() => {
    setManualPanX(0);
  }, [currentWordIndex, activeChunk.chunkIndex, settings.singleLineMode, settings.displayMode]);

  // Re-measure single-line track on viewport resize
  useEffect(() => {
    if (!settings.singleLineMode || typeof ResizeObserver === 'undefined') {
      return;
    }
    const viewportEl = singleLineViewportRef.current;
    if (!viewportEl) {
      return;
    }

    const observer = new ResizeObserver(() => {
      setResizeTick((tick) => tick + 1);
    });
    observer.observe(viewportEl);

    return () => observer.disconnect();
  }, [settings.singleLineMode]);

  // Compute smooth horizontal transform to keep the active word centered on one line
  useLayoutEffect(() => {
    if (!settings.singleLineMode) {
      return;
    }

    const viewportEl = singleLineViewportRef.current;
    const trackEl = singleLineTrackRef.current;
    if (!viewportEl || !trackEl) {
      return;
    }

    const viewportWidth = viewportEl.clientWidth;
    const contentWidth = trackEl.scrollWidth;
    const safePadding = 40;
    const isOverflowing = contentWidth > viewportWidth - safePadding;

    const chunkIdentity = `${activeChunk.chunkIndex}:${settings.displayMode}:${settings.fontSize}:${settings.fontFamily}`;
    const isSameChunk = prevChunkIdentityRef.current === chunkIdentity;
    prevChunkIdentityRef.current = chunkIdentity;

    let offsetX: number;
    if (!isOverflowing) {
      offsetX = (viewportWidth - contentWidth) / 2;
      panBoundsRef.current = { minPan: 0, maxPan: 0 };
    } else {
      const activeEl = activeWordRef.current;
      const activeCenter = activeEl ? activeEl.offsetLeft + activeEl.offsetWidth / 2 : 0;
      const baseOffset = viewportWidth / 2 - activeCenter;
      const minOffset = viewportWidth / 2 - contentWidth;
      const maxOffset = viewportWidth / 2;
      panBoundsRef.current = {
        minPan: minOffset - baseOffset,
        maxPan: maxOffset - baseOffset,
      };
      offsetX = Math.min(maxOffset, Math.max(minOffset, baseOffset + manualPanX));
    }

    setTrackState({
      offsetX,
      isOverflowing,
      animate: isSameChunk && manualPanX === 0,
    });
  }, [
    settings.singleLineMode,
    settings.displayMode,
    settings.fontSize,
    settings.fontFamily,
    activeChunk.chunkIndex,
    activeChunk.tokens,
    currentWordIndex,
    manualPanX,
    resizeTick,
  ]);

  const handleSingleLineWheel = useCallback(
    (event: WheelEvent<HTMLElement>) => {
      if (!settings.singleLineMode || !trackState.isOverflowing) {
        return;
      }
      const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
      if (delta === 0) {
        return;
      }
      const { minPan, maxPan } = panBoundsRef.current;
      setManualPanX((prev) => Math.min(maxPan, Math.max(minPan, prev - delta)));
    },
    [settings.singleLineMode, trackState.isOverflowing]
  );

  const renderWordToken = (token: WordToken, isLastInSequence: boolean) => {
    const isCurrentWord = token.index === currentWordIndex;
    const isActive = showWordHighlight && isCurrentWord;
    const isInactive = showWordHighlight && !isCurrentWord;

    const tokenStateClass = isActive
      ? 'pacer-word-active'
      : isInactive
        ? 'pacer-word-inactive'
        : '';

    const formattingClass = [
      token.isBold ? 'font-semibold' : '',
      token.isItalic ? 'italic' : '',
      token.isCode
        ? 'font-reader-mono text-[0.86em] px-[0.28em] py-[0.06em] rounded bg-[var(--code-bg)]'
        : '',
    ]
      .filter(Boolean)
      .join(' ');

    return (
      <span key={token.index}>
        <span
          ref={isCurrentWord && settings.singleLineMode ? activeWordRef : undefined}
          onClick={() => onSelectWord(token.index)}
          className={`cursor-pointer transition-opacity duration-150 ${tokenStateClass} ${formattingClass}`}
        >
          {token.text}
        </span>
        {!isLastInSequence ? ' ' : ''}
      </span>
    );
  };

  return (
    <div className="h-dvh flex flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--text-primary)] select-none sm:select-auto">
      {/* Subtle 2px top progress bar (compositor-only transform) */}
      <div
        className="w-full h-[2px] bg-[var(--border-hairline)] shrink-0 overflow-hidden"
        role="progressbar"
        aria-label="Reading progress"
        aria-valuemin={1}
        aria-valuemax={activeChunk.totalChunks}
        aria-valuenow={activeChunk.chunkIndex + 1}
      >
        <div
          className="h-full w-full bg-[var(--accent)] origin-left transition-transform duration-200 ease-out"
          style={{ transform: `scaleX(${progressRatio})` }}
        />
      </div>

      {/* Minimal top header */}
      <header className="shrink-0 h-13 sm:h-14 px-3 sm:px-6 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={onExit}
          className="inline-flex items-center gap-1.5 min-h-[44px] min-w-[44px] px-2.5 sm:px-3 rounded-lg text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
          aria-label="Exit to text"
        >
          <ArrowLeft className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span className="hidden sm:inline">Exit</span>
        </button>

        <div
          className="text-xs sm:text-sm font-medium text-[var(--text-muted)] tabular-nums whitespace-nowrap truncate"
          aria-live="polite"
        >
          Chunk {activeChunk.chunkIndex + 1} of {activeChunk.totalChunks}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled
            aria-disabled="true"
            title="TTS (Coming Soon)"
            onClick={() => onSpeakChunk(chunkPlainText)}
            className="inline-flex items-center gap-1.5 min-h-[44px] px-2.5 sm:px-3 rounded-lg text-xs font-medium text-[var(--text-muted)] opacity-55 cursor-not-allowed whitespace-nowrap shrink-0"
          >
            <Volume2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="hidden md:inline">TTS (Coming Soon)</span>
            <span className="md:hidden">TTS</span>
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] min-w-[44px] px-2.5 sm:px-3 rounded-lg text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
            aria-label="Open reading settings"
          >
            <SlidersHorizontal className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">Settings</span>
          </button>
        </div>
      </header>

      {/* Distraction-free centered reading canvas with horizontal swipe navigation */}
      <main
        {...swipeHandlers}
        onWheel={handleSingleLineWheel}
        className={`flex-1 min-h-0 flex items-center justify-center touch-pan-y ${
          settings.singleLineMode
            ? 'overflow-hidden px-0 py-8'
            : 'overflow-y-auto px-6 sm:px-12 py-8'
        }`}
        aria-label="Reading canvas"
      >
        {settings.singleLineMode ? (
          <div
            ref={singleLineViewportRef}
            className={`w-full overflow-hidden py-4 ${
              trackState.isOverflowing ? 'single-line-fade-mask' : ''
            }`}
          >
            <article
              ref={singleLineTrackRef}
              className={`relative inline-block whitespace-nowrap ${fontFamilyClass} ${fontSizeClass} ${
                trackState.animate
                  ? 'transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)]'
                  : 'transition-none'
              }`}
              style={{ transform: `translate3d(${trackState.offsetX}px, 0, 0)` }}
            >
              {activeChunk.tokens.map((token, idx) =>
                renderWordToken(token, idx === activeChunk.tokens.length - 1)
              )}
            </article>
          </div>
        ) : (
          <article
            className={`w-full my-auto ${containerLayoutClass} ${fontFamilyClass} ${fontSizeClass}`}
          >
            {paragraphGroups.map((group, groupIdx) => (
              <p
                key={`${activeChunk.chunkIndex}-${group[0].paragraphIndex}-${groupIdx}`}
                className={groupIdx > 0 ? 'mt-6' : undefined}
              >
                {group.map((token, tokenIdx) =>
                  renderWordToken(token, tokenIdx === group.length - 1)
                )}
              </p>
            ))}
          </article>
        )}
      </main>

      {/* Thumb-friendly bottom control bar (>= 48px hit targets) */}
      <footer className="shrink-0 border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)]/95 backdrop-blur-sm px-3 sm:px-6 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        <div className="max-w-2xl mx-auto flex items-center justify-between gap-2">
          {/* Speed stepper controls */}
          <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
            <button
              type="button"
              onClick={onDecreaseSpeed}
              disabled={settings.wpm <= WPM_MIN}
              aria-label="Decrease reading speed"
              className="inline-flex items-center justify-center min-h-[48px] min-w-[48px] rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors disabled:opacity-35 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
            >
              <Minus className="w-4 h-4" aria-hidden="true" />
            </button>

            <span className="min-w-[60px] sm:min-w-[74px] text-center text-xs sm:text-sm font-medium text-[var(--text-secondary)] tabular-nums whitespace-nowrap">
              {settings.wpm} <span className="text-[var(--text-muted)] text-[11px] sm:text-xs">WPM</span>
            </span>

            <button
              type="button"
              onClick={onIncreaseSpeed}
              disabled={settings.wpm >= WPM_MAX}
              aria-label="Increase reading speed"
              className="inline-flex items-center justify-center min-h-[48px] min-w-[48px] rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors disabled:opacity-35 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {/* Chunk navigation + Play/Pause controls */}
          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={onPrevChunk}
              disabled={isFirstChunk}
              aria-label="Previous chunk"
              className="inline-flex items-center justify-center min-h-[48px] min-w-[48px] rounded-xl text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors disabled:opacity-30 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
            >
              <ChevronLeft className="w-5 h-5" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={isPlaying ? 'Pause pacer' : 'Play pacer'}
              className="inline-flex items-center justify-center gap-2 min-h-[48px] min-w-[56px] sm:min-w-[104px] px-4 rounded-xl text-sm font-semibold bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
            >
              {isPlaying ? (
                <>
                  <Pause className="w-4 h-4 fill-current" aria-hidden="true" />
                  <span className="hidden sm:inline">Pause</span>
                </>
              ) : (
                <>
                  <Play className="w-4 h-4 fill-current" aria-hidden="true" />
                  <span className="hidden sm:inline">Play</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onNextChunk}
              disabled={isLastChunk}
              aria-label="Next chunk"
              className="inline-flex items-center justify-center min-h-[48px] min-w-[48px] rounded-xl text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors disabled:opacity-30 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
            >
              <ChevronRight className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}

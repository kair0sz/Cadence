import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Focus,
  Image as ImageIcon,
  Images,
  Minus,
  Pause,
  Play,
  Plus,
  SlidersHorizontal,
  Volume2,
} from 'lucide-react';
import { useSwipeNavigation } from '../hooks/useSwipeNavigation';
import {
  DIM_INTENSITY_MAX,
  DIM_INTENSITY_MIN,
  DIM_INTENSITY_STEP,
  WPM_MAX,
  WPM_MIN,
  type ActiveChunk,
  type DisplayMode,
  type DocumentFigure,
  type FontFamily,
  type FontSize,
  type ReaderSettings,
  type WordToken,
} from '../types/reader';
import {
  computeSingleLineWindows,
  findSingleLineWindow,
  type SingleLineWindow,
} from '../utils/singleLineLayout';
import { FigureCompanionCard } from './FigureCompanionCard';
import { FigureLightboxModal } from './FigureLightboxModal';
import { FiguresGalleryDrawer } from './FiguresGalleryDrawer';

interface ReaderViewProps {
  documentId: string;
  activeChunk: ActiveChunk;
  currentWordIndex: number;
  figures: Record<string, DocumentFigure>;
  paragraphFigureIds: Record<number, string[]>;
  figureFirstTokenIndex: Record<string, number>;
  isPlaying: boolean;
  settings: ReaderSettings;
  onTogglePlay: () => void;
  onPause: () => void;
  onNextChunk: () => void;
  onPrevChunk: () => void;
  onSelectWord: (wordIndex: number) => void;
  onIncreaseSpeed: () => void;
  onDecreaseSpeed: () => void;
  onUpdateSettings: (patch: Partial<ReaderSettings>) => void;
  onUpdateFigure: (
    figureId: string,
    patch: Partial<Pick<DocumentFigure, 'rotation' | 'hidden'>>
  ) => void;
  onExit: () => void;
  onOpenSettings: () => void;
  onLightboxOpenChange: (isOpen: boolean) => void;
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

  if (displayMode === 'full-page') {
    switch (fontSize) {
      case 'small':
        return 'text-base sm:text-[1.0625rem] leading-[1.8]';
      case 'large':
        return 'text-lg sm:text-[1.3125rem] leading-[1.78]';
      case 'medium':
      default:
        return 'text-[1.0625rem] sm:text-[1.1875rem] leading-[1.82]';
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
    case 'full-page':
      return 'max-w-3xl text-left';
    case '1-sentence':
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
  documentId,
  activeChunk,
  currentWordIndex,
  figures,
  paragraphFigureIds,
  figureFirstTokenIndex,
  isPlaying,
  settings,
  onTogglePlay,
  onPause,
  onNextChunk,
  onPrevChunk,
  onSelectWord,
  onIncreaseSpeed,
  onDecreaseSpeed,
  onUpdateSettings,
  onUpdateFigure,
  onExit,
  onOpenSettings,
  onLightboxOpenChange,
  onSpeakChunk,
}: ReaderViewProps) {
  const swipeHandlers = useSwipeNavigation({
    onSwipeLeft: onNextChunk,
    onSwipeRight: onPrevChunk,
    thresholdPx: 50,
  });

  const mainScrollRef = useRef<HTMLElement | null>(null);
  const singleLineViewportRef = useRef<HTMLDivElement | null>(null);
  const fullPageArticleRef = useRef<HTMLElement | null>(null);
  const activeWordRef = useRef<HTMLSpanElement | null>(null);
  const dimPopoverRef = useRef<HTMLDivElement | null>(null);
  const measureCtxRef = useRef<CanvasRenderingContext2D | null>(null);

  const [singleLineWindows, setSingleLineWindows] = useState<SingleLineWindow[]>([]);
  const [resizeTick, setResizeTick] = useState(0);
  const [activeLineBand, setActiveLineBand] = useState<{ top: number; bottom: number } | null>(
    null
  );
  const [isDimPopoverOpen, setIsDimPopoverOpen] = useState(false);

  const [dismissedFigureIds, setDismissedFigureIds] = useState<Set<string>>(() => new Set());
  const [selectedFigureId, setSelectedFigureId] = useState<string | null>(null);
  const [lightboxFigureId, setLightboxFigureId] = useState<string | null>(null);
  const [lightboxSource, setLightboxSource] = useState<'linked' | 'all'>('linked');
  const [isGalleryOpen, setIsGalleryOpen] = useState(false);

  const isFullPageMode = settings.displayMode === 'full-page';
  const effectiveSingleLineMode = settings.singleLineMode && !isFullPageMode;

  const paragraphGroups = useMemo(
    () => groupTokensByParagraph(activeChunk.tokens),
    [activeChunk.tokens]
  );

  const chunkPlainText = useMemo(
    () => activeChunk.tokens.map((t) => t.text).join(' '),
    [activeChunk.tokens]
  );

  const allFigures = useMemo(() => Object.values(figures), [figures]);
  const hasDocumentFigures = allFigures.length > 0;

  // All figure IDs referenced by the active chunk or enclosing paragraphs (used for gallery badges)
  const activeChunkAllFigureIds = useMemo<Set<string>>(() => {
    const ids = new Set<string>();
    if (!hasDocumentFigures) {
      return ids;
    }
    const touchedParagraphs = new Set<number>();
    for (const token of activeChunk.tokens) {
      touchedParagraphs.add(token.paragraphIndex);
      if (token.figureIds) {
        for (const figId of token.figureIds) {
          if (figures[figId]) {
            ids.add(figId);
          }
        }
      }
    }
    for (const paragraphIdx of touchedParagraphs) {
      const paraIds = paragraphFigureIds[paragraphIdx];
      if (paraIds) {
        for (const figId of paraIds) {
          if (figures[figId]) {
            ids.add(figId);
          }
        }
      }
    }
    return ids;
  }, [hasDocumentFigures, activeChunk.tokens, figures, paragraphFigureIds]);

  // Resolve non-hidden figures referenced by the active chunk or its enclosing paragraph(s)
  const linkedFigures = useMemo<DocumentFigure[]>(() => {
    if (!settings.showLinkedFigures || !hasDocumentFigures) {
      return [];
    }

    const orderedIds: string[] = [];
    const seenIds = new Set<string>();
    const touchedParagraphs = new Set<number>();

    const addId = (figId: string) => {
      const fig = figures[figId];
      if (!seenIds.has(figId) && fig && !fig.hidden) {
        seenIds.add(figId);
        orderedIds.push(figId);
      }
    };

    for (const token of activeChunk.tokens) {
      touchedParagraphs.add(token.paragraphIndex);
      if (token.figureIds) {
        for (const figId of token.figureIds) {
          addId(figId);
        }
      }
    }

    for (const paragraphIdx of touchedParagraphs) {
      const paraIds = paragraphFigureIds[paragraphIdx];
      if (paraIds) {
        for (const figId of paraIds) {
          addId(figId);
        }
      }
    }

    return orderedIds.map((id) => figures[id]);
  }, [
    settings.showLinkedFigures,
    hasDocumentFigures,
    activeChunk.tokens,
    figures,
    paragraphFigureIds,
  ]);

  const visibleLinkedFigures = useMemo(
    () => linkedFigures.filter((fig) => !dismissedFigureIds.has(fig.id)),
    [linkedFigures, dismissedFigureIds]
  );

  const activeCompanionFigure = useMemo(() => {
    if (visibleLinkedFigures.length === 0) {
      return null;
    }
    if (selectedFigureId) {
      const match = visibleLinkedFigures.find((fig) => fig.id === selectedFigureId);
      if (match) {
        return match;
      }
    }
    return visibleLinkedFigures[0];
  }, [visibleLinkedFigures, selectedFigureId]);

  const lightboxFigures = lightboxSource === 'all' ? allFigures : linkedFigures;

  // Reset per-document figure dismissal, gallery, and lightbox state on document change
  useEffect(() => {
    setDismissedFigureIds(new Set());
    setSelectedFigureId(null);
    setLightboxFigureId(null);
    setIsGalleryOpen(false);
    setIsDimPopoverOpen(false);
  }, [documentId]);

  // Close dim popover when leaving Full Page mode
  useEffect(() => {
    if (!isFullPageMode) {
      setIsDimPopoverOpen(false);
      setActiveLineBand(null);
    }
  }, [isFullPageMode]);

  // Dismiss quick dim popover on outside pointer down or Escape
  useEffect(() => {
    if (!isDimPopoverOpen) {
      return;
    }

    const handlePointerDown = (event: PointerEvent) => {
      if (dimPopoverRef.current && !dimPopoverRef.current.contains(event.target as Node)) {
        setIsDimPopoverOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setIsDimPopoverOpen(false);
      }
    };

    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [isDimPopoverOpen]);

  // Close linked-mode lightbox and clear dismissals when Show Linked Figures is toggled
  useEffect(() => {
    if (!settings.showLinkedFigures) {
      setLightboxFigureId((prev) => (lightboxSource === 'linked' ? null : prev));
    } else {
      setDismissedFigureIds(new Set());
    }
  }, [settings.showLinkedFigures, lightboxSource]);

  // Notify parent when lightbox or figures gallery opens/closes so global reading keybindings pause cleanly
  useEffect(() => {
    onLightboxOpenChange(lightboxFigureId !== null || isGalleryOpen);
    return () => onLightboxOpenChange(false);
  }, [lightboxFigureId, isGalleryOpen, onLightboxOpenChange]);

  const handleDismissFigure = useCallback((figureId: string) => {
    setDismissedFigureIds((prev) => {
      const next = new Set(prev);
      next.add(figureId);
      return next;
    });
  }, []);

  const handleRestoreFigures = useCallback(() => {
    if (linkedFigures.length === 0) {
      return;
    }
    setDismissedFigureIds((prev) => {
      const next = new Set(prev);
      for (const fig of linkedFigures) {
        next.delete(fig.id);
      }
      return next;
    });
    setSelectedFigureId(linkedFigures[0].id);
  }, [linkedFigures]);

  const handleOpenLightbox = useCallback(
    (figureId: string, source: 'linked' | 'all' = 'linked') => {
      if (isPlaying) {
        onPause();
      }
      setSelectedFigureId(figureId);
      setLightboxSource(source);
      setLightboxFigureId(figureId);
    },
    [isPlaying, onPause]
  );

  const handleCloseLightbox = useCallback(() => {
    setLightboxFigureId(null);
  }, []);

  const handleOpenGallery = useCallback(() => {
    if (isPlaying) {
      onPause();
    }
    setIsDimPopoverOpen(false);
    setIsGalleryOpen(true);
  }, [isPlaying, onPause]);

  const handleJumpToFigureReference = useCallback(
    (wordIndex: number, figureId: string) => {
      onSelectWord(wordIndex);
      setIsGalleryOpen(false);
      setDismissedFigureIds((prev) => {
        if (!prev.has(figureId)) {
          return prev;
        }
        const next = new Set(prev);
        next.delete(figureId);
        return next;
      });
      setSelectedFigureId(figureId);
    },
    [onSelectWord]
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

  // Reset scroll to the top ONLY when switching documents, display modes, or chunks/pages
  // (never during individual word pacer ticks so text stays completely stationary).
  useEffect(() => {
    if (mainScrollRef.current) {
      mainScrollRef.current.scrollTop = 0;
    }
  }, [documentId, settings.displayMode, activeChunk.chunkIndex]);

  // Re-measure single-line window capacity or full-page line band on viewport resize
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') {
      return;
    }
    const targetEl = effectiveSingleLineMode
      ? singleLineViewportRef.current
      : isFullPageMode
        ? fullPageArticleRef.current
        : null;
    if (!targetEl) {
      return;
    }

    const observer = new ResizeObserver(() => {
      setResizeTick((tick) => tick + 1);
    });
    observer.observe(targetEl);

    return () => observer.disconnect();
  }, [effectiveSingleLineMode, isFullPageMode]);

  // Pre-compute discrete static single-line windows once per chunk/font/viewport resize
  // so words stay completely stationary during playback and swap cleanly only at window ends.
  useLayoutEffect(() => {
    if (!effectiveSingleLineMode) {
      return;
    }

    const viewportEl = singleLineViewportRef.current;
    if (!viewportEl) {
      return;
    }

    const computed = window.getComputedStyle(viewportEl);
    const padLeft = Number.parseFloat(computed.paddingLeft) || 0;
    const padRight = Number.parseFloat(computed.paddingRight) || 0;
    const availableWidth = Math.max(120, viewportEl.clientWidth - padLeft - padRight - 16);

    if (!measureCtxRef.current) {
      const canvas = document.createElement('canvas');
      measureCtxRef.current = canvas.getContext('2d');
    }
    const ctx = measureCtxRef.current;

    if (!ctx) {
      setSingleLineWindows(
        activeChunk.tokens.length > 0
          ? [{ start: 0, end: activeChunk.tokens.length - 1 }]
          : []
      );
      return;
    }

    const fontSizePx = Number.parseFloat(computed.fontSize) || 22;
    const fontFamily = computed.fontFamily || 'sans-serif';
    const regularFont = `400 ${fontSizePx}px ${fontFamily}`;
    const boldFont = `600 ${fontSizePx}px ${fontFamily}`;
    const italicFont = `italic 400 ${fontSizePx}px ${fontFamily}`;
    const boldItalicFont = `italic 600 ${fontSizePx}px ${fontFamily}`;
    const codeFontSizePx = fontSizePx * 0.86;
    const codeFont = `400 ${codeFontSizePx}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    const codeExtraPx = codeFontSizePx * 0.65;

    ctx.font = regularFont;
    const spaceWidth = ctx.measureText(' ').width;

    const windows = computeSingleLineWindows(
      activeChunk.tokens,
      availableWidth,
      (token) => {
        if (token.isCode) {
          ctx.font = codeFont;
          return ctx.measureText(token.text).width + codeExtraPx;
        }
        if (token.isBold && token.isItalic) {
          ctx.font = boldItalicFont;
        } else if (token.isBold) {
          ctx.font = boldFont;
        } else if (token.isItalic) {
          ctx.font = italicFont;
        } else {
          ctx.font = regularFont;
        }
        return ctx.measureText(token.text).width + 0.5;
      },
      spaceWidth
    );

    setSingleLineWindows(windows);
  }, [
    effectiveSingleLineMode,
    activeChunk.tokens,
    settings.displayMode,
    settings.fontSize,
    settings.fontFamily,
    resizeTick,
  ]);

  const activeSingleLineTokens = useMemo(() => {
    if (!effectiveSingleLineMode) {
      return activeChunk.tokens;
    }
    if (singleLineWindows.length === 0) {
      return activeChunk.tokens;
    }
    const localIdx = Math.max(0, currentWordIndex - activeChunk.startWordIndex);
    const win = findSingleLineWindow(singleLineWindows, localIdx);
    if (!win) {
      return activeChunk.tokens;
    }
    return activeChunk.tokens.slice(win.start, win.end + 1);
  }, [effectiveSingleLineMode, activeChunk.tokens, activeChunk.startWordIndex, singleLineWindows, currentWordIndex]);

  // Measure the active visual line's vertical band in Full Page mode for the dimmed surround veil
  // without scrolling or translating the text container.
  useLayoutEffect(() => {
    if (!isFullPageMode) {
      return;
    }

    const articleEl = fullPageArticleRef.current;
    const activeEl = activeWordRef.current;
    if (!articleEl || !activeEl) {
      setActiveLineBand(null);
      return;
    }

    const articleRect = articleEl.getBoundingClientRect();
    const wordRect = activeEl.getBoundingClientRect();
    const nextTop = Math.max(0, Math.round(wordRect.top - articleRect.top));
    const nextBottom = Math.max(nextTop, Math.round(wordRect.bottom - articleRect.top));

    setActiveLineBand((prev) =>
      prev && prev.top === nextTop && prev.bottom === nextBottom
        ? prev
        : { top: nextTop, bottom: nextBottom }
    );
  }, [
    isFullPageMode,
    activeChunk.chunkIndex,
    activeChunk.tokens,
    currentWordIndex,
    settings.fontSize,
    settings.fontFamily,
    settings.dimSurroundingLines,
    resizeTick,
  ]);

  const renderWordToken = (token: WordToken, isLastInSequence: boolean) => {
    const isCurrentWord = token.index === currentWordIndex;
    const isActive = showWordHighlight && isCurrentWord;
    const isInactive = showWordHighlight && !isCurrentWord;
    const linkedTokenFigureId =
      settings.showLinkedFigures &&
      token.figureIds?.find((id) => Boolean(figures[id]) && !figures[id].hidden);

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
      linkedTokenFigureId
        ? 'underline decoration-dotted underline-offset-4 decoration-[var(--accent)]/65'
        : '',
    ]
      .filter(Boolean)
      .join(' ');

    return (
      <span key={token.index}>
        <span
          ref={isCurrentWord && isFullPageMode ? activeWordRef : undefined}
          onClick={() => {
            onSelectWord(token.index);
            if (linkedTokenFigureId) {
              setDismissedFigureIds((prev) => {
                if (!prev.has(linkedTokenFigureId)) {
                  return prev;
                }
                const next = new Set(prev);
                next.delete(linkedTokenFigureId);
                return next;
              });
              setSelectedFigureId(linkedTokenFigureId);
            }
          }}
          className={`cursor-pointer transition-opacity duration-150 ${tokenStateClass} ${formattingClass}`}
        >
          {token.text}
        </span>
        {!isLastInSequence ? ' ' : ''}
      </span>
    );
  };

  const showDimSurround =
    isFullPageMode &&
    settings.dimSurroundingLines &&
    settings.dimIntensity > 0 &&
    activeLineBand !== null;
  const dimOpacity = Math.min(DIM_INTENSITY_MAX, Math.max(DIM_INTENSITY_MIN, settings.dimIntensity)) / 100;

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
      <header className="shrink-0 h-13 sm:h-14 px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-3">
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
          {isFullPageMode ? 'Page' : 'Chunk'} {activeChunk.chunkIndex + 1} of{' '}
          {activeChunk.totalChunks}
        </div>

        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          {/* Quick-access Surround Dim control in Full Page mode */}
          {isFullPageMode && (
            <div ref={dimPopoverRef} className="relative">
              <button
                type="button"
                onClick={() => setIsDimPopoverOpen((prev) => !prev)}
                aria-expanded={isDimPopoverOpen}
                aria-label="Adjust surround dim filter"
                className={`inline-flex items-center justify-center gap-1.5 min-h-[40px] px-2.5 sm:px-3 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
                  settings.dimSurroundingLines
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
                }`}
              >
                <Focus className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="hidden md:inline tabular-nums">
                  {settings.dimSurroundingLines ? `Dim ${settings.dimIntensity}%` : 'Dim Off'}
                </span>
              </button>

              {isDimPopoverOpen && (
                <div
                  role="dialog"
                  aria-label="Surround dim controls"
                  className="absolute right-0 top-full mt-2 z-30 w-64 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] p-4 space-y-3.5 shadow-lg"
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs font-semibold text-[var(--text-primary)]">
                      Dim Surrounding Lines
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.dimSurroundingLines}
                      onClick={() =>
                        onUpdateSettings({ dimSurroundingLines: !settings.dimSurroundingLines })
                      }
                      className={`relative inline-flex items-center h-6 w-10 shrink-0 rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
                        settings.dimSurroundingLines
                          ? 'bg-[var(--accent)]'
                          : 'bg-[var(--bg-control)]'
                      }`}
                    >
                      <span className="sr-only">Toggle Dim Surrounding Lines</span>
                      <span
                        className={`inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${
                          settings.dimSurroundingLines ? 'translate-x-5' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>

                  <div
                    className={`space-y-1.5 transition-opacity ${
                      settings.dimSurroundingLines ? 'opacity-100' : 'opacity-45 pointer-events-none'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs">
                      <label htmlFor="quick-dim-slider" className="text-[var(--text-secondary)]">
                        Intensity
                      </label>
                      <span className="font-semibold text-[var(--text-primary)] tabular-nums">
                        {settings.dimIntensity}%
                      </span>
                    </div>
                    <input
                      id="quick-dim-slider"
                      type="range"
                      min={DIM_INTENSITY_MIN}
                      max={DIM_INTENSITY_MAX}
                      step={DIM_INTENSITY_STEP}
                      value={settings.dimIntensity}
                      disabled={!settings.dimSurroundingLines}
                      onChange={(event) =>
                        onUpdateSettings({ dimIntensity: Number.parseInt(event.target.value, 10) })
                      }
                      className="w-full accent-[var(--accent)] h-2 cursor-pointer"
                    />
                    <div className="flex justify-between text-[10px] text-[var(--text-muted)] tabular-nums">
                      <span>{DIM_INTENSITY_MIN}%</span>
                      <span>{DIM_INTENSITY_MAX}%</span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Persistent All-Figures Thumbnail Panel button */}
          {hasDocumentFigures && (
            <button
              type="button"
              onClick={handleOpenGallery}
              aria-label={`Open all figures panel (${allFigures.length})`}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] min-w-[44px] px-2.5 sm:px-3 rounded-lg text-xs sm:text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
            >
              <Images className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Figures</span>
              <span className="px-1.5 py-0.5 rounded-md bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[11px] font-semibold text-[var(--text-primary)] tabular-nums">
                {allFigures.length}
              </span>
            </button>
          )}

          <button
            type="button"
            disabled
            aria-disabled="true"
            title="TTS (Coming Soon)"
            onClick={() => onSpeakChunk(chunkPlainText)}
            className="hidden sm:inline-flex items-center gap-1.5 min-h-[44px] px-2.5 sm:px-3 rounded-lg text-xs font-medium text-[var(--text-muted)] opacity-55 cursor-not-allowed whitespace-nowrap shrink-0"
          >
            <Volume2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="hidden lg:inline">TTS (Coming Soon)</span>
            <span className="lg:hidden">TTS</span>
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

      {/* Distraction-free reading stage wrapper (anchors companion figure without shifting text) */}
      <div className="relative flex-1 min-h-0 flex flex-col overflow-hidden">
        <main
          ref={mainScrollRef}
          {...swipeHandlers}
          className={`flex-1 min-h-0 flex justify-center touch-pan-y ${
            effectiveSingleLineMode
              ? 'items-center overflow-hidden px-0 py-8'
              : `items-start overflow-y-auto px-6 sm:px-12 pt-8 ${
                  settings.showLinkedFigures && hasDocumentFigures ? 'pb-32 xl:pb-10' : 'pb-10'
                }`
          }`}
          aria-label="Reading canvas"
        >
          {effectiveSingleLineMode ? (
            <div
              ref={singleLineViewportRef}
              className={`w-full px-6 sm:px-12 py-4 flex justify-center overflow-hidden ${fontFamilyClass} ${fontSizeClass}`}
            >
              <article className="relative whitespace-nowrap text-center">
                {activeSingleLineTokens.map((token, idx) =>
                  renderWordToken(token, idx === activeSingleLineTokens.length - 1)
                )}
              </article>
            </div>
          ) : (
            <article
              ref={isFullPageMode ? fullPageArticleRef : undefined}
              className={`relative w-full my-auto ${containerLayoutClass} ${fontFamilyClass} ${fontSizeClass}`}
            >
              {paragraphGroups.map((group, groupIdx) => (
                <p
                  key={`${activeChunk.chunkIndex}-${group[0].paragraphIndex}-${groupIdx}`}
                  className={groupIdx > 0 ? (isFullPageMode ? 'mt-5' : 'mt-6') : undefined}
                >
                  {group.map((token, tokenIdx) =>
                    renderWordToken(token, tokenIdx === group.length - 1)
                  )}
                </p>
              ))}

              {/* Zero-layout-shift dimmed surround veil above and below the active line in Full Page mode */}
              {showDimSurround && activeLineBand && (
                <>
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -inset-x-1 -top-2 z-10 transition-[height,opacity] duration-150 ease-out"
                    style={{
                      height: `${Math.max(0, activeLineBand.top + 8 - 3)}px`,
                      backgroundColor: 'var(--bg-canvas)',
                      opacity: dimOpacity,
                    }}
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -inset-x-1 -bottom-2 z-10 transition-[top,opacity] duration-150 ease-out"
                    style={{
                      top: `${activeLineBand.bottom + 3}px`,
                      backgroundColor: 'var(--bg-canvas)',
                      opacity: dimOpacity,
                    }}
                  />
                </>
              )}
            </article>
          )}
        </main>

        {/* Non-intrusive Contextual Figure Companion (never shifts active text chunk) */}
        {activeCompanionFigure ? (
          <FigureCompanionCard
            figures={visibleLinkedFigures}
            activeFigure={activeCompanionFigure}
            onSelectFigure={setSelectedFigureId}
            onZoom={(figId) => handleOpenLightbox(figId, 'linked')}
            onDismiss={handleDismissFigure}
            singleLineMode={effectiveSingleLineMode}
          />
        ) : linkedFigures.length > 0 ? (
          <button
            type="button"
            onClick={handleRestoreFigures}
            className="absolute right-4 bottom-4 sm:right-6 sm:bottom-5 z-20 inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-xl text-xs font-medium bg-[var(--bg-surface)]/95 text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-hairline)] shadow-xs transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
          >
            <ImageIcon className="w-3.5 h-3.5 text-[var(--accent)]" aria-hidden="true" />
            <span>
              {linkedFigures[0].label || 'Figure'}
              {linkedFigures.length > 1 ? ` (+${linkedFigures.length - 1})` : ''}
            </span>
          </button>
        ) : null}
      </div>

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
              aria-label={isFullPageMode ? 'Previous page' : 'Previous chunk'}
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
              aria-label={isFullPageMode ? 'Next page' : 'Next chunk'}
              className="inline-flex items-center justify-center min-h-[48px] min-w-[48px] rounded-xl text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors disabled:opacity-30 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
            >
              <ChevronRight className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </footer>

      <FiguresGalleryDrawer
        isOpen={isGalleryOpen}
        isBlockedByLightbox={lightboxFigureId !== null}
        figures={allFigures}
        figureFirstTokenIndex={figureFirstTokenIndex}
        activeChunkFigureIds={activeChunkAllFigureIds}
        onClose={() => setIsGalleryOpen(false)}
        onZoomFigure={(figId) => handleOpenLightbox(figId, 'all')}
        onJumpToReference={handleJumpToFigureReference}
        onUpdateFigure={onUpdateFigure}
      />

      <FigureLightboxModal
        figures={lightboxFigures}
        activeFigureId={lightboxFigureId}
        onSelectFigure={(figId) => {
          setSelectedFigureId(figId);
          setLightboxFigureId(figId);
        }}
        onUpdateFigure={onUpdateFigure}
        onClose={handleCloseLightbox}
      />
    </div>
  );
}

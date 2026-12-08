import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  AlertCircle,
  Ban,
  ChevronLeft,
  ChevronRight,
  Crop,
  Eye,
  EyeOff,
  Image as ImageIcon,
  RotateCcw,
  RotateCw,
  Trash2,
  X,
} from 'lucide-react';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import { loadPdfDocument } from '../parsers/pdfParser';
import type { NormalizedBox, PdfFigureRegion } from '../parsers/types';
import type { FigureRotation, PdfPageCutoffsMap } from '../types/reader';
import { RotatedFigureImage } from './RotatedFigureImage';

export interface PdfCropResult {
  topCutoffRatio?: number;
  bottomCutoffRatio?: number;
  pageCutoffs: PdfPageCutoffsMap;
  excludedPages: number[];
  figureRegions: PdfFigureRegion[];
}

interface PdfCropModalProps {
  isOpen: boolean;
  file: File;
  pageCount: number;
  autoStripMargins: boolean;
  initialTopCutoff?: number;
  initialBottomCutoff?: number;
  initialPageCutoffs?: PdfPageCutoffsMap;
  initialExcludedPages?: number[];
  initialFigures: PdfFigureRegion[];
  onSave: (result: PdfCropResult) => void;
  onClose: () => void;
}

type ResizeCorner = 'nw' | 'ne' | 'sw' | 'se';

type InteractionState =
  | { kind: 'header' }
  | { kind: 'footer' }
  | { kind: 'draw'; startX: number; startY: number; currentX: number; currentY: number }
  | {
      kind: 'move';
      figureId: string;
      startX: number;
      startY: number;
      initialBox: NormalizedBox;
    }
  | {
      kind: 'resize';
      figureId: string;
      corner: ResizeCorner;
      initialBox: NormalizedBox;
    };

const MIN_BOX_SIZE = 0.03;
const MIN_MARGIN_GAP = 0.08;
const DEFAULT_TOP_MARGIN = 0.08;
const DEFAULT_BOTTOM_MARGIN = 0.92;

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function createFigureId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `fig-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function isRenderingCancelledError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { name?: unknown }).name === 'RenderingCancelledException'
  );
}

function nextDefaultFigureLabel(existing: PdfFigureRegion[]): string {
  let maxNum = existing.length;
  for (const fig of existing) {
    const match = fig.label.match(/(\d+)\s*$/);
    if (match) {
      const parsed = Number.parseInt(match[1], 10);
      if (Number.isFinite(parsed) && parsed > maxNum) {
        maxNum = parsed;
      }
    }
  }
  return `Fig. ${maxNum + 1}`;
}

export function PdfCropModal({
  isOpen,
  file,
  pageCount,
  autoStripMargins,
  initialTopCutoff,
  initialBottomCutoff,
  initialPageCutoffs,
  initialExcludedPages,
  initialFigures,
  onSave,
  onClose,
}: PdfCropModalProps) {
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [isRendering, setIsRendering] = useState(true);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [canvasCssSize, setCanvasCssSize] = useState<{ width: number; height: number } | null>(
    null
  );

  const [globalTopCutoff, setGlobalTopCutoff] = useState<number | undefined>(initialTopCutoff);
  const [globalBottomCutoff, setGlobalBottomCutoff] = useState<number | undefined>(
    initialBottomCutoff
  );
  const [pageCutoffs, setPageCutoffs] = useState<PdfPageCutoffsMap>(() => ({
    ...(initialPageCutoffs ?? {}),
  }));
  const [applyToAllPages, setApplyToAllPages] = useState(false);
  const [excludedPages, setExcludedPages] = useState<number[]>(() =>
    [...(initialExcludedPages ?? [])].sort((a, b) => a - b)
  );
  const [figures, setFigures] = useState<PdfFigureRegion[]>(initialFigures);
  const [selectedFigureId, setSelectedFigureId] = useState<string | null>(
    initialFigures[0]?.id ?? null
  );
  const [figurePreviews, setFigurePreviews] = useState<Record<string, string>>({});
  const [interaction, setInteraction] = useState<InteractionState | null>(null);
  const [stageWidth, setStageWidth] = useState(560);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const renderTaskRef = useRef<RenderTask | null>(null);
  const renderTokenRef = useRef(0);
  const renderChainRef = useRef<Promise<void>>(Promise.resolve());

  const cancelActiveRenderTask = () => {
    const activeTask = renderTaskRef.current;
    if (!activeTask) {
      return;
    }
    try {
      activeTask.cancel();
    } catch (error) {
      if (!isRenderingCancelledError(error)) {
        // Ignore synchronous cancellation teardown errors
      }
    }
  };

  // Sync draft state whenever modal opens or closes
  useEffect(() => {
    if (!isOpen) {
      renderTokenRef.current += 1;
      cancelActiveRenderTask();
      setCanvasCssSize(null);
      return;
    }
    setCurrentPage(1);
    setGlobalTopCutoff(initialTopCutoff);
    setGlobalBottomCutoff(initialBottomCutoff);
    setPageCutoffs({ ...(initialPageCutoffs ?? {}) });
    setExcludedPages([...(initialExcludedPages ?? [])].sort((a, b) => a - b));
    setFigures(initialFigures);
    setSelectedFigureId(initialFigures[0]?.id ?? null);
    setFigurePreviews({});
    setInteraction(null);
  }, [
    isOpen,
    initialTopCutoff,
    initialBottomCutoff,
    initialPageCutoffs,
    initialExcludedPages,
    initialFigures,
  ]);

  // Load PDF document once while modal is open
  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const loadToken = ++renderTokenRef.current;
    cancelActiveRenderTask();
    let loadedDestroy: (() => Promise<void>) | null = null;
    setRenderError(null);
    setCanvasCssSize(null);
    setIsRendering(true);

    loadPdfDocument(file)
      .then((handle) => {
        if (renderTokenRef.current !== loadToken) {
          void handle.destroy();
          return;
        }
        loadedDestroy = handle.destroy;
        setPdfDoc(handle.pdf);
      })
      .catch((error) => {
        if (renderTokenRef.current !== loadToken || isRenderingCancelledError(error)) {
          return;
        }
        setRenderError(
          error instanceof Error ? error.message : 'Unable to preview this PDF file.'
        );
        setIsRendering(false);
      });

    return () => {
      renderTokenRef.current += 1;
      cancelActiveRenderTask();
      setPdfDoc(null);
      if (loadedDestroy) {
        void loadedDestroy();
      }
    };
  }, [isOpen, file]);

  // Track preview stage container width for crisp responsive rendering
  useEffect(() => {
    if (!isOpen || typeof ResizeObserver === 'undefined') {
      return;
    }
    const stageEl = stageRef.current;
    if (!stageEl) {
      return;
    }

    const updateWidth = () => {
      const available = Math.max(260, Math.min(680, Math.floor(stageEl.clientWidth - 32)));
      setStageWidth((prev) => (prev === available ? prev : available));
    };

    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    observer.observe(stageEl);

    return () => observer.disconnect();
  }, [isOpen]);

  // Render active page to canvas with single-flight serialization, safe cancellation, and stale-token guards
  useEffect(() => {
    if (!isOpen || !pdfDoc) {
      return;
    }

    const token = ++renderTokenRef.current;
    cancelActiveRenderTask();
    setIsRendering(true);
    setRenderError(null);

    const runRender = async () => {
      if (renderTokenRef.current !== token) {
        return;
      }

      // Ensure any prior RenderTask has been cancelled and fully settled before touching the canvas
      const previousTask = renderTaskRef.current;
      if (previousTask) {
        try {
          previousTask.cancel();
        } catch (cancelErr) {
          if (!isRenderingCancelledError(cancelErr)) {
            // Ignore cancellation teardown error on superseded render
          }
        }
        try {
          await previousTask.promise;
        } catch (prevErr) {
          if (!isRenderingCancelledError(prevErr)) {
            // Prior render failure should not block the newly requested render
          }
        } finally {
          if (renderTaskRef.current === previousTask) {
            renderTaskRef.current = null;
          }
        }
      }

      if (renderTokenRef.current !== token) {
        return;
      }

      let currentRenderTask: RenderTask | null = null;

      try {
        const page = await pdfDoc.getPage(currentPage);
        if (renderTokenRef.current !== token) {
          return;
        }

        const canvas = canvasRef.current;
        if (!canvas || !canvas.isConnected || canvas.getClientRects().length === 0) {
          return;
        }

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          throw new Error('Could not initialize 2D canvas context for PDF preview.');
        }

        const baseViewport = page.getViewport({ scale: 1 });
        const safeTargetWidth = Math.max(200, stageWidth);
        const cssScale = safeTargetWidth / baseViewport.width;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const viewport = page.getViewport({ scale: cssScale * dpr });

        const cssWidth = Math.max(1, Math.floor(baseViewport.width * cssScale));
        const cssHeight = Math.max(1, Math.floor(baseViewport.height * cssScale));

        if (renderTokenRef.current !== token) {
          return;
        }

        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));
        canvas.style.width = `${cssWidth}px`;
        canvas.style.height = `${cssHeight}px`;
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        const renderTask = page.render({ canvas, canvasContext: ctx, viewport });
        currentRenderTask = renderTask;
        renderTaskRef.current = renderTask;

        await renderTask.promise;

        if (renderTokenRef.current !== token) {
          return;
        }

        setCanvasCssSize({ width: cssWidth, height: cssHeight });
        setIsRendering(false);
      } catch (error) {
        if (isRenderingCancelledError(error) || renderTokenRef.current !== token) {
          return;
        }
        setCanvasCssSize(null);
        setRenderError(
          error instanceof Error ? error.message : 'Could not render this PDF page.'
        );
        setIsRendering(false);
      } finally {
        if (currentRenderTask && renderTaskRef.current === currentRenderTask) {
          renderTaskRef.current = null;
        }
      }
    };

    renderChainRef.current = renderChainRef.current.then(runRender, runRender);

    return () => {
      renderTokenRef.current += 1;
      cancelActiveRenderTask();
    };
  }, [isOpen, pdfDoc, currentPage, stageWidth]);

  // Snapshot lightweight cropped thumbnails for figures on the active page so rotation previews live
  useEffect(() => {
    if (!isOpen || isRendering || !canvasCssSize || interaction !== null) {
      return;
    }
    const sourceCanvas = canvasRef.current;
    if (!sourceCanvas || sourceCanvas.width <= 0 || sourceCanvas.height <= 0) {
      return;
    }
    const pageFigs = figures.filter((fig) => fig.pageNumber === currentPage);
    if (pageFigs.length === 0) {
      return;
    }

    const updates: Record<string, string> = {};
    for (const fig of pageFigs) {
      const sx = Math.round(clamp01(fig.box.x) * sourceCanvas.width);
      const sy = Math.round(clamp01(fig.box.y) * sourceCanvas.height);
      const sw = Math.max(1, Math.round(clamp01(fig.box.width) * sourceCanvas.width));
      const sh = Math.max(1, Math.round(clamp01(fig.box.height) * sourceCanvas.height));
      const maxDim = 280;
      const scale = Math.min(1, maxDim / Math.max(sw, sh));
      const thumbCanvas = document.createElement('canvas');
      thumbCanvas.width = Math.max(1, Math.round(sw * scale));
      thumbCanvas.height = Math.max(1, Math.round(sh * scale));
      const ctx = thumbCanvas.getContext('2d');
      if (!ctx) {
        continue;
      }
      try {
        ctx.drawImage(sourceCanvas, sx, sy, sw, sh, 0, 0, thumbCanvas.width, thumbCanvas.height);
        updates[fig.id] = thumbCanvas.toDataURL('image/png');
      } catch {
        // Ignore transient canvas snapshot errors
      }
    }

    if (Object.keys(updates).length > 0) {
      setFigurePreviews((prev) => ({ ...prev, ...updates }));
    }
  }, [isOpen, isRendering, canvasCssSize, interaction, figures, currentPage]);

  // Keyboard navigation inside modal (Escape to close, Left/Right to flip pages when not typing)
  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isInput =
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA');

      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }

      if (isInput) {
        return;
      }

      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        setCurrentPage((p) => Math.max(1, p - 1));
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        setCurrentPage((p) => Math.min(pageCount, p + 1));
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, pageCount, onClose]);

  if (!isOpen) {
    return null;
  }

  const fallbackTop = globalTopCutoff ?? (autoStripMargins ? DEFAULT_TOP_MARGIN : 0);
  const fallbackBottom = globalBottomCutoff ?? (autoStripMargins ? DEFAULT_BOTTOM_MARGIN : 1);
  const currentPageOverride = pageCutoffs[currentPage];
  const topCutoff = currentPageOverride?.topCutoffRatio ?? fallbackTop;
  const bottomCutoff = currentPageOverride?.bottomCutoffRatio ?? fallbackBottom;
  const hasGlobalCutoffs = globalTopCutoff !== undefined || globalBottomCutoff !== undefined;
  const hasCurrentPageOverride =
    currentPageOverride?.topCutoffRatio !== undefined ||
    currentPageOverride?.bottomCutoffRatio !== undefined;
  const customPageCount = Object.keys(pageCutoffs).length;
  const hasAnyCustomMargins = hasGlobalCutoffs || customPageCount > 0;
  const isCurrentPageExcluded = excludedPages.includes(currentPage);

  const getNormalizedPointer = (
    event: ReactPointerEvent<HTMLElement>
  ): { x: number; y: number } | null => {
    const overlay = overlayRef.current;
    if (!overlay) {
      return null;
    }
    const rect = overlay.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return null;
    }
    return {
      x: clamp01((event.clientX - rect.left) / rect.width),
      y: clamp01((event.clientY - rect.top) / rect.height),
    };
  };

  const handleOverlayPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || isCurrentPageExcluded) {
      return;
    }
    const point = getNormalizedPointer(event);
    if (!point) {
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    setSelectedFigureId(null);
    setInteraction({
      kind: 'draw',
      startX: point.x,
      startY: point.y,
      currentX: point.x,
      currentY: point.y,
    });
  };

  const handleHeaderLinePointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    if (isCurrentPageExcluded) {
      return;
    }
    overlayRef.current?.setPointerCapture(event.pointerId);
    setInteraction({ kind: 'header' });
  };

  const handleFooterLinePointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    if (isCurrentPageExcluded) {
      return;
    }
    overlayRef.current?.setPointerCapture(event.pointerId);
    setInteraction({ kind: 'footer' });
  };

  const handleFigureMovePointerDown = (
    event: ReactPointerEvent<HTMLDivElement>,
    figure: PdfFigureRegion
  ) => {
    event.stopPropagation();
    if (isCurrentPageExcluded) {
      return;
    }
    const point = getNormalizedPointer(event);
    if (!point) {
      return;
    }
    overlayRef.current?.setPointerCapture(event.pointerId);
    setSelectedFigureId(figure.id);
    setInteraction({
      kind: 'move',
      figureId: figure.id,
      startX: point.x,
      startY: point.y,
      initialBox: { ...figure.box },
    });
  };

  const handleFigureResizePointerDown = (
    event: ReactPointerEvent<HTMLButtonElement>,
    figure: PdfFigureRegion,
    corner: ResizeCorner
  ) => {
    event.stopPropagation();
    if (isCurrentPageExcluded) {
      return;
    }
    overlayRef.current?.setPointerCapture(event.pointerId);
    setSelectedFigureId(figure.id);
    setInteraction({
      kind: 'resize',
      figureId: figure.id,
      corner,
      initialBox: { ...figure.box },
    });
  };

  const handleOverlayPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!interaction) {
      return;
    }
    const point = getNormalizedPointer(event);
    if (!point) {
      return;
    }

    if (interaction.kind === 'header') {
      const nextTop = Math.min(bottomCutoff - MIN_MARGIN_GAP, Math.max(0, point.y));
      if (applyToAllPages) {
        setGlobalTopCutoff(nextTop);
        setGlobalBottomCutoff((prev) => prev ?? bottomCutoff);
        setPageCutoffs({});
      } else {
        setPageCutoffs((prev) => ({
          ...prev,
          [currentPage]: {
            topCutoffRatio: nextTop,
            bottomCutoffRatio: prev[currentPage]?.bottomCutoffRatio ?? bottomCutoff,
          },
        }));
      }
      return;
    }

    if (interaction.kind === 'footer') {
      const nextBottom = Math.max(topCutoff + MIN_MARGIN_GAP, Math.min(1, point.y));
      if (applyToAllPages) {
        setGlobalBottomCutoff(nextBottom);
        setGlobalTopCutoff((prev) => prev ?? topCutoff);
        setPageCutoffs({});
      } else {
        setPageCutoffs((prev) => ({
          ...prev,
          [currentPage]: {
            topCutoffRatio: prev[currentPage]?.topCutoffRatio ?? topCutoff,
            bottomCutoffRatio: nextBottom,
          },
        }));
      }
      return;
    }

    if (interaction.kind === 'draw') {
      setInteraction({
        ...interaction,
        currentX: point.x,
        currentY: point.y,
      });
      return;
    }

    if (interaction.kind === 'move') {
      const dx = point.x - interaction.startX;
      const dy = point.y - interaction.startY;
      const nextX = Math.min(1 - interaction.initialBox.width, Math.max(0, interaction.initialBox.x + dx));
      const nextY = Math.min(1 - interaction.initialBox.height, Math.max(0, interaction.initialBox.y + dy));

      setFigures((prev) =>
        prev.map((fig) =>
          fig.id === interaction.figureId
            ? { ...fig, box: { ...fig.box, x: nextX, y: nextY } }
            : fig
        )
      );
      return;
    }

    if (interaction.kind === 'resize') {
      const { initialBox, corner, figureId } = interaction;
      const leftEdge = initialBox.x;
      const rightEdge = initialBox.x + initialBox.width;
      const topEdge = initialBox.y;
      const bottomEdge = initialBox.y + initialBox.height;

      let nextLeft = leftEdge;
      let nextRight = rightEdge;
      let nextTop = topEdge;
      let nextBottom = bottomEdge;

      if (corner === 'nw' || corner === 'sw') {
        nextLeft = Math.min(rightEdge - MIN_BOX_SIZE, Math.max(0, point.x));
      }
      if (corner === 'ne' || corner === 'se') {
        nextRight = Math.max(leftEdge + MIN_BOX_SIZE, Math.min(1, point.x));
      }
      if (corner === 'nw' || corner === 'ne') {
        nextTop = Math.min(bottomEdge - MIN_BOX_SIZE, Math.max(0, point.y));
      }
      if (corner === 'sw' || corner === 'se') {
        nextBottom = Math.max(topEdge + MIN_BOX_SIZE, Math.min(1, point.y));
      }

      const nextBox: NormalizedBox = {
        x: nextLeft,
        y: nextTop,
        width: nextRight - nextLeft,
        height: nextBottom - nextTop,
      };

      setFigures((prev) =>
        prev.map((fig) => (fig.id === figureId ? { ...fig, box: nextBox } : fig))
      );
    }
  };

  const handleOverlayPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!interaction) {
      return;
    }

    if (overlayRef.current?.hasPointerCapture(event.pointerId)) {
      overlayRef.current.releasePointerCapture(event.pointerId);
    }

    if (interaction.kind === 'draw') {
      const x = Math.min(interaction.startX, interaction.currentX);
      const y = Math.min(interaction.startY, interaction.currentY);
      const width = Math.abs(interaction.currentX - interaction.startX);
      const height = Math.abs(interaction.currentY - interaction.startY);

      if (width >= MIN_BOX_SIZE && height >= MIN_BOX_SIZE) {
        const newFigure: PdfFigureRegion = {
          id: createFigureId(),
          label: nextDefaultFigureLabel(figures),
          caption: '',
          pageNumber: currentPage,
          box: { x, y, width, height },
        };
        setFigures((prev) => [...prev, newFigure]);
        setSelectedFigureId(newFigure.id);
      }
    }

    setInteraction(null);
  };

  const handleApplyCurrentCutoffsToAll = () => {
    setGlobalTopCutoff(topCutoff);
    setGlobalBottomCutoff(bottomCutoff);
    setPageCutoffs({});
  };

  const handleResetCurrentPageMargins = () => {
    setPageCutoffs((prev) => {
      if (!(currentPage in prev)) {
        return prev;
      }
      const next = { ...prev };
      delete next[currentPage];
      return next;
    });
  };

  const handleResetAllMargins = () => {
    setGlobalTopCutoff(undefined);
    setGlobalBottomCutoff(undefined);
    setPageCutoffs({});
  };

  const handleToggleExcludePage = (pageNum: number) => {
    setExcludedPages((prev) => {
      if (prev.includes(pageNum)) {
        return prev.filter((p) => p !== pageNum);
      }
      return [...prev, pageNum].sort((a, b) => a - b);
    });
    setInteraction(null);
  };

  const handleUpdateFigure = (
    figureId: string,
    patch: Partial<Pick<PdfFigureRegion, 'label' | 'caption' | 'rotation' | 'hidden'>>
  ) => {
    setFigures((prev) =>
      prev.map((fig) => (fig.id === figureId ? { ...fig, ...patch } : fig))
    );
  };

  const handleRotateFigure = (figureId: string, delta: 90 | 270) => {
    setFigures((prev) =>
      prev.map((fig) => {
        if (fig.id !== figureId) {
          return fig;
        }
        const currentRot = fig.rotation ?? 0;
        const nextRot = ((currentRot + delta) % 360) as FigureRotation;
        return { ...fig, rotation: nextRot === 0 ? undefined : nextRot };
      })
    );
  };

  const handleDeleteFigure = (figureId: string) => {
    setFigures((prev) => prev.filter((fig) => fig.id !== figureId));
    setFigurePreviews((prev) => {
      if (!(figureId in prev)) {
        return prev;
      }
      const next = { ...prev };
      delete next[figureId];
      return next;
    });
    if (selectedFigureId === figureId) {
      setSelectedFigureId(null);
    }
  };

  const handleSave = () => {
    const normalizedPageCutoffs: PdfPageCutoffsMap = {};
    for (const [pageKey, entry] of Object.entries(pageCutoffs)) {
      const pageNum = Number.parseInt(pageKey, 10);
      if (!Number.isFinite(pageNum) || pageNum < 1) {
        continue;
      }
      const roundedTop =
        entry.topCutoffRatio !== undefined ? Number(entry.topCutoffRatio.toFixed(4)) : undefined;
      const roundedBottom =
        entry.bottomCutoffRatio !== undefined
          ? Number(entry.bottomCutoffRatio.toFixed(4))
          : undefined;
      if (roundedTop !== undefined || roundedBottom !== undefined) {
        normalizedPageCutoffs[pageNum] = {
          topCutoffRatio: roundedTop,
          bottomCutoffRatio: roundedBottom,
        };
      }
    }

    onSave({
      topCutoffRatio:
        globalTopCutoff !== undefined ? Number(globalTopCutoff.toFixed(4)) : undefined,
      bottomCutoffRatio:
        globalBottomCutoff !== undefined ? Number(globalBottomCutoff.toFixed(4)) : undefined,
      pageCutoffs: normalizedPageCutoffs,
      excludedPages,
      figureRegions: figures,
    });
  };

  const currentPageFigures = figures.filter((fig) => fig.pageNumber === currentPage);
  const hiddenFigureCount = figures.filter((fig) => fig.hidden).length;

  const draftDrawBox: NormalizedBox | null =
    interaction?.kind === 'draw'
      ? {
          x: Math.min(interaction.startX, interaction.currentX),
          y: Math.min(interaction.startY, interaction.currentY),
          width: Math.abs(interaction.currentX - interaction.startX),
          height: Math.abs(interaction.currentY - interaction.startY),
        }
      : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="pdf-crop-modal-title"
        className="w-full sm:max-w-5xl h-[94dvh] sm:h-[90dvh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-hairline)] overflow-hidden"
        style={{ boxShadow: 'var(--shadow-modal)' }}
      >
        {/* Top bar */}
        <div className="shrink-0 flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-b border-[var(--border-hairline)]">
          <div className="min-w-0 flex items-center gap-2.5">
            <Crop className="w-4 h-4 text-[var(--accent)] shrink-0" aria-hidden="true" />
            <h2
              id="pdf-crop-modal-title"
              className="text-sm sm:text-base font-semibold tracking-tight truncate"
            >
              {file.name}
            </h2>
          </div>

          {/* Page navigation & exclusion controls */}
          <div className="flex items-center gap-2 shrink-0">
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={currentPage <= 1}
                aria-label="Previous page"
                className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] rounded-xl text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors disabled:opacity-35"
              >
                <ChevronLeft className="w-4 h-4" aria-hidden="true" />
              </button>
              <span className="px-2 text-xs sm:text-sm font-medium text-[var(--text-secondary)] tabular-nums whitespace-nowrap">
                Page {currentPage} of {pageCount}
              </span>
              <button
                type="button"
                onClick={() => setCurrentPage((p) => Math.min(pageCount, p + 1))}
                disabled={currentPage >= pageCount}
                aria-label="Next page"
                className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] rounded-xl text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors disabled:opacity-35"
              >
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => handleToggleExcludePage(currentPage)}
              className={`inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
                isCurrentPageExcluded
                  ? 'bg-[var(--danger-soft)] text-[var(--danger)] border-[var(--danger)]/35 hover:bg-[var(--danger)] hover:text-white'
                  : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] border-[var(--border-hairline)] hover:text-[var(--danger)] hover:border-[var(--danger)]/35'
              }`}
            >
              <Ban className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">
                {isCurrentPageExcluded ? 'Page Excluded (Click to Restore)' : 'Exclude Page'}
              </span>
              <span className="sm:hidden">
                {isCurrentPageExcluded ? 'Excluded' : 'Exclude'}
              </span>
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close PDF cropper"
            className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] -mr-1 rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors shrink-0"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Main body: interactive canvas + inspector sidebar */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
          {/* Interactive PDF Canvas Stage */}
          <div
            ref={stageRef}
            className="flex-1 min-h-0 overflow-y-scroll overflow-x-auto bg-[var(--bg-subtle)] flex flex-col items-center p-4 sm:p-6 gap-4"
          >
            {renderError && (
              <div
                role="alert"
                className="w-full max-w-lg flex items-start gap-2.5 text-sm text-[var(--danger)] px-4 py-3 rounded-xl bg-[var(--danger-soft)] border border-[var(--danger)]/20"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{renderError}</span>
              </div>
            )}

            <div className="relative inline-block shadow-md rounded-sm bg-white select-none">
              <canvas
                ref={canvasRef}
                className={`block rounded-sm transition-opacity ${
                  isCurrentPageExcluded ? 'opacity-30 grayscale-[45%]' : 'opacity-100'
                }`}
              />

              {isRendering && !renderError && (
                <div className="absolute inset-0 bg-[var(--bg-surface)]/75 flex items-center justify-center text-xs font-medium text-[var(--text-secondary)]">
                  Rendering page {currentPage}…
                </div>
              )}

              {/* Dimmed overlay badge when the current page is excluded */}
              {canvasCssSize && !renderError && isCurrentPageExcluded && (
                <div
                  className="absolute inset-0 z-30 flex flex-col items-center justify-center gap-3 p-6 text-center bg-slate-950/20"
                  style={{
                    width: `${canvasCssSize.width}px`,
                    height: `${canvasCssSize.height}px`,
                  }}
                >
                  <div className="max-w-xs rounded-2xl bg-[var(--bg-surface)]/95 border border-[var(--danger)]/35 px-5 py-4 shadow-md space-y-2.5">
                    <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--danger)]">
                      <Ban className="w-4 h-4" aria-hidden="true" />
                      <span>Page {currentPage} Excluded</span>
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                      Text and figures on this page will be skipped completely during import.
                    </p>
                    <button
                      type="button"
                      onClick={() => handleToggleExcludePage(currentPage)}
                      className="inline-flex items-center justify-center gap-1.5 min-h-[36px] px-3.5 rounded-xl text-xs font-semibold bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] transition-colors whitespace-nowrap"
                    >
                      <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Restore Page {currentPage}</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Normalized 0-1 interactive overlay strictly matching canvas CSS dimensions */}
              {canvasCssSize && !renderError && !isCurrentPageExcluded && (
                  <div
                    ref={overlayRef}
                    onPointerDown={handleOverlayPointerDown}
                    onPointerMove={handleOverlayPointerMove}
                    onPointerUp={handleOverlayPointerUp}
                    onPointerCancel={handleOverlayPointerUp}
                    className="absolute inset-0 cursor-crosshair touch-none"
                    style={{
                      width: `${canvasCssSize.width}px`,
                      height: `${canvasCssSize.height}px`,
                    }}
                  >
                    {/* Shaded excluded top margin */}
                    {topCutoff > 0 && (
                      <div
                        className="pointer-events-none absolute left-0 right-0 top-0 bg-slate-900/18"
                        style={{ height: `${topCutoff * 100}%` }}
                      />
                    )}

                    {/* Shaded excluded bottom margin */}
                    {bottomCutoff < 1 && (
                      <div
                        className="pointer-events-none absolute left-0 right-0 bottom-0 bg-slate-900/18"
                        style={{ height: `${(1 - bottomCutoff) * 100}%` }}
                      />
                    )}

                    {/* Header Cutoff draggable horizontal line */}
                    <div
                      className="absolute left-0 right-0 z-20 border-t-2 border-dashed border-[var(--accent)]"
                      style={{ top: `${topCutoff * 100}%` }}
                    >
                      <button
                        type="button"
                        onPointerDown={handleHeaderLinePointerDown}
                        className="absolute left-2 -translate-y-1/2 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-[var(--accent)] text-[var(--accent-fg)] shadow-sm cursor-ns-resize whitespace-nowrap tabular-nums"
                        aria-label="Drag header cutoff line"
                      >
                        Header cutoff · {Math.round(topCutoff * 100)}%
                      </button>
                    </div>

                    {/* Footer Cutoff draggable horizontal line */}
                    <div
                      className="absolute left-0 right-0 z-20 border-t-2 border-dashed border-[var(--accent)]"
                      style={{ top: `${bottomCutoff * 100}%` }}
                    >
                      <button
                        type="button"
                        onPointerDown={handleFooterLinePointerDown}
                        className="absolute right-2 -translate-y-1/2 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-[var(--accent)] text-[var(--accent-fg)] shadow-sm cursor-ns-resize whitespace-nowrap tabular-nums"
                        aria-label="Drag footer cutoff line"
                      >
                        Footer cutoff · {Math.round(bottomCutoff * 100)}%
                      </button>
                    </div>

                    {/* Saved figure boxes on the current page */}
                    {currentPageFigures.map((figure) => {
                      const isSelected = figure.id === selectedFigureId;
                      const isHidden = Boolean(figure.hidden);
                      const rotationDeg = figure.rotation ?? 0;
                      const badgeSuffix = [
                        rotationDeg ? `${rotationDeg}°` : null,
                        isHidden ? 'Hidden' : null,
                      ]
                        .filter(Boolean)
                        .join(' · ');

                      return (
                        <div
                          key={figure.id}
                          onPointerDown={(event) => handleFigureMovePointerDown(event, figure)}
                          className={`absolute z-10 cursor-move border-2 rounded-xs transition-colors ${
                            isHidden
                              ? isSelected
                                ? 'border-dashed border-slate-500 bg-slate-500/15'
                                : 'border-dashed border-slate-400/90 bg-slate-400/10 hover:bg-slate-400/15'
                              : isSelected
                                ? 'border-amber-600 bg-amber-500/15'
                                : 'border-amber-600/80 bg-amber-500/10 hover:bg-amber-500/15'
                          }`}
                          style={{
                            left: `${figure.box.x * 100}%`,
                            top: `${figure.box.y * 100}%`,
                            width: `${figure.box.width * 100}%`,
                            height: `${figure.box.height * 100}%`,
                          }}
                        >
                          <span
                            className={`pointer-events-none absolute -top-6 left-0 px-1.5 py-0.5 rounded text-[11px] font-semibold text-white whitespace-nowrap shadow-xs ${
                              isHidden ? 'bg-slate-600' : 'bg-amber-600'
                            }`}
                          >
                            {figure.label || 'Figure'}
                            {badgeSuffix ? ` · ${badgeSuffix}` : ''}
                          </span>

                          {/* 4 corner resize handles */}
                          {(
                            [
                              { corner: 'nw', pos: '-top-1.5 -left-1.5 cursor-nwse-resize' },
                              { corner: 'ne', pos: '-top-1.5 -right-1.5 cursor-nesw-resize' },
                              { corner: 'sw', pos: '-bottom-1.5 -left-1.5 cursor-nesw-resize' },
                              { corner: 'se', pos: '-bottom-1.5 -right-1.5 cursor-nwse-resize' },
                            ] as const
                          ).map(({ corner, pos }) => (
                            <button
                              key={corner}
                              type="button"
                              aria-label={`Resize ${figure.label} ${corner} corner`}
                              onPointerDown={(event) =>
                                handleFigureResizePointerDown(event, figure, corner)
                              }
                              className={`absolute w-3.5 h-3.5 rounded-xs bg-white border-2 ${
                                isHidden ? 'border-slate-500' : 'border-amber-600'
                              } ${pos}`}
                            />
                          ))}
                        </div>
                      );
                    })}

                    {/* Live draft box while drawing */}
                    {draftDrawBox && (
                      <div
                        className="pointer-events-none absolute z-30 border-2 border-dashed border-amber-600 bg-amber-500/15"
                        style={{
                          left: `${draftDrawBox.x * 100}%`,
                          top: `${draftDrawBox.y * 100}%`,
                          width: `${draftDrawBox.width * 100}%`,
                          height: `${draftDrawBox.height * 100}%`,
                        }}
                      />
                    )}
                  </div>
                )}
              </div>
          </div>

          {/* Right Inspector Sidebar */}
          <aside className="shrink-0 w-full lg:w-80 max-h-[34dvh] lg:max-h-none border-t lg:border-t-0 lg:border-l border-[var(--border-hairline)] bg-[var(--bg-surface)] flex flex-col overflow-y-auto">
            {/* Margins section */}
            <div className="p-4 sm:p-5 space-y-3 border-b border-[var(--border-hairline)]">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                  Page Margins · Page {currentPage}
                </h3>
                {hasAnyCustomMargins && (
                  <button
                    type="button"
                    onClick={handleResetAllMargins}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent)] hover:underline whitespace-nowrap"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                    <span>Reset All</span>
                  </button>
                )}
              </div>

              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-medium text-[var(--text-primary)]">
                    Apply to All Pages
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)] leading-snug">
                    {applyToAllPages
                      ? 'Dragging updates every page together.'
                      : 'Dragging adjusts only the current page.'}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={applyToAllPages}
                  onClick={() => setApplyToAllPages((prev) => !prev)}
                  className={`relative inline-flex items-center h-6 w-10 shrink-0 rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
                    applyToAllPages ? 'bg-[var(--accent)]' : 'bg-[var(--bg-control)]'
                  }`}
                >
                  <span className="sr-only">Toggle Apply Cutoffs to All Pages</span>
                  <span
                    className={`inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${
                      applyToAllPages ? 'translate-x-5' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--text-secondary)] tabular-nums">
                <span>Header: {Math.round(topCutoff * 100)}%</span>
                <span aria-hidden="true">·</span>
                <span>Footer: {Math.round(bottomCutoff * 100)}%</span>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-[var(--text-primary)]">
                  {hasCurrentPageOverride
                    ? `Page ${currentPage} custom`
                    : hasGlobalCutoffs
                      ? 'All pages'
                      : 'Auto'}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleApplyCurrentCutoffsToAll}
                  disabled={isCurrentPageExcluded}
                  className="inline-flex items-center justify-center min-h-[32px] px-2.5 rounded-lg text-xs font-medium bg-[var(--bg-subtle)] hover:bg-[var(--bg-control)] text-[var(--text-primary)] border border-[var(--border-hairline)] transition-colors whitespace-nowrap disabled:opacity-40"
                >
                  Apply Page {currentPage} to All Pages
                </button>
                {hasCurrentPageOverride && (
                  <button
                    type="button"
                    onClick={handleResetCurrentPageMargins}
                    className="inline-flex items-center justify-center min-h-[32px] px-2.5 rounded-lg text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors whitespace-nowrap"
                  >
                    Reset Page
                  </button>
                )}
              </div>

              {customPageCount > 0 && (
                <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
                  {customPageCount} {customPageCount === 1 ? 'page has' : 'pages have'} custom
                  per-page cutoffs.
                </p>
              )}
            </div>

            {/* Excluded pages summary section */}
            {excludedPages.length > 0 && (
              <div className="p-4 sm:px-5 space-y-2 border-b border-[var(--border-hairline)]">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-[var(--danger)] tabular-nums">
                    Excluded Pages ({excludedPages.length})
                  </h3>
                  <button
                    type="button"
                    onClick={() => setExcludedPages([])}
                    className="text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:underline whitespace-nowrap"
                  >
                    Restore All
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {excludedPages.map((pageNum) => (
                    <button
                      key={pageNum}
                      type="button"
                      onClick={() => setCurrentPage(pageNum)}
                      title={`Jump to excluded page ${pageNum}`}
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium border transition-colors tabular-nums ${
                        pageNum === currentPage
                          ? 'bg-[var(--danger-soft)] text-[var(--danger)] border-[var(--danger)]/40'
                          : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] border-[var(--border-hairline)] hover:border-[var(--danger)]/40'
                      }`}
                    >
                      <span>P.{pageNum}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Figures section */}
            <div className="p-4 sm:p-5 space-y-3 flex-1">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-[var(--text-primary)] tabular-nums">
                  Figures ({figures.length}
                  {hiddenFigureCount > 0 ? ` · ${hiddenFigureCount} hidden` : ''})
                </h3>
                <span className="text-[11px] text-[var(--text-muted)]">
                  Drag on page to add
                </span>
              </div>

              {figures.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[var(--border-hairline)] p-4 text-center space-y-1.5">
                  <ImageIcon
                    className="w-4 h-4 mx-auto text-[var(--text-muted)]"
                    aria-hidden="true"
                  />
                  <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                    Click and drag anywhere on a page to select a chart, table, or diagram to crop
                    at high resolution.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {figures.map((figure) => {
                    const isSelected = figure.id === selectedFigureId;
                    const isHidden = Boolean(figure.hidden);
                    const rotationDeg = figure.rotation ?? 0;
                    const previewUrl = figurePreviews[figure.id];

                    return (
                      <div
                        key={figure.id}
                        onClick={() => {
                          setSelectedFigureId(figure.id);
                          setCurrentPage(figure.pageNumber);
                        }}
                        className={`p-3 rounded-xl border transition-colors cursor-pointer space-y-2.5 ${
                          isSelected
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                            : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-[11px] font-medium text-[var(--text-muted)] tabular-nums">
                              Page {figure.pageNumber}
                            </span>
                            {rotationDeg > 0 && (
                              <span className="px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[10px] font-semibold text-[var(--text-secondary)] tabular-nums">
                                {rotationDeg}°
                              </span>
                            )}
                            {isHidden && (
                              <span className="px-1.5 py-0.5 rounded bg-[var(--bg-control)] text-[10px] font-semibold text-[var(--text-muted)]">
                                Hidden
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                handleUpdateFigure(figure.id, { hidden: !isHidden });
                              }}
                              aria-label={
                                isHidden
                                  ? `Show ${figure.label} in active view`
                                  : `Hide ${figure.label} from active view`
                              }
                              title={
                                isHidden
                                  ? 'Hidden from active reading view (click to show)'
                                  : 'Hide from active reading view'
                              }
                              className={`inline-flex items-center justify-center w-7 h-7 rounded-lg transition-colors ${
                                isHidden
                                  ? 'text-[var(--text-primary)] bg-[var(--bg-control)]'
                                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]'
                              }`}
                            >
                              {isHidden ? (
                                <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                              ) : (
                                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                              )}
                            </button>

                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                handleDeleteFigure(figure.id);
                              }}
                              aria-label={`Remove ${figure.label}`}
                              className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-[var(--text-muted)] hover:text-[var(--danger)] hover:bg-[var(--danger-soft)] transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>

                        {/* Live rotated crop preview */}
                        {previewUrl && (
                          <div
                            className={`w-full h-24 rounded-lg border border-[var(--border-hairline)] bg-white p-1.5 overflow-hidden transition-opacity ${
                              isHidden ? 'opacity-45' : 'opacity-100'
                            }`}
                          >
                            <RotatedFigureImage
                              src={previewUrl}
                              alt={`${figure.label || 'Figure'} preview`}
                              rotation={rotationDeg}
                              fillContainer
                              className="w-full h-full"
                            />
                          </div>
                        )}

                        {/* Rotation & visibility controls */}
                        <div
                          className="flex items-center gap-1.5"
                          onClick={(event) => event.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => handleRotateFigure(figure.id, 270)}
                            aria-label={`Rotate ${figure.label || 'figure'} 90 degrees counter-clockwise`}
                            className="flex-1 inline-flex items-center justify-center gap-1 min-h-[30px] px-2 rounded-lg text-[11px] font-medium bg-[var(--bg-surface)] hover:bg-[var(--bg-control)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-hairline)] transition-colors whitespace-nowrap"
                          >
                            <RotateCcw className="w-3 h-3 shrink-0" aria-hidden="true" />
                            <span>90° CCW</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRotateFigure(figure.id, 90)}
                            aria-label={`Rotate ${figure.label || 'figure'} 90 degrees clockwise`}
                            className="flex-1 inline-flex items-center justify-center gap-1 min-h-[30px] px-2 rounded-lg text-[11px] font-medium bg-[var(--bg-surface)] hover:bg-[var(--bg-control)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-hairline)] transition-colors whitespace-nowrap"
                          >
                            <RotateCw className="w-3 h-3 shrink-0" aria-hidden="true" />
                            <span>90° CW</span>
                          </button>
                        </div>

                        <div className="space-y-1.5">
                          <input
                            type="text"
                            value={figure.label}
                            onClick={(event) => event.stopPropagation()}
                            onChange={(event) =>
                              handleUpdateFigure(figure.id, { label: event.target.value })
                            }
                            placeholder="Fig. 1"
                            aria-label="Figure label"
                            className="w-full px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-hairline)] focus:outline-none focus:border-[var(--accent)]"
                          />
                          <input
                            type="text"
                            value={figure.caption ?? ''}
                            onClick={(event) => event.stopPropagation()}
                            onChange={(event) =>
                              handleUpdateFigure(figure.id, { caption: event.target.value })
                            }
                            placeholder="Optional caption…"
                            aria-label="Figure caption"
                            className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-[var(--bg-surface)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] border border-[var(--border-hairline)] focus:outline-none focus:border-[var(--accent)]"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </aside>
        </div>

        {/* Footer */}
        <div className="shrink-0 flex items-center justify-between gap-4 px-4 sm:px-6 py-3 border-t border-[var(--border-hairline)] bg-[var(--bg-surface)]">
          <div className="hidden sm:flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)] tabular-nums">
            <span>
              {customPageCount > 0
                ? `${customPageCount} ${customPageCount === 1 ? 'page' : 'pages'} custom margins`
                : hasGlobalCutoffs
                  ? 'Custom margins active'
                  : 'Auto margins'}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {figures.length} {figures.length === 1 ? 'figure' : 'figures'}
              {hiddenFigureCount > 0 ? ` (${hiddenFigureCount} hidden)` : ''}
            </span>
            {excludedPages.length > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-[var(--danger)]">
                  {excludedPages.length} {excludedPages.length === 1 ? 'page' : 'pages'} excluded
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 rounded-xl text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors whitespace-nowrap"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="min-h-[44px] px-5 rounded-xl text-sm font-semibold bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] transition-colors whitespace-nowrap"
            >
              Save Crop &amp; Figures
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ImageOff,
  RotateCcw,
  RotateCw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useFigureImageUrl } from '../hooks/useFigureImageUrl';
import type { DocumentFigure, FigureRotation } from '../types/reader';
import { RotatedFigureImage } from './RotatedFigureImage';

interface FigureLightboxModalProps {
  figures: DocumentFigure[];
  activeFigureId: string | null;
  onSelectFigure: (figureId: string) => void;
  onUpdateFigure?: (
    figureId: string,
    patch: Partial<Pick<DocumentFigure, 'rotation' | 'hidden'>>
  ) => void;
  onClose: () => void;
}

export function FigureLightboxModal({
  figures,
  activeFigureId,
  onSelectFigure,
  onUpdateFigure,
  onClose,
}: FigureLightboxModalProps) {
  const [isZoomed, setIsZoomed] = useState(false);
  const [hasImageError, setHasImageError] = useState(false);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [viewportBounds, setViewportBounds] = useState<{ w: number; h: number }>({
    w: 880,
    h: 560,
  });

  const activeIndex = activeFigureId
    ? figures.findIndex((fig) => fig.id === activeFigureId)
    : -1;
  const activeFigure = activeIndex >= 0 ? figures[activeIndex] : null;
  const imageUrl = useFigureImageUrl(activeFigure?.imageDataUrlOrBlob ?? null);

  useEffect(() => {
    setIsZoomed(false);
    setHasImageError(false);
  }, [activeFigureId]);

  useEffect(() => {
    if (!activeFigure) {
      return;
    }
    const el = viewportRef.current;
    if (!el) {
      return;
    }
    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setViewportBounds({
          w: Math.max(240, Math.floor(rect.width - 32)),
          h: Math.max(200, Math.floor(rect.height - 32)),
        });
      }
    };
    measure();
    if (typeof ResizeObserver === 'undefined') {
      return;
    }
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [activeFigure]);

  useEffect(() => {
    if (!activeFigure) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }

      if (figures.length > 1 && event.key === 'ArrowLeft') {
        event.preventDefault();
        event.stopPropagation();
        const prevIndex = (activeIndex - 1 + figures.length) % figures.length;
        onSelectFigure(figures[prevIndex].id);
      } else if (figures.length > 1 && event.key === 'ArrowRight') {
        event.preventDefault();
        event.stopPropagation();
        const nextIndex = (activeIndex + 1) % figures.length;
        onSelectFigure(figures[nextIndex].id);
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [activeFigure, activeIndex, figures, onClose, onSelectFigure]);

  if (!activeFigure) {
    return null;
  }

  const hasMultiple = figures.length > 1;
  const rotation = activeFigure.rotation ?? 0;

  const handlePrev = () => {
    const prevIndex = (activeIndex - 1 + figures.length) % figures.length;
    onSelectFigure(figures[prevIndex].id);
  };
  const handleNext = () => {
    const nextIndex = (activeIndex + 1) % figures.length;
    onSelectFigure(figures[nextIndex].id);
  };

  const handleRotate = (delta: 90 | 270) => {
    if (!onUpdateFigure) {
      return;
    }
    const nextRot = (((activeFigure.rotation ?? 0) + delta) % 360) as FigureRotation;
    onUpdateFigure(activeFigure.id, { rotation: nextRot === 0 ? undefined : nextRot });
  };

  const zoomFactor = isZoomed ? 1.65 : 1;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-[2px] p-3 sm:p-6"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="figure-lightbox-title"
        className="w-full max-w-5xl h-[90dvh] flex flex-col rounded-2xl bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-hairline)] overflow-hidden"
        style={{ boxShadow: 'var(--shadow-modal)' }}
      >
        {/* Top bar */}
        <div className="shrink-0 flex items-center justify-between gap-3 px-4 sm:px-5 py-3 border-b border-[var(--border-hairline)]">
          <div className="min-w-0 flex items-center gap-2">
            <h2
              id="figure-lightbox-title"
              className="text-sm sm:text-base font-semibold tracking-tight truncate"
            >
              {activeFigure.label || 'Figure'}
            </h2>
            {rotation > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[11px] font-medium text-[var(--text-secondary)] tabular-nums shrink-0">
                {rotation}°
              </span>
            )}
            {hasMultiple && (
              <span className="text-xs font-medium text-[var(--text-muted)] tabular-nums whitespace-nowrap">
                {activeIndex + 1} / {figures.length}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {hasMultiple && (
              <>
                <button
                  type="button"
                  onClick={handlePrev}
                  aria-label="Previous figure"
                  className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
                >
                  <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={handleNext}
                  aria-label="Next figure"
                  className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
                >
                  <ChevronRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </>
            )}

            {onUpdateFigure && (
              <>
                <button
                  type="button"
                  onClick={() => handleRotate(270)}
                  aria-label="Rotate figure 90 degrees counter-clockwise"
                  title="Rotate 90° CCW"
                  className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
                >
                  <RotateCcw className="w-4 h-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => handleRotate(90)}
                  aria-label="Rotate figure 90 degrees clockwise"
                  title="Rotate 90° CW"
                  className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
                >
                  <RotateCw className="w-4 h-4" aria-hidden="true" />
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => setIsZoomed((prev) => !prev)}
              disabled={hasImageError || !imageUrl}
              aria-label={isZoomed ? 'Fit figure to screen' : 'Zoom in on figure'}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-xl text-xs font-medium bg-[var(--bg-subtle)] hover:bg-[var(--bg-control)] text-[var(--text-primary)] transition-colors whitespace-nowrap disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
            >
              {isZoomed ? (
                <>
                  <ZoomOut className="w-4 h-4" aria-hidden="true" />
                  <span className="hidden sm:inline">Fit</span>
                </>
              ) : (
                <>
                  <ZoomIn className="w-4 h-4" aria-hidden="true" />
                  <span className="hidden sm:inline">Zoom</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close figure viewer"
              className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] -mr-1 rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Image viewport */}
        <div
          ref={viewportRef}
          className={`flex-1 min-h-0 overflow-auto bg-[var(--bg-subtle)] p-4 sm:p-6 flex ${
            isZoomed ? 'items-start justify-start sm:justify-center' : 'items-center justify-center'
          }`}
        >
          {hasImageError || !imageUrl ? (
            <div className="flex flex-col items-center justify-center gap-2 py-12 text-center text-[var(--text-muted)]">
              <ImageOff className="w-6 h-6" aria-hidden="true" />
              <p className="text-sm">Unable to load this figure image.</p>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setIsZoomed((prev) => !prev)}
              aria-label={isZoomed ? 'Zoom out figure' : 'Zoom in figure'}
              className={`rounded-lg bg-white p-2 shadow-sm shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
                isZoomed ? 'cursor-zoom-out' : 'cursor-zoom-in'
              }`}
            >
              <RotatedFigureImage
                src={imageUrl}
                alt={
                  activeFigure.caption
                    ? `${activeFigure.label}: ${activeFigure.caption}`
                    : activeFigure.label || 'Figure preview'
                }
                rotation={rotation}
                maxWidthPx={Math.round(viewportBounds.w * zoomFactor)}
                maxHeightPx={Math.round(viewportBounds.h * zoomFactor)}
                onError={() => setHasImageError(true)}
              />
            </button>
          )}
        </div>

        {/* Caption & return bar */}
        <div className="shrink-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 sm:px-5 py-3.5 border-t border-[var(--border-hairline)] bg-[var(--bg-surface)]">
          <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
            {activeFigure.caption ? (
              activeFigure.caption
            ) : (
              <span className="text-[var(--text-muted)]">
                Click the image to toggle zoom, or press Esc to return to reading.
              </span>
            )}
          </p>
          <button
            type="button"
            onClick={onClose}
            className="self-end sm:self-auto min-h-[40px] px-4 rounded-xl text-xs sm:text-sm font-semibold bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
          >
            Back to Reading
          </button>
        </div>
      </div>
    </div>
  );
}

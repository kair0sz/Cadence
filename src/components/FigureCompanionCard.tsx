import { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ImageOff,
  Maximize2,
  X,
} from 'lucide-react';
import { useFigureImageUrl } from '../hooks/useFigureImageUrl';
import type { DocumentFigure } from '../types/reader';
import { RotatedFigureImage } from './RotatedFigureImage';

interface FigureCompanionCardProps {
  figures: DocumentFigure[];
  activeFigure: DocumentFigure;
  onSelectFigure: (figureId: string) => void;
  onZoom: (figureId: string) => void;
  onDismiss: (figureId: string) => void;
  singleLineMode: boolean;
}

export function FigureCompanionCard({
  figures,
  activeFigure,
  onSelectFigure,
  onZoom,
  onDismiss,
  singleLineMode,
}: FigureCompanionCardProps) {
  const imageUrl = useFigureImageUrl(activeFigure.imageDataUrlOrBlob);
  const [hasImageError, setHasImageError] = useState(false);

  useEffect(() => {
    setHasImageError(false);
  }, [activeFigure.id, imageUrl]);

  const activeIndex = Math.max(
    0,
    figures.findIndex((fig) => fig.id === activeFigure.id)
  );
  const hasMultiple = figures.length > 1;

  const handlePrev = () => {
    const prevIndex = (activeIndex - 1 + figures.length) % figures.length;
    onSelectFigure(figures[prevIndex].id);
  };

  const handleNext = () => {
    const nextIndex = (activeIndex + 1) % figures.length;
    onSelectFigure(figures[nextIndex].id);
  };

  // Position absolutely inside <main> so showing/hiding NEVER shifts the active text chunk
  const positionClass = singleLineMode
    ? 'inset-x-4 bottom-4 sm:inset-x-6 sm:bottom-5 xl:left-auto xl:right-6 xl:bottom-6 xl:w-[272px] 2xl:w-[304px]'
    : 'inset-x-4 bottom-4 sm:inset-x-6 sm:bottom-5 xl:left-auto xl:right-6 xl:bottom-auto xl:top-1/2 xl:-translate-y-1/2 xl:w-[264px] 2xl:w-[300px]';

  return (
    <aside
      aria-label={`Linked figure: ${activeFigure.label || 'Figure'}`}
      onTouchStart={(event) => event.stopPropagation()}
      onTouchEnd={(event) => event.stopPropagation()}
      onWheel={(event) => event.stopPropagation()}
      className={`pointer-events-none absolute z-20 flex justify-center xl:block ${positionClass}`}
    >
      <div
        className="pointer-events-auto w-full max-w-md xl:max-w-none rounded-2xl bg-[var(--bg-surface)]/95 backdrop-blur-md border border-[var(--border-hairline)] overflow-hidden shadow-sm"
      >
        {/* Wide desktop vertical layout */}
        <div className="hidden xl:flex flex-col">
          <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 border-b border-[var(--border-hairline)]">
            <div className="min-w-0 flex items-center gap-1.5">
              <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
                {activeFigure.label || 'Figure'}
              </span>
              {hasMultiple && (
                <span className="text-[11px] text-[var(--text-muted)] tabular-nums shrink-0">
                  {activeIndex + 1}/{figures.length}
                </span>
              )}
            </div>

            <div className="flex items-center gap-0.5 shrink-0">
              {hasMultiple && (
                <>
                  <button
                    type="button"
                    onClick={handlePrev}
                    aria-label="Previous linked figure"
                    className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={handleNext}
                    aria-label="Next linked figure"
                    className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors"
                  >
                    <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => onDismiss(activeFigure.id)}
                aria-label={`Dismiss ${activeFigure.label || 'figure'}`}
                className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onZoom(activeFigure.id)}
            aria-label={`Zoom ${activeFigure.label || 'figure'}`}
            className="group relative block w-full bg-[var(--bg-subtle)] p-2.5 text-left focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[var(--accent)]"
          >
            <div className="relative w-full h-40 rounded-lg overflow-hidden bg-white border border-[var(--border-hairline)] flex items-center justify-center">
              {hasImageError || !imageUrl ? (
                <div className="flex flex-col items-center justify-center gap-1 text-[var(--text-muted)]">
                  <ImageOff className="w-5 h-5" aria-hidden="true" />
                  <span className="text-[11px]">Preview unavailable</span>
                </div>
              ) : (
                <RotatedFigureImage
                  src={imageUrl}
                  alt={
                    activeFigure.caption
                      ? `${activeFigure.label}: ${activeFigure.caption}`
                      : activeFigure.label || 'Linked figure'
                  }
                  rotation={activeFigure.rotation ?? 0}
                  fillContainer
                  onError={() => setHasImageError(true)}
                  className="w-full h-full p-1"
                />
              )}

              <span className="pointer-events-none absolute right-2 bottom-2 inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-black/65 text-white opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity">
                <Maximize2 className="w-3 h-3" aria-hidden="true" />
                <span>Zoom</span>
              </span>
            </div>
          </button>

          {activeFigure.caption && (
            <div className="px-3.5 py-2.5 border-t border-[var(--border-hairline)]">
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed line-clamp-3">
                {activeFigure.caption}
              </p>
            </div>
          )}
        </div>

        {/* Narrow / mobile stacked compact horizontal layout */}
        <div className="flex xl:hidden items-center gap-3 p-2.5">
          <button
            type="button"
            onClick={() => onZoom(activeFigure.id)}
            aria-label={`Zoom ${activeFigure.label || 'figure'}`}
            className="relative w-20 h-16 shrink-0 rounded-lg overflow-hidden bg-white border border-[var(--border-hairline)] flex items-center justify-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
          >
            {hasImageError || !imageUrl ? (
              <ImageOff className="w-4 h-4 text-[var(--text-muted)]" aria-hidden="true" />
            ) : (
              <RotatedFigureImage
                src={imageUrl}
                alt={activeFigure.label || 'Linked figure'}
                rotation={activeFigure.rotation ?? 0}
                fillContainer
                onError={() => setHasImageError(true)}
                className="w-full h-full p-0.5"
              />
            )}
          </button>

          <button
            type="button"
            onClick={() => onZoom(activeFigure.id)}
            className="min-w-0 flex-1 text-left space-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] rounded"
          >
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
                {activeFigure.label || 'Figure'}
              </span>
              {hasMultiple && (
                <span className="text-[11px] text-[var(--text-muted)] tabular-nums shrink-0">
                  {activeIndex + 1}/{figures.length}
                </span>
              )}
            </div>
            <p className="text-xs text-[var(--text-secondary)] leading-snug line-clamp-2">
              {activeFigure.caption || 'Tap to inspect high-resolution figure'}
            </p>
          </button>

          <div className="flex items-center gap-0.5 shrink-0">
            {hasMultiple && (
              <>
                <button
                  type="button"
                  onClick={handlePrev}
                  aria-label="Previous linked figure"
                  className="inline-flex items-center justify-center min-h-[36px] min-w-[32px] rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors"
                >
                  <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={handleNext}
                  aria-label="Next linked figure"
                  className="inline-flex items-center justify-center min-h-[36px] min-w-[32px] rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors"
                >
                  <ChevronRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => onZoom(activeFigure.id)}
              aria-label={`Inspect ${activeFigure.label || 'figure'}`}
              className="inline-flex items-center justify-center min-h-[36px] min-w-[36px] rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors"
            >
              <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onDismiss(activeFigure.id)}
              aria-label={`Dismiss ${activeFigure.label || 'figure'}`}
              className="inline-flex items-center justify-center min-h-[36px] min-w-[36px] rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
}

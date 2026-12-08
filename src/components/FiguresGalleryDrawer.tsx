import { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  Eye,
  EyeOff,
  ImageOff,
  Maximize2,
  RotateCcw,
  RotateCw,
  X,
} from 'lucide-react';
import { useFigureImageUrl } from '../hooks/useFigureImageUrl';
import type { DocumentFigure, FigureRotation } from '../types/reader';
import { RotatedFigureImage } from './RotatedFigureImage';

interface FiguresGalleryDrawerProps {
  isOpen: boolean;
  isBlockedByLightbox?: boolean;
  figures: DocumentFigure[];
  figureFirstTokenIndex: Record<string, number>;
  activeChunkFigureIds: ReadonlySet<string>;
  onClose: () => void;
  onZoomFigure: (figureId: string) => void;
  onJumpToReference: (wordIndex: number, figureId: string) => void;
  onUpdateFigure: (
    figureId: string,
    patch: Partial<Pick<DocumentFigure, 'rotation' | 'hidden'>>
  ) => void;
}

interface GalleryItemCardProps {
  figure: DocumentFigure;
  firstTokenIndex?: number;
  isReferencedNow: boolean;
  onZoom: () => void;
  onJump: (wordIndex: number) => void;
  onRotate: (delta: 90 | 270) => void;
  onToggleHidden: () => void;
}

function GalleryItemCard({
  figure,
  firstTokenIndex,
  isReferencedNow,
  onZoom,
  onJump,
  onRotate,
  onToggleHidden,
}: GalleryItemCardProps) {
  const imageUrl = useFigureImageUrl(figure.imageDataUrlOrBlob);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
  }, [figure.id, imageUrl]);

  const rotation = figure.rotation ?? 0;
  const isHidden = Boolean(figure.hidden);

  return (
    <div
      className={`rounded-2xl border p-3 space-y-2.5 transition-colors ${
        isReferencedNow && !isHidden
          ? 'border-[var(--accent)] bg-[var(--accent-soft)]/50'
          : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)]'
      }`}
    >
      {/* Clickable thumbnail */}
      <button
        type="button"
        onClick={onZoom}
        aria-label={`Inspect ${figure.label || 'figure'} full size`}
        className={`group relative block w-full h-36 rounded-xl bg-white border border-[var(--border-hairline)] overflow-hidden p-1.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
          isHidden ? 'opacity-50' : 'opacity-100'
        }`}
      >
        {hasError || !imageUrl ? (
          <div className="w-full h-full flex flex-col items-center justify-center gap-1 text-[var(--text-muted)]">
            <ImageOff className="w-5 h-5" aria-hidden="true" />
            <span className="text-[11px]">Preview unavailable</span>
          </div>
        ) : (
          <RotatedFigureImage
            src={imageUrl}
            alt={figure.caption ? `${figure.label}: ${figure.caption}` : figure.label || 'Figure'}
            rotation={rotation}
            fillContainer
            className="w-full h-full"
            onError={() => setHasError(true)}
          />
        )}

        <span className="pointer-events-none absolute right-2 bottom-2 inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-black/65 text-white opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity">
          <Maximize2 className="w-3 h-3" aria-hidden="true" />
          <span>Zoom</span>
        </span>
      </button>

      {/* Label + metadata badges */}
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 flex items-center gap-1.5 flex-wrap">
            <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
              {figure.label || 'Figure'}
            </span>
            {isReferencedNow && !isHidden && (
              <span className="px-1.5 py-0.5 rounded bg-[var(--accent)]/15 text-[10px] font-semibold text-[var(--accent)]">
                In view
              </span>
            )}
            {rotation > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[10px] font-semibold text-[var(--text-secondary)] tabular-nums">
                {rotation}°
              </span>
            )}
            {isHidden && (
              <span className="px-1.5 py-0.5 rounded bg-[var(--bg-control)] text-[10px] font-semibold text-[var(--text-muted)]">
                Hidden
              </span>
            )}
          </div>
        </div>

        {figure.caption && (
          <p className="text-xs text-[var(--text-secondary)] leading-relaxed line-clamp-2">
            {figure.caption}
          </p>
        )}
      </div>

      {/* Action buttons: Rotate CCW/CW, Hide/Show, Jump to text */}
      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
        <button
          type="button"
          onClick={() => onRotate(270)}
          aria-label={`Rotate ${figure.label || 'figure'} 90 degrees counter-clockwise`}
          title="Rotate 90° CCW"
          className="inline-flex items-center justify-center gap-1 min-h-[32px] px-2 rounded-lg text-[11px] font-medium bg-[var(--bg-surface)] hover:bg-[var(--bg-control)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-hairline)] transition-colors whitespace-nowrap"
        >
          <RotateCcw className="w-3 h-3 shrink-0" aria-hidden="true" />
          <span>CCW</span>
        </button>

        <button
          type="button"
          onClick={() => onRotate(90)}
          aria-label={`Rotate ${figure.label || 'figure'} 90 degrees clockwise`}
          title="Rotate 90° CW"
          className="inline-flex items-center justify-center gap-1 min-h-[32px] px-2 rounded-lg text-[11px] font-medium bg-[var(--bg-surface)] hover:bg-[var(--bg-control)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-hairline)] transition-colors whitespace-nowrap"
        >
          <RotateCw className="w-3 h-3 shrink-0" aria-hidden="true" />
          <span>CW</span>
        </button>

        <button
          type="button"
          onClick={onToggleHidden}
          aria-label={
            isHidden
              ? `Show ${figure.label || 'figure'} in active view`
              : `Hide ${figure.label || 'figure'} from active view`
          }
          className={`inline-flex items-center justify-center gap-1 min-h-[32px] px-2.5 rounded-lg text-[11px] font-medium border transition-colors whitespace-nowrap ${
            isHidden
              ? 'bg-[var(--bg-control)] text-[var(--text-primary)] border-[var(--border-strong)]'
              : 'bg-[var(--bg-surface)] hover:bg-[var(--bg-control)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border-[var(--border-hairline)]'
          }`}
        >
          {isHidden ? (
            <>
              <Eye className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>Show</span>
            </>
          ) : (
            <>
              <EyeOff className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>Hide</span>
            </>
          )}
        </button>

        {firstTokenIndex !== undefined && (
          <button
            type="button"
            onClick={() => onJump(firstTokenIndex)}
            className="ml-auto inline-flex items-center justify-center gap-1 min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] transition-colors whitespace-nowrap"
          >
            <span>Jump to ref</span>
            <ArrowUpRight className="w-3 h-3 shrink-0" aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}

export function FiguresGalleryDrawer({
  isOpen,
  isBlockedByLightbox = false,
  figures,
  figureFirstTokenIndex,
  activeChunkFigureIds,
  onClose,
  onZoomFigure,
  onJumpToReference,
  onUpdateFigure,
}: FiguresGalleryDrawerProps) {
  useEffect(() => {
    if (!isOpen || isBlockedByLightbox) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, isBlockedByLightbox, onClose]);

  if (!isOpen) {
    return null;
  }

  const hiddenCount = figures.filter((fig) => fig.hidden).length;
  const visibleCount = figures.length - hiddenCount;

  const handleRotate = (figure: DocumentFigure, delta: 90 | 270) => {
    const nextRot = (((figure.rotation ?? 0) + delta) % 360) as FigureRotation;
    onUpdateFigure(figure.id, { rotation: nextRot === 0 ? undefined : nextRot });
  };

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-black/45 backdrop-blur-[1px]"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="figures-gallery-title"
        className="w-full sm:w-[400px] max-w-full h-full flex flex-col bg-[var(--bg-surface)] text-[var(--text-primary)] border-l border-[var(--border-hairline)] shadow-xl"
      >
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between gap-3 px-5 py-4 border-b border-[var(--border-hairline)]">
          <div className="min-w-0">
            <h2
              id="figures-gallery-title"
              className="text-sm sm:text-base font-semibold tracking-tight tabular-nums"
            >
              Document Figures ({figures.length})
            </h2>
            <p className="text-xs text-[var(--text-muted)] tabular-nums">
              {hiddenCount > 0
                ? `${visibleCount} visible in reading view · ${hiddenCount} hidden`
                : 'Click any figure to inspect without losing your place.'}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close figures panel"
            className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] -mr-1.5 rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Thumbnails list */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
          {figures.map((figure) => (
            <GalleryItemCard
              key={figure.id}
              figure={figure}
              firstTokenIndex={figureFirstTokenIndex[figure.id]}
              isReferencedNow={activeChunkFigureIds.has(figure.id)}
              onZoom={() => onZoomFigure(figure.id)}
              onJump={(wordIdx) => onJumpToReference(wordIdx, figure.id)}
              onRotate={(delta) => handleRotate(figure, delta)}
              onToggleHidden={() =>
                onUpdateFigure(figure.id, { hidden: figure.hidden ? undefined : true })
              }
            />
          ))}
        </div>
      </aside>
    </div>
  );
}

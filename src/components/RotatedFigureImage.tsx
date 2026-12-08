import { useEffect, useRef, useState } from 'react';
import type { FigureRotation } from '../types/reader';

interface RotatedFigureImageProps {
  src: string;
  alt: string;
  rotation?: FigureRotation;
  /** Optional explicit visual max bounds (in px) for auto-sized containers like lightbox */
  maxWidthPx?: number;
  maxHeightPx?: number;
  /** When true, fills parent box (which must have explicit width & height) cleanly via ResizeObserver */
  fillContainer?: boolean;
  className?: string;
  imgClassName?: string;
  onError?: () => void;
}

/**
 * Renders a figure image honoring 0/90/180/270 deg clockwise rotation with proper
 * aspect-ratio and layout-box swapping so sideways 90/270 deg plots never clip
 * or overlap surrounding captions and chrome.
 */
export function RotatedFigureImage({
  src,
  alt,
  rotation = 0,
  maxWidthPx,
  maxHeightPx,
  fillContainer = false,
  className = '',
  imgClassName = '',
  onError,
}: RotatedFigureImageProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(null);
  const [containerSize, setContainerSize] = useState<{ w: number; h: number } | null>(null);

  useEffect(() => {
    setNaturalSize(null);
  }, [src]);

  useEffect(() => {
    if (!fillContainer) {
      return;
    }
    const el = containerRef.current;
    if (!el) {
      return;
    }

    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setContainerSize({ w: rect.width, h: rect.height });
      }
    };

    measure();

    if (typeof ResizeObserver === 'undefined') {
      return;
    }

    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [fillContainer]);

  const isQuarterTurn = rotation === 90 || rotation === 270;

  if (fillContainer) {
    let imgWidth: number | undefined;
    let imgHeight: number | undefined;

    if (naturalSize && containerSize && naturalSize.w > 0 && naturalSize.h > 0) {
      const visualW = isQuarterTurn ? naturalSize.h : naturalSize.w;
      const visualH = isQuarterTurn ? naturalSize.w : naturalSize.h;
      const scale = Math.min(containerSize.w / visualW, containerSize.h / visualH);
      imgWidth = Math.max(1, Math.floor(naturalSize.w * scale));
      imgHeight = Math.max(1, Math.floor(naturalSize.h * scale));
    }

    return (
      <div
        ref={containerRef}
        className={`relative flex items-center justify-center overflow-hidden ${className}`}
      >
        <img
          src={src}
          alt={alt}
          loading="lazy"
          onLoad={(event) => {
            const img = event.currentTarget;
            if (img.naturalWidth > 0 && img.naturalHeight > 0) {
              setNaturalSize({ w: img.naturalWidth, h: img.naturalHeight });
            }
          }}
          onError={onError}
          style={
            imgWidth && imgHeight
              ? {
                  width: `${imgWidth}px`,
                  height: `${imgHeight}px`,
                  maxWidth: 'none',
                  maxHeight: 'none',
                  transform: rotation ? `rotate(${rotation}deg)` : undefined,
                }
              : {
                  maxWidth: '100%',
                  maxHeight: '100%',
                  transform: rotation ? `rotate(${rotation}deg)` : undefined,
                }
          }
          className={`block shrink-0 object-contain transition-transform duration-150 ${imgClassName}`}
        />
      </div>
    );
  }

  // Auto-sized box mode (used in lightbox & companion card when height adapts to aspect ratio)
  let boxWidth: number | undefined;
  let boxHeight: number | undefined;
  let imgWidth: number | undefined;
  let imgHeight: number | undefined;

  if (naturalSize && naturalSize.w > 0 && naturalSize.h > 0) {
    const visualW = isQuarterTurn ? naturalSize.h : naturalSize.w;
    const visualH = isQuarterTurn ? naturalSize.w : naturalSize.h;
    const limitW = maxWidthPx ?? visualW;
    const limitH = maxHeightPx ?? visualH;
    const scale = Math.min(1, limitW / visualW, limitH / visualH);
    boxWidth = Math.max(1, Math.round(visualW * scale));
    boxHeight = Math.max(1, Math.round(visualH * scale));
    imgWidth = Math.max(1, Math.round(naturalSize.w * scale));
    imgHeight = Math.max(1, Math.round(naturalSize.h * scale));
  }

  return (
    <div
      ref={containerRef}
      style={
        boxWidth && boxHeight
          ? { width: `${boxWidth}px`, height: `${boxHeight}px` }
          : undefined
      }
      className={`relative flex items-center justify-center overflow-hidden ${className}`}
    >
      <img
        src={src}
        alt={alt}
        loading="lazy"
        onLoad={(event) => {
          const img = event.currentTarget;
          if (img.naturalWidth > 0 && img.naturalHeight > 0) {
            setNaturalSize({ w: img.naturalWidth, h: img.naturalHeight });
          }
        }}
        onError={onError}
        style={
          imgWidth && imgHeight
            ? {
                width: `${imgWidth}px`,
                height: `${imgHeight}px`,
                maxWidth: 'none',
                maxHeight: 'none',
                transform: rotation ? `rotate(${rotation}deg)` : undefined,
              }
            : {
                maxWidth: maxWidthPx ? `${maxWidthPx}px` : '100%',
                maxHeight: maxHeightPx ? `${maxHeightPx}px` : '100%',
                transform: rotation ? `rotate(${rotation}deg)` : undefined,
              }
        }
        className={`block shrink-0 object-contain transition-transform duration-150 ${imgClassName}`}
      />
    </div>
  );
}

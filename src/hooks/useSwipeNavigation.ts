import { useRef, type TouchEvent } from 'react';

interface UseSwipeNavigationOptions {
  onSwipeLeft: () => void;
  onSwipeRight: () => void;
  thresholdPx?: number;
}

interface SwipeHandlers {
  onTouchStart: (event: TouchEvent<HTMLElement>) => void;
  onTouchEnd: (event: TouchEvent<HTMLElement>) => void;
  onTouchCancel: () => void;
}

export function useSwipeNavigation({
  onSwipeLeft,
  onSwipeRight,
  thresholdPx = 50,
}: UseSwipeNavigationOptions): SwipeHandlers {
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const onTouchStart = (event: TouchEvent<HTMLElement>) => {
    if (event.touches.length !== 1) {
      touchStartRef.current = null;
      return;
    }
    const touch = event.touches[0];
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
  };

  const onTouchEnd = (event: TouchEvent<HTMLElement>) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;

    if (!start || event.changedTouches.length !== 1) {
      return;
    }

    const touch = event.changedTouches[0];
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;

    // Require predominantly horizontal motion and displacement strictly > 50px
    if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > thresholdPx) {
      if (dx < 0) {
        onSwipeLeft();
      } else {
        onSwipeRight();
      }
    }
  };

  const onTouchCancel = () => {
    touchStartRef.current = null;
  };

  return {
    onTouchStart,
    onTouchEnd,
    onTouchCancel,
  };
}

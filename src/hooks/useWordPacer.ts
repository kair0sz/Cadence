import { useEffect, useRef } from 'react';
import type { ActiveChunk, DisplayMode } from '../types/reader';

interface UseWordPacerOptions {
  isPlaying: boolean;
  wpm: number;
  displayMode: DisplayMode;
  autoAdvance: boolean;
  totalTokens: number;
  currentWordIndex: number;
  activeChunk: ActiveChunk | null;
  onAdvanceWord: (nextWordIndex: number) => void;
  onPause: () => void;
}

export function useWordPacer({
  isPlaying,
  wpm,
  displayMode,
  autoAdvance,
  totalTokens,
  currentWordIndex,
  activeChunk,
  onAdvanceWord,
  onPause,
}: UseWordPacerOptions): void {
  const wpmRef = useRef(wpm);
  const displayModeRef = useRef(displayMode);
  const autoAdvanceRef = useRef(autoAdvance);
  const totalTokensRef = useRef(totalTokens);
  const wordIndexRef = useRef(currentWordIndex);
  const activeChunkRef = useRef(activeChunk);
  const onAdvanceWordRef = useRef(onAdvanceWord);
  const onPauseRef = useRef(onPause);

  wpmRef.current = wpm;
  displayModeRef.current = displayMode;
  autoAdvanceRef.current = autoAdvance;
  totalTokensRef.current = totalTokens;
  wordIndexRef.current = currentWordIndex;
  activeChunkRef.current = activeChunk;
  onAdvanceWordRef.current = onAdvanceWord;
  onPauseRef.current = onPause;

  useEffect(() => {
    if (!isPlaying) {
      return;
    }

    let cancelled = false;
    let timerId: number | null = null;
    let nextTargetTime = performance.now() + Math.round(60000 / Math.max(1, wpmRef.current));

    const scheduleTick = () => {
      if (cancelled) {
        return;
      }

      const now = performance.now();
      const delay = Math.max(16, Math.round(nextTargetTime - now));

      timerId = window.setTimeout(() => {
        if (cancelled) {
          return;
        }

        const chunk = activeChunkRef.current;
        const currentIdx = wordIndexRef.current;
        const total = totalTokensRef.current;

        if (!chunk || total === 0) {
          onPauseRef.current();
          return;
        }

        const effectiveAutoAdvance =
          displayModeRef.current === '1-word' || autoAdvanceRef.current;

        if (currentIdx < chunk.endWordIndex) {
          const nextIdx = currentIdx + 1;
          wordIndexRef.current = nextIdx;
          onAdvanceWordRef.current(nextIdx);
        } else if (effectiveAutoAdvance && currentIdx + 1 < total) {
          const nextIdx = currentIdx + 1;
          wordIndexRef.current = nextIdx;
          onAdvanceWordRef.current(nextIdx);
        } else {
          onPauseRef.current();
          return;
        }

        // Compute the next step from the live WPM value without cumulative drift
        const stepMs = Math.round(60000 / Math.max(1, wpmRef.current));
        const afterTickNow = performance.now();
        nextTargetTime = Math.max(afterTickNow, nextTargetTime + stepMs);
        scheduleTick();
      }, delay);
    };

    scheduleTick();

    return () => {
      cancelled = true;
      if (timerId !== null) {
        window.clearTimeout(timerId);
      }
    };
  }, [isPlaying]);
}

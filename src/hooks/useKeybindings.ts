import { useEffect, useRef } from 'react';
import type { KeybindingAction, Keybindings } from '../types/reader';
import { normalizeEventKey } from '../utils/keyLabels';

interface UseKeybindingsOptions {
  enabled: boolean;
  keybindings: Keybindings;
  handlers: Record<KeybindingAction, () => void>;
}

const PREVENT_DEFAULT_DURING_READING = new Set([
  'Space',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
]);

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }

  if (target.closest('[data-key-capture="true"]')) {
    return true;
  }

  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    return true;
  }

  return target.isContentEditable;
}

export function useKeybindings({
  enabled,
  keybindings,
  handlers,
}: UseKeybindingsOptions): void {
  const keybindingsRef = useRef(keybindings);
  const handlersRef = useRef(handlers);

  keybindingsRef.current = keybindings;
  handlersRef.current = handlers;

  useEffect(() => {
    if (!enabled) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }

      if (isEditableTarget(event.target) || isEditableTarget(document.activeElement)) {
        return;
      }

      const normalized = normalizeEventKey(event);
      const currentBindings = keybindingsRef.current;

      const matchedEntry = (
        Object.entries(currentBindings) as Array<[KeybindingAction, string]>
      ).find(([, boundKey]) => boundKey === normalized);

      if (PREVENT_DEFAULT_DURING_READING.has(normalized) || matchedEntry) {
        event.preventDefault();
      }

      if (matchedEntry) {
        const [action] = matchedEntry;
        // Avoid repeating Play/Pause or Exit on key-hold auto-repeat
        if (event.repeat && (action === 'playPause' || action === 'exit')) {
          return;
        }
        handlersRef.current[action]();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [enabled]);
}

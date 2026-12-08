import type { KeybindingAction } from '../types/reader';

const IGNORED_MODIFIER_KEYS = new Set([
  'Shift',
  'Control',
  'Alt',
  'Meta',
  'CapsLock',
  'NumLock',
  'ScrollLock',
  'Dead',
  'Process',
  'Unidentified',
]);

export function isModifierOnlyKey(key: string): boolean {
  return IGNORED_MODIFIER_KEYS.has(key);
}

export function normalizeEventKey(event: KeyboardEvent): string {
  if (event.key === ' ' || event.code === 'Space') {
    return 'Space';
  }
  if (event.key.length === 1) {
    return event.key.toLowerCase();
  }
  return event.key;
}

export function formatKeyLabel(normalizedKey: string): string {
  switch (normalizedKey) {
    case 'Space':
      return 'Space';
    case 'ArrowRight':
      return '→';
    case 'ArrowLeft':
      return '←';
    case 'ArrowUp':
      return '↑';
    case 'ArrowDown':
      return '↓';
    case 'Escape':
      return 'Esc';
    case 'Enter':
      return 'Enter';
    case 'Backspace':
      return 'Backspace';
    case 'Tab':
      return 'Tab';
    default:
      return normalizedKey.length === 1 ? normalizedKey.toUpperCase() : normalizedKey;
  }
}

export const KEYBINDING_ACTION_LABELS: Record<KeybindingAction, string> = {
  playPause: 'Play / Pause',
  nextChunk: 'Next chunk',
  prevChunk: 'Previous chunk',
  speedUp: 'Increase speed (+25 WPM)',
  speedDown: 'Decrease speed (-25 WPM)',
  exit: 'Exit to text',
};

export const KEYBINDING_ACTION_ORDER: KeybindingAction[] = [
  'playPause',
  'nextChunk',
  'prevChunk',
  'speedUp',
  'speedDown',
  'exit',
];

import { useEffect, useState } from 'react';
import { AlertCircle, Minus, Plus, RotateCcw, X } from 'lucide-react';
import {
  DEFAULT_KEYBINDINGS,
  DIM_INTENSITY_MAX,
  DIM_INTENSITY_MIN,
  DIM_INTENSITY_STEP,
  WPM_MAX,
  WPM_MIN,
  WPM_STEP,
  type DisplayMode,
  type FontFamily,
  type FontSize,
  type KeybindingAction,
  type ReaderSettings,
  type ThemeMode,
} from '../types/reader';
import {
  formatKeyLabel,
  isModifierOnlyKey,
  KEYBINDING_ACTION_LABELS,
  KEYBINDING_ACTION_ORDER,
  normalizeEventKey,
} from '../utils/keyLabels';

interface SettingsModalProps {
  isOpen: boolean;
  settings: ReaderSettings;
  onUpdateSettings: (patch: Partial<ReaderSettings>) => void;
  onClose: () => void;
}

const DISPLAY_MODE_OPTIONS: Array<{ value: DisplayMode; label: string }> = [
  { value: '1-word', label: '1 Word' },
  { value: '3-words', label: '3 Words' },
  { value: '1-sentence', label: '1 Sentence' },
  { value: '3-sentences', label: '3 Sentences' },
  { value: '1-paragraph', label: '1 Paragraph' },
  { value: 'full-page', label: 'Full Page' },
];

const FONT_SIZE_OPTIONS: Array<{ value: FontSize; label: string }> = [
  { value: 'small', label: 'Small' },
  { value: 'medium', label: 'Medium' },
  { value: 'large', label: 'Large' },
];

const FONT_FAMILY_OPTIONS: Array<{ value: FontFamily; label: string; sampleClass: string }> = [
  { value: 'sans', label: 'Sans', sampleClass: 'font-reader-sans' },
  { value: 'serif', label: 'Serif', sampleClass: 'font-reader-serif' },
  { value: 'atkinson', label: 'Atkinson Hyperlegible', sampleClass: 'font-reader-atkinson' },
];

const THEME_OPTIONS: Array<{
  value: ThemeMode;
  label: string;
  swatchBg: string;
  swatchInk: string;
  swatchBorder: string;
}> = [
  {
    value: 'light',
    label: 'Light',
    swatchBg: '#fafaf8',
    swatchInk: '#1a1917',
    swatchBorder: '#d3cfc7',
  },
  {
    value: 'dark',
    label: 'Dark',
    swatchBg: '#111215',
    swatchInk: '#eceef2',
    swatchBorder: '#3a404e',
  },
  {
    value: 'sepia',
    label: 'Warm Sepia',
    swatchBg: '#f5efe3',
    swatchInk: '#2d251c',
    swatchBorder: '#cbbba0',
  },
];

interface KeyConflict {
  action: KeybindingAction;
  conflictingAction: KeybindingAction;
  key: string;
}

export function SettingsModal({
  isOpen,
  settings,
  onUpdateSettings,
  onClose,
}: SettingsModalProps) {
  const [capturingAction, setCapturingAction] = useState<KeybindingAction | null>(null);
  const [conflict, setConflict] = useState<KeyConflict | null>(null);

  // Reset capture state when modal closes
  useEffect(() => {
    if (!isOpen) {
      setCapturingAction(null);
      setConflict(null);
    }
  }, [isOpen]);

  // Handle Escape to close modal when not capturing a keybinding
  useEffect(() => {
    if (!isOpen || capturingAction !== null) {
      return;
    }

    const handleModalEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };

    window.addEventListener('keydown', handleModalEscape);
    return () => window.removeEventListener('keydown', handleModalEscape);
  }, [isOpen, capturingAction, onClose]);

  // Capture new keybinding with conflict detection
  useEffect(() => {
    if (!isOpen || capturingAction === null) {
      return;
    }

    const handleCaptureKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();

      if (isModifierOnlyKey(event.key)) {
        return;
      }

      const normalizedKey = normalizeEventKey(event);

      // Allow Escape to cancel capture unless rebinding the exit action itself
      if (normalizedKey === 'Escape' && capturingAction !== 'exit') {
        setCapturingAction(null);
        setConflict(null);
        return;
      }

      const conflictingAction = KEYBINDING_ACTION_ORDER.find(
        (action) => action !== capturingAction && settings.keybindings[action] === normalizedKey
      );

      if (conflictingAction) {
        setConflict({
          action: capturingAction,
          conflictingAction,
          key: normalizedKey,
        });
        return;
      }

      onUpdateSettings({
        keybindings: {
          ...settings.keybindings,
          [capturingAction]: normalizedKey,
        },
      });
      setCapturingAction(null);
      setConflict(null);
    };

    window.addEventListener('keydown', handleCaptureKeyDown, true);
    return () => window.removeEventListener('keydown', handleCaptureKeyDown, true);
  }, [isOpen, capturingAction, settings.keybindings, onUpdateSettings]);

  if (!isOpen) {
    return null;
  }

  const handleSwapConflict = () => {
    if (!conflict) {
      return;
    }
    const previousKey = settings.keybindings[conflict.action];
    onUpdateSettings({
      keybindings: {
        ...settings.keybindings,
        [conflict.action]: conflict.key,
        [conflict.conflictingAction]: previousKey,
      },
    });
    setCapturingAction(null);
    setConflict(null);
  };

  const handleResetKeybindings = () => {
    setCapturingAction(null);
    setConflict(null);
    onUpdateSettings({ keybindings: { ...DEFAULT_KEYBINDINGS } });
  };

  const isOneWordMode = settings.displayMode === '1-word';
  const isFullPageMode = settings.displayMode === 'full-page';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-[2px] p-0 sm:p-6"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-modal-title"
        className="w-full sm:max-w-xl max-h-[88dvh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-hairline)] overflow-hidden"
        style={{ boxShadow: 'var(--shadow-modal)' }}
      >
        {/* Modal header */}
        <div className="shrink-0 flex items-center justify-between gap-4 px-6 py-4 border-b border-[var(--border-hairline)]">
          <h2 id="settings-modal-title" className="text-base font-semibold tracking-tight">
            Reading Settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] -mr-2 rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable settings body */}
        <div className="flex-1 overflow-y-auto px-6 py-6 space-y-7">
          {/* 1. Display Mode */}
          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">Display Mode</h3>
            <div
              role="radiogroup"
              aria-label="Display mode"
              className="grid grid-cols-2 sm:grid-cols-3 gap-2"
            >
              {DISPLAY_MODE_OPTIONS.map((option) => {
                const selected = settings.displayMode === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => onUpdateSettings({ displayMode: option.value })}
                    className={`min-h-[44px] px-3 py-2 rounded-xl text-sm font-medium border transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
                      selected
                        ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-[var(--accent)]'
                        : 'bg-[var(--bg-subtle)] text-[var(--text-primary)] border-transparent hover:border-[var(--border-strong)]'
                    }`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between gap-4 pt-2">
              <div>
                <div className="text-sm font-medium text-[var(--text-primary)]">
                  Keep on One Line
                </div>
                <p className="text-xs text-[var(--text-muted)]">
                  {isFullPageMode
                    ? 'Unavailable in Full Page mode, which displays multiple lines at once.'
                    : 'Flow text along a single line with no line breaks so your eyes stay anchored.'}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={isFullPageMode ? false : settings.singleLineMode}
                disabled={isFullPageMode}
                onClick={() => onUpdateSettings({ singleLineMode: !settings.singleLineMode })}
                className={`relative inline-flex items-center h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
                  !isFullPageMode && settings.singleLineMode
                    ? 'bg-[var(--accent)]'
                    : 'bg-[var(--bg-control)]'
                }`}
              >
                <span className="sr-only">Toggle Keep on One Line</span>
                <span
                  className={`inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
                    !isFullPageMode && settings.singleLineMode ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {/* Full Page Dim Surrounding Lines + Intensity */}
            <div className="rounded-xl bg-[var(--bg-subtle)]/75 border border-[var(--border-hairline)] p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-medium text-[var(--text-primary)]">
                    Dim Surrounding Lines
                  </div>
                  <p className="text-xs text-[var(--text-muted)]">
                    Softly veil text above and below the active line in Full Page mode while letting
                    you look around freely.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.dimSurroundingLines}
                  onClick={() =>
                    onUpdateSettings({ dimSurroundingLines: !settings.dimSurroundingLines })
                  }
                  className={`relative inline-flex items-center h-7 w-12 shrink-0 rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
                    settings.dimSurroundingLines ? 'bg-[var(--accent)]' : 'bg-[var(--bg-control)]'
                  }`}
                >
                  <span className="sr-only">Toggle Dim Surrounding Lines</span>
                  <span
                    className={`inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
                      settings.dimSurroundingLines ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <div
                className={`space-y-1.5 transition-opacity ${
                  settings.dimSurroundingLines ? 'opacity-100' : 'opacity-45 pointer-events-none'
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <label
                    htmlFor="dim-intensity-slider"
                    className="text-xs font-medium text-[var(--text-secondary)]"
                  >
                    Dim Intensity
                  </label>
                  <span className="text-xs font-semibold text-[var(--text-primary)] tabular-nums">
                    {settings.dimIntensity}%
                  </span>
                </div>
                <input
                  id="dim-intensity-slider"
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
                <div className="flex justify-between text-[11px] text-[var(--text-muted)] tabular-nums">
                  <span>{DIM_INTENSITY_MIN}% (Clear)</span>
                  <span>{DIM_INTENSITY_MAX}% (Deep focus)</span>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-4 pt-1">
              <div>
                <div className="text-sm font-medium text-[var(--text-primary)]">
                  Show Linked Figures
                </div>
                <p className="text-xs text-[var(--text-muted)]">
                  Display a companion preview card when the active passage references a figure or
                  image.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.showLinkedFigures}
                onClick={() =>
                  onUpdateSettings({ showLinkedFigures: !settings.showLinkedFigures })
                }
                className={`relative inline-flex items-center h-7 w-12 shrink-0 rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
                  settings.showLinkedFigures ? 'bg-[var(--accent)]' : 'bg-[var(--bg-control)]'
                }`}
              >
                <span className="sr-only">Toggle Show Linked Figures</span>
                <span
                  className={`inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
                    settings.showLinkedFigures ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          </section>

          <hr className="border-[var(--border-hairline)]" />

          {/* 2. Word Pacer & Speed */}
          <section className="space-y-4">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">Word Pacer</h3>

            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-medium text-[var(--text-primary)]">
                  Word Pacer Highlight
                </div>
                <p className="text-xs text-[var(--text-muted)]">
                  Highlight one word at a time without shifting text.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.pacerEnabled}
                onClick={() => onUpdateSettings({ pacerEnabled: !settings.pacerEnabled })}
                className={`relative inline-flex items-center h-7 w-12 shrink-0 rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
                  settings.pacerEnabled ? 'bg-[var(--accent)]' : 'bg-[var(--bg-control)]'
                }`}
              >
                <span className="sr-only">Toggle Word Pacer</span>
                <span
                  className={`inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
                    settings.pacerEnabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-medium text-[var(--text-primary)]">
                  Keep Highlight Off on Play
                </div>
                <p className="text-xs text-[var(--text-muted)]">
                  Scroll and advance chunks automatically without turning word highlighting back on.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.keepHighlightOffOnPlay}
                onClick={() =>
                  onUpdateSettings({ keepHighlightOffOnPlay: !settings.keepHighlightOffOnPlay })
                }
                className={`relative inline-flex items-center h-7 w-12 shrink-0 rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
                  settings.keepHighlightOffOnPlay ? 'bg-[var(--accent)]' : 'bg-[var(--bg-control)]'
                }`}
              >
                <span className="sr-only">Toggle Keep Highlight Off on Play</span>
                <span
                  className={`inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
                    settings.keepHighlightOffOnPlay ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-medium text-[var(--text-primary)]">
                  Auto-advance Chunks
                </div>
                <p className="text-xs text-[var(--text-muted)]">
                  {isOneWordMode
                    ? 'Always enabled automatically in 1 Word mode.'
                    : 'Move to the next chunk when the pacer reaches the end.'}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={isOneWordMode ? true : settings.autoAdvance}
                disabled={isOneWordMode}
                onClick={() => onUpdateSettings({ autoAdvance: !settings.autoAdvance })}
                className={`relative inline-flex items-center h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
                  isOneWordMode || settings.autoAdvance
                    ? 'bg-[var(--accent)]'
                    : 'bg-[var(--bg-control)]'
                }`}
              >
                <span className="sr-only">Toggle Auto-advance</span>
                <span
                  className={`inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
                    isOneWordMode || settings.autoAdvance ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {/* WPM Slider + Stepper */}
            <div className="space-y-2.5 pt-1">
              <div className="flex items-center justify-between gap-4">
                <label
                  htmlFor="wpm-range-slider"
                  className="text-sm font-medium text-[var(--text-primary)]"
                >
                  Reading Speed
                </label>
                <span className="text-sm font-semibold text-[var(--text-primary)] tabular-nums">
                  {settings.wpm} WPM
                </span>
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSettings({ wpm: Math.max(WPM_MIN, settings.wpm - WPM_STEP) })
                  }
                  disabled={settings.wpm <= WPM_MIN}
                  aria-label="Decrease speed by 25 WPM"
                  className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] rounded-xl bg-[var(--bg-subtle)] hover:bg-[var(--bg-control)] text-[var(--text-primary)] transition-colors disabled:opacity-35"
                >
                  <Minus className="w-4 h-4" aria-hidden="true" />
                </button>

                <input
                  id="wpm-range-slider"
                  type="range"
                  min={WPM_MIN}
                  max={WPM_MAX}
                  step={WPM_STEP}
                  value={settings.wpm}
                  onChange={(event) =>
                    onUpdateSettings({ wpm: Number.parseInt(event.target.value, 10) })
                  }
                  className="flex-1 accent-[var(--accent)] h-2 cursor-pointer"
                />

                <button
                  type="button"
                  onClick={() =>
                    onUpdateSettings({ wpm: Math.min(WPM_MAX, settings.wpm + WPM_STEP) })
                  }
                  disabled={settings.wpm >= WPM_MAX}
                  aria-label="Increase speed by 25 WPM"
                  className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] rounded-xl bg-[var(--bg-subtle)] hover:bg-[var(--bg-control)] text-[var(--text-primary)] transition-colors disabled:opacity-35"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
              <div className="flex justify-between text-xs text-[var(--text-muted)] tabular-nums px-14">
                <span>{WPM_MIN} WPM</span>
                <span>{WPM_MAX} WPM</span>
              </div>
            </div>
          </section>

          <hr className="border-[var(--border-hairline)]" />

          {/* 3. Typography */}
          <section className="space-y-4">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">Typography</h3>

            <div className="space-y-2">
              <span className="text-xs font-medium text-[var(--text-secondary)]">Font Size</span>
              <div role="radiogroup" aria-label="Font size" className="grid grid-cols-3 gap-2">
                {FONT_SIZE_OPTIONS.map((option) => {
                  const selected = settings.fontSize === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => onUpdateSettings({ fontSize: option.value })}
                      className={`min-h-[44px] px-3 py-2 rounded-xl text-sm font-medium border transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
                        selected
                          ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-[var(--accent)]'
                          : 'bg-[var(--bg-subtle)] text-[var(--text-primary)] border-transparent hover:border-[var(--border-strong)]'
                      }`}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <span className="text-xs font-medium text-[var(--text-secondary)]">Font Family</span>
              <div
                role="radiogroup"
                aria-label="Font family"
                className="grid grid-cols-1 sm:grid-cols-3 gap-2"
              >
                {FONT_FAMILY_OPTIONS.map((option) => {
                  const selected = settings.fontFamily === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => onUpdateSettings({ fontFamily: option.value })}
                      className={`min-h-[44px] px-3 py-2 rounded-xl text-sm font-medium border transition-colors whitespace-nowrap truncate focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
                        option.sampleClass
                      } ${
                        selected
                          ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-[var(--accent)]'
                          : 'bg-[var(--bg-subtle)] text-[var(--text-primary)] border-transparent hover:border-[var(--border-strong)]'
                      }`}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </section>

          <hr className="border-[var(--border-hairline)]" />

          {/* 4. Theme */}
          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">Theme</h3>
            <div role="radiogroup" aria-label="Color theme" className="grid grid-cols-3 gap-2">
              {THEME_OPTIONS.map((option) => {
                const selected = settings.theme === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => onUpdateSettings({ theme: option.value })}
                    className={`min-h-[48px] px-3 py-2 rounded-xl text-sm font-medium border transition-colors flex items-center justify-center gap-2 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
                      selected
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className="w-4 h-4 rounded-full shrink-0 border flex items-center justify-center text-[9px] font-bold"
                      style={{
                        backgroundColor: option.swatchBg,
                        color: option.swatchInk,
                        borderColor: option.swatchBorder,
                      }}
                    >
                      A
                    </span>
                    <span>{option.label}</span>
                  </button>
                );
              })}
            </div>
          </section>

          <hr className="border-[var(--border-hairline)]" />

          {/* 5. Keybindings */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">Keybindings</h3>
                <p className="text-xs text-[var(--text-muted)]">
                  Click any shortcut, then press a new key.
                </p>
              </div>
              <button
                type="button"
                onClick={handleResetKeybindings}
                className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Reset to Defaults</span>
              </button>
            </div>

            {conflict && (
              <div
                role="alert"
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-xl bg-[var(--danger-soft)] text-[var(--danger)] text-xs"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    <strong>{formatKeyLabel(conflict.key)}</strong> is already assigned to{' '}
                    <strong>{KEYBINDING_ACTION_LABELS[conflict.conflictingAction]}</strong>. Press
                    a different key or swap them.
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleSwapConflict}
                    className="px-3 py-1.5 rounded-lg font-semibold bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)] whitespace-nowrap"
                  >
                    Swap keys
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setConflict(null);
                      setCapturingAction(null);
                    }}
                    className="px-2 py-1.5 rounded-lg font-medium hover:underline whitespace-nowrap"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            <div className="divide-y divide-[var(--border-hairline)] border-t border-b border-[var(--border-hairline)]">
              {KEYBINDING_ACTION_ORDER.map((action) => {
                const isCapturing = capturingAction === action;
                const currentKey = settings.keybindings[action];

                return (
                  <div
                    key={action}
                    className="flex items-center justify-between gap-4 py-2.5"
                  >
                    <span className="text-sm text-[var(--text-primary)]">
                      {KEYBINDING_ACTION_LABELS[action]}
                    </span>
                    <button
                      type="button"
                      data-key-capture={isCapturing ? 'true' : undefined}
                      onClick={() => {
                        setConflict(null);
                        setCapturingAction(isCapturing ? null : action);
                      }}
                      className={`min-h-[40px] min-w-[96px] px-3 py-1.5 rounded-lg text-xs font-medium font-reader-mono border transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
                        isCapturing
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'border-[var(--border-hairline)] bg-[var(--bg-subtle)] text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      {isCapturing ? 'Press a key…' : formatKeyLabel(currentKey)}
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        {/* Sticky footer with Done button */}
        <div className="shrink-0 flex justify-end px-6 py-3.5 border-t border-[var(--border-hairline)] bg-[var(--bg-surface)]">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-5 rounded-xl text-sm font-semibold bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

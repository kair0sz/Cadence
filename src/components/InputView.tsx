import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Crop,
  FileText,
  RotateCcw,
  SlidersHorizontal,
  Upload,
  X,
} from 'lucide-react';
import {
  getAcceptAttribute,
  inspectPdfMetadata,
  isPdfFile,
  parseUploadedFile,
  type PdfFigureRegion,
  type PdfParseOptions,
} from '../parsers';
import type {
  DocumentFigure,
  DocumentFormat,
  PdfPageCutoffsMap,
  StoredDocument,
} from '../types/reader';
import { PdfCropModal, type PdfCropResult } from './PdfCropModal';

interface StagedPdf {
  file: File;
  title: string;
  pageCount: number;
  stripBackMatter: boolean;
  autoStripMargins: boolean;
  topCutoffRatio?: number;
  bottomCutoffRatio?: number;
  pageCutoffs: PdfPageCutoffsMap;
  excludedPages: number[];
  figureRegions: PdfFigureRegion[];
}

interface InputViewProps {
  draftTitle: string;
  draftContent: string;
  draftFormat: DocumentFormat;
  savedDocument: StoredDocument | null;
  savedWordIndex: number;
  savedTotalWords: number;
  wpm: number;
  onDraftChange: (title: string, content: string, format: DocumentFormat) => void;
  onStartReading: (
    title: string,
    content: string,
    format: DocumentFormat,
    figures?: Record<string, DocumentFigure>
  ) => void;
  onResumeReading: () => void;
  onOpenSettings: () => void;
}

const SAMPLE_MARKDOWN = `# Reading Without Friction

When an entire wall of text competes for your attention at once, your eyes tend to skip ahead, loop back, and lose their anchor. **Cadence** breaks any passage into calm, bite-sized chunks so you only ever look at what matters right now.

Try toggling the *Word Pacer* or switching between display modes — e.g., moving from a single sentence to three words or a full paragraph — without ever losing your place. Notice how Dr. Eleanor Vance's findings on sustained focus (a 2.4x drop in re-reading loops, vs. traditional scrolling) stay intact without splitting mid-abbreviation.

> Tip: Press \`Space\` to start or pause the pacer, use the arrow keys to glide between chunks or adjust speed, and open [Settings](#) to switch themes or customize every shortcut.

- **Zero layout shift:** Active words highlight smoothly without jittering surrounding text.
- **Built for touch & keyboard:** Swipe left or right on mobile, or customize every keybinding to match your muscle memory.`;

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) {
    return 0;
  }
  return trimmed.split(/\s+/).length;
}

export function InputView({
  draftTitle,
  draftContent,
  draftFormat,
  savedDocument,
  savedWordIndex,
  savedTotalWords,
  wpm,
  onDraftChange,
  onStartReading,
  onResumeReading,
  onOpenSettings,
}: InputViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isParsingFile, setIsParsingFile] = useState(false);
  const [stagedPdf, setStagedPdf] = useState<StagedPdf | null>(null);
  const [isCropModalOpen, setIsCropModalOpen] = useState(false);
  const [isImportingPdf, setIsImportingPdf] = useState(false);

  const wordCount = countWords(draftContent);
  const estimatedMinutes = Math.max(1, Math.round(wordCount / Math.max(100, wpm)));
  const canStart = draftContent.trim().length > 0;

  const hasSavedSession =
    savedDocument !== null && savedDocument.content.trim().length > 0 && savedTotalWords > 0;
  const savedPercent = hasSavedSession
    ? Math.min(100, Math.round(((savedWordIndex + 1) / savedTotalWords) * 100))
    : 0;

  const processFile = async (file: File) => {
    setUploadError(null);
    setIsParsingFile(true);
    try {
      if (isPdfFile(file)) {
        const meta = await inspectPdfMetadata(file);
        setStagedPdf({
          file,
          title: meta.title,
          pageCount: meta.pageCount,
          stripBackMatter: true,
          autoStripMargins: true,
          pageCutoffs: {},
          excludedPages: [],
          figureRegions: [],
        });
        setIsCropModalOpen(false);
      } else {
        const parsed = await parseUploadedFile(file);
        setStagedPdf(null);
        onDraftChange(parsed.title, parsed.content, parsed.format);
      }
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Could not read that file. Please try a .txt, .md, or .pdf file.';
      setUploadError(message);
    } finally {
      setIsParsingFile(false);
    }
  };

  const handleImportStagedPdf = async () => {
    if (!stagedPdf || isImportingPdf) {
      return;
    }

    setUploadError(null);
    setIsImportingPdf(true);

    const options: PdfParseOptions = {
      stripBackMatter: stagedPdf.stripBackMatter,
      autoStripMargins: stagedPdf.autoStripMargins,
      topCutoffRatio: stagedPdf.topCutoffRatio,
      bottomCutoffRatio: stagedPdf.bottomCutoffRatio,
      pageCutoffs: stagedPdf.pageCutoffs,
      excludedPages: stagedPdf.excludedPages,
      figureRegions: stagedPdf.figureRegions,
    };

    try {
      const parsed = await parseUploadedFile(stagedPdf.file, options);
      onDraftChange(parsed.title, parsed.content, parsed.format);
      setStagedPdf(null);
      setIsCropModalOpen(false);
      onStartReading(parsed.title, parsed.content, parsed.format, parsed.figures);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'Could not import that PDF file. Please check the file and try again.';
      setUploadError(message);
    } finally {
      setIsImportingPdf(false);
    }
  };

  const handleSaveCropResult = (result: PdfCropResult) => {
    setStagedPdf((prev) =>
      prev
        ? {
            ...prev,
            topCutoffRatio: result.topCutoffRatio,
            bottomCutoffRatio: result.bottomCutoffRatio,
            pageCutoffs: result.pageCutoffs,
            excludedPages: result.excludedPages,
            figureRegions: result.figureRegions,
          }
        : null
    );
    setIsCropModalOpen(false);
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }
    await processFile(file);
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (!isDragging) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) {
      return;
    }
    setIsDragging(false);
  };

  const handleDrop = async (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (!file) {
      return;
    }
    await processFile(file);
  };

  const handleTextareaChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    setUploadError(null);
    const nextValue = event.target.value;
    onDraftChange(draftTitle || 'Pasted Text', nextValue, 'markdown');
  };

  const handleStart = () => {
    if (!canStart) {
      return;
    }
    setUploadError(null);
    onStartReading(draftTitle || 'Pasted Text', draftContent, draftFormat);
  };

  const handleLoadSample = () => {
    setUploadError(null);
    onDraftChange('Reading Without Friction', SAMPLE_MARKDOWN, 'markdown');
  };

  const hasGlobalPdfMargins =
    stagedPdf !== null &&
    (stagedPdf.topCutoffRatio !== undefined || stagedPdf.bottomCutoffRatio !== undefined);

  const customPageCutoffCount = stagedPdf ? Object.keys(stagedPdf.pageCutoffs).length : 0;
  const excludedPageCount = stagedPdf?.excludedPages.length ?? 0;
  const stagedFigureCount = stagedPdf?.figureRegions.length ?? 0;
  const stagedHiddenFigureCount =
    stagedPdf?.figureRegions.filter((fig) => fig.hidden).length ?? 0;
  const hasCropOrFigures =
    hasGlobalPdfMargins ||
    customPageCutoffCount > 0 ||
    excludedPageCount > 0 ||
    stagedFigureCount > 0;

  return (
    <div className="min-h-dvh flex flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Clean single-row header */}
      <header className="w-full border-b border-[var(--border-hairline)]">
        <div className="max-w-5xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-8">
          <span className="text-lg font-semibold tracking-tight text-[var(--text-primary)] whitespace-nowrap shrink-0">
            Cadence
          </span>

          <button
            type="button"
            onClick={onOpenSettings}
            className="inline-flex items-center gap-2 min-h-[44px] px-3.5 rounded-lg text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
          >
            <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
            <span>Settings</span>
          </button>
        </div>
      </header>

      {/* Main editorial workspace */}
      <main className="flex-1 w-full max-w-3xl mx-auto px-5 sm:px-8 py-10 sm:py-14 flex flex-col gap-8">
        <div className="space-y-2.5">
          <h1
            className="text-3xl sm:text-4xl font-semibold tracking-tight text-[var(--text-primary)]"
            style={{ textWrap: 'balance' }}
          >
            Read one focused piece at a time.
          </h1>
          <p className="text-base text-[var(--text-secondary)] leading-relaxed max-w-2xl">
            Paste any article, notes, or Markdown below—or upload a .txt, .md, or academic .pdf
            paper—to step through it cleanly with a steady visual pacer.
          </p>
        </div>

        {/* Resume Reading strip when a saved session exists */}
        {hasSavedSession && (
          <section
            aria-label="Saved reading session"
            className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 sm:px-5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)]"
          >
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2 text-sm font-medium text-[var(--text-primary)]">
                <BookOpen className="w-4 h-4 text-[var(--accent)] shrink-0" aria-hidden="true" />
                <span className="truncate">{savedDocument.title}</span>
              </div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--text-muted)] tabular-nums">
                <span>
                  Word {(savedWordIndex + 1).toLocaleString()} of{' '}
                  {savedTotalWords.toLocaleString()}
                </span>
                <span aria-hidden="true">·</span>
                <span>{savedPercent}% complete</span>
              </div>
            </div>

            <button
              type="button"
              onClick={onResumeReading}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 rounded-xl text-sm font-medium bg-[var(--bg-subtle)] hover:bg-[var(--bg-control)] text-[var(--text-primary)] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              <span>Resume Reading</span>
            </button>
          </section>
        )}

        {/* Two-step staged PDF panel */}
        {stagedPdf && (
          <section
            aria-label="Staged PDF import options"
            className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-strong)] p-5 sm:p-6 space-y-5"
          >
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                  <FileText className="w-4 h-4 text-[var(--accent)] shrink-0" aria-hidden="true" />
                  <span className="truncate">{stagedPdf.file.name}</span>
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--text-muted)] tabular-nums">
                  <span>
                    {stagedPdf.pageCount} {stagedPdf.pageCount === 1 ? 'page' : 'pages'}
                  </span>
                  {(hasGlobalPdfMargins || customPageCutoffCount > 0 || stagedFigureCount > 0) && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-medium text-[var(--accent)]">
                        {[
                          hasGlobalPdfMargins
                            ? 'Custom margins'
                            : customPageCutoffCount > 0
                              ? `${customPageCutoffCount} custom ${customPageCutoffCount === 1 ? 'page' : 'pages'}`
                              : null,
                          stagedFigureCount > 0
                            ? `${stagedFigureCount} ${stagedFigureCount === 1 ? 'figure' : 'figures'}${
                                stagedHiddenFigureCount > 0
                                  ? ` (${stagedHiddenFigureCount} hidden)`
                                  : ''
                              }`
                            : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </>
                  )}
                  {excludedPageCount > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-medium text-[var(--danger)]">
                        {excludedPageCount} {excludedPageCount === 1 ? 'page' : 'pages'} excluded
                      </span>
                    </>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setStagedPdf(null);
                  setIsCropModalOpen(false);
                }}
                disabled={isImportingPdf}
                aria-label="Dismiss staged PDF"
                className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] -mt-1 -mr-1 rounded-xl text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors shrink-0 disabled:opacity-40"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-3.5 pt-1 border-t border-[var(--border-hairline)]">
              <div className="flex items-center justify-between gap-4 pt-3">
                <div>
                  <div className="text-sm font-medium text-[var(--text-primary)]">
                    Strip References &amp; Back-Matter
                  </div>
                  <p className="text-xs text-[var(--text-muted)]">
                    Stop at trailing References, Bibliography, Acknowledgements, Funding, or
                    Supplementary sections.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={stagedPdf.stripBackMatter}
                  disabled={isImportingPdf}
                  onClick={() =>
                    setStagedPdf((prev) =>
                      prev ? { ...prev, stripBackMatter: !prev.stripBackMatter } : null
                    )
                  }
                  className={`relative inline-flex items-center h-7 w-12 shrink-0 rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
                    stagedPdf.stripBackMatter ? 'bg-[var(--accent)]' : 'bg-[var(--bg-control)]'
                  }`}
                >
                  <span className="sr-only">Toggle Strip References and Back-Matter</span>
                  <span
                    className={`inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
                      stagedPdf.stripBackMatter ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <div className="flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-medium text-[var(--text-primary)]">
                    Auto-Strip Headers &amp; Footers
                  </div>
                  <p className="text-xs text-[var(--text-muted)]">
                    {hasGlobalPdfMargins
                      ? `Custom cutoffs active (Header ${Math.round((stagedPdf.topCutoffRatio ?? 0) * 100)}% · Footer ${Math.round((stagedPdf.bottomCutoffRatio ?? 1) * 100)}%).`
                      : customPageCutoffCount > 0
                        ? `Per-page cutoffs active on ${customPageCutoffCount} ${customPageCutoffCount === 1 ? 'page' : 'pages'}; auto-strip applies to remaining pages.`
                        : 'Exclude top and bottom ~8% page margins and standalone page numbers.'}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={hasGlobalPdfMargins ? true : stagedPdf.autoStripMargins}
                  disabled={isImportingPdf || hasGlobalPdfMargins}
                  onClick={() =>
                    setStagedPdf((prev) =>
                      prev ? { ...prev, autoStripMargins: !prev.autoStripMargins } : null
                    )
                  }
                  className={`relative inline-flex items-center h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-55 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
                    hasGlobalPdfMargins || stagedPdf.autoStripMargins
                      ? 'bg-[var(--accent)]'
                      : 'bg-[var(--bg-control)]'
                  }`}
                >
                  <span className="sr-only">Toggle Auto-Strip Headers and Footers</span>
                  <span
                    className={`inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
                      hasGlobalPdfMargins || stagedPdf.autoStripMargins
                        ? 'translate-x-6'
                        : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-[var(--border-hairline)]">
              <button
                type="button"
                onClick={() => setIsCropModalOpen(true)}
                disabled={isImportingPdf}
                className="inline-flex items-center justify-center gap-2 min-h-[48px] px-4 py-2.5 rounded-xl text-sm font-medium bg-[var(--bg-subtle)] hover:bg-[var(--bg-control)] text-[var(--text-primary)] transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
              >
                <Crop className="w-4 h-4" aria-hidden="true" />
                <span>Crop / Inspect Pages</span>
                {hasCropOrFigures && (
                  <span className="ml-0.5 text-xs font-semibold text-[var(--accent)] tabular-nums">
                    (
                    {(hasGlobalPdfMargins ? 1 : customPageCutoffCount) +
                      stagedFigureCount +
                      excludedPageCount}
                    )
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={handleImportStagedPdf}
                disabled={isImportingPdf}
                className="inline-flex items-center justify-center gap-2 min-h-[48px] px-5 py-2.5 rounded-xl text-sm font-semibold bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] transition-colors whitespace-nowrap shrink-0 disabled:opacity-55 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
              >
                <span>{isImportingPdf ? 'Importing PDF…' : 'Import & Start Reading'}</span>
                {!isImportingPdf && <ArrowRight className="w-4 h-4" aria-hidden="true" />}
              </button>
            </div>
          </section>
        )}

        {/* Text input + drop zone */}
        <section aria-label="Text input" className="flex flex-col gap-4">
          <div
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            className={`relative rounded-2xl bg-[var(--bg-surface)] border transition-colors ${
              isDragging
                ? 'border-[var(--accent)] ring-2 ring-[var(--accent-soft)]'
                : 'border-[var(--border-hairline)] focus-within:border-[var(--border-strong)]'
            }`}
          >
            <div className="flex items-center justify-between gap-4 px-5 pt-4 pb-2 border-b border-[var(--border-hairline)]">
              <label
                htmlFor="reading-source-input"
                className="text-xs font-medium text-[var(--text-secondary)] truncate"
              >
                {draftTitle && draftContent.trim() ? draftTitle : 'Source text'}
              </label>
              <div className="flex items-center gap-3 shrink-0">
                {draftContent.trim().length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setUploadError(null);
                      onDraftChange('', '', 'markdown');
                    }}
                    className="text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors whitespace-nowrap"
                  >
                    Clear
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleLoadSample}
                  className="text-xs font-medium text-[var(--accent)] hover:underline transition-colors whitespace-nowrap"
                >
                  Load sample
                </button>
              </div>
            </div>

            <textarea
              id="reading-source-input"
              value={draftContent}
              onChange={handleTextareaChange}
              placeholder="Paste text or Markdown here, or drag and drop a .txt, .md, or .pdf file..."
              rows={11}
              spellCheck={false}
              className="w-full min-h-[260px] sm:min-h-[300px] px-5 py-4 bg-transparent text-[15px] leading-relaxed text-[var(--text-primary)] placeholder:text-[var(--text-muted)] resize-y focus:outline-none"
            />

            {isDragging && (
              <div className="pointer-events-none absolute inset-0 rounded-2xl bg-[var(--bg-surface)]/90 flex flex-col items-center justify-center gap-2 text-sm font-medium text-[var(--accent)]">
                <FileText className="w-6 h-6" aria-hidden="true" />
                <span>Drop your .txt, .md, or .pdf file to load</span>
              </div>
            )}
          </div>

          {uploadError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 px-4 py-3 rounded-xl bg-[var(--danger-soft)] text-[var(--danger)] text-sm"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{uploadError}</span>
            </div>
          )}

          {/* Action row */}
          <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-4 pt-1">
            <div className="flex flex-wrap items-center gap-4">
              <input
                ref={fileInputRef}
                type="file"
                accept={getAcceptAttribute()}
                onChange={handleFileChange}
                className="sr-only"
                aria-label="Upload a .txt, .md, or .pdf file"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isParsingFile || isImportingPdf}
                className="inline-flex items-center justify-center gap-2 min-h-[48px] px-4 py-2.5 rounded-xl text-sm font-medium bg-[var(--bg-surface)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)] text-[var(--text-primary)] transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
              >
                <Upload className="w-4 h-4" aria-hidden="true" />
                <span>{isParsingFile ? 'Loading file…' : 'Upload .txt / .md / .pdf'}</span>
              </button>

              {wordCount > 0 && (
                <div className="flex items-center gap-2 text-xs text-[var(--text-muted)] tabular-nums">
                  <span>{wordCount.toLocaleString()} words</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    ~{estimatedMinutes} min at {wpm} WPM
                  </span>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleStart}
              disabled={!canStart || isImportingPdf}
              className="inline-flex items-center justify-center gap-2 min-h-[48px] px-6 py-2.5 rounded-xl text-sm font-semibold bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
            >
              <span>Start Reading</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </section>
      </main>

      {stagedPdf && (
        <PdfCropModal
          isOpen={isCropModalOpen}
          file={stagedPdf.file}
          pageCount={stagedPdf.pageCount}
          autoStripMargins={stagedPdf.autoStripMargins}
          initialTopCutoff={stagedPdf.topCutoffRatio}
          initialBottomCutoff={stagedPdf.bottomCutoffRatio}
          initialPageCutoffs={stagedPdf.pageCutoffs}
          initialExcludedPages={stagedPdf.excludedPages}
          initialFigures={stagedPdf.figureRegions}
          onSave={handleSaveCropResult}
          onClose={() => setIsCropModalOpen(false)}
        />
      )}
    </div>
  );
}

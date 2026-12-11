import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  Database,
  ImageUp,
  Loader2,
  Play,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { formatNumber, parseNumberInput } from '../lib/analysis';

export type ImportMode = 'merge' | 'replace';
export type SequenceOrderMode = 'newest-first' | 'oldest-first';

export interface ScreenshotStatus {
  previewUrl: string;
  fileName: string;
  state: 'extracting' | 'success' | 'error';
  extractedCount?: number;
  orderNote?: string;
  errorMessage?: string;
}

interface DataInputPanelProps {
  rawInput: string;
  onRawInputChange: (value: string) => void;
  onLoadSample: () => void;
  onClear: () => void;
  onAnalyze: () => void;
  onReverseSequence: () => void;
  orderMode: SequenceOrderMode;
  onOrderModeChange: (mode: SequenceOrderMode) => void;
  onUploadScreenshot: (file: File, mode: ImportMode) => void;
  onRetryScreenshot?: () => void;
  onPasteNumbers: (pastedText: string, replaceSelectionAll: boolean) => void;
  dedupeNotice: string | null;
  screenshotStatus: ScreenshotStatus | null;
  onDismissScreenshot: () => void;
  hasUnappliedChanges: boolean;
}

export const DataInputPanel: React.FC<DataInputPanelProps> = ({
  rawInput,
  onRawInputChange,
  onLoadSample,
  onClear,
  onAnalyze,
  onReverseSequence,
  orderMode,
  onOrderModeChange,
  onUploadScreenshot,
  onRetryScreenshot,
  onPasteNumbers,
  dedupeNotice,
  screenshotStatus,
  onDismissScreenshot,
  hasUnappliedChanges,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importMode, setImportMode] = useState<ImportMode>('merge');
  const [isDragging, setIsDragging] = useState(false);

  const preview = parseNumberInput(rawInput);
  const isExtracting = screenshotStatus?.state === 'extracting';
  const canAnalyze = preview.values.length > 0 && !isExtracting;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && canAnalyze) {
      e.preventDefault();
      onAnalyze();
    }
  };

  const handleFileSelected = (file: File | null | undefined) => {
    if (!file || isExtracting) return;
    onUploadScreenshot(file, importMode);
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    handleFileSelected(file);
    e.target.value = '';
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setIsDragging(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = Array.from(e.dataTransfer.files).find((f) =>
      f.type.startsWith('image/')
    );
    if (file) {
      handleFileSelected(file);
    }
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    const items = Array.from(e.clipboardData.items);
    const imageItem = items.find((item) => item.type.startsWith('image/'));
    if (imageItem) {
      const file = imageItem.getAsFile();
      if (file) {
        e.preventDefault();
        handleFileSelected(file);
      }
    }
  };

  const handleTextareaPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = Array.from(e.clipboardData.items);
    if (items.some((item) => item.type.startsWith('image/'))) {
      return; // Handled by section image paste
    }
    const text = e.clipboardData.getData('text/plain');
    if (!text) return;
    const parsedPaste = parseNumberInput(text);
    if (parsedPaste.values.length === 0) return;

    e.preventDefault();
    const target = e.currentTarget;
    const isReplacingAll =
      target.selectionStart === 0 && target.selectionEnd === target.value.length;
    onPasteNumbers(text, isReplacingAll);
  };

  return (
    <section
      id="input"
      aria-labelledby="input-heading"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onPaste={handlePaste}
      className={`bg-black/75 backdrop-blur-md border rounded-xl overflow-hidden transition-colors ${
        isDragging ? 'border-neutral-400' : 'border-white/[0.15]'
      }`}
    >
      <div className="p-6 flex flex-col gap-4">
        {/* Header Row */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="input-heading" className="text-base font-semibold text-white">
              Historical Sequence Input
            </h2>
            <p className="text-xs text-neutral-300 mt-0.5">
              Paste numbers or upload a screenshot to extract values automatically
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onLoadSample}
              disabled={isExtracting}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-neutral-200 bg-white/[0.05] hover:bg-white/[0.1] disabled:opacity-40 border border-white/[0.2] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
            >
              <Database className="w-3.5 h-3.5 text-neutral-300" aria-hidden="true" />
              Load Sample Data
            </button>
            <button
              type="button"
              onClick={onClear}
              disabled={rawInput.length === 0 || isExtracting}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-neutral-300 hover:text-neutral-200 hover:bg-white/[0.05] disabled:opacity-40 disabled:pointer-events-none rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              Clear
            </button>
          </div>
        </div>

        {/* Screenshot Upload / Dropzone Bar */}
        <div
          className={`flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg border border-dashed transition-colors ${
            isDragging
              ? 'border-neutral-300 bg-white/[0.06]'
              : 'border-white/[0.2] bg-black/60'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            onChange={handleFileInputChange}
            className="hidden"
            aria-label="Upload screenshot image"
          />
          <div className="flex items-center gap-2.5 min-w-0">
            <ImageUp className="w-4 h-4 text-neutral-300 shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-xs font-medium text-neutral-200 truncate">
                {isDragging
                  ? 'Drop screenshot to extract numbers'
                  : 'Upload, drop, or paste a screenshot'}
              </p>
              <p className="text-[11px] text-neutral-300">
                PNG, JPG, WebP · Reads history rows automatically
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto sm:shrink-0">
            <div
              className="inline-flex items-center p-0.5 bg-black/85 border border-white/[0.15] rounded-md"
              role="group"
              aria-label="Screenshot import mode"
            >
              <button
                type="button"
                onClick={() => setImportMode('merge')}
                className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                  importMode === 'merge'
                    ? 'bg-white/[0.12] text-white'
                    : 'text-neutral-300 hover:text-neutral-200'
                }`}
              >
                Merge
              </button>
              <button
                type="button"
                onClick={() => setImportMode('replace')}
                className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                  importMode === 'replace'
                    ? 'bg-white/[0.12] text-white'
                    : 'text-neutral-300 hover:text-neutral-200'
                }`}
              >
                Replace
              </button>
            </div>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isExtracting}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-white/[0.08] hover:bg-white/[0.14] disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
            >
              {isExtracting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  Reading…
                </>
              ) : (
                'Upload Screenshot'
              )}
            </button>
          </div>
        </div>

        {/* Active Screenshot Status Strip */}
        {screenshotStatus && (
          <div
            className={`flex items-center justify-between gap-3 px-3 py-2 rounded-lg border text-xs ${
              screenshotStatus.state === 'error'
                ? 'bg-red-500/10 border-red-500/25 text-red-200'
                : 'bg-black/85 border-white/[0.2] text-neutral-300'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              {screenshotStatus.previewUrl && (
                <img
                  src={screenshotStatus.previewUrl}
                  alt={`Uploaded screenshot ${screenshotStatus.fileName}`}
                  referrerPolicy="no-referrer"
                  className="w-10 h-10 rounded object-cover border border-white/[0.2] shrink-0 bg-neutral-950"
                />
              )}
              <div className="min-w-0">
                {screenshotStatus.state === 'extracting' && (
                  <div className="flex items-center gap-2 text-neutral-200 font-medium">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-neutral-300 shrink-0" aria-hidden="true" />
                    <span className="truncate">
                      Extracting numbers from {screenshotStatus.fileName}…
                    </span>
                  </div>
                )}
                {screenshotStatus.state === 'success' && (
                  <>
                    <div className="font-medium text-white font-mono tabular-nums">
                      Extracted {screenshotStatus.extractedCount ?? 0} numbers
                    </div>
                    {screenshotStatus.orderNote && (
                      <div className="text-[11px] text-neutral-300 truncate">
                        {screenshotStatus.orderNote}
                      </div>
                    )}
                  </>
                )}
                {screenshotStatus.state === 'error' && (
                  <div className="flex items-start gap-1.5 text-red-200 leading-snug">
                    <AlertCircle className="w-3.5 h-3.5 text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{screenshotStatus.errorMessage}</span>
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {screenshotStatus.state === 'error' && onRetryScreenshot && (
                <button
                  type="button"
                  onClick={onRetryScreenshot}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-red-100 bg-red-500/25 hover:bg-red-500/35 rounded-md transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-300"
                >
                  <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  Retry
                </button>
              )}
              {screenshotStatus.state === 'success' && preview.values.length > 1 && (
                <button
                  type="button"
                  onClick={onReverseSequence}
                  title="Flip sequence order"
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-neutral-200 bg-white/[0.06] hover:bg-white/[0.12] rounded-md transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
                >
                  <ArrowLeftRight className="w-3 h-3 text-neutral-300" aria-hidden="true" />
                  Flip Order
                </button>
              )}
              {screenshotStatus.state !== 'extracting' && (
                <button
                  type="button"
                  onClick={onDismissScreenshot}
                  aria-label="Dismiss screenshot notice"
                  className="p-1 text-neutral-300 hover:text-white rounded transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Numbers Textarea */}
        <div className="relative flex flex-col">
          <label htmlFor="sequence-textarea" className="sr-only">
            Historical numbers list
          </label>
          <textarea
            id="sequence-textarea"
            value={rawInput}
            onChange={(e) => onRawInputChange(e.target.value)}
            onKeyDown={handleKeyDown}
            onPaste={handleTextareaPaste}
            rows={5}
            spellCheck={false}
            placeholder="Paste historical numbers here (e.g. 2.15, 1.34, 1.18, 4.65) or paste/drop a screenshot..."
            className="w-full min-h-[126px] bg-black/85 border border-white/[0.2] focus:border-neutral-400 rounded-lg p-3.5 font-mono text-sm leading-relaxed text-white placeholder:text-neutral-300 resize-y focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400/40 tabular-nums transition-colors"
          />
          {dedupeNotice && (
            <p className="mt-1.5 text-xs text-red-300/90 font-mono tabular-nums">
              {dedupeNotice}
            </p>
          )}
        </div>

        {/* Footer Controls + Analyze Button */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-neutral-300">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono tabular-nums">
              <span className="text-neutral-300">{preview.values.length} valid numbers</span>
              {preview.values.length > 0 && (
                <>
                  <span aria-hidden="true" className="text-neutral-300">·</span>
                  <span className="text-neutral-300">
                    Latest ({orderMode === 'newest-first' ? 'top' : 'bottom'}):{' '}
                    <span className="text-white font-semibold">
                      {formatNumber(
                        orderMode === 'newest-first'
                          ? preview.values[0]
                          : preview.values[preview.values.length - 1]
                      )}
                    </span>
                  </span>
                </>
              )}
              {preview.invalidTokens.length > 0 && (
                <>
                  <span aria-hidden="true" className="text-neutral-300">·</span>
                  <span className="text-red-400">
                    {preview.invalidTokens.length} ignored ({preview.invalidTokens.slice(0, 3).join(', ')}
                    {preview.invalidTokens.length > 3 ? '…' : ''})
                  </span>
                </>
              )}
            </div>

            <div className="flex items-center gap-2">
              <div
                className="inline-flex items-center p-0.5 bg-black/85 border border-white/[0.15] rounded-md"
                role="group"
                aria-label="Sequence input order"
              >
                <button
                  type="button"
                  onClick={() => onOrderModeChange('newest-first')}
                  className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                    orderMode === 'newest-first'
                      ? 'bg-white/[0.12] text-white'
                      : 'text-neutral-300 hover:text-neutral-200'
                  }`}
                >
                  Newest at Top
                </button>
                <button
                  type="button"
                  onClick={() => onOrderModeChange('oldest-first')}
                  className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap cursor-pointer ${
                    orderMode === 'oldest-first'
                      ? 'bg-white/[0.12] text-white'
                      : 'text-neutral-300 hover:text-neutral-200'
                  }`}
                >
                  Oldest at Top
                </button>
              </div>
              {preview.values.length > 1 && (
                <button
                  type="button"
                  onClick={onReverseSequence}
                  className="inline-flex items-center gap-1 text-neutral-300 hover:text-neutral-200 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <ArrowLeftRight className="w-3 h-3" aria-hidden="true" />
                  Flip
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full sm:w-auto shrink-0">
            {hasUnappliedChanges && (
              <span className="text-xs text-red-300/90 text-center sm:text-right">
                Unsaved edits
              </span>
            )}
            <button
              type="button"
              onClick={onAnalyze}
              disabled={!canAnalyze}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-black bg-white hover:bg-neutral-200 active:scale-[0.99] disabled:opacity-40 disabled:pointer-events-none rounded-lg transition-all whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0D0D0D] focus-visible:ring-neutral-300"
            >
              <Play className="w-4 h-4 fill-current" aria-hidden="true" />
              Analyze Sequence
            </button>
          </div>
        </div>
      </div>
    </section>
  );
};

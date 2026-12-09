import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  Check,
  ImageUp,
  Loader2,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import {
  AVIATOR_COLOR_THEMES,
  classifyAviatorColor,
  formatNumber,
} from '../lib/analysis';
import { ImportMode, SequenceOrderMode } from './DataInputPanel';

interface ScreenshotScannerViewProps {
  apiBaseUrl: string;
  orderMode: SequenceOrderMode;
  onConfirmNumbers: (values: number[], mode: ImportMode) => void;
}

interface PendingScanState {
  previewUrl: string;
  fileName: string;
  orderNote: string;
  values: string[];
}

export const ScreenshotScannerView: React.FC<ScreenshotScannerViewProps> = ({
  apiBaseUrl,
  orderMode,
  onConfirmNumbers,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [importMode, setImportMode] = useState<ImportMode>('merge');
  const [scanning, setScanning] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingScanState | null>(null);
  const [newChipInput, setNewChipInput] = useState('');
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const lastFileRef = useRef<File | null>(null);

  const readAsBase64 = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const res = typeof reader.result === 'string' ? reader.result : '';
        const idx = res.indexOf(',');
        if (idx === -1) reject(new Error('Could not read image file.'));
        else resolve(res.slice(idx + 1));
      };
      reader.onerror = () => reject(new Error('Failed to read image file.'));
      reader.readAsDataURL(file);
    });

  const scanFile = async (file: File) => {
    lastFileRef.current = file;
    setSavedNotice(null);
    setErrorMsg(null);

    if (!file.type.startsWith('image/')) {
      setErrorMsg('Select a valid image file (PNG, JPG, WebP, or GIF).');
      return;
    }

    if (pending?.previewUrl) {
      URL.revokeObjectURL(pending.previewUrl);
    }
    const previewUrl = URL.createObjectURL(file);
    setScanning(true);

    try {
      const imageBase64 = await readAsBase64(file);
      const response = await fetch(`${apiBaseUrl}/api/extract-numbers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64,
          mimeType: file.type || 'image/png',
        }),
      });

      const payload = (await response.json()) as {
        numbers?: number[];
        orderNote?: string;
        error?: string;
      };

      if (!response.ok) {
        throw new Error(
          payload.error || 'Could not extract multipliers from screenshot.'
        );
      }

      const nums = Array.isArray(payload.numbers) ? payload.numbers : [];
      if (nums.length === 0) {
        URL.revokeObjectURL(previewUrl);
        setErrorMsg(
          'No multipliers detected in this screenshot. Crop closer to the round history values and retry.'
        );
        return;
      }

      setPending({
        previewUrl,
        fileName: file.name || 'clipboard-screenshot.png',
        orderNote: payload.orderNote || 'Top-left (newest) to bottom-right',
        values: nums.map((n) => n.toFixed(2)),
      });
    } catch (err: unknown) {
      URL.revokeObjectURL(previewUrl);
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Screenshot OCR failed. Check your connection or backend URL in Settings.'
      );
    } finally {
      setScanning(false);
    }
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.startsWith('image/')) {
        const file = items[i].getAsFile();
        if (file) {
          e.preventDefault();
          void scanFile(file);
          return;
        }
      }
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void scanFile(file);
  };

  const handleEditValue = (idx: number, raw: string) => {
    if (!pending) return;
    const next = [...pending.values];
    next[idx] = raw;
    setPending({ ...pending, values: next });
  };

  const handleRemoveIndex = (idx: number) => {
    if (!pending) return;
    setPending({
      ...pending,
      values: pending.values.filter((_, i) => i !== idx),
    });
  };

  const handleReversePending = () => {
    if (!pending) return;
    setPending({ ...pending, values: [...pending.values].reverse() });
  };

  const handleAppendManualChip = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pending) return;
    const parsed = Number(newChipInput.trim().replace(/[xX]$/, ''));
    if (!Number.isFinite(parsed) || parsed < 1.0) return;
    setPending({
      ...pending,
      values: [parsed.toFixed(2), ...pending.values],
    });
    setNewChipInput('');
  };

  const parsedConfirmedNumbers = pending
    ? pending.values
        .map((s) => Number(s.trim().replace(/[xX]$/, '')))
        .filter((n) => Number.isFinite(n) && n >= 1.0)
    : [];

  const handleConfirmSave = () => {
    if (!pending || parsedConfirmedNumbers.length === 0) return;
    onConfirmNumbers(parsedConfirmedNumbers, importMode);
    URL.revokeObjectURL(pending.previewUrl);
    setSavedNotice(
      `Confirmed and saved ${parsedConfirmedNumbers.length} multipliers (${
        importMode === 'merge' ? 'merged with duplicate removal' : 'replaced active sequence'
      }) into SQLite.`
    );
    setPending(null);
  };

  const handleDiscard = () => {
    if (pending?.previewUrl) {
      URL.revokeObjectURL(pending.previewUrl);
    }
    setPending(null);
    setErrorMsg(null);
  };

  return (
    <div className="space-y-6" onPaste={handlePaste}>
      <section className="bg-[#121722] border border-white/[0.08] rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Screenshot OCR Scanner with User Confirmation
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Upload, drag-and-drop, or paste (Ctrl+V) an Aviator history screenshot. Review and edit every extracted value before saving to SQLite.
            </p>
          </div>
          <div
            className="inline-flex items-center p-0.5 bg-[#0B0E14] border border-white/[0.08] rounded-lg"
            role="group"
            aria-label="Commit mode"
          >
            <button
              type="button"
              onClick={() => setImportMode('merge')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                importMode === 'merge'
                  ? 'bg-white/[0.12] text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Merge (Dedupe)
            </button>
            <button
              type="button"
              onClick={() => setImportMode('replace')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                importMode === 'replace'
                  ? 'bg-white/[0.12] text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Replace All
            </button>
          </div>
        </div>

        {/* Upload Dropzone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`rounded-xl border border-dashed p-6 transition-colors flex flex-col sm:flex-row items-center justify-between gap-4 ${
            isDragging
              ? 'border-sky-400/60 bg-sky-500/10'
              : 'border-white/[0.12] bg-[#0B0E14]'
          }`}
        >
          <div className="flex items-center gap-3.5">
            <div className="w-10 h-10 rounded-lg bg-[#121722] border border-white/[0.08] flex items-center justify-center text-slate-300 shrink-0">
              {scanning ? (
                <Loader2 className="w-5 h-5 animate-spin text-sky-400" />
              ) : (
                <ImageUp className="w-5 h-5" />
              )}
            </div>
            <div>
              <p className="text-sm font-medium text-slate-100">
                {scanning
                  ? 'Reading multipliers from screenshot...'
                  : 'Drop an Aviator Round History screenshot or paste from clipboard'}
              </p>
              <p className="text-xs text-slate-400 mt-0.5">
                PNG, JPG, WebP · Nothing is saved until you verify and click Confirm
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void scanFile(file);
              }}
            />
            <button
              type="button"
              disabled={scanning}
              onClick={() => fileInputRef.current?.click()}
              className="px-4 py-2 text-xs font-semibold text-slate-950 bg-slate-100 hover:bg-white disabled:opacity-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              {scanning ? 'Scanning...' : 'Choose Screenshot'}
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-lg bg-rose-500/10 border border-rose-500/25 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-rose-200">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{errorMsg}</span>
            </div>
            {lastFileRef.current && (
              <button
                type="button"
                onClick={() => {
                  if (lastFileRef.current) void scanFile(lastFileRef.current);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md bg-white/[0.08] hover:bg-white/[0.15] text-slate-100 font-medium cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Retry
              </button>
            )}
          </div>
        )}

        {savedNotice && (
          <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-4 py-3 text-xs text-emerald-200">
            {savedNotice}
          </div>
        )}
      </section>

      {/* Editable Confirmation Workbench */}
      {pending && (
        <section className="bg-[#121722] border border-white/[0.12] rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                Confirm Extracted Multipliers ({parsedConfirmedNumbers.length} valid)
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                {pending.fileName} · {pending.orderNote} · Expected order:{' '}
                {orderMode === 'newest-first' ? 'Newest first (#1 = latest)' : 'Oldest first'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleReversePending}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-300 bg-[#0B0E14] hover:bg-white/[0.08] border border-white/[0.08] rounded-lg transition-colors cursor-pointer"
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
                Flip Order
              </button>
              <button
                type="button"
                onClick={handleDiscard}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-400 hover:text-slate-100 rounded-lg transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                Discard
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-white/[0.08]">
            {/* Left: Source Screenshot Preview */}
            <div className="lg:col-span-4 p-5 bg-[#0B0E14] flex flex-col items-center justify-center gap-2">
              <img
                src={pending.previewUrl}
                alt="Uploaded round history screenshot preview"
                referrerPolicy="no-referrer"
                className="max-h-80 w-auto rounded-lg border border-white/[0.08] object-contain"
              />
              <span className="text-[11px] text-slate-500">
                Compare extracted numbers against your screenshot before saving
              </span>
            </div>

            {/* Right: Editable Multiplier Grid */}
            <div className="lg:col-span-8 p-5 space-y-4">
              <form
                onSubmit={handleAppendManualChip}
                className="flex flex-wrap items-center justify-between gap-2"
              >
                <span className="text-xs text-slate-400">
                  Tap any box to correct a misread digit, or remove extra values:
                </span>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    inputMode="decimal"
                    value={newChipInput}
                    onChange={(e) => setNewChipInput(e.target.value)}
                    placeholder="Add missed odd"
                    className="w-32 bg-[#0B0E14] border border-white/[0.1] rounded-lg px-2.5 py-1.5 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-slate-400"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.08] hover:bg-white/[0.14] rounded-lg cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Insert Top
                  </button>
                </div>
              </form>

              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 max-h-72 overflow-y-auto pr-1">
                {pending.values.map((raw, idx) => {
                  const num = Number(raw.trim().replace(/[xX]$/, ''));
                  const valid = Number.isFinite(num) && num >= 1.0;
                  const colTheme = valid
                    ? AVIATOR_COLOR_THEMES[classifyAviatorColor(num)]
                    : null;

                  return (
                    <div
                      key={idx}
                      className={`flex items-center gap-1.5 rounded-lg border px-2 py-1.5 bg-[#0B0E14] ${
                        valid && colTheme
                          ? colTheme.borderClass
                          : 'border-rose-500/40'
                      }`}
                    >
                      <span className="font-mono text-[10px] text-slate-500 w-5 shrink-0 tabular-nums">
                        #{idx + 1}
                      </span>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={raw}
                        onChange={(e) => handleEditValue(idx, e.target.value)}
                        aria-label={`Multiplier ${idx + 1}`}
                        className={`w-full min-w-0 bg-transparent font-mono text-xs font-semibold tabular-nums focus:outline-none ${
                          valid && colTheme
                            ? colTheme.textClass
                            : 'text-rose-400'
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() => handleRemoveIndex(idx)}
                        aria-label={`Remove item ${idx + 1}`}
                        className="text-slate-500 hover:text-rose-300 p-0.5 shrink-0 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
              </div>

              <div className="pt-4 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs font-mono text-slate-400 tabular-nums">
                  {parsedConfirmedNumbers.length > 0
                    ? `First (#1): ${formatNumber(
                        parsedConfirmedNumbers[0]
                      )}x · Last (#${parsedConfirmedNumbers.length}): ${formatNumber(
                        parsedConfirmedNumbers[parsedConfirmedNumbers.length - 1]
                      )}x`
                    : 'No valid multipliers >= 1.00x'}
                </div>
                <button
                  type="button"
                  onClick={handleConfirmSave}
                  disabled={parsedConfirmedNumbers.length === 0}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 disabled:opacity-40 rounded-lg transition-colors cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  Confirm &amp; Save {parsedConfirmedNumbers.length} Odds to SQLite
                </button>
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
};

import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  ImageUp,
  Loader2,
  Plus,
  Undo2,
  X,
} from 'lucide-react';
import {
  AVIATOR_COLOR_THEMES,
  NextRoundPrediction,
  STATE_THEMES,
  SequenceAnalysis,
  classifyAviatorColor,
  formatNumber,
  formatPercent,
} from '../lib/analysis';
import { VerificationEntry } from '../lib/learning';
import { ImportMode, ScreenshotStatus } from './DataInputPanel';

interface SplitScreenLiveModeProps {
  analysis: SequenceAnalysis;
  prediction: NextRoundPrediction | null;
  latestVerification: VerificationEntry | null;
  backgroundRoundCount: number;
  learningEnabled: boolean;
  onAddOdd: (value: number) => void;
  onUndoLast: () => void;
  canUndo: boolean;
  onUploadScreenshot: (file: File, mode: ImportMode) => void;
  screenshotStatus: ScreenshotStatus | null;
  onDismissScreenshot: () => void;
  onSwitchToFull: () => void;
}

export const SplitScreenLiveMode: React.FC<SplitScreenLiveModeProps> = ({
  analysis,
  prediction,
  latestVerification,
  backgroundRoundCount,
  learningEnabled,
  onAddOdd,
  onUndoLast,
  canUndo,
  onUploadScreenshot,
  screenshotStatus,
  onDismissScreenshot,
  onSwitchToFull,
}) => {
  const [oddInput, setOddInput] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const cleaned = oddInput.trim().replace(/[xX]$/, '');
  const parsed = Number(cleaned);
  const isValidOdd = cleaned.length > 0 && Number.isFinite(parsed);
  const isExtracting = screenshotStatus?.state === 'extracting';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidOdd || isExtracting) return;
    onAddOdd(parsed);
    setOddInput('');
    inputRef.current?.focus();
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    const items = Array.from(e.clipboardData.items);
    const imageItem = items.find((item) => item.type.startsWith('image/'));
    if (imageItem) {
      const file = imageItem.getAsFile();
      if (file) {
        e.preventDefault();
        onUploadScreenshot(file, 'merge');
      }
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onUploadScreenshot(file, 'merge');
    }
    e.target.value = '';
  };

  // Recent rounds displayed newest-first (left-to-right) for rapid glance
  const recentItems = analysis.values
    .slice(-12)
    .map((val, idx) => {
      const realIdx = analysis.values.length - Math.min(12, analysis.values.length) + idx;
      return {
        round: realIdx + 1,
        value: val,
        state: analysis.states[realIdx],
      };
    })
    .reverse();

  const hasRangeSpread =
    prediction !== null &&
    Math.abs(prediction.rangeHigh - prediction.rangeLow) >= 0.005;

  return (
    <section
      aria-label="Split-Screen Live Tracker"
      onPaste={handlePaste}
      className="max-w-2xl mx-auto space-y-3"
    >
      {/* Main Compact Live Card */}
      <div className="bg-black/75 backdrop-blur-md border border-white/[0.15] rounded-xl overflow-hidden divide-y divide-white/[0.08]">
        {/* Zone 1: Rapid 1-Tap Entry Bar */}
        <div className="p-4 space-y-3">
          <form onSubmit={handleSubmit} className="flex items-center gap-2">
            <label htmlFor="live-odd-input" className="sr-only">
              Enter latest odd
            </label>
            <input
              ref={inputRef}
              id="live-odd-input"
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={oddInput}
              onChange={(e) => setOddInput(e.target.value)}
              placeholder="Type new odd (e.g. 1.42)"
              className="flex-1 min-w-0 h-11 bg-black/85 border border-white/[0.2] focus:border-neutral-400 rounded-lg px-3.5 font-mono text-base text-white placeholder:text-neutral-300 tabular-nums focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400/40"
            />
            <button
              type="submit"
              disabled={!isValidOdd || isExtracting}
              className="h-11 px-4 inline-flex items-center justify-center gap-1.5 text-sm font-semibold text-black bg-white hover:bg-neutral-200 active:scale-[0.98] disabled:opacity-40 disabled:pointer-events-none rounded-lg transition-all whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-300"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              Add
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              onChange={handleFileChange}
              className="hidden"
              aria-label="Upload screenshot in live mode"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isExtracting}
              title="Upload screenshot (or Ctrl+V to paste)"
              aria-label="Upload screenshot"
              className="h-11 w-11 inline-flex items-center justify-center text-neutral-200 bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-40 border border-white/[0.2] rounded-lg transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
            >
              {isExtracting ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <ImageUp className="w-4 h-4" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={onUndoLast}
              disabled={!canUndo || isExtracting}
              title="Undo latest added odd"
              aria-label="Undo latest added odd"
              className="h-11 w-11 inline-flex items-center justify-center text-neutral-300 hover:text-white hover:bg-white/[0.06] disabled:opacity-35 disabled:pointer-events-none border border-white/[0.15] rounded-lg transition-colors shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
            >
              <Undo2 className="w-4 h-4" aria-hidden="true" />
            </button>
          </form>

          {/* Compact Screenshot Feedback */}
          {screenshotStatus && (
            <div
              className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs border ${
                screenshotStatus.state === 'error'
                  ? 'bg-red-500/10 border-red-500/25 text-red-200'
                  : 'bg-black/85 border-white/[0.15] text-neutral-300'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                {screenshotStatus.state === 'extracting' && (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-neutral-300 shrink-0" aria-hidden="true" />
                    <span className="truncate">Reading screenshot…</span>
                  </>
                )}
                {screenshotStatus.state === 'success' && (
                  <span className="font-mono tabular-nums truncate">
                    Synced {screenshotStatus.extractedCount ?? 0} odds from screenshot
                  </span>
                )}
                {screenshotStatus.state === 'error' && (
                  <>
                    <AlertCircle className="w-3.5 h-3.5 text-red-400 shrink-0" aria-hidden="true" />
                    <span>{screenshotStatus.errorMessage}</span>
                  </>
                )}
              </div>
              {screenshotStatus.state !== 'extracting' && (
                <button
                  type="button"
                  onClick={onDismissScreenshot}
                  aria-label="Dismiss status"
                  className="p-0.5 text-neutral-300 hover:text-white cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          )}
        </div>

        {/* Zone 2: Live Next-Odd Best Scenario Projection */}
        <div className="p-4 space-y-3">
          {prediction ? (
            (() => {
              const lastColor = classifyAviatorColor(prediction.lastValue);
              const lastColTheme = AVIATOR_COLOR_THEMES[lastColor];
              const predColor =
                prediction.predictedColor ??
                classifyAviatorColor(prediction.pointEstimate);
              const predColTheme = AVIATOR_COLOR_THEMES[predColor];
              const threeMethods = prediction.threeMethods;

              return (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <p className="text-sm text-neutral-200 leading-snug">
                      After{' '}
                      <span
                        className={`font-mono font-semibold tabular-nums ${lastColTheme.textClass}`}
                      >
                        {formatNumber(prediction.lastValue)}x
                      </span>{' '}
                      <span className="text-xs text-neutral-300">({lastColor})</span>,
                      best scenario:
                    </p>
                    {threeMethods && (
                      <span className="text-[11px] font-mono text-sky-300">
                        {threeMethods.selectionReason}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
                    <div className="flex items-baseline gap-2.5">
                      <span className="font-mono text-3xl font-semibold text-white tabular-nums tracking-tight">
                        ~{formatNumber(prediction.pointEstimate)}x
                      </span>
                      <span
                        className={`text-sm font-semibold ${predColTheme.textClass}`}
                      >
                        {predColor}
                      </span>
                      <span className="font-mono text-xs text-neutral-300 tabular-nums">
                        {formatPercent(prediction.confidence)}
                      </span>
                    </div>

                    <div className="font-mono text-lg font-semibold text-neutral-200 tabular-nums">
                      {hasRangeSpread ? (
                        <>
                          <span className="text-xs font-sans font-normal text-neutral-300 mr-1.5">
                            from
                          </span>
                          {formatNumber(prediction.rangeLow)}x
                          <span className="text-xs font-sans font-normal text-neutral-300 mx-1.5">
                            to
                          </span>
                          {formatNumber(prediction.rangeHigh)}x
                        </>
                      ) : (
                        `${formatNumber(prediction.pointEstimate)}x`
                      )}
                    </div>
                  </div>

                  {/* Tight 3-Method Comparison Strip */}
                  {threeMethods && (
                    <div className="grid grid-cols-3 gap-2 pt-2 border-t border-white/[0.15]">
                      {threeMethods.methods.map((m) => {
                        const mTheme = AVIATOR_COLOR_THEMES[m.predictedColor];
                        const isBest = m.id === threeMethods.bestMethodId;
                        return (
                          <div
                            key={m.id}
                            className={`rounded-lg px-2.5 py-2 bg-black/85 ${
                              isBest ? 'ring-1 ring-white/25' : 'opacity-80'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1 text-[11px]">
                              <span className="font-medium text-neutral-300 truncate">
                                {m.shortLabel}
                              </span>
                              <span
                                className={`font-semibold shrink-0 ${mTheme.textClass}`}
                              >
                                {m.predictedColor}
                              </span>
                            </div>
                            <div className="mt-0.5 font-mono text-xs text-white tabular-nums truncate">
                              ~{formatNumber(m.pointEstimate)}x
                            </div>
                            <div className="font-mono text-[10px] text-neutral-300 tabular-nums truncate">
                              {formatNumber(m.rangeLow)}–{formatNumber(m.rangeHigh)}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

              {/* Compact Pareto 97% RTP Survival Targets & Regime */}
              {prediction.expertInsights && (
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 pt-2 border-t border-white/[0.15] text-[11px] font-mono tabular-nums">
                  <span
                    className={
                      prediction.expertInsights.regime === 'low-cluster'
                        ? 'text-sky-300'
                        : prediction.expertInsights.regime === 'high-variance'
                          ? 'text-pink-300'
                          : 'text-purple-300'
                    }
                  >
                    {prediction.expertInsights.regimeLabel}
                  </span>
                  <div className="flex items-center gap-3 text-neutral-300">
                    <span>
                      Safe{' '}
                      <strong className="text-emerald-300">
                        {formatNumber(prediction.expertInsights.safeExitTarget)}x
                      </strong>{' '}
                      ({formatPercent(prediction.expertInsights.safeExitSurvivalPct, 0)})
                    </span>
                    <span>
                      Med{' '}
                      <strong className="text-sky-300">
                        {formatNumber(prediction.expertInsights.balancedExitTarget)}x
                      </strong>{' '}
                      ({formatPercent(prediction.expertInsights.balancedExitSurvivalPct, 0)})
                    </span>
                  </div>
                </div>
              )}

                  {/* Honest Previous Prediction Verdict Line */}
                  {latestVerification &&
                    (() => {
                      const prevPredColor =
                        latestVerification.predictedColor ??
                        classifyAviatorColor(latestVerification.predictedValue);
                      const prevActColor =
                        latestVerification.actualColor ??
                        classifyAviatorColor(latestVerification.actualValue);
                      const prevColorHit =
                        latestVerification.colorHit ??
                        prevPredColor === prevActColor;
                      const prevDelta =
                        latestVerification.errorDelta ??
                        Number(
                          (
                            latestVerification.actualValue -
                            latestVerification.predictedValue
                          ).toFixed(2)
                        );
                      const isHit = latestVerification.rangeHit;
                      const isPartial = !isHit && prevColorHit;

                      return (
                        <div
                          className={`rounded-lg px-3 py-2 border text-[11px] font-mono tabular-nums ${
                            isHit
                              ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-200'
                              : isPartial
                                ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                                : 'bg-red-500/12 border-red-500/35 text-red-200'
                          }`}
                        >
                          <strong className="uppercase">
                            {isHit
                              ? 'HIT'
                              : isPartial
                                ? 'WRONG RANGE'
                                : 'WRONG (Missed)'}
                          </strong>
                          {' · '}Est ~{formatNumber(latestVerification.predictedValue)}x ({prevPredColor},{' '}
                          {formatNumber(latestVerification.rangeLow)}–
                          {formatNumber(latestVerification.rangeHigh)}x) → Actual{' '}
                          <span
                            className={`font-semibold ${AVIATOR_COLOR_THEMES[prevActColor].textClass}`}
                          >
                            {formatNumber(latestVerification.actualValue)}x ({prevActColor})
                          </span>{' '}
                          ({prevDelta >= 0 ? '+' : ''}
                          {formatNumber(prevDelta)}x)
                        </div>
                      );
                    })()}
                </>
              );
            })()
          ) : (
            <p className="text-xs text-neutral-300 py-2">
              Enter at least 2 odds above (or upload a screenshot) to start live next-odd suggestions.
            </p>
          )}
        </div>

        {/* Zone 3: Recent Odds Tape (Newest Left) + Streak/Gap Metadata */}
        <div className="p-4 space-y-2.5 bg-black/85 backdrop-blur-md">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-neutral-300 font-mono tabular-nums">
            <span>Recent odds (newest left)</span>
            <div className="flex items-center gap-2">
              {analysis.currentStreak.state && (
                <span>
                  Streak:{' '}
                  <span className={STATE_THEMES[analysis.currentStreak.state].textClass}>
                    {analysis.currentStreak.state} ×{analysis.currentStreak.length}
                  </span>
                </span>
              )}
              {analysis.highGapStats.roundsSinceLastHigh !== null && (
                <>
                  <span aria-hidden="true" className="text-neutral-300">·</span>
                  <span>{analysis.highGapStats.roundsSinceLastHigh} since High</span>
                </>
              )}
            </div>
          </div>

          {recentItems.length > 0 ? (
            <div className="flex items-center gap-2 overflow-x-auto pb-1 font-mono tabular-nums">
              {recentItems.map((item, idx) => {
                const col = classifyAviatorColor(item.value);
                const colTheme = AVIATOR_COLOR_THEMES[col];
                return (
                  <div
                    key={item.round}
                    className={`shrink-0 px-2.5 py-1.5 rounded-md border text-xs ${
                      idx === 0
                        ? `${colTheme.softBgClass} ${colTheme.borderClass}`
                        : 'bg-black/75 backdrop-blur-md border-white/[0.15]'
                    }`}
                  >
                    <span className={`font-semibold ${colTheme.textClass}`}>
                      {formatNumber(item.value)}x
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-xs text-neutral-300">No odds logged yet.</p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-neutral-300">
            <span className="font-mono tabular-nums">
              {analysis.total} active · {backgroundRoundCount.toLocaleString()} background ·{' '}
              {learningEnabled ? 'Learning On' : 'Paused'}
            </span>
            <button
              type="button"
              onClick={onSwitchToFull}
              className="text-neutral-300 hover:text-white underline underline-offset-2 transition-colors cursor-pointer"
            >
              Open Full Analysis
            </button>
          </div>
        </div>
      </div>
    </section>
  );
};

import React from 'react';
import { Trash2 } from 'lucide-react';
import { STATE_THEMES, formatNumber, formatPercent } from '../lib/analysis';
import {
  AdaptiveMemoryStore,
  CalibrationState,
} from '../lib/learning';

interface AdaptiveMemoryPanelProps {
  store: AdaptiveMemoryStore;
  calibration: CalibrationState;
  backgroundRoundCount: number;
  onToggleEnabled: (enabled: boolean) => void;
  onClearMemory: () => void;
}

const EXPERT_LABELS: Array<{
  key: keyof CalibrationState['weights'];
  label: string;
  description: string;
}> = [
  {
    key: 'paretoRtp',
    label: 'Pareto 97% RTP Baseline',
    description: 'Heavy-tailed P(X ≥ m) = 0.97 / m anchor',
  },
  {
    key: 'markov1',
    label: '1st-Order Markov',
    description: 'Single-step transition odds',
  },
  {
    key: 'bigram2',
    label: '2nd-Order Bigram',
    description: 'Last 2-state transitions',
  },
  {
    key: 'trigram3',
    label: '3rd-Order Trigram',
    description: 'Exact 3-state pattern match',
  },
  {
    key: 'streakGap',
    label: 'Streak & High Gap',
    description: 'Low run length & rounds since High',
  },
];

export const AdaptiveMemoryPanel: React.FC<AdaptiveMemoryPanelProps> = ({
  store,
  calibration,
  backgroundRoundCount,
  onToggleEnabled,
  onClearMemory,
}) => {
  const { weights, lowerQuantile, walkForwardSteps, walkForwardStateHits, walkForwardRangeHits } =
    calibration;

  const wfStateAcc =
    walkForwardSteps > 0 ? (walkForwardStateHits / walkForwardSteps) * 100 : null;
  const wfRangeAcc =
    walkForwardSteps > 0 ? (walkForwardRangeHits / walkForwardSteps) * 100 : null;

  const manualVerifiedCount = store.verifications.length;
  const manualStateHits = store.verifications.filter((v) => v.stateHit).length;
  const manualRangeHits = store.verifications.filter((v) => v.rangeHit).length;
  const manualStateAcc =
    manualVerifiedCount > 0 ? (manualStateHits / manualVerifiedCount) * 100 : null;
  const manualRangeAcc =
    manualVerifiedCount > 0 ? (manualRangeHits / manualVerifiedCount) * 100 : null;

  const qLowPct = Math.round(lowerQuantile * 100);
  const qHighPct = 100 - qLowPct;

  return (
    <section
      id="memory"
      aria-labelledby="memory-heading"
      className="bg-black/75 backdrop-blur-md border border-white/[0.15] rounded-xl overflow-hidden"
    >
      {/* Top Header Row */}
      <div className="px-6 py-4 border-b border-white/[0.15] flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 id="memory-heading" className="text-base font-semibold text-white">
            Background Memory &amp; Self-Correction
          </h2>
          <p className="text-xs text-neutral-300 mt-0.5 font-mono tabular-nums">
            {backgroundRoundCount.toLocaleString()} rounds retained across{' '}
            {store.segments.length}{' '}
            {store.segments.length === 1 ? 'upload' : 'uploads'}
            <span aria-hidden="true" className="mx-2 text-neutral-300">
              ·
            </span>
            {manualVerifiedCount} verified{' '}
            {manualVerifiedCount === 1 ? 'outcome' : 'outcomes'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div
            className="inline-flex items-center p-0.5 bg-black/85 border border-white/[0.15] rounded-lg"
            role="group"
            aria-label="Background learning toggle"
          >
            <button
              type="button"
              onClick={() => onToggleEnabled(true)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                store.enabled
                  ? 'bg-white/[0.12] text-white'
                  : 'text-neutral-300 hover:text-neutral-200'
              }`}
            >
              Learning On
            </button>
            <button
              type="button"
              onClick={() => onToggleEnabled(false)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                !store.enabled
                  ? 'bg-white/[0.12] text-white'
                  : 'text-neutral-300 hover:text-neutral-200'
              }`}
            >
              Paused
            </button>
          </div>

          <button
            type="button"
            onClick={onClearMemory}
            disabled={store.segments.length === 0 && store.verifications.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-neutral-300 hover:text-neutral-200 hover:bg-white/[0.05] disabled:opacity-40 disabled:pointer-events-none rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            Reset Memory
          </button>
        </div>
      </div>

      {/* Two-Column Body */}
      <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-white/[0.08]">
        {/* Left: Self-Corrected Model Weights & Range Calibration */}
        <div className="lg:col-span-6 p-6 space-y-4">
          <div className="flex items-baseline justify-between gap-2">
            <div>
              <h3 className="text-sm font-medium text-neutral-200">
                Adaptive Ensemble Weights
              </h3>
              <p className="text-xs text-neutral-300 mt-0.5">
                Automatically re-weighted via walk-forward Brier loss scoring
              </p>
            </div>
            <span className="font-mono text-xs text-neutral-300 tabular-nums whitespace-nowrap">
              Band Q{qLowPct}–Q{qHighPct}
            </span>
          </div>

          <div className="space-y-3">
            {EXPERT_LABELS.map((item) => {
              const pct = weights[item.key] * 100;
              return (
                <div key={item.key} className="space-y-1">
                  <div className="flex items-baseline justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <span className="font-medium text-neutral-200">{item.label}</span>
                      <span className="text-neutral-300 ml-2 hidden sm:inline">
                        {item.description}
                      </span>
                    </div>
                    <span className="font-mono font-semibold text-white tabular-nums shrink-0">
                      {formatPercent(pct)}
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-black/85 overflow-hidden">
                    <div
                      style={{ width: `${pct}%` }}
                      className="h-full rounded-full bg-sky-400 transition-all duration-300"
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="pt-3 border-t border-white/[0.15] grid grid-cols-2 gap-4 text-xs">
            <div>
              <div className="text-neutral-300">Self-test category accuracy</div>
              <div className="mt-1 font-mono text-base font-semibold text-white tabular-nums">
                {wfStateAcc !== null ? formatPercent(wfStateAcc) : '—'}
              </div>
              <div className="text-[11px] text-neutral-300 font-mono tabular-nums">
                {walkForwardSteps > 0
                  ? `${walkForwardStateHits} / ${walkForwardSteps} walk-forward steps`
                  : 'Add ≥ 10 rounds to calibrate'}
              </div>
            </div>
            <div>
              <div className="text-neutral-300">Self-test range hit rate</div>
              <div className="mt-1 font-mono text-base font-semibold text-white tabular-nums">
                {wfRangeAcc !== null ? formatPercent(wfRangeAcc) : '—'}
              </div>
              <div className="text-[11px] text-neutral-300 font-mono tabular-nums">
                {walkForwardSteps > 0
                  ? `${walkForwardRangeHits} / ${walkForwardSteps} inside band`
                  : 'Auto-tunes quantile width'}
              </div>
            </div>
          </div>
        </div>

        {/* Right: Verified Outcome Log */}
        <div className="lg:col-span-6 p-6 flex flex-col justify-between gap-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h3 className="text-sm font-medium text-neutral-200">
                Verified Predictions &amp; Corrections
              </h3>
              <p className="text-xs text-neutral-300 mt-0.5">
                Auto-graded when overlapping screenshots arrive or via Record &amp; Learn
              </p>
            </div>
            {manualStateAcc !== null && manualRangeAcc !== null && (
              <div className="font-mono text-xs text-neutral-300 tabular-nums">
                State {formatPercent(manualStateAcc)} · Range {formatPercent(manualRangeAcc)}
              </div>
            )}
          </div>

          {store.verifications.length === 0 ? (
            <div className="flex-1 flex items-center justify-center py-8 px-4 text-center text-xs text-neutral-300 border border-dashed border-white/[0.15] rounded-lg">
              Upload your next overlapping screenshot or record the actual next round above to log verified hits, misses, and automatic weight adjustments.
            </div>
          ) : (
            <div className="max-h-52 overflow-y-auto divide-y divide-white/[0.06] pr-1">
              {store.verifications.map((entry) => {
                const predTheme = STATE_THEMES[entry.predictedState];
                const actTheme = STATE_THEMES[entry.actualState];
                return (
                  <div
                    key={entry.id}
                    className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-neutral-300">
                        Est ~{formatNumber(entry.predictedValue)}
                      </span>
                      <span className="text-neutral-300">
                        [{formatNumber(entry.rangeLow)}–{formatNumber(entry.rangeHigh)}]
                      </span>
                      <span className={predTheme.mutedTextClass}>
                        {entry.predictedState}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-neutral-300">→</span>
                      <span className={`font-semibold ${actTheme.textClass}`}>
                        {formatNumber(entry.actualValue)} {entry.actualState}
                      </span>
                      <span aria-hidden="true" className="text-neutral-300">
                        ·
                      </span>
                      <span
                        className={
                          entry.stateHit && entry.rangeHit
                            ? 'text-emerald-400'
                            : entry.stateHit
                              ? 'text-amber-300'
                              : 'text-sky-300'
                        }
                      >
                        {entry.stateHit && entry.rangeHit
                          ? 'Exact Band'
                          : entry.stateHit
                            ? 'Category Hit'
                            : 'Corrected'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};

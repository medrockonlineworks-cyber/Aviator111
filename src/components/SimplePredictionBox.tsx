import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Sparkles,
  Waves,
  XCircle,
} from 'lucide-react';
import {
  AVIATOR_COLOR_THEMES,
  NextRoundPrediction,
  classifyAviatorColor,
  formatNumber,
} from '../lib/analysis';
import { VerificationEntry } from '../lib/learning';

interface SimplePredictionBoxProps {
  prediction: NextRoundPrediction | null;
  latestVerification?: VerificationEntry | null;
  verifications?: VerificationEntry[];
  recentValues?: number[];
  isSampleData?: boolean;
  roundCount?: number;
}

export const SimplePredictionBox: React.FC<SimplePredictionBoxProps> = ({
  prediction,
  latestVerification,
  verifications = [],
  recentValues = [],
  isSampleData = false,
  roundCount = 0,
}) => {
  if (!prediction) {
    return (
      <div className="rounded-xl bg-[#0B0E14] border border-white/[0.08] p-4 text-xs text-slate-400">
        Upload a screenshot or add at least 2 odds above to see the next prediction.
      </div>
    );
  }

  const lastColor = classifyAviatorColor(prediction.lastValue);
  const lastTheme = AVIATOR_COLOR_THEMES[lastColor];
  const predColor =
    prediction.predictedColor ?? classifyAviatorColor(prediction.pointEstimate);
  const predTheme = AVIATOR_COLOR_THEMES[predColor];
  const hasRange =
    Math.abs(prediction.rangeHigh - prediction.rangeLow) >= 0.005;
  const closest = prediction.closestRange;
  const rhythm = prediction.colorRhythm;

  const verdict = latestVerification
    ? (() => {
        const prevPredColor =
          latestVerification.predictedColor ??
          classifyAviatorColor(latestVerification.predictedValue);
        const prevActColor =
          latestVerification.actualColor ??
          classifyAviatorColor(latestVerification.actualValue);
        const colorHit =
          latestVerification.colorHit ?? prevPredColor === prevActColor;
        const distFromRange =
          latestVerification.distanceFromRange ??
          (latestVerification.rangeHit
            ? 0
            : latestVerification.actualValue < latestVerification.rangeLow
              ? latestVerification.rangeLow - latestVerification.actualValue
              : latestVerification.actualValue - latestVerification.rangeHigh);
        const status: 'hit' | 'partial' | 'wrong' = latestVerification.rangeHit
          ? 'hit'
          : colorHit
            ? 'partial'
            : 'wrong';
        const total = verifications.length;
        const rangeHits = verifications.filter((v) => v.rangeHit).length;
        return {
          prevPredColor,
          prevActColor,
          distFromRange,
          status,
          total,
          rangeHits,
        };
      })()
    : null;

  // Show last 10 rounds chronologically left-to-right (oldest -> newest) so alternating/paired/series patterns are immediately readable
  const latestChronoTape = recentValues.slice(-10);

  // Log-scale visual range gauge mapping [1.00x .. maxGauge] -> [0% .. 100%]
  const gaugeMax = closest
    ? Math.max(closest.wideSafety.high * 1.12, 4.5)
    : Math.max(prediction.rangeHigh * 1.15, 4.5);
  const toPct = (val: number) => {
    const clamped = Math.max(1.0, Math.min(gaugeMax, val));
    const pct = (Math.log(clamped) / Math.log(gaugeMax)) * 100;
    return Math.max(0, Math.min(100, pct));
  };

  return (
    <div className="space-y-3">
      {/* Previous Prediction Verdict (Explicitly Admits Misses + Exact Distance) */}
      {latestVerification && verdict && (
        <div
          role="status"
          aria-live="polite"
          className={`rounded-lg px-3.5 py-2.5 border flex flex-wrap items-center justify-between gap-2 text-xs ${
            verdict.status === 'hit'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
              : verdict.status === 'partial'
                ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                : 'bg-rose-500/12 border-rose-500/35 text-rose-200'
          }`}
        >
          <div className="flex items-start gap-2 min-w-0">
            {verdict.status === 'hit' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            ) : verdict.status === 'partial' ? (
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            ) : (
              <XCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            )}
            <span className="font-mono tabular-nums leading-snug">
              <strong className="uppercase">
                {verdict.status === 'hit'
                  ? 'Previous: HIT IN RANGE'
                  : verdict.status === 'partial'
                    ? 'Previous: COLOR HIT · WRONG RANGE'
                    : 'Previous: WRONG (Missed)'}
              </strong>
              {' · '}Range {formatNumber(latestVerification.rangeLow)}–
              {formatNumber(latestVerification.rangeHigh)}x · Actual{' '}
              <strong
                className={AVIATOR_COLOR_THEMES[verdict.prevActColor].textClass}
              >
                {formatNumber(latestVerification.actualValue)}x (
                {verdict.prevActColor})
              </strong>
              {!latestVerification.rangeHit && verdict.distFromRange > 0 && (
                <span className="text-slate-300">
                  {' '}
                  · off by {formatNumber(verdict.distFromRange)}x
                </span>
              )}
            </span>
          </div>
          {verdict.total > 0 && (
            <span className="font-mono text-[11px] text-slate-300 tabular-nums shrink-0">
              {verdict.rangeHits}/{verdict.total} hits (
              {((verdict.rangeHits / verdict.total) * 100).toFixed(0)}%)
            </span>
          )}
        </div>
      )}

      {/* Immediate Next Prediction Card */}
      <div className="rounded-xl bg-[#0B0E14] border border-white/[0.1] overflow-hidden">
        {/* Card Header Bar */}
        <div className="px-4 py-2.5 bg-white/[0.02] border-b border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-slate-100">
            {isSampleData
              ? 'Next Forecast · Live Color Pattern (Sample)'
              : 'Next Forecast · Live Color Pattern'}
          </span>
          <span className="font-mono text-[11px] text-slate-400 tabular-nums">
            Last:{' '}
            <strong className={lastTheme.textClass}>
              {formatNumber(prediction.lastValue)}x ({lastColor})
            </strong>
            {roundCount > 0 && ` · #${roundCount}`}
          </span>
        </div>

        <div className="p-4 space-y-4">
          {/* Live Detected Color Pattern Callout (Alternating / Paired / Series / Pink) */}
          {rhythm && (
            <div className="rounded-lg bg-[#121722] border border-white/[0.08] px-3 py-2.5 space-y-2">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex items-start gap-2 min-w-0">
                  <Waves
                    className={`w-4 h-4 shrink-0 mt-0.5 ${predTheme.textClass}`}
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-100 leading-snug">
                      {rhythm.patternTitle}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5 leading-snug">
                      {rhythm.patternDetail}
                    </div>
                  </div>
                </div>

                <div
                  className={`inline-flex items-center gap-1 font-mono text-[11px] tabular-nums shrink-0 ${
                    rhythm.pinkWatchLevel === 'high'
                      ? 'text-pink-300 font-semibold'
                      : rhythm.pinkWatchLevel === 'elevated'
                        ? 'text-pink-300/80'
                        : 'text-slate-400'
                  }`}
                >
                  <Sparkles className="w-3 h-3 shrink-0" />
                  <span>{rhythm.pinkWatchNote}</span>
                </div>
              </div>

              {rhythm.adaptiveLearning.roundsStudied > 0 && (
                <div className="pt-2 border-t border-white/[0.06] font-mono text-[11px] text-slate-300 tabular-nums leading-snug">
                  <span className="text-sky-400 font-medium">Adapted:</span>{' '}
                  {rhythm.adaptiveLearning.lastRoundReaction}
                </div>
              )}
            </div>
          )}

          {/* Primary Readout: Dynamic Center Prediction + Dynamic Closest Range */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1">
              <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                Next Prediction
              </div>
              <div className="flex items-baseline gap-2.5">
                <span className="font-mono text-3xl sm:text-4xl font-bold text-slate-50 tabular-nums tracking-tight leading-none">
                  {formatNumber(prediction.pointEstimate)}x
                </span>
                <span className={`text-sm font-bold ${predTheme.textClass}`}>
                  {predColor}
                </span>
              </div>
              {rhythm && (
                <div className="pt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[11px] tabular-nums">
                  <span className="text-sky-400">
                    Blue {rhythm.colorProbs.Blue.toFixed(0)}%
                  </span>
                  <span className="text-purple-400">
                    Purple {rhythm.colorProbs.Purple.toFixed(0)}%
                  </span>
                  <span className="text-pink-400">
                    Pink {rhythm.colorProbs.Pink.toFixed(0)}%
                  </span>
                </div>
              )}
            </div>

            <div className="sm:pl-4 sm:border-l sm:border-white/[0.08] space-y-1">
              <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                Closest Range (From – To)
              </div>
              <div
                className={`font-mono text-2xl sm:text-3xl font-bold tabular-nums tracking-tight leading-none ${
                  predColor === 'Pink'
                    ? 'text-pink-300'
                    : predColor === 'Purple'
                      ? 'text-purple-300'
                      : 'text-emerald-300'
                }`}
              >
                {hasRange ? (
                  <>
                    <span className="text-xs font-sans font-normal text-slate-400 mr-1">
                      from
                    </span>
                    {formatNumber(prediction.rangeLow)}x
                    <span className="text-xs font-sans font-normal text-slate-400 mx-1.5">
                      to
                    </span>
                    {formatNumber(prediction.rangeHigh)}x
                  </>
                ) : (
                  `${formatNumber(prediction.pointEstimate)}x`
                )}
              </div>
              {closest && (
                <div className="pt-1 font-mono text-[11px] text-slate-400 tabular-nums">
                  Pattern fit ~{closest.primaryCoveragePct}% · ≥2x{' '}
                  {rhythm
                    ? (rhythm.colorProbs.Purple + rhythm.colorProbs.Pink).toFixed(
                        0
                      )
                    : closest.thresholdOdds.at2x.toFixed(0)}
                  %
                </div>
              )}
            </div>
          </div>

          {/* Live 3-Color Probability Bar (Blue / Purple / Pink) */}
          {rhythm && (
            <div className="space-y-1.5">
              <div className="h-2 rounded-full bg-white/[0.05] overflow-hidden flex">
                <div
                  className="bg-sky-400 transition-all duration-300"
                  style={{ width: `${rhythm.colorProbs.Blue}%` }}
                />
                <div
                  className="bg-purple-400 transition-all duration-300"
                  style={{ width: `${rhythm.colorProbs.Purple}%` }}
                />
                <div
                  className="bg-pink-400 transition-all duration-300"
                  style={{ width: `${rhythm.colorProbs.Pink}%` }}
                />
              </div>

              {/* Dynamic Visual Log-Scale Range Gauge */}
              {closest && (
                <div className="relative h-2 rounded-full bg-white/[0.04] overflow-hidden">
                  <div
                    className="absolute top-0 bottom-0 bg-slate-500/30 rounded-full"
                    style={{
                      left: `${toPct(closest.wideSafety.low)}%`,
                      width: `${Math.max(
                        2,
                        toPct(closest.wideSafety.high) -
                          toPct(closest.wideSafety.low)
                      )}%`,
                    }}
                  />
                  <div
                    className={`absolute top-0 bottom-0 rounded-full ${
                      predColor === 'Pink'
                        ? 'bg-pink-400/65'
                        : predColor === 'Purple'
                          ? 'bg-purple-400/65'
                          : 'bg-emerald-400/60'
                    }`}
                    style={{
                      left: `${toPct(closest.closestBand.low)}%`,
                      width: `${Math.max(
                        2,
                        toPct(closest.closestBand.high) -
                          toPct(closest.closestBand.low)
                      )}%`,
                    }}
                  />
                  <div
                    className="absolute top-0 bottom-0 w-0.5 bg-white shadow-[0_0_6px_rgba(255,255,255,0.9)]"
                    style={{ left: `${toPct(prediction.pointEstimate)}%` }}
                  />
                </div>
              )}
            </div>
          )}

          {/* 3 Nested Dynamic Precision Range Tiers */}
          {closest && (
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-lg bg-[#121722] border border-white/[0.07] px-2.5 py-2">
                <div className="text-[10px] text-slate-400">Tight Core</div>
                <div className="mt-1 font-mono text-xs sm:text-sm font-semibold text-sky-300 tabular-nums">
                  {formatNumber(closest.tightCore.low)}–
                  {formatNumber(closest.tightCore.high)}x
                </div>
              </div>

              <div
                className={`rounded-lg border px-2.5 py-2 ${
                  predColor === 'Pink'
                    ? 'bg-pink-500/[0.08] border-pink-500/35'
                    : predColor === 'Purple'
                      ? 'bg-purple-500/[0.08] border-purple-500/35'
                      : 'bg-emerald-500/[0.08] border-emerald-500/35'
                }`}
              >
                <div className="text-[10px] text-slate-200">Closest Range</div>
                <div
                  className={`mt-1 font-mono text-xs sm:text-sm font-bold tabular-nums ${
                    predColor === 'Pink'
                      ? 'text-pink-300'
                      : predColor === 'Purple'
                        ? 'text-purple-300'
                        : 'text-emerald-300'
                  }`}
                >
                  {formatNumber(closest.closestBand.low)}–
                  {formatNumber(closest.closestBand.high)}x
                </div>
              </div>

              <div className="rounded-lg bg-[#121722] border border-white/[0.07] px-2.5 py-2">
                <div className="text-[10px] text-slate-400">Wide Safe</div>
                <div className="mt-1 font-mono text-xs sm:text-sm font-semibold text-slate-200 tabular-nums">
                  {formatNumber(closest.wideSafety.low)}–
                  {formatNumber(closest.wideSafety.high)}x
                </div>
              </div>
            </div>
          )}

          {/* Chronological Pattern Sequence Tape (Oldest -> Newest) so user sees the exact B/P/K rhythm */}
          <div className="pt-3 border-t border-white/[0.07] space-y-2">
            {latestChronoTape.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10px] font-medium uppercase tracking-wider text-slate-500 mr-0.5">
                  Pattern →
                </span>
                {latestChronoTape.map((val, i) => {
                  const c = classifyAviatorColor(val);
                  const t = AVIATOR_COLOR_THEMES[c];
                  const isNewest = i === latestChronoTape.length - 1;
                  return (
                    <span
                      key={`${i}-${val}`}
                      className={`px-1.5 py-0.5 rounded font-mono text-[11px] font-medium tabular-nums border ${t.softBgClass} ${t.borderClass} ${t.textClass} ${
                        isNewest ? 'ring-1 ring-white/30 font-semibold' : ''
                      }`}
                    >
                      {formatNumber(val)}x
                    </span>
                  );
                })}
                <span className="text-[11px] font-mono text-slate-500">→</span>
                <span
                  className={`px-1.5 py-0.5 rounded font-mono text-[11px] font-bold tabular-nums border ${predTheme.softBgClass} ${predTheme.borderClass} ${predTheme.textClass}`}
                >
                  ? {predColor}
                </span>
              </div>
            )}
            <div className="text-[10px] text-slate-500 font-mono">
              Live pattern analysis (Alternating · Paired · Streaks · Pink · N-Grams) · RNG estimate, not guaranteed
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

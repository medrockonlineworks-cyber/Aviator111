import React from 'react';
import { AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';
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

  const latestTape = recentValues.slice(-8).reverse();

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
                    ? 'Previous: WRONG RANGE'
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
          <div className="flex items-center gap-2">
            <span className="font-semibold text-slate-100">
              {isSampleData
                ? 'Next Forecast · Closest Range (Sample)'
                : 'Next Forecast · Closest Range'}
            </span>
          </div>
          <span className="font-mono text-[11px] text-slate-400 tabular-nums">
            Last:{' '}
            <strong className={lastTheme.textClass}>
              {formatNumber(prediction.lastValue)}x ({lastColor})
            </strong>
            {roundCount > 0 && ` · #${roundCount}`}
          </span>
        </div>

        <div className="p-4 space-y-4">
          {/* Primary Readout: Center Estimate + Closest Calibrated Range */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1">
              <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                Center Estimate
              </div>
              <div className="flex items-baseline gap-2.5">
                <span className="font-mono text-3xl sm:text-4xl font-bold text-slate-50 tabular-nums tracking-tight leading-none">
                  {formatNumber(prediction.pointEstimate)}x
                </span>
                <span className={`text-sm font-semibold ${predTheme.textClass}`}>
                  {predColor}
                </span>
              </div>
              {closest && (
                <div className="pt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[11px] text-slate-400 tabular-nums">
                  <span>≥1.5x {closest.thresholdOdds.at15x.toFixed(0)}%</span>
                  <span>≥2x {closest.thresholdOdds.at2x.toFixed(0)}%</span>
                  <span>≥3x {closest.thresholdOdds.at3x.toFixed(0)}%</span>
                </div>
              )}
            </div>

            <div className="sm:pl-4 sm:border-l sm:border-white/[0.08] space-y-1">
              <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                Closest Range (From – To)
              </div>
              <div className="font-mono text-2xl sm:text-3xl font-bold text-emerald-300 tabular-nums tracking-tight leading-none">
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
                <div className="pt-1 font-mono text-[11px] text-emerald-300/85 tabular-nums">
                  ~{closest.primaryCoveragePct}% calibrated chance
                  {closest.widthReductionPct !== null &&
                    closest.widthReductionPct >= 5 &&
                    ` · ${closest.widthReductionPct.toFixed(0)}% tighter`}
                </div>
              )}
            </div>
          </div>

          {/* Visual Log-Scale Range Concentration Bar */}
          {closest && (
            <div className="space-y-1.5">
              <div className="relative h-2.5 rounded-full bg-white/[0.05] overflow-hidden">
                {/* Wide Safe Band */}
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
                {/* Closest Calibrated Range */}
                <div
                  className="absolute top-0 bottom-0 bg-emerald-400/55 rounded-full"
                  style={{
                    left: `${toPct(closest.closestBand.low)}%`,
                    width: `${Math.max(
                      2,
                      toPct(closest.closestBand.high) -
                        toPct(closest.closestBand.low)
                    )}%`,
                  }}
                />
                {/* Tight Core Band */}
                <div
                  className="absolute top-0 bottom-0 bg-sky-400/80 rounded-full"
                  style={{
                    left: `${toPct(closest.tightCore.low)}%`,
                    width: `${Math.max(
                      2,
                      toPct(closest.tightCore.high) -
                        toPct(closest.tightCore.low)
                    )}%`,
                  }}
                />
                {/* Center Point Marker */}
                <div
                  className="absolute top-0 bottom-0 w-0.5 bg-white shadow-[0_0_6px_rgba(255,255,255,0.9)]"
                  style={{ left: `${toPct(prediction.pointEstimate)}%` }}
                />
              </div>
              <div className="flex items-center justify-between font-mono text-[10px] text-slate-500 tabular-nums">
                <span>1.00x</span>
                <span>2.00x</span>
                <span>{formatNumber(closest.closestBand.high)}x</span>
                <span>{formatNumber(gaugeMax)}x</span>
              </div>
            </div>
          )}

          {/* 3 Nested Precision Range Tiers */}
          {closest && (
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-lg bg-[#121722] border border-white/[0.07] px-2.5 py-2">
                <div className="text-[10px] text-slate-400 flex items-center justify-between gap-1">
                  <span className="flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-sky-400" />
                    Tight Core
                  </span>
                  <span className="font-mono text-slate-300 tabular-nums">
                    ~{closest.tightCore.calibratedHitProbPct}%
                  </span>
                </div>
                <div className="mt-1 font-mono text-xs sm:text-sm font-semibold text-sky-300 tabular-nums">
                  {formatNumber(closest.tightCore.low)}–
                  {formatNumber(closest.tightCore.high)}x
                </div>
              </div>

              <div className="rounded-lg bg-emerald-500/[0.08] border border-emerald-500/30 px-2.5 py-2">
                <div className="text-[10px] text-emerald-200 flex items-center justify-between gap-1">
                  <span className="flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                    Closest
                  </span>
                  <span className="font-mono text-emerald-300 tabular-nums">
                    ~{closest.closestBand.calibratedHitProbPct}%
                  </span>
                </div>
                <div className="mt-1 font-mono text-xs sm:text-sm font-bold text-emerald-300 tabular-nums">
                  {formatNumber(closest.closestBand.low)}–
                  {formatNumber(closest.closestBand.high)}x
                </div>
              </div>

              <div className="rounded-lg bg-[#121722] border border-white/[0.07] px-2.5 py-2">
                <div className="text-[10px] text-slate-400 flex items-center justify-between gap-1">
                  <span className="flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                    Wide Safe
                  </span>
                  <span className="font-mono text-slate-300 tabular-nums">
                    ~{closest.wideSafety.calibratedHitProbPct}%
                  </span>
                </div>
                <div className="mt-1 font-mono text-xs sm:text-sm font-semibold text-slate-200 tabular-nums">
                  {formatNumber(closest.wideSafety.low)}–
                  {formatNumber(closest.wideSafety.high)}x
                </div>
              </div>
            </div>
          )}

          {/* Compact Recent Odds Tape + Tested Hit Rate Footer */}
          <div className="pt-3 border-t border-white/[0.07] flex flex-wrap items-center justify-between gap-2">
            {latestTape.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-slate-500 mr-0.5">
                  Recent:
                </span>
                {latestTape.map((val, i) => {
                  const c = classifyAviatorColor(val);
                  const t = AVIATOR_COLOR_THEMES[c];
                  return (
                    <span
                      key={`${i}-${val}`}
                      className={`px-1.5 py-0.5 rounded font-mono text-[11px] font-medium tabular-nums border ${t.softBgClass} ${t.borderClass} ${t.textClass}`}
                    >
                      {formatNumber(val)}x
                    </span>
                  );
                })}
              </div>
            ) : (
              <span />
            )}
            <span className="text-[10px] text-slate-500 font-mono tabular-nums">
              {closest &&
              closest.walkForwardSteps >= 10 &&
              closest.walkForwardHitRatePct !== null
                ? `Tested ${closest.walkForwardHitRatePct.toFixed(0)}% hit (${closest.walkForwardSteps} rds) · RNG estimate`
                : 'Conformal HDI range · RNG estimate, not guaranteed'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};

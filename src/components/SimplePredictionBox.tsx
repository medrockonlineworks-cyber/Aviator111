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
  isSampleData = false,
  roundCount = 0,
}) => {
  if (!prediction) {
    return (
      <div className="rounded-xl bg-black/85 border border-white/[0.15] p-4 text-xs text-neutral-300">
        {roundCount === 0 && !isSampleData
          ? 'Refreshing mode active — upload an odd image or add/track at least 2 odds to see the next prediction.'
          : 'Upload a screenshot or add at least 2 odds above to see the next prediction.'}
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
          prevActColor,
          distFromRange,
          status,
          total,
          rangeHits,
        };
      })()
    : null;

  return (
    <div className="space-y-2.5">
      {/* 1. Immediate Prediction Card: After Odd -> Color Predict, Odd, Range */}
      <div className="rounded-xl bg-black/85 border border-white/[0.2] overflow-hidden">
        {/* After Odd Header */}
        <div className="px-4 py-2.5 bg-white/[0.02] border-b border-white/[0.15] flex items-center justify-between gap-2 text-xs">
          <span className="font-mono tabular-nums text-neutral-300">
            After{' '}
            <strong className={lastTheme.textClass}>
              {formatNumber(prediction.lastValue)}x ({lastColor})
            </strong>
          </span>
          <span className="font-mono text-[11px] text-neutral-300 tabular-nums shrink-0">
            {isSampleData
              ? 'Sample'
              : roundCount > 0
                ? `#${roundCount}`
                : 'Live'}
          </span>
        </div>

        {/* Color Predict, Odd, Range */}
        <div className="p-4 space-y-3.5">
          <div className="grid grid-cols-2 gap-3 items-end">
            <div className="space-y-1 min-w-0">
              <div className="text-[11px] text-neutral-300">Color</div>
              <div
                className={`text-2xl sm:text-3xl font-bold tracking-tight leading-none ${predTheme.textClass}`}
              >
                {predColor}
              </div>
            </div>

            <div className="space-y-1 min-w-0 text-right">
              <div className="text-[11px] text-neutral-300">Odd</div>
              <div className="font-mono text-2xl sm:text-3xl font-bold text-white tabular-nums tracking-tight leading-none">
                {formatNumber(prediction.pointEstimate)}x
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-white/[0.15] flex flex-wrap items-baseline justify-between gap-2">
            <span className="text-[11px] text-neutral-300">Range</span>
            <span
              className={`font-mono text-xl sm:text-2xl font-bold tabular-nums tracking-tight leading-none ${
                predColor === 'Pink'
                  ? 'text-pink-300'
                  : predColor === 'Purple'
                    ? 'text-purple-300'
                    : 'text-sky-300'
              }`}
            >
              {hasRange
                ? `${formatNumber(prediction.rangeLow)}x – ${formatNumber(
                    prediction.rangeHigh
                  )}x`
                : `${formatNumber(prediction.pointEstimate)}x`}
            </span>
          </div>

          {rhythm && (
            <div className="space-y-1.5">
              <div className="h-1.5 rounded-full bg-white/[0.06] overflow-hidden flex">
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
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-neutral-300 tabular-nums">
                <span>
                  B {rhythm.colorProbs.Blue.toFixed(0)}% · P{' '}
                  {rhythm.colorProbs.Purple.toFixed(0)}% · K{' '}
                  {rhythm.colorProbs.Pink.toFixed(0)}%
                </span>
                <span className="text-neutral-300">
                  {rhythm.activeTimeWindowMin
                    ? `${rhythm.activeTimeWindowMin}m ${rhythm.timeWindowColor ?? 'Pink'} cycle`
                    : rhythm.activeEchoTarget
                      ? `${rhythm.activeEchoTarget.targetLen}× ${rhythm.activeEchoTarget.color} (${rhythm.activeEchoTarget.currentLen}/${rhythm.activeEchoTarget.targetLen})`
                      : 'RNG estimate'}
                </span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 2. Previous Outcome Directly Below Prediction */}
      {latestVerification && verdict && (
        <div
          role="status"
          aria-live="polite"
          className={`rounded-xl px-3.5 py-2.5 border flex flex-wrap items-center justify-between gap-2 text-xs ${
            verdict.status === 'hit'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
              : verdict.status === 'partial'
                ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                : 'bg-red-500/12 border-red-500/35 text-red-200'
          }`}
        >
          <div className="flex items-start gap-2 min-w-0">
            {verdict.status === 'hit' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            ) : verdict.status === 'partial' ? (
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            ) : (
              <XCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            )}
            <span className="font-mono tabular-nums leading-snug">
              <strong>
                {verdict.status === 'hit'
                  ? 'Previous: HIT'
                  : verdict.status === 'partial'
                    ? 'Previous: COLOR HIT'
                    : 'Previous: MISSED'}
              </strong>
              {' · '}Actual{' '}
              <strong
                className={AVIATOR_COLOR_THEMES[verdict.prevActColor].textClass}
              >
                {formatNumber(latestVerification.actualValue)}x (
                {verdict.prevActColor})
              </strong>
              {' · '}Range {formatNumber(latestVerification.rangeLow)}–
              {formatNumber(latestVerification.rangeHigh)}x
              {!latestVerification.rangeHit && verdict.distFromRange > 0 && (
                <span className="text-neutral-300">
                  {' '}
                  · off {formatNumber(verdict.distFromRange)}x
                </span>
              )}
            </span>
          </div>
          {verdict.total > 0 && (
            <span className="font-mono text-[11px] text-neutral-300 tabular-nums shrink-0">
              {verdict.rangeHits}/{verdict.total} (
              {((verdict.rangeHits / verdict.total) * 100).toFixed(0)}%)
            </span>
          )}
        </div>
      )}
    </div>
  );
};

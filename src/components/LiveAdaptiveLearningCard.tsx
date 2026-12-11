import React, { useState } from 'react';
import {
  AVIATOR_COLOR_THEMES,
  NextRoundPrediction,
  classifyAviatorColor,
  formatNumber,
} from '../lib/analysis';
import { VerificationEntry } from '../lib/learning';

interface LiveAdaptiveLearningCardProps {
  prediction: NextRoundPrediction | null;
  verifications: VerificationEntry[];
  isSampleData?: boolean;
}

type LedgerMode = 'live' | 'replay';

export const LiveAdaptiveLearningCard: React.FC<LiveAdaptiveLearningCardProps> = ({
  prediction,
  verifications,
  isSampleData = false,
}) => {
  const [selectedLedger, setSelectedLedger] = useState<LedgerMode | null>(null);

  const learning = prediction?.colorRhythm?.adaptiveLearning;
  if (!prediction || !learning) {
    return null;
  }

  const hasLive = verifications.length > 0;
  const activeLedger: LedgerMode =
    selectedLedger ?? (hasLive ? 'live' : 'replay');

  // Compute live verification honest stats
  const liveTotal = verifications.length;
  const liveRangeHits = verifications.filter((v) => v.rangeHit).length;
  const liveColorHits = verifications.filter((v) => {
    if (typeof v.colorHit === 'boolean') return v.colorHit;
    const pCol = v.predictedColor ?? classifyAviatorColor(v.predictedValue);
    const aCol = v.actualColor ?? classifyAviatorColor(v.actualValue);
    return pCol === aCol;
  }).length;

  const displayedRows =
    activeLedger === 'live'
      ? verifications.slice(0, 8).map((v, idx) => {
          const predCol =
            v.predictedColor ?? classifyAviatorColor(v.predictedValue);
          const actCol = v.actualColor ?? classifyAviatorColor(v.actualValue);
          const colorHit = v.colorHit ?? predCol === actCol;
          const dist =
            v.distanceFromRange ??
            (v.rangeHit
              ? 0
              : v.actualValue < v.rangeLow
                ? Number((v.rangeLow - v.actualValue).toFixed(2))
                : Number((v.actualValue - v.rangeHigh).toFixed(2)));
          return {
            key: v.id,
            label: `L-${verifications.length - idx}`,
            predPoint: v.predictedValue,
            predColor: predCol,
            rangeLow: v.rangeLow,
            rangeHigh: v.rangeHigh,
            actualValue: v.actualValue,
            actualColor: actCol,
            rangeHit: v.rangeHit,
            colorHit,
            distanceFromRange: dist,
          };
        })
      : learning.recentAuditTrail.slice(0, 8).map((r) => ({
          key: `wf-${r.roundNumber}`,
          label: `#${r.roundNumber}`,
          predPoint: r.predictedPoint,
          predColor: r.predictedColor,
          rangeLow: r.rangeLow,
          rangeHigh: r.rangeHigh,
          actualValue: r.actualValue,
          actualColor: r.actualColor,
          rangeHit: r.rangeHit,
          colorHit: r.colorHit,
          distanceFromRange: r.distanceFromRange,
        }));

  const rangeScaleText =
    learning.rangeScaleAdjustment === 'tightened'
      ? `Tightened (${learning.rangeScaleFactor.toFixed(2)}×)`
      : learning.rangeScaleAdjustment === 'widened'
        ? `Widened (${learning.rangeScaleFactor.toFixed(2)}×)`
        : `Steady (${learning.rangeScaleFactor.toFixed(2)}×)`;

  return (
    <section className="bg-black/75 backdrop-blur-md border border-white/[0.15] rounded-xl overflow-hidden">
      {/* Section Header */}
      <div className="px-4 sm:px-5 py-3.5 border-b border-white/[0.15] flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm sm:text-base font-semibold text-white tracking-tight">
            Live Round-by-Round Adaptation &amp; Real Results
          </h2>
          <p className="text-xs text-neutral-300 mt-0.5">
            {learning.roundsStudied > 0
              ? `Studied ${learning.roundsStudied} rounds causally · Lead strategy: ${learning.leadingExpertLabel} · Band ${rangeScaleText}`
              : 'Add rounds above to watch strategy weights adjust automatically after every outcome.'}
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-black/85 border border-white/[0.15] rounded-lg shrink-0">
          <button
            type="button"
            onClick={() => setSelectedLedger('live')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeLedger === 'live'
                ? 'bg-white/[0.12] text-white'
                : 'text-neutral-300 hover:text-neutral-200'
            }`}
          >
            Live Verified ({liveTotal})
          </button>
          <button
            type="button"
            onClick={() => setSelectedLedger('replay')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeLedger === 'replay'
                ? 'bg-white/[0.12] text-white'
                : 'text-neutral-300 hover:text-neutral-200'
            }`}
          >
            Out-of-Sample ({learning.roundsStudied})
          </button>
        </div>
      </div>

      {/* Two-Column Split (Zero Nested Cards: Clean Hairline Divider) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-white/[0.07]">
        {/* Left 5 Cols: Competing Experts & Instant Weight Shifts */}
        <div className="lg:col-span-5 p-4 sm:p-5 space-y-4">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="text-xs font-semibold text-neutral-200">
              Adaptive Strategy Weights
            </h3>
            <span className="font-mono text-[11px] text-neutral-300 tabular-nums">
              Weight · Last Δ · Vote
            </span>
          </div>

          <div className="space-y-3">
            {learning.experts.map((exp) => {
              const voteTheme = AVIATOR_COLOR_THEMES[exp.voteColor];
              const isLeader = exp.id === learning.leadingExpertId;
              const deltaText =
                exp.deltaPct > 0.05
                  ? `+${exp.deltaPct.toFixed(1)}%`
                  : exp.deltaPct < -0.05
                    ? `${exp.deltaPct.toFixed(1)}%`
                    : '0.0%';
              const deltaColor =
                exp.deltaPct > 0.05
                  ? 'text-emerald-400'
                  : exp.deltaPct < -0.05
                    ? 'text-red-400'
                    : 'text-neutral-300';

              return (
                <div key={exp.id} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`truncate ${
                          isLeader
                            ? 'font-semibold text-white'
                            : 'text-neutral-300'
                        }`}
                      >
                        {exp.label}
                      </span>
                      {exp.recentAccuracyPct !== null && (
                        <span className="font-mono text-[11px] text-neutral-300 tabular-nums shrink-0">
                          {exp.recentAccuracyPct}% acc
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2.5 font-mono text-[11px] tabular-nums shrink-0">
                      <span className="text-white font-semibold w-10 text-right">
                        {exp.weightPct.toFixed(1)}%
                      </span>
                      <span className={`${deltaColor} w-11 text-right`}>
                        {deltaText}
                      </span>
                      <span
                        className={`${voteTheme.textClass} font-medium w-11 text-right`}
                      >
                        {exp.voteColor}
                      </span>
                    </div>
                  </div>

                  <div className="h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        isLeader ? 'bg-sky-400' : 'bg-neutral-400/50'
                      }`}
                      style={{
                        width: `${Math.min(100, Math.max(4, exp.weightPct * 2.2))}%`,
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="pt-3 border-t border-white/[0.15] text-[11px] text-neutral-300 leading-relaxed">
            {learning.lastRoundReaction}
          </div>
        </div>

        {/* Right 7 Cols: Transparent Unfiltered Results Ledger */}
        <div className="lg:col-span-7 p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-xs font-semibold text-neutral-200">
              {activeLedger === 'live'
                ? 'Live Verified Predictions (Unfiltered)'
                : isSampleData
                  ? 'Out-of-Sample Replay (Sample Data)'
                  : 'Out-of-Sample Replay (Zero Lookahead)'}
            </h3>

            <div className="font-mono text-[11px] text-neutral-300 tabular-nums">
              {activeLedger === 'live' ? (
                liveTotal > 0 ? (
                  <>
                    Color {liveColorHits}/{liveTotal} (
                    {((liveColorHits / liveTotal) * 100).toFixed(0)}%) · Range{' '}
                    {liveRangeHits}/{liveTotal} (
                    {((liveRangeHits / liveTotal) * 100).toFixed(0)}%)
                  </>
                ) : (
                  'Enter next round above to log live hits & misses'
                )
              ) : learning.roundsStudied > 0 ? (
                <>
                  Color {learning.walkForwardColorHits}/{learning.roundsStudied}{' '}
                  ({learning.walkForwardColorHitRatePct?.toFixed(0) ?? 0}%) ·
                  Range {learning.walkForwardRangeHits}/{learning.roundsStudied}{' '}
                  ({learning.walkForwardRangeHitRatePct?.toFixed(0) ?? 0}%)
                </>
              ) : (
                'Need 4+ rounds for causal replay'
              )}
            </div>
          </div>

          {displayedRows.length === 0 ? (
            <div className="py-8 text-center text-xs text-neutral-300">
              {activeLedger === 'live'
                ? 'No live verified rounds yet. Type the next multiplier above to grade the current forecast automatically, or switch to Out-of-Sample to inspect your sequence replay.'
                : 'Add at least 4 rounds to generate a strictly causal round-by-round audit trail.'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/[0.15] text-[11px] text-neutral-300 font-medium">
                    <th className="py-2 pr-2 font-medium">Round</th>
                    <th className="py-2 px-2 font-medium">Predicted</th>
                    <th className="py-2 px-2 font-medium">Range</th>
                    <th className="py-2 px-2 font-medium text-right">Actual</th>
                    <th className="py-2 pl-2 font-medium text-right">Result</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05] font-mono text-xs tabular-nums">
                  {displayedRows.map((row) => {
                    const pTheme = AVIATOR_COLOR_THEMES[row.predColor];
                    const aTheme = AVIATOR_COLOR_THEMES[row.actualColor];
                    const verdictLabel = row.rangeHit
                      ? 'HIT'
                      : row.colorHit
                        ? `COLOR · -${formatNumber(row.distanceFromRange)}x`
                        : `MISS · -${formatNumber(row.distanceFromRange)}x`;
                    const verdictClass = row.rangeHit
                      ? 'text-emerald-400 font-semibold'
                      : row.colorHit
                        ? 'text-amber-300'
                        : 'text-red-400';

                    return (
                      <tr
                        key={row.key}
                        className="hover:bg-white/[0.02] transition-colors"
                      >
                        <td className="py-2.5 pr-2 text-neutral-300 whitespace-nowrap">
                          {row.label}
                        </td>
                        <td className="py-2.5 px-2 whitespace-nowrap">
                          <span className="text-white">
                            {formatNumber(row.predPoint)}x
                          </span>{' '}
                          <span className={`${pTheme.textClass} text-[11px]`}>
                            {row.predColor}
                          </span>
                        </td>
                        <td className="py-2.5 px-2 text-neutral-300 whitespace-nowrap">
                          {formatNumber(row.rangeLow)}–
                          {formatNumber(row.rangeHigh)}x
                        </td>
                        <td className="py-2.5 px-2 text-right whitespace-nowrap">
                          <span className={`${aTheme.textClass} font-semibold`}>
                            {formatNumber(row.actualValue)}x
                          </span>
                        </td>
                        <td
                          className={`py-2.5 pl-2 text-right whitespace-nowrap text-[11px] ${verdictClass}`}
                        >
                          {verdictLabel}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <p className="pt-2 border-t border-white/[0.15] text-[11px] text-neutral-300 leading-relaxed">
            Every round is graded honestly before updating strategy weights. No
            misses are hidden — crash games remain RNG-driven and no prediction
            is guaranteed.
          </p>
        </div>
      </div>
    </section>
  );
};

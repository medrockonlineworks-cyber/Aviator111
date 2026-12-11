import React from 'react';
import {
  SequenceAnalysis,
  STATE_ORDER,
  STATE_THEMES,
  formatNumber,
  formatPercent,
} from '../lib/analysis';

interface SummaryDashboardProps {
  analysis: SequenceAnalysis;
}

export const SummaryDashboard: React.FC<SummaryDashboardProps> = ({ analysis }) => {
  const {
    total,
    mean,
    median,
    min,
    max,
    counts,
    percentages,
    longestLowStreak,
    currentStreak,
    highGapStats,
  } = analysis;

  return (
    <section id="summary" aria-label="Summary and Streak Dashboard">
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* Card 1: Total Data Points */}
        <div className="bg-black/75 backdrop-blur-md border border-white/[0.15] rounded-xl p-5 flex flex-col justify-between gap-4">
          <div className="text-xs font-medium text-neutral-300">
            Total Data Points
          </div>
          <div>
            <div className="font-mono text-3xl font-semibold text-white tabular-nums tracking-tight">
              {total.toLocaleString()}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-neutral-300 font-mono tabular-nums">
              {total > 0 && mean !== null && median !== null && min !== null && max !== null ? (
                <>
                  <span>Mean {formatNumber(mean)}</span>
                  <span aria-hidden="true" className="text-neutral-300">·</span>
                  <span>Median {formatNumber(median)}</span>
                  <span aria-hidden="true" className="text-neutral-300">·</span>
                  <span>
                    {formatNumber(min)}–{formatNumber(max)}
                  </span>
                </>
              ) : (
                <span>No sequence analyzed</span>
              )}
            </div>
          </div>
        </div>

        {/* Card 2: Outcome Breakdown */}
        <div className="bg-black/75 backdrop-blur-md border border-white/[0.15] rounded-xl p-5 flex flex-col justify-between gap-3">
          <div className="text-xs font-medium text-neutral-300">
            Outcome Breakdown
          </div>
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              {STATE_ORDER.map((state) => {
                const theme = STATE_THEMES[state];
                return (
                  <div key={state} className="min-w-0">
                    <div className={`text-xs font-medium ${theme.textClass}`}>
                      {state}
                    </div>
                    <div className="font-mono text-lg font-semibold text-white tabular-nums mt-0.5">
                      {formatPercent(percentages[state])}
                    </div>
                    <div className="font-mono text-[11px] text-neutral-300 tabular-nums">
                      {counts[state]} rounds
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Proportional Bar */}
            <div
              className="h-1.5 w-full rounded-full overflow-hidden bg-white/[0.06] flex"
              role="img"
              aria-label={`Low ${formatPercent(percentages.Low)}, Medium ${formatPercent(percentages.Medium)}, High ${formatPercent(percentages.High)}`}
            >
              {total > 0 &&
                STATE_ORDER.map((state) => (
                  <div
                    key={state}
                    style={{ width: `${percentages[state]}%` }}
                    className={`${STATE_THEMES[state].barClass} transition-all duration-300`}
                  />
                ))}
            </div>
          </div>
        </div>

        {/* Card 3: Longest Consecutive Low Streak */}
        <div className="bg-black/75 backdrop-blur-md border border-white/[0.15] rounded-xl p-5 flex flex-col justify-between gap-4">
          <div className="text-xs font-medium text-neutral-300">
            Longest Low Streak
          </div>
          <div>
            <div className="flex items-baseline gap-2">
              <span className="font-mono text-3xl font-semibold text-sky-400 tabular-nums tracking-tight">
                {longestLowStreak.length}
              </span>
              <span className="text-sm text-neutral-300">
                {longestLowStreak.length === 1 ? 'round' : 'consecutive rounds'}
              </span>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-neutral-300 font-mono tabular-nums">
              {longestLowStreak.startRound !== null && longestLowStreak.endRound !== null ? (
                <>
                  <span>
                    Rounds #{longestLowStreak.startRound}–#{longestLowStreak.endRound}
                  </span>
                  {currentStreak.state && (
                    <>
                      <span aria-hidden="true" className="text-neutral-300">·</span>
                      <span>
                        Trailing: {currentStreak.state} ×{currentStreak.length}
                      </span>
                    </>
                  )}
                </>
              ) : (
                <span>No Low outcomes found</span>
              )}
            </div>
          </div>
        </div>

        {/* Card 4: Average Gap Between High Outcomes */}
        <div className="bg-black/75 backdrop-blur-md border border-white/[0.15] rounded-xl p-5 flex flex-col justify-between gap-4">
          <div className="text-xs font-medium text-neutral-300">
            Average Gap Between Highs
          </div>
          <div>
            <div className="flex items-baseline gap-2">
              <span className="font-mono text-3xl font-semibold text-pink-400 tabular-nums tracking-tight">
                {highGapStats.averageGap !== null
                  ? formatNumber(highGapStats.averageGap, 1)
                  : 'N/A'}
              </span>
              {highGapStats.averageGap !== null && (
                <span className="text-sm text-neutral-300">rounds between</span>
              )}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-neutral-300 font-mono tabular-nums">
              {highGapStats.averageGap !== null && highGapStats.averageInterval !== null ? (
                <>
                  <span>Every {formatNumber(highGapStats.averageInterval, 1)} rounds</span>
                  <span aria-hidden="true" className="text-neutral-300">·</span>
                  <span>{highGapStats.highCount} Highs</span>
                  {highGapStats.roundsSinceLastHigh !== null && (
                    <>
                      <span aria-hidden="true" className="text-neutral-300">·</span>
                      <span>{highGapStats.roundsSinceLastHigh} since last</span>
                    </>
                  )}
                </>
              ) : (
                <span>
                  {highGapStats.highCount === 1
                    ? '1 High found (need ≥ 2 for gap)'
                    : 'No High outcomes found'}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};

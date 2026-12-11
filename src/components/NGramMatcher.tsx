import React from 'react';
import { ArrowRight, RotateCcw } from 'lucide-react';
import {
  NGramMatchResult,
  SequenceAnalysis,
  STATE_ORDER,
  STATE_THEMES,
  StateCategory,
  formatNumber,
  formatPercent,
} from '../lib/analysis';

interface NGramMatcherProps {
  analysis: SequenceAnalysis;
  selectedPattern: [StateCategory, StateCategory, StateCategory];
  onPatternChange: (pattern: [StateCategory, StateCategory, StateCategory]) => void;
  matchResult: NGramMatchResult;
  onHighlightRounds?: (rounds: number[] | null) => void;
}

export const NGramMatcher: React.FC<NGramMatcherProps> = ({
  analysis,
  selectedPattern,
  onPatternChange,
  matchResult,
  onHighlightRounds,
}) => {
  const { lastThreeStates, lastThreeValues, total } = analysis;

  const isUsingLatest =
    lastThreeStates !== null &&
    selectedPattern[0] === lastThreeStates[0] &&
    selectedPattern[1] === lastThreeStates[1] &&
    selectedPattern[2] === lastThreeStates[2];

  const handleStepChange = (index: 0 | 1 | 2, state: StateCategory) => {
    const next: [StateCategory, StateCategory, StateCategory] = [
      selectedPattern[0],
      selectedPattern[1],
      selectedPattern[2],
    ];
    next[index] = state;
    onPatternChange(next);
  };

  const handleUseLatest = () => {
    if (lastThreeStates) {
      onPatternChange([...lastThreeStates] as [StateCategory, StateCategory, StateCategory]);
    }
  };

  return (
    <section
      id="ngram"
      aria-labelledby="ngram-heading"
      className="bg-black/75 backdrop-blur-md border border-white/[0.15] rounded-xl p-6 flex flex-col justify-between gap-5"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="ngram-heading" className="text-base font-semibold text-white">
            3-Gram Sequence Matcher
          </h2>
          <p className="text-xs text-neutral-300 mt-0.5">
            Next-step outcomes immediately following any 3-step state pattern
          </p>
        </div>

        {lastThreeStates && !isUsingLatest && (
          <button
            type="button"
            onClick={handleUseLatest}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-neutral-200 bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.2] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
          >
            <RotateCcw className="w-3 h-3 text-neutral-300" aria-hidden="true" />
            Use Latest 3
          </button>
        )}
      </div>

      {/* Latest 3 Context Line */}
      {lastThreeStates && lastThreeValues && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-neutral-300">
          <span>
            {isUsingLatest ? 'Auto-matched latest 3 rounds' : 'Latest 3 rounds'}
            {' '}
            (#{total - 2}–#{total}):
          </span>
          <span className="font-mono text-neutral-300 tabular-nums">
            {formatNumber(lastThreeValues[0])} ({lastThreeStates[0]}) →{' '}
            {formatNumber(lastThreeValues[1])} ({lastThreeStates[1]}) →{' '}
            {formatNumber(lastThreeValues[2])} ({lastThreeStates[2]})
          </span>
        </div>
      )}

      {/* Manual 3-Step Selector */}
      <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr_auto_1fr] items-center gap-2">
        {([0, 1, 2] as const).map((stepIdx) => (
          <React.Fragment key={stepIdx}>
            <div className="flex flex-col gap-1.5">
              <span className="text-[11px] font-medium text-neutral-300">
                Step {stepIdx + 1}
              </span>
              <div
                className="grid grid-cols-3 gap-1 p-1 bg-black/85 border border-white/[0.15] rounded-lg"
                role="group"
                aria-label={`Select state for Step ${stepIdx + 1}`}
              >
                {STATE_ORDER.map((state) => {
                  const isActive = selectedPattern[stepIdx] === state;
                  const theme = STATE_THEMES[state];
                  return (
                    <button
                      key={state}
                      type="button"
                      onClick={() => handleStepChange(stepIdx, state)}
                      className={`px-2 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 ${
                        isActive
                          ? theme.activeBtnClass
                          : 'border-transparent text-neutral-300 hover:text-neutral-200 hover:bg-white/[0.04]'
                      }`}
                    >
                      {state === 'Medium' ? 'Med' : state}
                    </button>
                  );
                })}
              </div>
            </div>

            {stepIdx < 2 && (
              <div className="hidden sm:flex items-center justify-center pt-5 text-neutral-300">
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </div>
            )}
          </React.Fragment>
        ))}
      </div>

      {/* Results Breakdown */}
      <div className="space-y-3 pt-1">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-neutral-300 font-medium">
            Historical next-step breakdown
          </span>
          <span className="font-mono text-neutral-300 tabular-nums">
            {matchResult.totalMatches}{' '}
            {matchResult.totalMatches === 1 ? 'historical match' : 'historical matches'}
          </span>
        </div>

        {total < 4 ? (
          <div className="py-6 text-center text-xs text-neutral-300 border border-dashed border-white/[0.15] rounded-lg">
            At least 4 numbers are required to match a 3-step sequence and observe the next step.
          </div>
        ) : matchResult.totalMatches === 0 ? (
          <div className="py-6 px-4 text-center text-xs text-neutral-300 border border-dashed border-white/[0.15] rounded-lg">
            No prior occurrences of{' '}
            <span className="text-neutral-200 font-medium">
              {selectedPattern.join(' → ')}
            </span>{' '}
            followed by a next round were found in this history.
          </div>
        ) : (
          <div className="space-y-2.5">
            {STATE_ORDER.map((state) => {
              const theme = STATE_THEMES[state];
              const pct = matchResult.nextPercentages[state];
              const count = matchResult.nextCounts[state];

              return (
                <div key={state} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className={`font-medium ${theme.textClass}`}>
                      Next: {state}
                    </span>
                    <div className="flex items-center gap-2 font-mono tabular-nums">
                      <span className="text-neutral-300">
                        {count} / {matchResult.totalMatches}
                      </span>
                      <span className="text-white font-semibold w-12 text-right">
                        {formatPercent(pct)}
                      </span>
                    </div>
                  </div>
                  <div className="h-2 w-full rounded-full bg-black/85 overflow-hidden">
                    <div
                      style={{ width: `${pct}%` }}
                      className={`h-full rounded-full ${theme.barClass} transition-all duration-300`}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Historical Match Evidence List */}
      {matchResult.occurrences.length > 0 && (
        <div className="pt-3 border-t border-white/[0.15]">
          <div className="text-xs font-medium text-neutral-300 mb-2">
            Observed occurrences in history
          </div>
          <div className="max-h-36 overflow-y-auto divide-y divide-white/[0.05] pr-1">
            {matchResult.occurrences.map((occ) => {
              const nextTheme = STATE_THEMES[occ.nextState];
              return (
                <div
                  key={occ.startRound}
                  onMouseEnter={() =>
                    onHighlightRounds?.([
                      occ.startRound,
                      occ.startRound + 1,
                      occ.endRound,
                      occ.nextRound,
                    ])
                  }
                  onMouseLeave={() => onHighlightRounds?.(null)}
                  className="py-1.5 flex items-center justify-between gap-3 text-xs hover:bg-white/[0.03] px-1.5 rounded transition-colors"
                >
                  <div className="flex items-center gap-2 font-mono tabular-nums min-w-0">
                    <span className="text-neutral-300 shrink-0">
                      #{occ.startRound}–#{occ.endRound}
                    </span>
                    <span className="text-neutral-300 truncate">
                      {occ.matchedValues.map((v) => formatNumber(v)).join(', ')}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 font-mono tabular-nums shrink-0">
                    <span className="text-neutral-300">→ #{occ.nextRound}:</span>
                    <span className={`font-semibold ${nextTheme.textClass}`}>
                      {formatNumber(occ.nextValue)}
                    </span>
                    <span className={`text-[11px] ${nextTheme.mutedTextClass}`}>
                      {occ.nextState}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
};

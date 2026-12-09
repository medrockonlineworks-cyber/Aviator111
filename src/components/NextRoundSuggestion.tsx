import React, { useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import {
  NextRoundPrediction,
  STATE_ORDER,
  STATE_THEMES,
  formatNumber,
  formatPercent,
} from '../lib/analysis';
import { VerificationEntry } from '../lib/learning';

interface NextRoundSuggestionProps {
  prediction: NextRoundPrediction | null;
  learningEnabled: boolean;
  onRecordActual?: (actualValue: number) => void;
  latestVerification?: VerificationEntry | null;
}

export const NextRoundSuggestion: React.FC<NextRoundSuggestionProps> = ({
  prediction,
  learningEnabled,
  onRecordActual,
  latestVerification,
}) => {
  const [actualInput, setActualInput] = useState('');

  if (!prediction) {
    return (
      <section
        id="suggestion"
        aria-labelledby="suggestion-heading"
        className="bg-[#121722] border border-white/[0.08] rounded-xl p-6"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 id="suggestion-heading" className="text-base font-semibold text-slate-100">
              Next-Round Estimate
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Analyze at least 2 historical numbers to generate a suggested next value and range.
            </p>
          </div>
        </div>
      </section>
    );
  }

  const primaryTheme = STATE_THEMES[prediction.predictedState];
  const lastTheme = STATE_THEMES[prediction.lastState];
  const hasRangeSpread =
    Math.abs(prediction.rangeHigh - prediction.rangeLow) >= 0.005;

  const parsedActual = Number(actualInput.trim().replace(/[xX]$/, ''));
  const canRecord =
    actualInput.trim().length > 0 && Number.isFinite(parsedActual);

  const handleSubmitActual = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canRecord || !onRecordActual) return;
    onRecordActual(parsedActual);
    setActualInput('');
  };

  return (
    <section
      id="suggestion"
      aria-labelledby="suggestion-heading"
      className="bg-[#121722] border border-white/[0.08] rounded-xl overflow-hidden"
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-white/[0.08]">
        {/* Left: Primary Next-Round Number, From-To Range, & Verify Feedback */}
        <div className="lg:col-span-7 p-6 flex flex-col justify-between gap-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2
                id="suggestion-heading"
                className="text-base font-semibold text-slate-100"
              >
                Next-Odd Suggestion
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                {prediction.basisSummary}
              </p>
            </div>
            <span className="font-mono text-xs text-slate-400 tabular-nums">
              Round #{prediction.nextRoundNumber - 1} → #{prediction.nextRoundNumber}
            </span>
          </div>

          {/* Explicit Direct Callout Statement */}
          <p className="text-sm sm:text-base text-slate-200 leading-relaxed">
            After{' '}
            <span className={`font-mono font-semibold tabular-nums ${lastTheme.textClass}`}>
              {formatNumber(prediction.lastValue)}
            </span>{' '}
            <span className="text-xs text-slate-400">({prediction.lastState})</span>,
            the next odd is projected around{' '}
            <span className={`font-mono font-semibold tabular-nums ${primaryTheme.textClass}`}>
              {formatNumber(prediction.pointEstimate)}
            </span>
            {hasRangeSpread && (
              <>
                {' '}or from{' '}
                <span className="font-mono font-semibold text-slate-50 tabular-nums">
                  {formatNumber(prediction.rangeLow)}
                </span>{' '}
                to{' '}
                <span className="font-mono font-semibold text-slate-50 tabular-nums">
                  {formatNumber(prediction.rangeHigh)}
                </span>
              </>
            )}
            .
          </p>

          <div className="flex flex-wrap items-baseline gap-x-8 gap-y-3 py-1">
            <div>
              <div className="text-xs text-slate-400">After odd (#{prediction.nextRoundNumber - 1})</div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="font-mono text-2xl sm:text-3xl font-semibold text-slate-300 tabular-nums tracking-tight">
                  {formatNumber(prediction.lastValue)}
                </span>
                <span className={`text-xs font-medium ${lastTheme.textClass}`}>
                  {prediction.lastState}
                </span>
              </div>
            </div>

            <div className="sm:pl-8 sm:border-l sm:border-white/[0.08]">
              <div className="text-xs text-slate-400">Next odd estimate</div>
              <div className="mt-1 flex items-baseline gap-2.5">
                <span className="font-mono text-3xl sm:text-4xl font-semibold text-slate-50 tabular-nums tracking-tight">
                  ~{formatNumber(prediction.pointEstimate)}
                </span>
                <span className={`text-sm font-semibold ${primaryTheme.textClass}`}>
                  {prediction.predictedState}
                </span>
                <span className="font-mono text-xs text-slate-400 tabular-nums">
                  {formatPercent(prediction.confidence)}
                </span>
              </div>
            </div>

            <div className="sm:pl-8 sm:border-l sm:border-white/[0.08]">
              <div className="text-xs text-slate-400">Or from – to</div>
              <div className="mt-1 font-mono text-xl sm:text-2xl font-semibold text-slate-200 tabular-nums">
                {hasRangeSpread ? (
                  <>
                    <span className="text-slate-400 text-sm font-sans font-normal mr-1.5">
                      from
                    </span>
                    {formatNumber(prediction.rangeLow)}
                    <span className="text-slate-400 text-sm font-sans font-normal mx-1.5">
                      to
                    </span>
                    {formatNumber(prediction.rangeHigh)}
                  </>
                ) : (
                  <span>{formatNumber(prediction.pointEstimate)}</span>
                )}
              </div>
            </div>
          </div>

          {/* Inline Verify & Self-Correct Form */}
          {onRecordActual && learningEnabled && (
            <form
              onSubmit={handleSubmitActual}
              className="pt-3 border-t border-white/[0.07] flex flex-wrap items-center justify-between gap-2.5"
            >
              <label
                htmlFor="actual-outcome-input"
                className="text-xs text-slate-400"
              >
                Log actual Round #{prediction.nextRoundNumber} to self-correct:
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="actual-outcome-input"
                  type="text"
                  inputMode="decimal"
                  value={actualInput}
                  onChange={(e) => setActualInput(e.target.value)}
                  placeholder="e.g. 1.42"
                  className="w-28 bg-[#0B0E14] border border-white/[0.1] focus:border-slate-400 rounded-lg px-2.5 py-1.5 font-mono text-xs text-slate-100 placeholder:text-slate-600 tabular-nums focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/40"
                />
                <button
                  type="submit"
                  disabled={!canRecord}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-100 bg-white/[0.08] hover:bg-white/[0.15] disabled:opacity-40 disabled:pointer-events-none rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-slate-300" aria-hidden="true" />
                  Record &amp; Learn
                </button>
              </div>
            </form>
          )}

          {latestVerification && (
            <div className="text-xs text-slate-400 font-mono tabular-nums">
              Last check ({latestVerification.source === 'auto-overlap' ? 'auto-detected from upload' : 'recorded'}):
              {' '}predicted ~{formatNumber(latestVerification.predictedValue)} ({latestVerification.predictedState}),
              {' '}actual{' '}
              <span className={STATE_THEMES[latestVerification.actualState].textClass}>
                {formatNumber(latestVerification.actualValue)} ({latestVerification.actualState})
              </span>
              {' '}·{' '}
              <span className={latestVerification.stateHit ? 'text-emerald-400' : 'text-amber-300'}>
                {latestVerification.stateHit ? 'Category matched' : 'Weights adjusted'}
              </span>
              {latestVerification.rangeHit ? ' · Inside range' : ' · Range recalibrated'}
            </div>
          )}

          <p className="text-[11px] text-slate-500">
            Statistical estimate calibrated from your stored sequence history; past patterns do not guarantee independent future outcomes.
          </p>
        </div>

        {/* Right: Category Breakdown with Conditional Ranges */}
        <div className="lg:col-span-5 p-6 flex flex-col justify-center gap-3">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span className="font-medium text-slate-300">
              Scenario Ranges by Category
            </span>
            <span>Typical Band · Odds</span>
          </div>

          <div className="divide-y divide-white/[0.06]">
            {STATE_ORDER.map((state) => {
              const scenario = prediction.scenarios[state];
              const theme = STATE_THEMES[state];
              const isPrimary = state === prediction.predictedState;

              const rangeLabel =
                scenario.rangeLow !== null && scenario.rangeHigh !== null
                  ? Math.abs(scenario.rangeHigh - scenario.rangeLow) >= 0.005
                    ? `${formatNumber(scenario.rangeLow)} – ${formatNumber(scenario.rangeHigh)}`
                    : formatNumber(scenario.rangeLow)
                  : 'No data';

              return (
                <div
                  key={state}
                  className={`py-2.5 flex items-center justify-between gap-3 ${
                    isPrimary ? 'opacity-100' : 'opacity-75'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-2 h-2 rounded-xs shrink-0 ${theme.barClass}`}
                      aria-hidden="true"
                    />
                    <span className={`text-sm font-medium ${theme.textClass}`}>
                      {state}
                    </span>
                    {isPrimary && (
                      <span className="text-[11px] text-slate-400">
                        Top match
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-4 font-mono tabular-nums shrink-0">
                    <span className="text-xs text-slate-300">{rangeLabel}</span>
                    <span className="text-sm font-semibold text-slate-100 w-12 text-right">
                      {formatPercent(scenario.probability)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Bottom Band: Aviator 97% RTP Pareto Survival Odds & Expert Risk Framework */}
      {prediction.expertInsights && (
        <div className="border-t border-white/[0.08] bg-[#0E131D] px-6 py-5 space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                Aviator Pareto (97% RTP) Survival Odds &amp; Risk Discipline
              </h3>
              <p className="text-xs text-slate-400 mt-1 leading-relaxed max-w-3xl">
                <span
                  className={
                    prediction.expertInsights.regime === 'low-cluster'
                      ? 'font-medium text-rose-300'
                      : prediction.expertInsights.regime === 'high-variance'
                        ? 'font-medium text-amber-300'
                        : 'font-medium text-emerald-300'
                  }
                >
                  {prediction.expertInsights.regimeLabel}:
                </span>{' '}
                {prediction.expertInsights.regimeSummary}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-4 font-mono text-xs tabular-nums shrink-0">
              <div>
                <span className="text-slate-500">Conservative target </span>
                <span className="font-semibold text-emerald-300">
                  {formatNumber(prediction.expertInsights.safeExitTarget)}x
                </span>
                <span className="text-slate-400 ml-1">
                  ({formatPercent(prediction.expertInsights.safeExitSurvivalPct)})
                </span>
              </div>
              <div className="sm:pl-4 sm:border-l sm:border-white/[0.08]">
                <span className="text-slate-500">Pareto median </span>
                <span className="font-semibold text-violet-300">
                  {formatNumber(prediction.expertInsights.balancedExitTarget)}x
                </span>
                <span className="text-slate-400 ml-1">
                  ({formatPercent(prediction.expertInsights.balancedExitSurvivalPct)})
                </span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            {prediction.expertInsights.targets.map((target) => (
              <div
                key={target.multiplier}
                className="rounded-lg bg-[#121722] border border-white/[0.07] px-3 py-2.5 space-y-1"
              >
                <div className="flex items-baseline justify-between gap-1">
                  <span className="font-mono text-xs font-semibold text-slate-100 tabular-nums">
                    ≥ {formatNumber(target.multiplier)}x
                  </span>
                  <span className="text-[11px] text-slate-500 truncate">
                    {target.label}
                  </span>
                </div>
                <div className="font-mono text-base font-semibold text-slate-50 tabular-nums">
                  {formatPercent(target.blendedPct)}
                </div>
                <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                  Theory {formatPercent(target.theoreticalPct)}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};

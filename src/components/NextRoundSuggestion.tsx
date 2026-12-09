import React, { useState } from 'react';
import { Award, CheckCircle2 } from 'lucide-react';
import {
  AVIATOR_COLOR_ORDER,
  AVIATOR_COLOR_THEMES,
  NextRoundPrediction,
  STATE_ORDER,
  STATE_THEMES,
  classifyAviatorColor,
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
            <h2
              id="suggestion-heading"
              className="text-base font-semibold text-slate-100"
            >
              Next-Odd Best Scenario
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Analyze at least 2 historical numbers to run the 3-method analysis (Color Pattern, Number Sequence, and Pareto 97% RTP).
            </p>
          </div>
        </div>
      </section>
    );
  }

  const lastColor = classifyAviatorColor(prediction.lastValue);
  const lastColorTheme = AVIATOR_COLOR_THEMES[lastColor];
  const predictedColor =
    prediction.predictedColor ?? classifyAviatorColor(prediction.pointEstimate);
  const predictedColorTheme = AVIATOR_COLOR_THEMES[predictedColor];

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

  const threeMethods = prediction.threeMethods;

  return (
    <section
      id="suggestion"
      aria-labelledby="suggestion-heading"
      className="bg-[#121722] border border-white/[0.08] rounded-xl overflow-hidden"
    >
      {/* Top Row: Best Scenario Headline + Official Aviator Color Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-white/[0.08]">
        {/* Left: Primary Best Scenario Output */}
        <div className="lg:col-span-7 p-6 flex flex-col justify-between gap-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2
                id="suggestion-heading"
                className="text-base font-semibold text-slate-100"
              >
                Next-Odd Suggestion · Best Scenario
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                {prediction.basisSummary}
              </p>
            </div>
            <span className="font-mono text-xs text-slate-400 tabular-nums">
              Round #{prediction.nextRoundNumber - 1} → #{prediction.nextRoundNumber}
            </span>
          </div>

          {/* Explicit Direct Callout Statement with Aviator Color + Range */}
          <p className="text-sm sm:text-base text-slate-200 leading-relaxed">
            After{' '}
            <span
              className={`font-mono font-semibold tabular-nums ${lastColorTheme.textClass}`}
            >
              {formatNumber(prediction.lastValue)}x
            </span>{' '}
            <span className={`text-xs font-medium ${lastColorTheme.textClass}`}>
              ({lastColor})
            </span>
            , the best scenario projects{' '}
            <span
              className={`font-semibold ${predictedColorTheme.textClass}`}
            >
              {predictedColor}
            </span>{' '}
            around{' '}
            <span
              className={`font-mono font-semibold tabular-nums ${predictedColorTheme.textClass}`}
            >
              {formatNumber(prediction.pointEstimate)}x
            </span>
            {hasRangeSpread && (
              <>
                {' '}
                or from{' '}
                <span className="font-mono font-semibold text-slate-50 tabular-nums">
                  {formatNumber(prediction.rangeLow)}x
                </span>{' '}
                to{' '}
                <span className="font-mono font-semibold text-slate-50 tabular-nums">
                  {formatNumber(prediction.rangeHigh)}x
                </span>
              </>
            )}
            .
          </p>

          <div className="flex flex-wrap items-baseline gap-x-8 gap-y-3 py-1">
            <div>
              <div className="text-xs text-slate-400">
                After odd (#{prediction.nextRoundNumber - 1})
              </div>
              <div className="mt-1 flex items-baseline gap-2">
                <span
                  className={`font-mono text-2xl sm:text-3xl font-semibold tabular-nums tracking-tight ${lastColorTheme.textClass}`}
                >
                  {formatNumber(prediction.lastValue)}x
                </span>
                <span className="text-xs text-slate-400">{lastColor}</span>
              </div>
            </div>

            <div className="sm:pl-8 sm:border-l sm:border-white/[0.08]">
              <div className="text-xs text-slate-400">Best next-odd target</div>
              <div className="mt-1 flex items-baseline gap-2.5">
                <span className="font-mono text-3xl sm:text-4xl font-semibold text-slate-50 tabular-nums tracking-tight">
                  ~{formatNumber(prediction.pointEstimate)}x
                </span>
                <span
                  className={`text-sm font-semibold ${predictedColorTheme.textClass}`}
                >
                  {predictedColor}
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
                    {formatNumber(prediction.rangeLow)}x
                    <span className="text-slate-400 text-sm font-sans font-normal mx-1.5">
                      to
                    </span>
                    {formatNumber(prediction.rangeHigh)}x
                  </>
                ) : (
                  <span>{formatNumber(prediction.pointEstimate)}x</span>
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
                  placeholder="e.g. 1.54"
                  className="w-28 bg-[#0B0E14] border border-white/[0.1] focus:border-slate-400 rounded-lg px-2.5 py-1.5 font-mono text-xs text-slate-100 placeholder:text-slate-600 tabular-nums focus:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/40"
                />
                <button
                  type="submit"
                  disabled={!canRecord}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-100 bg-white/[0.08] hover:bg-white/[0.15] disabled:opacity-40 disabled:pointer-events-none rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
                >
                  <CheckCircle2
                    className="w-3.5 h-3.5 text-slate-300"
                    aria-hidden="true"
                  />
                  Record &amp; Learn
                </button>
              </div>
            </form>
          )}

          {latestVerification && (
            <div className="text-xs text-slate-400 font-mono tabular-nums">
              Last check (
              {latestVerification.source === 'auto-overlap'
                ? 'auto-detected from upload'
                : 'recorded'}
              ): predicted ~{formatNumber(latestVerification.predictedValue)}x,
              actual{' '}
              <span
                className={
                  AVIATOR_COLOR_THEMES[
                    classifyAviatorColor(latestVerification.actualValue)
                  ].textClass
                }
              >
                {formatNumber(latestVerification.actualValue)}x (
                {classifyAviatorColor(latestVerification.actualValue)})
              </span>{' '}
              ·{' '}
              <span
                className={
                  latestVerification.rangeHit
                    ? 'text-emerald-400'
                    : latestVerification.stateHit
                      ? 'text-sky-300'
                      : 'text-amber-300'
                }
              >
                {latestVerification.rangeHit
                  ? 'Inside range'
                  : latestVerification.stateHit
                    ? 'Band matched'
                    : 'Weights recalibrated'}
              </span>
            </div>
          )}
        </div>

        {/* Right: Aviator Color Pattern Analysis & Recent Color Tape */}
        <div className="lg:col-span-5 p-6 flex flex-col justify-between gap-4">
          {threeMethods ? (
            <>
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-slate-200">
                    Aviator Color Odds (Next Round)
                  </span>
                  <span className="font-mono text-slate-400 tabular-nums">
                    {threeMethods.colorSummary.currentStreakLength}×{' '}
                    <span
                      className={
                        AVIATOR_COLOR_THEMES[
                          threeMethods.colorSummary.currentStreakColor
                        ].textClass
                      }
                    >
                      {threeMethods.colorSummary.currentStreakColor}
                    </span>{' '}
                    · {threeMethods.colorSummary.roundsSincePink} since Pink
                  </span>
                </div>

                <div className="divide-y divide-white/[0.06]">
                  {AVIATOR_COLOR_ORDER.map((color) => {
                    const theme = AVIATOR_COLOR_THEMES[color];
                    const prob = threeMethods.colorSummary.colorProbs[color];
                    const isBest = color === threeMethods.bestColor;
                    return (
                      <div
                        key={color}
                        className={`py-2 flex items-center justify-between gap-3 ${
                          isBest ? 'opacity-100' : 'opacity-80'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`w-2.5 h-2.5 rounded-xs shrink-0 ${theme.barClass}`}
                            aria-hidden="true"
                          />
                          <span className={`text-sm font-medium ${theme.textClass}`}>
                            {color}
                          </span>
                          <span className="font-mono text-[11px] text-slate-500">
                            {theme.rangeLabel}
                          </span>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          <div className="w-20 h-1.5 rounded-full bg-[#0B0E14] overflow-hidden hidden sm:block">
                            <div
                              style={{ width: `${Math.min(100, prob)}%` }}
                              className={`h-full rounded-full ${theme.barClass}`}
                            />
                          </div>
                          <span className="font-mono text-sm font-semibold text-slate-100 w-12 text-right tabular-nums">
                            {formatPercent(prob)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Recent Official Aviator Color Sequence (Newest Left) */}
              <div className="pt-3 border-t border-white/[0.07] space-y-2">
                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <span>Recent Color Tape (newest first)</span>
                  <span className="font-mono text-slate-500">
                    {threeMethods.colorSummary.patternLabel}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {threeMethods.colorSummary.recentColors.map((item, idx) => {
                    const cTheme = AVIATOR_COLOR_THEMES[item.color];
                    return (
                      <span
                        key={`${idx}-${item.value}`}
                        className={`px-2 py-0.5 rounded font-mono text-xs font-medium tabular-nums border ${cTheme.softBgClass} ${cTheme.borderClass} ${cTheme.textClass}`}
                      >
                        {formatNumber(item.value)}x
                      </span>
                    );
                  })}
                </div>
              </div>
            </>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {STATE_ORDER.map((state) => {
                const scenario = prediction.scenarios[state];
                const theme = STATE_THEMES[state];
                return (
                  <div
                    key={state}
                    className="py-2.5 flex items-center justify-between gap-3"
                  >
                    <span className={`text-sm font-medium ${theme.textClass}`}>
                      {state}
                    </span>
                    <span className="font-mono text-sm font-semibold text-slate-100 tabular-nums">
                      {formatPercent(scenario.probability)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Middle Band: 3-Method Head-to-Head Comparison -> Best Scenario */}
      {threeMethods && (
        <div className="border-t border-white/[0.08] bg-[#0F1420] px-6 py-5 space-y-3.5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                3-Method Analysis Comparison · Selecting Best Scenario
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                {threeMethods.selectionReason}
              </p>
            </div>
            <span className="text-[11px] font-mono text-slate-500">
              Ranked by walk-forward Brier score &amp; consensus
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {threeMethods.methods.map((method, idx) => {
              const colorTheme = AVIATOR_COLOR_THEMES[method.predictedColor];
              const isWinner = method.id === threeMethods.bestMethodId;
              return (
                <div
                  key={method.id}
                  className={`rounded-lg p-3.5 border transition-colors ${
                    isWinner
                      ? 'bg-[#161D2C] border-white/25'
                      : 'bg-[#121722] border-white/[0.07]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-200">
                      {idx + 1}. {method.label}
                    </span>
                    {isWinner && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-300">
                        <Award className="w-3 h-3" aria-hidden="true" />
                        Best
                      </span>
                    )}
                  </div>

                  <div className="mt-2.5 flex items-baseline justify-between gap-2 font-mono tabular-nums">
                    <div className="flex items-baseline gap-2">
                      <span className="text-lg font-semibold text-slate-50">
                        ~{formatNumber(method.pointEstimate)}x
                      </span>
                      <span
                        className={`text-xs font-semibold ${colorTheme.textClass}`}
                      >
                        {method.predictedColor}
                      </span>
                    </div>
                    <span className="text-xs text-slate-400">
                      {formatPercent(method.confidence)}
                    </span>
                  </div>

                  <div className="mt-1 font-mono text-xs text-slate-300 tabular-nums">
                    from {formatNumber(method.rangeLow)}x to{' '}
                    {formatNumber(method.rangeHigh)}x
                  </div>

                  <div className="mt-2.5 pt-2 border-t border-white/[0.06] flex items-center justify-between gap-2 text-[11px] font-mono text-slate-400 tabular-nums">
                    <span>
                      Color hit:{' '}
                      <strong className="text-slate-200">
                        {method.walkForwardAccuracyPct !== null
                          ? formatPercent(method.walkForwardAccuracyPct)
                          : '—'}
                      </strong>
                    </span>
                    <span>
                      Band hit:{' '}
                      <strong className="text-slate-200">
                        {method.walkForwardRangeHitPct !== null
                          ? formatPercent(method.walkForwardRangeHitPct)
                          : '—'}
                      </strong>
                    </span>
                  </div>

                  <p className="mt-1.5 text-[11px] text-slate-500 leading-snug">
                    {method.rationale}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      )}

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
                <span className="font-semibold text-purple-300">
                  {formatNumber(prediction.expertInsights.balancedExitTarget)}x
                </span>
                <span className="text-slate-400 ml-1">
                  (
                  {formatPercent(
                    prediction.expertInsights.balancedExitSurvivalPct
                  )}
                  )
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

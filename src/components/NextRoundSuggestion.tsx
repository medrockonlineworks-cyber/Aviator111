import React, { useState } from 'react';
import { AlertTriangle, Award, CheckCircle2, XCircle } from 'lucide-react';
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
  verifications?: VerificationEntry[];
}

export const NextRoundSuggestion: React.FC<NextRoundSuggestionProps> = ({
  prediction,
  learningEnabled,
  onRecordActual,
  latestVerification,
  verifications = [],
}) => {
  const [actualInput, setActualInput] = useState('');

  if (!prediction) {
    return (
      <section
        id="suggestion"
        aria-labelledby="suggestion-heading"
        className="bg-black/75 backdrop-blur-md border border-white/[0.15] rounded-xl p-6"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2
              id="suggestion-heading"
              className="text-base font-semibold text-white"
            >
              Next-Odd Best Scenario
            </h2>
            <p className="text-xs text-neutral-300 mt-0.5">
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

  // Honest grading of the previous prediction (explicitly admits WRONG / misses)
  const verificationSummary = latestVerification
    ? (() => {
        const predColor =
          latestVerification.predictedColor ??
          classifyAviatorColor(latestVerification.predictedValue);
        const actColor =
          latestVerification.actualColor ??
          classifyAviatorColor(latestVerification.actualValue);
        const colorHit =
          latestVerification.colorHit ?? predColor === actColor;
        const delta =
          latestVerification.errorDelta ??
          Number(
            (
              latestVerification.actualValue -
              latestVerification.predictedValue
            ).toFixed(2)
          );
        const status: 'hit' | 'partial' | 'wrong' = latestVerification.rangeHit
          ? 'hit'
          : colorHit
            ? 'partial'
            : 'wrong';

        const total = verifications.length;
        const rangeHits = verifications.filter((v) => v.rangeHit).length;
        const colorHits = verifications.filter(
          (v) =>
            v.colorHit ??
            classifyAviatorColor(v.predictedValue) ===
              classifyAviatorColor(v.actualValue)
        ).length;

        return {
          predColor,
          actColor,
          colorHit,
          delta,
          status,
          total,
          rangeHits,
          colorHits,
        };
      })()
    : null;

  return (
    <section
      id="suggestion"
      aria-labelledby="suggestion-heading"
      className="bg-black/75 backdrop-blur-md border border-white/[0.15] rounded-xl overflow-hidden"
    >
      {/* Honest Previous Prediction Verdict Banner (Explicitly Admits Misses) */}
      {latestVerification && verificationSummary && (
        <div
          role="status"
          aria-live="polite"
          className={`px-5 py-3.5 border-b flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            verificationSummary.status === 'hit'
              ? 'bg-emerald-500/10 border-emerald-500/25'
              : verificationSummary.status === 'partial'
                ? 'bg-amber-500/10 border-amber-500/30'
                : 'bg-red-500/12 border-red-500/35'
          }`}
        >
          <div className="flex items-start gap-2.5 min-w-0">
            {verificationSummary.status === 'hit' ? (
              <CheckCircle2
                className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5"
                aria-hidden="true"
              />
            ) : verificationSummary.status === 'partial' ? (
              <AlertTriangle
                className="w-4 h-4 text-amber-400 shrink-0 mt-0.5"
                aria-hidden="true"
              />
            ) : (
              <XCircle
                className="w-4 h-4 text-red-400 shrink-0 mt-0.5"
                aria-hidden="true"
              />
            )}
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span
                  className={`text-xs font-bold uppercase tracking-wide ${
                    verificationSummary.status === 'hit'
                      ? 'text-emerald-300'
                      : verificationSummary.status === 'partial'
                        ? 'text-amber-300'
                        : 'text-red-300'
                  }`}
                >
                  {verificationSummary.status === 'hit'
                    ? 'Previous Prediction: HIT (Inside Range)'
                    : verificationSummary.status === 'partial'
                      ? 'Previous Prediction: WRONG RANGE (Right Color, Outside Band)'
                      : 'Previous Prediction: WRONG (Missed)'}
                </span>
                <span className="text-[11px] font-mono text-neutral-300">
                  (
                  {latestVerification.source === 'auto-overlap'
                    ? 'auto-checked from upload'
                    : 'verified'}
                  )
                </span>
              </div>

              <p className="text-xs text-neutral-200 font-mono tabular-nums leading-relaxed">
                Predicted{' '}
                <span className="text-white font-semibold">
                  ~{formatNumber(latestVerification.predictedValue)}x
                </span>{' '}
                <span
                  className={
                    AVIATOR_COLOR_THEMES[verificationSummary.predColor].textClass
                  }
                >
                  ({verificationSummary.predColor}
                </span>
                , from {formatNumber(latestVerification.rangeLow)}x to{' '}
                {formatNumber(latestVerification.rangeHigh)}x) · Actual was{' '}
                <span
                  className={`font-bold ${
                    AVIATOR_COLOR_THEMES[verificationSummary.actColor].textClass
                  }`}
                >
                  {formatNumber(latestVerification.actualValue)}x (
                  {verificationSummary.actColor})
                </span>{' '}
                · Off by{' '}
                <span className="text-white">
                  {verificationSummary.delta >= 0 ? '+' : ''}
                  {formatNumber(verificationSummary.delta)}x
                </span>
                {verificationSummary.status !== 'hit' &&
                  ' — logged as a miss & range/weights recalibrated.'}
              </p>
            </div>
          </div>

          {verificationSummary.total > 0 && (
            <div className="sm:text-right shrink-0 pl-6 sm:pl-4 sm:border-l sm:border-white/[0.2] font-mono text-[11px] tabular-nums">
              <div className="text-neutral-300">
                Verified Track Record ({verificationSummary.total})
              </div>
              <div className="text-white font-semibold mt-0.5">
                {verificationSummary.rangeHits}/{verificationSummary.total} in
                range (
                {Math.round(
                  (verificationSummary.rangeHits / verificationSummary.total) *
                    100
                )}
                %) · {verificationSummary.colorHits}/{verificationSummary.total}{' '}
                color
              </div>
            </div>
          )}
        </div>
      )}

      {/* Top Row: Best Scenario Headline + Official Aviator Color Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-white/[0.08]">
        {/* Left: Primary Best Scenario Output */}
        <div className="lg:col-span-7 p-6 flex flex-col justify-between gap-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2
                id="suggestion-heading"
                className="text-base font-semibold text-white"
              >
                Next-Odd Suggestion · Best Scenario
              </h2>
              <p className="text-xs text-neutral-300 mt-0.5">
                {prediction.basisSummary}
              </p>
            </div>
            <span className="font-mono text-xs text-neutral-300 tabular-nums">
              Round #{prediction.nextRoundNumber - 1} → #{prediction.nextRoundNumber}
            </span>
          </div>

          {/* Explicit Direct Callout Statement with Aviator Color + Range */}
          <div className="rounded-xl bg-black/85 border border-white/[0.2] p-4 space-y-3">
            <p className="text-sm sm:text-base text-neutral-200 leading-relaxed">
              After{' '}
              <span
                className={`font-mono font-semibold tabular-nums ${lastColorTheme.textClass}`}
              >
                {formatNumber(prediction.lastValue)}x
              </span>{' '}
              <span className={`text-xs font-medium ${lastColorTheme.textClass}`}>
                ({lastColor})
              </span>
              , all methods combined estimate{' '}
              <span
                className={`font-semibold ${predictedColorTheme.textClass}`}
              >
                {predictedColor}
              </span>{' '}
              at{' '}
              <span
                className={`font-mono font-bold tabular-nums ${predictedColorTheme.textClass}`}
              >
                {formatNumber(prediction.pointEstimate)}x
              </span>
              {hasRangeSpread && (
                <>
                  {' '}
                  — from{' '}
                  <span className="font-mono font-bold text-white tabular-nums">
                    {formatNumber(prediction.rangeLow)}x
                  </span>{' '}
                  to{' '}
                  <span className="font-mono font-bold text-white tabular-nums">
                    {formatNumber(prediction.rangeHigh)}x
                  </span>
                </>
              )}
              .
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-white/[0.15]">
              <div>
                <div className="text-[11px] text-neutral-300">
                  Last odd (#{prediction.nextRoundNumber - 1})
                </div>
                <div className="mt-1 flex items-baseline gap-2">
                  <span
                    className={`font-mono text-2xl font-semibold tabular-nums tracking-tight ${lastColorTheme.textClass}`}
                  >
                    {formatNumber(prediction.lastValue)}x
                  </span>
                  <span className="text-xs text-neutral-300">{lastColor}</span>
                </div>
              </div>

              <div className="sm:pl-4 sm:border-l sm:border-white/[0.15]">
                <div className="text-[11px] text-neutral-300">
                  Prediction (All Methods)
                </div>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="font-mono text-3xl font-bold text-white tabular-nums tracking-tight">
                    {formatNumber(prediction.pointEstimate)}x
                  </span>
                  <span
                    className={`text-sm font-semibold ${predictedColorTheme.textClass}`}
                  >
                    {predictedColor}
                  </span>
                </div>
                <div className="font-mono text-[11px] text-neutral-300 tabular-nums">
                  {formatPercent(prediction.confidence)} model weight
                </div>
              </div>

              <div className="sm:pl-4 sm:border-l sm:border-white/[0.15]">
                <div className="text-[11px] text-neutral-300">
                  Estimated Range (From – To)
                </div>
                <div
                  className={`mt-1 font-mono text-xl sm:text-2xl font-bold tabular-nums ${
                    predictedColor === 'Pink'
                      ? 'text-pink-300'
                      : predictedColor === 'Purple'
                        ? 'text-purple-300'
                        : 'text-sky-300'
                  }`}
                >
                  {hasRangeSpread ? (
                    <>
                      <span className="text-neutral-300 text-xs font-sans font-normal mr-1">
                        from
                      </span>
                      {formatNumber(prediction.rangeLow)}x
                      <span className="text-neutral-300 text-xs font-sans font-normal mx-1.5">
                        to
                      </span>
                      {formatNumber(prediction.rangeHigh)}x
                    </>
                  ) : (
                    <span>{formatNumber(prediction.pointEstimate)}x</span>
                  )}
                </div>
                <div className="text-[10px] text-neutral-300">
                  Provably Fair SHA-512 RNG · probability band, not guaranteed
                </div>
              </div>
            </div>
          </div>

          {/* Inline Verify & Self-Correct Form */}
          {onRecordActual && learningEnabled && (
            <form
              onSubmit={handleSubmitActual}
              className="pt-3 border-t border-white/[0.15] flex flex-wrap items-center justify-between gap-2.5"
            >
              <label
                htmlFor="actual-outcome-input"
                className="text-xs text-neutral-300"
              >
                Log actual Round #{prediction.nextRoundNumber} to grade hit/miss:
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="actual-outcome-input"
                  type="text"
                  inputMode="decimal"
                  value={actualInput}
                  onChange={(e) => setActualInput(e.target.value)}
                  placeholder="e.g. 1.54"
                  className="w-28 bg-black/85 border border-white/[0.2] focus:border-neutral-400 rounded-lg px-2.5 py-1.5 font-mono text-xs text-white placeholder:text-neutral-300 tabular-nums focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400/40"
                />
                <button
                  type="submit"
                  disabled={!canRecord}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-white/[0.08] hover:bg-white/[0.15] disabled:opacity-40 disabled:pointer-events-none rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400"
                >
                  <CheckCircle2
                    className="w-3.5 h-3.5 text-neutral-300"
                    aria-hidden="true"
                  />
                  Check &amp; Learn
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Right: Aviator Color Pattern Analysis & Recent Color Tape */}
        <div className="lg:col-span-5 p-6 flex flex-col justify-between gap-4">
          {threeMethods ? (
            <>
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-neutral-200">
                    Aviator Color Odds (Next Round)
                  </span>
                  <span className="font-mono text-neutral-300 tabular-nums">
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
                          <span className="font-mono text-[11px] text-neutral-300">
                            {theme.rangeLabel}
                          </span>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          <div className="w-20 h-1.5 rounded-full bg-black/85 overflow-hidden hidden sm:block">
                            <div
                              style={{ width: `${Math.min(100, prob)}%` }}
                              className={`h-full rounded-full ${theme.barClass}`}
                            />
                          </div>
                          <span className="font-mono text-sm font-semibold text-white w-12 text-right tabular-nums">
                            {formatPercent(prob)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Recent Official Aviator Color Sequence (Newest Left) */}
              <div className="pt-3 border-t border-white/[0.15] space-y-2">
                <div className="flex items-center justify-between text-[11px] text-neutral-300">
                  <span>Recent Color Tape (newest first)</span>
                  <span className="font-mono text-neutral-300">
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
                    <span className="font-mono text-sm font-semibold text-white tabular-nums">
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
        <div className="border-t border-white/[0.15] bg-black/85 backdrop-blur-md px-6 py-5 space-y-3.5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-300">
                3-Method Analysis Comparison · Selecting Best Scenario
              </h3>
              <p className="text-xs text-neutral-300 mt-0.5">
                {threeMethods.selectionReason}
              </p>
            </div>
            <span className="text-[11px] font-mono text-neutral-300">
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
                      ? 'bg-[#121212] border-white/25'
                      : 'bg-black/75 backdrop-blur-md border-white/[0.15]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-neutral-200">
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
                      <span className="text-lg font-semibold text-white">
                        ~{formatNumber(method.pointEstimate)}x
                      </span>
                      <span
                        className={`text-xs font-semibold ${colorTheme.textClass}`}
                      >
                        {method.predictedColor}
                      </span>
                    </div>
                    <span className="text-xs text-neutral-300">
                      {formatPercent(method.confidence)}
                    </span>
                  </div>

                  <div className="mt-1 font-mono text-xs text-neutral-300 tabular-nums">
                    from {formatNumber(method.rangeLow)}x to{' '}
                    {formatNumber(method.rangeHigh)}x
                  </div>

                  <div className="mt-2.5 pt-2 border-t border-white/[0.15] flex items-center justify-between gap-2 text-[11px] font-mono text-neutral-300 tabular-nums">
                    <span>
                      Color hit:{' '}
                      <strong className="text-neutral-200">
                        {method.walkForwardAccuracyPct !== null
                          ? formatPercent(method.walkForwardAccuracyPct)
                          : '—'}
                      </strong>
                    </span>
                    <span>
                      Band hit:{' '}
                      <strong className="text-neutral-200">
                        {method.walkForwardRangeHitPct !== null
                          ? formatPercent(method.walkForwardRangeHitPct)
                          : '—'}
                      </strong>
                    </span>
                  </div>

                  <p className="mt-1.5 text-[11px] text-neutral-300 leading-snug">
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
        <div className="border-t border-white/[0.15] bg-black/85 backdrop-blur-md px-6 py-5 space-y-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-300">
                Aviator Pareto (97% RTP) Survival Odds &amp; Risk Discipline
              </h3>
              <p className="text-xs text-neutral-300 mt-1 leading-relaxed max-w-3xl">
                <span
                  className={
                    prediction.expertInsights.regime === 'low-cluster'
                      ? 'font-medium text-sky-300'
                      : prediction.expertInsights.regime === 'high-variance'
                        ? 'font-medium text-pink-300'
                        : 'font-medium text-purple-300'
                  }
                >
                  {prediction.expertInsights.regimeLabel}:
                </span>{' '}
                {prediction.expertInsights.regimeSummary}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-4 font-mono text-xs tabular-nums shrink-0">
              <div>
                <span className="text-neutral-300">Conservative target </span>
                <span className="font-semibold text-emerald-300">
                  {formatNumber(prediction.expertInsights.safeExitTarget)}x
                </span>
                <span className="text-neutral-300 ml-1">
                  ({formatPercent(prediction.expertInsights.safeExitSurvivalPct)})
                </span>
              </div>
              <div className="sm:pl-4 sm:border-l sm:border-white/[0.15]">
                <span className="text-neutral-300">Pareto median </span>
                <span className="font-semibold text-sky-300">
                  {formatNumber(prediction.expertInsights.balancedExitTarget)}x
                </span>
                <span className="text-neutral-300 ml-1">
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
                className="rounded-lg bg-black/75 backdrop-blur-md border border-white/[0.15] px-3 py-2.5 space-y-1"
              >
                <div className="flex items-baseline justify-between gap-1">
                  <span className="font-mono text-xs font-semibold text-white tabular-nums">
                    ≥ {formatNumber(target.multiplier)}x
                  </span>
                  <span className="text-[11px] text-neutral-300 truncate">
                    {target.label}
                  </span>
                </div>
                <div className="font-mono text-base font-semibold text-white tabular-nums">
                  {formatPercent(target.blendedPct)}
                </div>
                <div className="font-mono text-[11px] text-neutral-300 tabular-nums">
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

import React, { useMemo, useState } from 'react';
import {
  AVIATOR_COLOR_THEMES,
  classifyAviatorColor,
  formatNumber,
  formatPercent,
} from '../lib/analysis';
import { calculateProbabilityMetrics } from '../lib/simulator';

interface ProbabilityCalculatorViewProps {
  chronologicalValues: number[];
}

const PRESET_MULTIPLIERS = [1.2, 1.35, 1.5, 2.0, 3.0, 5.0, 10.0, 50.0];

export const ProbabilityCalculatorView: React.FC<
  ProbabilityCalculatorViewProps
> = ({ chronologicalValues }) => {
  const [targetInput, setTargetInput] = useState('2.00');
  const [streakInput, setStreakInput] = useState('5');

  const parsedTarget = Math.max(
    1.01,
    Number(targetInput.trim().replace(/[xX]$/, '')) || 2.0
  );
  const parsedStreak = Math.max(1, Math.min(200, Number(streakInput) || 5));

  const metrics = useMemo(
    () =>
      calculateProbabilityMetrics(
        parsedTarget,
        parsedStreak,
        chronologicalValues
      ),
    [parsedTarget, parsedStreak, chronologicalValues]
  );

  const referenceTable = useMemo(
    () =>
      [1.2, 1.5, 1.94, 2.0, 3.0, 5.0, 10.0, 25.0, 100.0].map((m) =>
        calculateProbabilityMetrics(m, parsedStreak, chronologicalValues)
      ),
    [parsedStreak, chronologicalValues]
  );

  const colorTheme = AVIATOR_COLOR_THEMES[classifyAviatorColor(parsedTarget)];

  return (
    <div className="space-y-6">
      <section className="bg-[#0D0D0D] border border-white/[0.08] rounded-xl p-6 space-y-5">
        <div>
          <h2 className="text-base font-semibold text-white">
            Exact Crash Probability Calculator (97% RTP Pareto vs. Empirical History)
          </h2>
          <p className="text-xs text-neutral-400 mt-0.5">
            Calculates exact survival probability P(Crash ≥ m) = 0.97 / m alongside your stored SQLite history and Empirical-Bayes blended odds. Statistical odds never predict an individual round.
          </p>
        </div>

        {/* Inputs & Presets */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-2">
            <label
              htmlFor="prob-target-input"
              className="block text-xs font-medium text-neutral-300"
            >
              Target Multiplier (m)
            </label>
            <input
              id="prob-target-input"
              type="text"
              inputMode="decimal"
              value={targetInput}
              onChange={(e) => setTargetInput(e.target.value)}
              className="w-full h-11 bg-[#000000] border border-white/[0.1] focus:border-neutral-400 rounded-lg px-3.5 font-mono text-sm text-white tabular-nums focus:outline-none"
            />
            <div className="flex flex-wrap gap-1.5">
              {PRESET_MULTIPLIERS.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setTargetInput(m.toFixed(2))}
                  className={`px-2.5 py-1 rounded-md text-xs font-mono tabular-nums border transition-colors cursor-pointer ${
                    Math.abs(parsedTarget - m) < 0.005
                      ? 'bg-white/[0.12] border-white/25 text-white'
                      : 'bg-[#000000] border-white/[0.08] text-neutral-400 hover:text-neutral-200'
                  }`}
                >
                  {m}x
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <label
              htmlFor="prob-streak-input"
              className="block text-xs font-medium text-neutral-300"
            >
              Consecutive Rounds Window (k)
            </label>
            <input
              id="prob-streak-input"
              type="number"
              min={1}
              max={200}
              value={streakInput}
              onChange={(e) => setStreakInput(e.target.value)}
              className="w-full h-11 bg-[#000000] border border-white/[0.1] focus:border-neutral-400 rounded-lg px-3.5 font-mono text-sm text-white tabular-nums focus:outline-none"
            />
            <p className="text-[11px] text-neutral-400">
              Computes exact probability of losing {parsedStreak} rounds in a row or seeing ≥ 1 hit within {parsedStreak} rounds.
            </p>
          </div>
        </div>

        {/* KPI Results */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-2">
          <div className="rounded-lg bg-[#000000] border border-white/[0.07] p-4 space-y-1">
            <div className="text-xs text-neutral-400">
              Exact 97% RTP Survival
            </div>
            <div className={`font-mono text-2xl font-semibold tabular-nums ${colorTheme.textClass}`}>
              {formatPercent(metrics.theoreticalSurvivalPct)}
            </div>
            <div className="font-mono text-[11px] text-neutral-400 tabular-nums">
              Bust risk: {formatPercent(metrics.theoreticalBustPct)}
            </div>
          </div>

          <div className="rounded-lg bg-[#000000] border border-white/[0.07] p-4 space-y-1">
            <div className="text-xs text-neutral-400">
              Your SQLite Empirical Rate
            </div>
            <div className="font-mono text-2xl font-semibold text-white tabular-nums">
              {metrics.empiricalSurvivalPct !== null
                ? formatPercent(metrics.empiricalSurvivalPct)
                : '—'}
            </div>
            <div className="font-mono text-[11px] text-neutral-400 tabular-nums">
              {metrics.empiricalHits} / {metrics.empiricalTotal} stored rounds · Blended{' '}
              {formatPercent(metrics.blendedSurvivalPct)}
            </div>
          </div>

          <div className="rounded-lg bg-[#000000] border border-white/[0.07] p-4 space-y-1">
            <div className="text-xs text-neutral-400">
              {parsedStreak} Consecutive Misses
            </div>
            <div className="font-mono text-2xl font-semibold text-red-300 tabular-nums">
              {formatPercent(metrics.probAllMissesPct)}
            </div>
            <div className="font-mono text-[11px] text-neutral-400 tabular-nums">
              ≥ 1 hit in {parsedStreak} rounds: {formatPercent(metrics.probAtLeastOneHitPct)}
            </div>
          </div>

          <div className="rounded-lg bg-[#000000] border border-white/[0.07] p-4 space-y-1">
            <div className="text-xs text-neutral-400">
              Expected Value / Avg Wait
            </div>
            <div className="font-mono text-2xl font-semibold text-red-300 tabular-nums">
              -{metrics.houseEdgePct.toFixed(1)}%
            </div>
            <div className="font-mono text-[11px] text-neutral-400 tabular-nums">
              ~{metrics.expectedRoundsPerHit.toFixed(1)} rounds per hit
            </div>
          </div>
        </div>
      </section>

      {/* Reference Probability Matrix */}
      <section className="bg-[#0D0D0D] border border-white/[0.08] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-white/[0.08]">
          <h3 className="text-sm font-semibold text-white">
            Multiplier Reference Table (Theoretical vs. Observed SQLite History)
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-white/[0.08] bg-[#070707] text-[11px] text-neutral-400">
                <th className="py-2.5 px-4">Target</th>
                <th className="py-2.5 px-4">97% RTP Theory</th>
                <th className="py-2.5 px-4">Observed History</th>
                <th className="py-2.5 px-4">Blended Estimate</th>
                <th className="py-2.5 px-4">Avg Rounds / Hit</th>
                <th className="py-2.5 px-4 text-right">
                  {parsedStreak}-Miss Streak Risk
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05] text-xs font-mono tabular-nums">
              {referenceTable.map((row) => {
                const cTheme =
                  AVIATOR_COLOR_THEMES[
                    classifyAviatorColor(row.targetMultiplier)
                  ];
                return (
                  <tr key={row.targetMultiplier} className="hover:bg-white/[0.02]">
                    <td className={`py-2.5 px-4 font-semibold ${cTheme.textClass}`}>
                      ≥ {formatNumber(row.targetMultiplier)}x
                    </td>
                    <td className="py-2.5 px-4 text-neutral-200">
                      {formatPercent(row.theoreticalSurvivalPct)}
                    </td>
                    <td className="py-2.5 px-4 text-neutral-300">
                      {row.empiricalSurvivalPct !== null
                        ? `${formatPercent(row.empiricalSurvivalPct)} (${row.empiricalHits}/${row.empiricalTotal})`
                        : '—'}
                    </td>
                    <td className="py-2.5 px-4 text-white font-semibold">
                      {formatPercent(row.blendedSurvivalPct)}
                    </td>
                    <td className="py-2.5 px-4 text-neutral-400">
                      {row.expectedRoundsPerHit.toFixed(1)}
                    </td>
                    <td className="py-2.5 px-4 text-right text-red-300">
                      {formatPercent(row.probAllMissesPct)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};

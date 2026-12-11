import React, { useMemo } from 'react';
import { AlertTriangle, CheckCircle2, Info, ShieldAlert } from 'lucide-react';
import {
  AVIATOR_COLOR_ORDER,
  AVIATOR_COLOR_THEMES,
  formatNumber,
  formatPercent,
} from '../lib/analysis';
import { evaluateModelsAndAnomalies } from '../lib/aiEvaluation';
import { AdaptiveMemoryStore, CalibrationState } from '../lib/learning';
import { AdaptiveMemoryPanel } from './AdaptiveMemoryPanel';

interface AiAnalysisViewProps {
  chronologicalValues: number[];
  memoryStore: AdaptiveMemoryStore;
  calibration: CalibrationState;
  backgroundRoundCount: number;
  onToggleLearning: (enabled: boolean) => void;
  onClearMemory: () => void;
}

export const AiAnalysisView: React.FC<AiAnalysisViewProps> = ({
  chronologicalValues,
  memoryStore,
  calibration,
  backgroundRoundCount,
  onToggleLearning,
  onClearMemory,
}) => {
  const report = useMemo(
    () => evaluateModelsAndAnomalies(chronologicalValues),
    [chronologicalValues]
  );

  const statusMeta = (status: 'nominal' | 'watch' | 'anomaly') => {
    if (status === 'anomaly') {
      return {
        label: 'Anomaly',
        icon: ShieldAlert,
        textClass: 'text-red-400',
        borderClass: 'border-red-500/30',
        bgClass: 'bg-red-500/5',
      };
    }
    if (status === 'watch') {
      return {
        label: 'Watch',
        icon: AlertTriangle,
        textClass: 'text-amber-300',
        borderClass: 'border-amber-500/30',
        bgClass: 'bg-amber-500/5',
      };
    }
    return {
      label: 'Nominal',
      icon: CheckCircle2,
      textClass: 'text-emerald-400',
      borderClass: 'border-white/[0.15]',
      bgClass: 'bg-black/85',
    };
  };

  return (
    <div className="space-y-6">
      {/* Statistical Honesty & Methodology Notice */}
      <div className="rounded-xl bg-black/75 backdrop-blur-md border border-white/[0.15] px-5 py-4 flex items-start gap-3">
        <Info className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
        <div className="text-xs text-neutral-300 leading-relaxed space-y-1">
          <p className="font-medium text-white">
            Out-of-Sample Model Evaluation vs. 97% RTP Mathematical Baseline
          </p>
          <p className="text-neutral-300">
            Every model below is scored strictly out-of-sample (prequential walk-forward): it predicts round{' '}
            <span className="font-mono text-neutral-300">t</span> using only rounds{' '}
            <span className="font-mono text-neutral-300">1…t-1</span> before observing the outcome. Statistical estimates measure historical distribution fit and cannot guarantee future Provably Fair crashes.
          </p>
        </div>
      </div>

      {/* Out-of-Sample Model Benchmark Table */}
      <section className="bg-black/75 backdrop-blur-md border border-white/[0.15] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-white/[0.15] flex flex-wrap items-baseline justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white">
              Model Benchmark (Out-of-Sample Scoring)
            </h2>
            <p className="text-xs text-neutral-300 mt-0.5">
              {report.baselineComparisonSummary}
            </p>
          </div>
          <span className="font-mono text-xs text-neutral-300 tabular-nums shrink-0">
            {report.evaluatedSteps} out-of-sample steps · {report.totalRounds} total rounds
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-white/[0.15] bg-black/85 backdrop-blur-md text-[11px] font-medium text-neutral-300">
                <th className="py-2.5 px-4">Model</th>
                <th className="py-2.5 px-4">Role</th>
                <th className="py-2.5 px-4 text-right">Brier Score</th>
                <th className="py-2.5 px-4 text-right">Log Loss</th>
                <th className="py-2.5 px-4 text-right">Color Hit</th>
                <th className="py-2.5 px-4 text-right">Band Hit</th>
                <th className="py-2.5 px-4 text-right">Skill vs RTP</th>
                <th className="py-2.5 px-4">Verdict</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05] text-xs font-mono tabular-nums">
              {report.models.map((m) => {
                const isBest = report.hasEnoughData && m.id === report.bestModelId;
                const skillClass =
                  m.id === 'pareto-baseline'
                    ? 'text-neutral-300'
                    : m.skillVsBaselinePct > 1
                      ? 'text-emerald-400'
                      : m.skillVsBaselinePct < -1
                        ? 'text-red-400'
                        : 'text-neutral-300';

                return (
                  <tr
                    key={m.id}
                    className={
                      isBest ? 'bg-white/[0.03]' : 'hover:bg-white/[0.02]'
                    }
                  >
                    <td className="py-3 px-4 font-sans">
                      <div className="font-medium text-white flex items-center gap-2">
                        <span>{m.name}</span>
                        {isBest && (
                          <span className="text-[10px] font-mono text-emerald-400 uppercase tracking-wider">
                            Lowest Error
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-sans text-neutral-300 whitespace-nowrap">
                      {m.role}
                    </td>
                    <td className="py-3 px-4 text-right text-white font-semibold">
                      {report.evaluatedSteps > 0 ? m.brierScore.toFixed(3) : '—'}
                    </td>
                    <td className="py-3 px-4 text-right text-neutral-300">
                      {report.evaluatedSteps > 0 ? m.logLoss.toFixed(3) : '—'}
                    </td>
                    <td className="py-3 px-4 text-right text-neutral-200">
                      {report.evaluatedSteps > 0
                        ? formatPercent(m.colorHitRatePct)
                        : '—'}
                    </td>
                    <td className="py-3 px-4 text-right text-neutral-300">
                      {report.evaluatedSteps > 0
                        ? formatPercent(m.bandHitRatePct)
                        : '—'}
                    </td>
                    <td className={`py-3 px-4 text-right font-semibold ${skillClass}`}>
                      {m.id === 'pareto-baseline'
                        ? '0.0%'
                        : report.evaluatedSteps > 0
                          ? `${m.skillVsBaselinePct >= 0 ? '+' : ''}${m.skillVsBaselinePct.toFixed(1)}%`
                          : '—'}
                    </td>
                    <td className="py-3 px-4 font-sans text-neutral-300 min-w-[200px]">
                      {m.verdict}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Observed vs Theoretical Color Distribution Bar */}
        <div className="px-6 py-4 border-t border-white/[0.15] bg-black/85 backdrop-blur-md grid grid-cols-1 md:grid-cols-3 gap-4">
          {AVIATOR_COLOR_ORDER.map((color) => {
            const theme = AVIATOR_COLOR_THEMES[color];
            const obs = report.observedColorRates[color];
            const theo = report.theoreticalColorRates[color];
            const delta = obs - theo;
            return (
              <div key={color} className="space-y-1.5">
                <div className="flex items-baseline justify-between text-xs">
                  <span className={`font-medium ${theme.textClass}`}>
                    {color} ({theme.rangeLabel})
                  </span>
                  <span className="font-mono text-neutral-200 tabular-nums">
                    {formatPercent(obs)}{' '}
                    <span className="text-neutral-300">
                      vs {formatPercent(theo)} ({delta >= 0 ? '+' : ''}
                      {delta.toFixed(1)}pp)
                    </span>
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-black/85 overflow-hidden relative">
                  <div
                    style={{ width: `${Math.min(100, Math.max(0, obs))}%` }}
                    className={`h-full rounded-full ${theme.barClass}`}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Statistical Anomaly Detection Suite */}
      <section className="bg-black/75 backdrop-blur-md border border-white/[0.15] rounded-xl p-6 space-y-5">
        <div>
          <h2 className="text-base font-semibold text-white">
            Statistical Anomaly &amp; Randomness Diagnostics
          </h2>
          <p className="text-xs text-neutral-300 mt-0.5">
            Tests whether your stored round history exhibits unusual variance, streak clustering, or heavy-tail droughts relative to an independent 97% RTP process.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {report.anomalies.map((item) => {
            const meta = statusMeta(item.status);
            const Icon = meta.icon;
            return (
              <div
                key={item.id}
                className={`rounded-lg border p-4 space-y-2 ${meta.bgClass} ${meta.borderClass}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Icon className={`w-4 h-4 shrink-0 ${meta.textClass}`} />
                    <h3 className="text-xs font-semibold text-white">
                      {item.title}
                    </h3>
                  </div>
                  <span
                    className={`font-mono text-[11px] font-semibold shrink-0 ${meta.textClass}`}
                  >
                    {meta.label}
                  </span>
                </div>
                <div className="font-mono text-xs text-neutral-200 tabular-nums">
                  {item.statisticLabel}
                  {item.pValueApprox !== null && (
                    <span className="text-neutral-300 ml-2">
                      · p ≈ {item.pValueApprox < 0.001 ? '<0.001' : item.pValueApprox.toFixed(3)}
                    </span>
                  )}
                </div>
                <p className="text-xs text-neutral-300 leading-relaxed">
                  {item.summary}
                </p>
              </div>
            );
          })}
        </div>

        {/* Flagged Extreme Rounds / Streaks */}
        <div className="pt-2 space-y-2.5">
          <h3 className="text-xs font-semibold text-neutral-300">
            Flagged Extreme Rounds &amp; Bust Streaks ({report.flaggedRounds.length})
          </h3>
          {report.flaggedRounds.length === 0 ? (
            <div className="rounded-lg bg-black/85 border border-white/[0.15] px-4 py-3 text-xs text-neutral-300">
              No extreme tail multipliers (≥ 50x) or 7+ consecutive Blue bust clusters detected in the active sequence.
            </div>
          ) : (
            <div className="divide-y divide-white/[0.06] rounded-lg bg-black/85 border border-white/[0.15] overflow-hidden">
              {report.flaggedRounds.map((flag, i) => {
                const cTheme = AVIATOR_COLOR_THEMES[flag.color];
                return (
                  <div
                    key={`${flag.roundIndex}-${i}`}
                    className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="flex items-center gap-3 font-mono tabular-nums">
                      <span className="text-neutral-300">
                        Round #{flag.roundIndex}
                      </span>
                      <span className={`font-semibold ${cTheme.textClass}`}>
                        {formatNumber(flag.value)}x
                      </span>
                      <span className="font-sans text-neutral-300">
                        {flag.reason}
                      </span>
                    </div>
                    <span
                      className={`font-mono text-[11px] font-semibold ${
                        flag.severity === 'anomaly'
                          ? 'text-red-400'
                          : 'text-amber-300'
                      }`}
                    >
                      {flag.severity === 'anomaly' ? 'High Variance' : 'Notable'}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Preserved Background Memory & Adaptive Ensemble Weights Panel */}
      <AdaptiveMemoryPanel
        store={memoryStore}
        calibration={calibration}
        backgroundRoundCount={backgroundRoundCount}
        onToggleEnabled={onToggleLearning}
        onClearMemory={onClearMemory}
      />
    </div>
  );
};

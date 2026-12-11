import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Download,
  FlaskConical,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { formatNumber } from '../lib/analysis';
import { StoredFairnessAuditRecord } from '../lib/fairness';
import { StoredRoundRow } from '../lib/sqliteDb';
import {
  STANDARD_THRESHOLDS,
  TheoreticalDistributionId,
  computeFairnessMathSummary,
} from '../lib/scientific/fairnessMath';
import {
  SampleWindowOption,
  analyzeHistoricalSequence,
} from '../lib/scientific/historicalAnalyzer';
import { runRandomnessTestSuite } from '../lib/scientific/randomnessTests';
import { runBayesianEngine } from '../lib/scientific/bayesianEngine';
import { runCombinedPredictionAndBacktest } from '../lib/scientific/combinedBacktest';
import {
  ScientificAnalysisSettings,
  loadScientificSettings,
  saveScientificSettings,
} from '../lib/scientific/settingsStore';
import { generateSyntheticCrashDataset } from '../lib/scientific/syntheticGenerator';

interface ScientificLabViewProps {
  actualValues: number[];
  isSampleData: boolean;
  sqliteRows: StoredRoundRow[];
  fairnessAuditLog: StoredFairnessAuditRecord[];
  onOpenFairnessChecker: () => void;
  onExportCsv: () => void;
}

const WINDOW_OPTIONS: SampleWindowOption[] = [50, 100, 500, 1000, 'all'];
const ALPHA_PRESETS = [10, 25, 50, 100, 250];

function pct(prob: number, digits = 1): string {
  return `${(prob * 100).toFixed(digits)}%`;
}

export const ScientificLabView: React.FC<ScientificLabViewProps> = ({
  actualValues,
  isSampleData,
  sqliteRows,
  fairnessAuditLog,
  onOpenFairnessChecker,
  onExportCsv,
}) => {
  const [settings, setSettings] = useState<ScientificAnalysisSettings>(() =>
    loadScientificSettings()
  );
  const [customThresholdInput, setCustomThresholdInput] = useState<string>(() =>
    String(loadScientificSettings().customThreshold)
  );

  // Clearly isolated Synthetic Benchmark mode (NEVER modifies actual user data)
  const [useSimulated, setUseSimulated] = useState<boolean>(false);
  const [simSeed, setSimSeed] = useState<number>(20261210);
  const [simCount, setSimCount] = useState<number>(500);

  const updateSettings = (patch: Partial<ScientificAnalysisSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveScientificSettings(next);
      return next;
    });
  };

  const syntheticDataset = useMemo(
    () =>
      useSimulated
        ? generateSyntheticCrashDataset({
            count: simCount,
            houseEdgePct: settings.houseEdgePct,
            distribution: settings.distribution,
            seed: simSeed,
          })
        : null,
    [useSimulated, simCount, settings.houseEdgePct, settings.distribution, simSeed]
  );

  // Active series: actual recorded rounds by default, or clearly labeled simulated series
  const activeSeries = syntheticDataset ? syntheticDataset.values : actualValues;
  const activeSqliteRows = useSimulated ? undefined : sqliteRows;

  const activeThresholds = useMemo(() => {
    const list = [...STANDARD_THRESHOLDS];
    if (
      Number.isFinite(settings.customThreshold) &&
      settings.customThreshold >= 1.01
    ) {
      list.push(settings.customThreshold);
    }
    return list;
  }, [settings.customThreshold]);

  // Module 1: Fairness Mathematics Engine
  const fairnessMath = useMemo(
    () =>
      computeFairnessMathSummary({
        distribution: settings.distribution,
        houseEdgePct: settings.houseEdgePct,
        thresholds: activeThresholds,
      }),
    [settings.distribution, settings.houseEdgePct, activeThresholds]
  );

  // Module 2: Historical Sequence Analyzer
  const historical = useMemo(
    () =>
      analyzeHistoricalSequence(
        activeSeries,
        activeThresholds,
        settings.windowOption,
        activeSqliteRows
      ),
    [activeSeries, activeThresholds, settings.windowOption, activeSqliteRows]
  );

  // Extract window slice used by Modules 3, 4, 5, 6
  const windowedValues = useMemo(() => {
    const valid = activeSeries.filter(
      (v) => typeof v === 'number' && Number.isFinite(v) && v >= 1.0 && v <= 1000000
    );
    return settings.windowOption === 'all'
      ? valid
      : valid.slice(-Math.min(settings.windowOption, valid.length));
  }, [activeSeries, settings.windowOption]);

  // Module 3: Randomness & Independence Testing
  const randomness = useMemo(
    () =>
      runRandomnessTestSuite(
        windowedValues,
        settings.houseEdgePct,
        settings.distribution
      ),
    [windowedValues, settings.houseEdgePct, settings.distribution]
  );

  // Module 4: Bayesian Probability Engine
  const bayesian = useMemo(
    () =>
      runBayesianEngine(
        windowedValues,
        activeThresholds,
        settings.houseEdgePct,
        settings.distribution,
        settings.priorAlpha
      ),
    [
      windowedValues,
      activeThresholds,
      settings.houseEdgePct,
      settings.distribution,
      settings.priorAlpha,
    ]
  );

  // Modules 5 & 6: Combined Prediction Engine + Chronological & Rolling Backtest
  const combined = useMemo(
    () =>
      runCombinedPredictionAndBacktest(
        windowedValues,
        activeThresholds,
        settings.houseEdgePct,
        settings.distribution,
        settings.priorAlpha
      ),
    [
      windowedValues,
      activeThresholds,
      settings.houseEdgePct,
      settings.distribution,
      settings.priorAlpha,
    ]
  );

  return (
    <div className="space-y-6">
      {/* Simulated / Sample Data Clarity Banner */}
      {useSimulated && syntheticDataset ? (
        <div className="rounded-xl bg-amber-500/12 border border-amber-500/35 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-amber-100">
            <FlaskConical className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              <strong>SIMULATED BENCHMARK ACTIVE:</strong> {syntheticDataset.label}. Your actual recorded SQLite data ({actualValues.length} rounds) is untouched.
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setSimSeed((s) => s + 1)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-amber-100 bg-white/[0.08] hover:bg-white/[0.15] rounded-lg cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              New Seed
            </button>
            <button
              type="button"
              onClick={() => setUseSimulated(false)}
              className="px-3 py-1.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-500 rounded-lg cursor-pointer"
            >
              Return to Actual Data
            </button>
          </div>
        </div>
      ) : isSampleData ? (
        <div className="rounded-xl bg-sky-500/10 border border-sky-500/25 px-4 py-2.5 text-xs text-sky-200">
          Currently inspecting the initial sample preview sequence ({actualValues.length} rounds). Record or upload your real rounds on Dashboard / Add Results to analyze live history.
        </div>
      ) : null}

      {/* Configuration & Dataset Controls (Persisted Locally) */}
      <section className="bg-black/75 backdrop-blur-md border border-white/[0.15] rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white">
              Model Configuration &amp; Sample Window
            </h2>
            <p className="text-xs text-neutral-300 mt-0.5">
              All parameters persist locally offline. Theoretical fairness models are explicitly separated from provider-verified cryptographic checks.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div
              className="inline-flex items-center p-0.5 bg-black/85 border border-white/[0.15] rounded-lg"
              role="group"
              aria-label="Dataset source"
            >
              <button
                type="button"
                onClick={() => setUseSimulated(false)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  !useSimulated
                    ? 'bg-white/[0.12] text-white'
                    : 'text-neutral-300 hover:text-neutral-200'
                }`}
              >
                Actual Data ({actualValues.length})
              </button>
              <button
                type="button"
                onClick={() => setUseSimulated(true)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  useSimulated
                    ? 'bg-amber-400/20 text-amber-200'
                    : 'text-neutral-300 hover:text-neutral-200'
                }`}
              >
                Synthetic Test ({simCount})
              </button>
            </div>
            <button
              type="button"
              onClick={onExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-neutral-200 bg-black/85 hover:bg-white/[0.08] border border-white/[0.15] rounded-lg cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-neutral-300" />
              Export CSV
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-1">
          <label className="space-y-1.5 block">
            <span className="text-xs text-neutral-300">Theoretical Model</span>
            <select
              value={settings.distribution}
              onChange={(e) =>
                updateSettings({
                  distribution: e.target.value as TheoreticalDistributionId,
                })
              }
              className="w-full h-10 bg-black/85 border border-white/[0.2] rounded-lg px-2.5 text-xs text-white focus:outline-none focus:border-neutral-400"
            >
              <option value="pareto-house-edge">Pareto House-Edge</option>
              <option value="instant-bust-pareto">Instant-Bust + Pareto</option>
              <option value="shifted-exponential-ref">
                Shifted Exponential (Ref)
              </option>
            </select>
          </label>

          <label className="space-y-1.5 block">
            <span className="text-xs text-neutral-300">
              House Edge % ({(100 - settings.houseEdgePct).toFixed(1)}% RTP)
            </span>
            <input
              type="number"
              min={0}
              max={10}
              step={0.5}
              value={settings.houseEdgePct}
              onChange={(e) =>
                updateSettings({
                  houseEdgePct: Number(e.target.value),
                })
              }
              className="w-full h-10 bg-black/85 border border-white/[0.2] rounded-lg px-3 font-mono text-xs text-white tabular-nums focus:outline-none focus:border-neutral-400"
            />
          </label>

          <label className="space-y-1.5 block">
            <span className="text-xs text-neutral-300">
              Bayesian Prior Strength (α)
            </span>
            <div className="flex items-center gap-1">
              {ALPHA_PRESETS.map((a) => (
                <button
                  key={a}
                  type="button"
                  onClick={() => updateSettings({ priorAlpha: a })}
                  className={`flex-1 h-10 rounded-lg font-mono text-xs tabular-nums border transition-colors cursor-pointer ${
                    settings.priorAlpha === a
                      ? 'bg-white/[0.12] border-white/25 text-white font-semibold'
                      : 'bg-black/85 border-white/[0.15] text-neutral-300 hover:text-neutral-200'
                  }`}
                >
                  {a}
                </button>
              ))}
            </div>
          </label>

          <label className="space-y-1.5 block">
            <span className="text-xs text-neutral-300">Custom Threshold (x)</span>
            <input
              type="text"
              inputMode="decimal"
              value={customThresholdInput}
              onChange={(e) => {
                setCustomThresholdInput(e.target.value);
                const val = Number(e.target.value.trim().replace(/[xX]$/, ''));
                if (Number.isFinite(val) && val >= 1.01 && val <= 1000) {
                  updateSettings({ customThreshold: Number(val.toFixed(2)) });
                }
              }}
              placeholder="e.g. 2.50"
              className="w-full h-10 bg-black/85 border border-white/[0.2] rounded-lg px-3 font-mono text-xs text-white tabular-nums focus:outline-none focus:border-neutral-400"
            />
          </label>

          <div className="space-y-1.5">
            <span className="text-xs text-neutral-300 block">
              Sample Window {useSimulated ? '(Sim Count)' : '(Rounds)'}
            </span>
            {useSimulated ? (
              <div className="flex items-center gap-1">
                {[100, 500, 1000].map((cnt) => (
                  <button
                    key={cnt}
                    type="button"
                    onClick={() => setSimCount(cnt)}
                    className={`flex-1 h-10 rounded-lg font-mono text-xs tabular-nums border cursor-pointer ${
                      simCount === cnt
                        ? 'bg-amber-400/20 border-amber-400/40 text-amber-200 font-semibold'
                        : 'bg-black/85 border-white/[0.15] text-neutral-300 hover:text-neutral-200'
                    }`}
                  >
                    {cnt}
                  </button>
                ))}
              </div>
            ) : (
              <div className="flex items-center gap-1">
                {WINDOW_OPTIONS.map((w) => (
                  <button
                    key={String(w)}
                    type="button"
                    onClick={() => updateSettings({ windowOption: w })}
                    className={`flex-1 h-10 rounded-lg font-mono text-[11px] tabular-nums border cursor-pointer ${
                      settings.windowOption === w
                        ? 'bg-white/[0.12] border-white/25 text-white font-semibold'
                        : 'bg-black/85 border-white/[0.15] text-neutral-300 hover:text-neutral-200'
                    }`}
                  >
                    {w === 'all' ? 'All' : w}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Module 5 & 4: Combined Next-Round Threshold Probability Estimates */}
      <section className="bg-black/75 backdrop-blur-md border border-white/[0.15] rounded-xl overflow-hidden">
        <div className="p-5 border-b border-white/[0.15] flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-white">
              Combined Next-Round Threshold Probability Estimates
            </h2>
            <p className="text-xs text-neutral-300 max-w-3xl">
              {combined.methodologyNote}
            </p>
          </div>
          <div className="font-mono text-xs tabular-nums text-right space-y-0.5 shrink-0">
            <div className="text-neutral-300">
              Validation Weight:{' '}
              <strong
                className={
                  combined.selectedHistoricalWeightW === 0
                    ? 'text-amber-300'
                    : 'text-emerald-300'
                }
              >
                w = {combined.selectedHistoricalWeightW.toFixed(2)}
              </strong>
            </div>
            <div className="text-neutral-300">
              Sample Quality: <span className="text-neutral-200">{combined.sampleQuality}</span> (n = {combined.totalValidRounds})
            </div>
          </div>
        </div>

        <div className="px-5 py-3 bg-black/85 backdrop-blur-md border-b border-white/[0.15] text-xs text-neutral-300 space-y-1">
          <div>{combined.validationReason}</div>
          <div className="text-[11px] text-neutral-300">{bayesian.shortSequenceNote}</div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-white/[0.15] text-[11px] font-medium text-neutral-300">
                <th className="py-3 px-5">Threshold</th>
                <th className="py-3 px-3 text-right">Observed (k/n)</th>
                <th className="py-3 px-3 text-right">Theoretical p₀</th>
                <th className="py-3 px-3 text-right">Bayesian P_hist</th>
                <th className="py-3 px-3 text-right">Combined P_comb</th>
                <th className="py-3 px-3 text-right">95% Credible Band</th>
                <th className="py-3 px-5 text-right">Combined EV</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06] font-mono text-xs tabular-nums">
              {combined.thresholdPredictions.map((row) => (
                <tr key={row.threshold} className="hover:bg-white/[0.02]">
                  <td className="py-3 px-5 font-semibold text-white">
                    ≥ {formatNumber(row.threshold)}x
                  </td>
                  <td className="py-3 px-3 text-right text-neutral-300">
                    {row.hitsK}/{row.sampleN}{' '}
                    {row.sampleN > 0 ? `(${pct(row.hitsK / row.sampleN)})` : ''}
                  </td>
                  <td className="py-3 px-3 text-right text-neutral-300">
                    {pct(row.theoreticalP0)}
                  </td>
                  <td className="py-3 px-3 text-right text-sky-300">
                    {pct(row.bayesianPHist)}
                  </td>
                  <td className="py-3 px-3 text-right font-bold text-white">
                    {pct(row.combinedProbability)}
                  </td>
                  <td className="py-3 px-3 text-right text-neutral-300">
                    {pct(row.credibleLow95)} – {pct(row.credibleHigh95)}
                  </td>
                  <td
                    className={`py-3 px-5 text-right font-medium ${
                      row.expectedValueCombinedPct >= 0
                        ? 'text-emerald-300'
                        : 'text-red-300'
                    }`}
                  >
                    {row.expectedValueCombinedPct >= 0 ? '+' : ''}
                    {row.expectedValueCombinedPct.toFixed(2)}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Module 6: Chronological Train / Validation / Test & Rolling Backtesting */}
      <section className="bg-black/75 backdrop-blur-md border border-white/[0.15] rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white">
              Chronological Out-of-Sample Backtesting
            </h2>
            <p className="text-xs text-neutral-300 mt-0.5">
              Strict 50% Train / 25% Validation / 25% Test chronological split with zero future-data leakage. Lower Brier Score, Log Loss, and Calibration Error (ECE) are better.
            </p>
          </div>
          <span className="font-mono text-xs text-neutral-300 tabular-nums">
            {combined.hasSufficientSplitData
              ? `Train ${combined.trainCount} · Val ${combined.validationCount} · Test ${combined.testCount}`
              : `Need ≥ 60 valid rounds (have ${combined.totalValidRounds})`}
          </span>
        </div>

        <div
          className={`rounded-lg px-4 py-3 border text-xs ${
            combined.historicalImprovesPredictions
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
              : 'bg-black/85 border-white/[0.15] text-neutral-200'
          }`}
        >
          {combined.verdictSummary}
        </div>

        {combined.hasSufficientSplitData && combined.testMetrics && combined.validationMetrics && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Test Split Metrics Table */}
            <div className="rounded-lg bg-black/85 border border-white/[0.15] overflow-hidden">
              <div className="px-4 py-2.5 border-b border-white/[0.15] text-xs font-semibold text-neutral-200">
                Untouched Test Split ({combined.testMetrics.steps} rounds)
              </div>
              <table className="w-full text-left border-collapse font-mono text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-white/[0.15] text-[11px] text-neutral-300">
                    <th className="py-2 px-4">Model</th>
                    <th className="py-2 px-3 text-right">Brier</th>
                    <th className="py-2 px-3 text-right">Log Loss</th>
                    <th className="py-2 px-4 text-right">ECE</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  <tr>
                    <td className="py-2.5 px-4 font-sans text-neutral-200">
                      Theoretical Baseline (p₀)
                    </td>
                    <td className="py-2.5 px-3 text-right text-white">
                      {combined.testMetrics.baselineBrier.toFixed(4)}
                    </td>
                    <td className="py-2.5 px-3 text-right text-white">
                      {combined.testMetrics.baselineLogLoss.toFixed(4)}
                    </td>
                    <td className="py-2.5 px-4 text-right text-neutral-300">
                      {(combined.testMetrics.baselineCalibrationError * 100).toFixed(2)}%
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-4 font-sans text-neutral-300">
                      Bayesian Historical (w = 1)
                    </td>
                    <td className="py-2.5 px-3 text-right text-neutral-300">
                      {combined.testMetrics.historicalBrier.toFixed(4)}
                    </td>
                    <td className="py-2.5 px-3 text-right text-neutral-300">
                      {combined.testMetrics.historicalLogLoss.toFixed(4)}
                    </td>
                    <td className="py-2.5 px-4 text-right text-neutral-300">—</td>
                  </tr>
                  <tr className="bg-white/[0.02]">
                    <td className="py-2.5 px-4 font-sans font-semibold text-white">
                      Combined (w = {combined.selectedHistoricalWeightW.toFixed(2)})
                    </td>
                    <td className="py-2.5 px-3 text-right font-semibold text-sky-300">
                      {combined.testMetrics.combinedBrier.toFixed(4)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-semibold text-sky-300">
                      {combined.testMetrics.combinedLogLoss.toFixed(4)}
                    </td>
                    <td className="py-2.5 px-4 text-right text-sky-300">
                      {(combined.testMetrics.combinedCalibrationError * 100).toFixed(2)}%
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Rolling-Window Evaluation */}
            <div className="rounded-lg bg-black/85 border border-white/[0.15] overflow-hidden">
              <div className="px-4 py-2.5 border-b border-white/[0.15] text-xs font-semibold text-neutral-200">
                Rolling-Window Evaluation (Post-Train)
              </div>
              <table className="w-full text-left border-collapse font-mono text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-white/[0.15] text-[11px] text-neutral-300">
                    <th className="py-2 px-4">Rounds</th>
                    <th className="py-2 px-3 text-right">Base Brier</th>
                    <th className="py-2 px-3 text-right">Comb Brier</th>
                    <th className="py-2 px-4 text-right">Δ Brier</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {combined.rollingWindows.map((rw) => (
                    <tr key={rw.windowLabel}>
                      <td className="py-2.5 px-4 text-neutral-300">
                        #{rw.startRound}–#{rw.endRound}
                      </td>
                      <td className="py-2.5 px-3 text-right text-neutral-300">
                        {rw.baselineBrier.toFixed(4)}
                      </td>
                      <td className="py-2.5 px-3 text-right text-white">
                        {rw.combinedBrier.toFixed(4)}
                      </td>
                      <td
                        className={`py-2.5 px-4 text-right ${
                          rw.deltaBrier > 0.0005
                            ? 'text-red-300'
                            : rw.deltaBrier < -0.0005
                              ? 'text-emerald-300'
                              : 'text-neutral-300'
                        }`}
                      >
                        {rw.deltaBrier >= 0 ? '+' : ''}
                        {rw.deltaBrier.toFixed(4)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* Module 1 + Module 2 Grid: Fairness Mathematics & Historical Distribution */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Module 1: Fairness Mathematics Analysis */}
        <section className="bg-black/75 backdrop-blur-md border border-white/[0.15] rounded-xl p-5 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-white">
              Fairness Mathematics Reference
            </h2>
            <p className="text-xs text-neutral-300 mt-0.5">
              {fairnessMath.distributionName} · {fairnessMath.modelClassification}
            </p>
          </div>

          <div className="grid grid-cols-3 gap-3 text-xs font-mono tabular-nums">
            <div className="rounded-lg bg-black/85 border border-white/[0.15] p-3">
              <div className="text-[11px] font-sans text-neutral-300">House Edge / RTP</div>
              <div className="text-sm font-semibold text-white mt-1">
                {fairnessMath.houseEdgePct.toFixed(1)}% / {fairnessMath.rtpPct.toFixed(1)}%
              </div>
            </div>
            <div className="rounded-lg bg-black/85 border border-white/[0.15] p-3">
              <div className="text-[11px] font-sans text-neutral-300">Instant 1.00x</div>
              <div className="text-sm font-semibold text-white mt-1">
                {pct(fairnessMath.instantBustProbability, 2)}
              </div>
            </div>
            <div className="rounded-lg bg-black/85 border border-white/[0.15] p-3">
              <div className="text-[11px] font-sans text-neutral-300">Theory Median</div>
              <div className="text-sm font-semibold text-white mt-1">
                {fairnessMath.theoreticalMedian.toFixed(2)}x
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse font-mono text-xs tabular-nums">
              <thead>
                <tr className="border-b border-white/[0.15] text-[11px] text-neutral-300">
                  <th className="py-2 pr-3">Target</th>
                  <th className="py-2 px-2 text-right">Survival</th>
                  <th className="py-2 px-2 text-right">Crash &lt; T</th>
                  <th className="py-2 px-2 text-right">Fair Odds</th>
                  <th className="py-2 pl-2 text-right">Theory EV</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {fairnessMath.rows.map((r) => (
                  <tr key={r.threshold}>
                    <td className="py-2 pr-3 text-white font-semibold">
                      {formatNumber(r.threshold)}x{r.isCustom ? ' *' : ''}
                    </td>
                    <td className="py-2 px-2 text-right text-sky-300">
                      {pct(r.survivalProbability)}
                    </td>
                    <td className="py-2 px-2 text-right text-neutral-300">
                      {pct(r.crashBelowProbability)}
                    </td>
                    <td className="py-2 px-2 text-right text-neutral-300">
                      {r.fairOddsMultiplier.toFixed(2)}x
                    </td>
                    <td className="py-2 pl-2 text-right text-red-300">
                      {r.expectedReturnPct >= 0 ? '+' : ''}
                      {r.expectedReturnPct.toFixed(2)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="text-[11px] text-neutral-300 leading-relaxed">
            {fairnessMath.disclaimer}
          </p>
        </section>

        {/* Module 2: Historical Distribution & Data Quality Audit */}
        <section className="bg-black/75 backdrop-blur-md border border-white/[0.15] rounded-xl p-5 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-white">
                Historical Distribution &amp; Data Quality
              </h2>
              <p className="text-xs text-neutral-300 mt-0.5">
                Showing {historical.windowUsedCount} of {historical.totalValidCount} valid rounds · Quality: {historical.dataQuality.sampleQualityGrade}
              </p>
            </div>
            <span className="font-mono text-xs text-neutral-300 tabular-nums shrink-0">
              Med {historical.median.toFixed(2)}x · Geo {historical.geometricMean.toFixed(2)}x
            </span>
          </div>

          {/* 6-Bin Distribution Bars */}
          <div className="space-y-2">
            {historical.histogram.map((bin) => (
              <div key={bin.label} className="space-y-1">
                <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                  <span className="text-neutral-300">{bin.label}</span>
                  <span className="text-neutral-300">
                    {bin.count} ({bin.pct.toFixed(1)}%)
                  </span>
                </div>
                <div className="h-1.5 rounded-full bg-black/85 overflow-hidden">
                  <div
                    style={{ width: `${Math.min(100, bin.pct)}%` }}
                    className="h-full rounded-full bg-sky-400/80"
                  />
                </div>
              </div>
            ))}
          </div>

          {/* Moving Averages & Data Integrity Summary */}
          <div className="pt-3 border-t border-white/[0.15] grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-xs tabular-nums">
            <div>
              <div className="text-[10px] font-sans text-neutral-300">SMA-5</div>
              <div className="text-white font-semibold">
                {historical.sma5Latest !== null
                  ? `${historical.sma5Latest.toFixed(2)}x`
                  : '—'}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-sans text-neutral-300">SMA-20</div>
              <div className="text-white font-semibold">
                {historical.sma20Latest !== null
                  ? `${historical.sma20Latest.toFixed(2)}x`
                  : '—'}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-sans text-neutral-300">Duplicates</div>
              <div className="text-white font-semibold">
                {historical.dataQuality.repeatedBlockCount} blocks /{' '}
                {historical.dataQuality.consecutiveDuplicateCount} adj
              </div>
            </div>
            <div>
              <div className="text-[10px] font-sans text-neutral-300">
                Invalid / Gaps
              </div>
              <div className="text-white font-semibold">
                {historical.dataQuality.invalidCount} /{' '}
                {historical.dataQuality.missingRoundGaps}
              </div>
            </div>
          </div>

          {historical.dataQuality.warnings.length > 0 && (
            <div className="rounded-lg bg-amber-500/10 border border-amber-500/25 p-3 space-y-1 text-xs text-amber-200">
              {historical.dataQuality.warnings.map((w, idx) => (
                <div key={idx} className="flex items-start gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                  <span>{w}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Module 2b: Recent Sequence & Conditional Dependence Table */}
      <section className="bg-black/75 backdrop-blur-md border border-white/[0.15] rounded-xl overflow-hidden">
        <div className="p-5 border-b border-white/[0.15]">
          <h2 className="text-base font-semibold text-white">
            Recent Sequence Streaks &amp; Conditional Dependence
          </h2>
          <p className="text-xs text-neutral-300 mt-0.5">
            Compares active window rates against full long-term history and checks whether next-round hit rates differ after a miss vs. after a hit.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse font-mono text-xs tabular-nums">
            <thead>
              <tr className="border-b border-white/[0.15] text-[11px] text-neutral-300">
                <th className="py-2.5 px-5">Threshold</th>
                <th className="py-2.5 px-3 text-right">Window Rate</th>
                <th className="py-2.5 px-3 text-right">Long-Term</th>
                <th className="py-2.5 px-3 text-right">P(≥T | prev &lt; T)</th>
                <th className="py-2.5 px-3 text-right">P(≥T | prev ≥ T)</th>
                <th className="py-2.5 px-5 text-right">Streak Below (Cur/Max)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {historical.thresholds.map((t) => (
                <tr key={t.threshold}>
                  <td className="py-2.5 px-5 font-semibold text-white">
                    ≥ {formatNumber(t.threshold)}x
                  </td>
                  <td className="py-2.5 px-3 text-right text-white">
                    {pct(t.rate)}
                  </td>
                  <td className="py-2.5 px-3 text-right text-neutral-300">
                    {pct(t.longTermRate)}
                  </td>
                  <td className="py-2.5 px-3 text-right text-neutral-200">
                    {t.condProbAfterBelow !== null
                      ? pct(t.condProbAfterBelow)
                      : '—'}
                  </td>
                  <td className="py-2.5 px-3 text-right text-neutral-200">
                    {t.condProbAfterAbove !== null
                      ? pct(t.condProbAfterAbove)
                      : '—'}
                  </td>
                  <td className="py-2.5 px-5 text-right text-neutral-300">
                    {t.currentStreakBelow} / {t.maxStreakBelow}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Module 3: Randomness & Independence Test Results */}
      <section className="bg-black/75 backdrop-blur-md border border-white/[0.15] rounded-xl p-5 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-white">
            Randomness &amp; Independence Statistical Tests
          </h2>
          <p className="text-xs text-neutral-300 mt-0.5">
            {randomness.globalDisclaimer}
          </p>
        </div>

        <div className="divide-y divide-white/[0.07]">
          {randomness.tests.map((test) => (
            <div key={test.id} className="py-3.5 space-y-1.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="flex flex-wrap items-baseline gap-2">
                  <span className="text-sm font-medium text-white">
                    {test.name}
                  </span>
                  <span className="font-mono text-[11px] text-neutral-300 tabular-nums">
                    n = {test.sampleSize}
                  </span>
                </div>
                <div className="flex items-center gap-3 font-mono text-xs tabular-nums">
                  <span className="text-neutral-300">{test.statisticDisplay}</span>
                  <span
                    className={
                      test.status === 'notable'
                        ? 'text-amber-300 font-semibold'
                        : test.status === 'consistent'
                          ? 'text-emerald-300'
                          : 'text-neutral-300'
                    }
                  >
                    {test.pValue !== null
                      ? `p = ${test.pValue.toFixed(3)}`
                      : 'Insufficient n'}
                  </span>
                </div>
              </div>
              <p className="text-xs text-neutral-300">{test.summary}</p>
              <p className="text-[11px] text-neutral-300">
                Assumptions: {test.assumptions} · Limitation: {test.limitation}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Module 7/8: Cryptographic Verification Status of Completed Rounds */}
      <section className="bg-black/75 backdrop-blur-md border border-white/[0.15] rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white">
              Completed Round Fairness Verification Log
            </h2>
            <p className="text-xs text-neutral-300 mt-0.5">
              Cryptographic verifications run offline via SHA-256, HMAC-SHA256, or SHA-512. Never fabricated—only user-verified seeds appear here.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenFairnessChecker}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-black bg-white hover:bg-neutral-200 rounded-lg cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4" />
            Verify a Round
          </button>
        </div>

        {fairnessAuditLog.length === 0 ? (
          <p className="text-xs text-neutral-300">
            No completed rounds cryptographically verified yet. Open Fairness Checker to verify revealed server seeds, client seeds, and nonces offline.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse font-mono text-xs tabular-nums">
              <thead>
                <tr className="border-b border-white/[0.15] text-[11px] text-neutral-300">
                  <th className="py-2 pr-3">Scheme</th>
                  <th className="py-2 px-3">Server Seed</th>
                  <th className="py-2 px-3">Nonce</th>
                  <th className="py-2 px-3 text-right">Multiplier</th>
                  <th className="py-2 pl-3 text-right">Commitment Hash</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {fairnessAuditLog.slice(0, 10).map((item) => (
                  <tr key={item.id}>
                    <td className="py-2 pr-3 text-neutral-300">{item.scheme}</td>
                    <td className="py-2 px-3 text-neutral-300">
                      {item.serverSeedPreview}
                    </td>
                    <td className="py-2 px-3 text-neutral-300">{item.nonce}</td>
                    <td className="py-2 px-3 text-right font-semibold text-white">
                      {item.computedMultiplier.toFixed(2)}x
                    </td>
                    <td className="py-2 pl-3 text-right">
                      {item.commitmentMatches === true ? (
                        <span className="text-emerald-300">Matched</span>
                      ) : item.commitmentMatches === false ? (
                        <span className="text-red-300">Mismatch</span>
                      ) : (
                        <span className="text-neutral-300">Not supplied</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};

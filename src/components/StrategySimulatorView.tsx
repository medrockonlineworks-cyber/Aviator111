import React, { useMemo, useState } from 'react';
import { Play, ShieldAlert } from 'lucide-react';
import { formatPercent } from '../lib/analysis';
import {
  MonteCarloSummary,
  StrategyConfig,
  StrategyMode,
  runHistoricalBacktest,
  runMonteCarloSimulation,
} from '../lib/simulator';

interface StrategySimulatorViewProps {
  chronologicalValues: number[];
}

const DEFAULT_CONFIG: StrategyConfig = {
  mode: 'fixed-target',
  startingBankroll: 1000,
  baseStake: 20,
  targetMultiplier: 1.5,
  secondaryMultiplier: 5.0,
  primarySplitRatio: 0.75,
  stakeBankrollPct: 2,
  stopLossPct: 30,
  takeProfitPct: 50,
  martingaleMaxSteps: 4,
};

const MODE_LABELS: Array<{ value: StrategyMode; label: string; hint: string }> = [
  {
    value: 'fixed-target',
    label: 'Fixed Auto-Cashout',
    hint: 'Flat stake targeting one multiplier every round',
  },
  {
    value: 'dual-split',
    label: 'Dual-Bet Split Exit',
    hint: 'Primary safe bet + smaller runner bet (e.g. 75% at 1.5x, 25% at 5x)',
  },
  {
    value: 'percent-bankroll',
    label: '% of Bankroll',
    hint: 'Dynamic stake sized as a fixed % of remaining bankroll',
  },
  {
    value: 'martingale-capped',
    label: 'Capped Martingale',
    hint: 'Doubles after misses up to a strict step cap (high ruin risk)',
  },
];

export const StrategySimulatorView: React.FC<StrategySimulatorViewProps> = ({
  chronologicalValues,
}) => {
  const [config, setConfig] = useState<StrategyConfig>(DEFAULT_CONFIG);
  const [mcSims, setMcSims] = useState<number>(500);
  const [mcRounds, setMcRounds] = useState<number>(150);
  const [mcRunNonce, setMcRunNonce] = useState<number>(0);

  const backtest = useMemo(
    () => runHistoricalBacktest(chronologicalValues, config),
    [chronologicalValues, config]
  );

  const mcResult: MonteCarloSummary = useMemo(() => {
    void mcRunNonce;
    return runMonteCarloSimulation(config, mcSims, mcRounds);
  }, [config, mcSims, mcRounds, mcRunNonce]);

  const updateNum = (field: keyof StrategyConfig, raw: string, fallback: number) => {
    const val = Number(raw);
    setConfig((prev) => ({
      ...prev,
      [field]: Number.isFinite(val) ? val : fallback,
    }));
  };

  // Build SVG polyline for historical backtest equity curve
  const backtestSvg = useMemo(() => {
    const pts = backtest.equityCurve;
    if (pts.length < 2) return null;
    const width = 640;
    const height = 180;
    const padX = 12;
    const padY = 14;
    let minY = backtest.startingBankroll;
    let maxY = backtest.startingBankroll;
    for (const p of pts) {
      if (p.bankroll < minY) minY = p.bankroll;
      if (p.bankroll > maxY) maxY = p.bankroll;
    }
    const spanY = Math.max(1, maxY - minY);
    const maxRound = Math.max(1, pts[pts.length - 1].round);

    const toX = (r: number) => padX + (r / maxRound) * (width - padX * 2);
    const toY = (b: number) =>
      height - padY - ((b - minY) / spanY) * (height - padY * 2);

    const line = pts
      .map((p) => `${toX(p.round).toFixed(1)},${toY(p.bankroll).toFixed(1)}`)
      .join(' ');
    const baseY = toY(backtest.startingBankroll);

    return { width, height, line, baseY, minY, maxY };
  }, [backtest]);

  // Build SVG paths for Monte Carlo P10-P90 fan chart
  const mcSvg = useMemo(() => {
    const pts = mcResult.percentileCurves;
    if (pts.length < 2) return null;
    const width = 640;
    const height = 200;
    const padX = 12;
    const padY = 16;

    let minY = mcResult.startingBankroll;
    let maxY = mcResult.startingBankroll;
    for (const p of pts) {
      if (p.p10 < minY) minY = p.p10;
      if (p.p90 > maxY) maxY = p.p90;
    }
    const spanY = Math.max(1, maxY - minY);
    const maxRound = Math.max(1, pts[pts.length - 1].round);

    const toX = (r: number) => padX + (r / maxRound) * (width - padX * 2);
    const toY = (b: number) =>
      height - padY - ((b - minY) / spanY) * (height - padY * 2);

    const p90Line = pts
      .map((p) => `${toX(p.round).toFixed(1)},${toY(p.p90).toFixed(1)}`)
      .join(' ');
    const p50Line = pts
      .map((p) => `${toX(p.round).toFixed(1)},${toY(p.p50).toFixed(1)}`)
      .join(' ');
    const p10Line = pts
      .map((p) => `${toX(p.round).toFixed(1)},${toY(p.p10).toFixed(1)}`)
      .join(' ');

    const areaPolygon = [
      ...pts.map((p) => `${toX(p.round).toFixed(1)},${toY(p.p90).toFixed(1)}`),
      ...[...pts]
        .reverse()
        .map((p) => `${toX(p.round).toFixed(1)},${toY(p.p10).toFixed(1)}`),
    ].join(' ');

    const baseY = toY(mcResult.startingBankroll);
    return { width, height, p90Line, p50Line, p10Line, areaPolygon, baseY, minY, maxY };
  }, [mcResult]);

  return (
    <div className="space-y-6">
      {/* Strategy & Bankroll Controls */}
      <section className="bg-black/75 backdrop-blur-md border border-white/[0.15] rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white">
              Bankroll Strategy Backtester &amp; Monte Carlo Risk Simulator
            </h2>
            <p className="text-xs text-neutral-300 mt-0.5">
              Stress-test cashout rules, stop-loss limits, and stake sizing on your recorded SQLite history and across hundreds of independent 97% RTP Monte Carlo paths.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setMcRunNonce((n) => n + 1)}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-black bg-white hover:bg-neutral-200 rounded-lg transition-colors cursor-pointer shrink-0"
          >
            <Play className="w-3.5 h-3.5" />
            Re-Run Monte Carlo
          </button>
        </div>

        {/* Mode Selector */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {MODE_LABELS.map((item) => {
            const active = config.mode === item.value;
            return (
              <button
                key={item.value}
                type="button"
                onClick={() =>
                  setConfig((prev) => ({ ...prev, mode: item.value }))
                }
                className={`text-left rounded-lg border p-3 transition-colors cursor-pointer ${
                  active
                    ? 'bg-white/[0.08] border-white/25'
                    : 'bg-black/85 border-white/[0.15] hover:border-white/[0.16]'
                }`}
              >
                <div className="text-xs font-semibold text-white">
                  {item.label}
                </div>
                <div className="text-[11px] text-neutral-300 mt-0.5 leading-snug">
                  {item.hint}
                </div>
              </button>
            );
          })}
        </div>

        {/* Parameter Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <label className="space-y-1">
            <span className="block text-[11px] text-neutral-300">
              Starting Bankroll
            </span>
            <input
              type="number"
              min={10}
              step={10}
              value={config.startingBankroll}
              onChange={(e) => updateNum('startingBankroll', e.target.value, 1000)}
              className="w-full h-10 bg-black/85 border border-white/[0.2] rounded-lg px-3 font-mono text-xs text-white tabular-nums focus:outline-none focus:border-neutral-400"
            />
          </label>

          {config.mode === 'percent-bankroll' ? (
            <label className="space-y-1">
              <span className="block text-[11px] text-neutral-300">
                Stake (% Bankroll)
              </span>
              <input
                type="number"
                min={0.5}
                max={25}
                step={0.5}
                value={config.stakeBankrollPct}
                onChange={(e) => updateNum('stakeBankrollPct', e.target.value, 2)}
                className="w-full h-10 bg-black/85 border border-white/[0.2] rounded-lg px-3 font-mono text-xs text-white tabular-nums focus:outline-none focus:border-neutral-400"
              />
            </label>
          ) : (
            <label className="space-y-1">
              <span className="block text-[11px] text-neutral-300">Base Stake</span>
              <input
                type="number"
                min={1}
                step={1}
                value={config.baseStake}
                onChange={(e) => updateNum('baseStake', e.target.value, 20)}
                className="w-full h-10 bg-black/85 border border-white/[0.2] rounded-lg px-3 font-mono text-xs text-white tabular-nums focus:outline-none focus:border-neutral-400"
              />
            </label>
          )}

          <label className="space-y-1">
            <span className="block text-[11px] text-neutral-300">
              {config.mode === 'dual-split' ? 'Primary Target (x)' : 'Target Cashout (x)'}
            </span>
            <input
              type="number"
              min={1.05}
              step={0.05}
              value={config.targetMultiplier}
              onChange={(e) => updateNum('targetMultiplier', e.target.value, 1.5)}
              className="w-full h-10 bg-black/85 border border-white/[0.2] rounded-lg px-3 font-mono text-xs text-white tabular-nums focus:outline-none focus:border-neutral-400"
            />
          </label>

          {config.mode === 'dual-split' && (
            <>
              <label className="space-y-1">
                <span className="block text-[11px] text-neutral-300">
                  Runner Target (x)
                </span>
                <input
                  type="number"
                  min={1.5}
                  step={0.5}
                  value={config.secondaryMultiplier}
                  onChange={(e) =>
                    updateNum('secondaryMultiplier', e.target.value, 5.0)
                  }
                  className="w-full h-10 bg-black/85 border border-white/[0.2] rounded-lg px-3 font-mono text-xs text-white tabular-nums focus:outline-none focus:border-neutral-400"
                />
              </label>
              <label className="space-y-1">
                <span className="block text-[11px] text-neutral-300">
                  Primary Split (%)
                </span>
                <input
                  type="number"
                  min={20}
                  max={95}
                  step={5}
                  value={Math.round(config.primarySplitRatio * 100)}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      primarySplitRatio: Math.max(
                        0.1,
                        Math.min(0.95, (Number(e.target.value) || 75) / 100)
                      ),
                    }))
                  }
                  className="w-full h-10 bg-black/85 border border-white/[0.2] rounded-lg px-3 font-mono text-xs text-white tabular-nums focus:outline-none focus:border-neutral-400"
                />
              </label>
            </>
          )}

          {config.mode === 'martingale-capped' && (
            <label className="space-y-1">
              <span className="block text-[11px] text-neutral-300">
                Max Doubling Steps
              </span>
              <input
                type="number"
                min={1}
                max={8}
                step={1}
                value={config.martingaleMaxSteps}
                onChange={(e) =>
                  updateNum('martingaleMaxSteps', e.target.value, 4)
                }
                className="w-full h-10 bg-black/85 border border-white/[0.2] rounded-lg px-3 font-mono text-xs text-white tabular-nums focus:outline-none focus:border-neutral-400"
              />
            </label>
          )}

          <label className="space-y-1">
            <span className="block text-[11px] text-neutral-300">
              Stop-Loss (% drop, 0=off)
            </span>
            <input
              type="number"
              min={0}
              max={95}
              step={5}
              value={config.stopLossPct}
              onChange={(e) => updateNum('stopLossPct', e.target.value, 30)}
              className="w-full h-10 bg-black/85 border border-white/[0.2] rounded-lg px-3 font-mono text-xs text-white tabular-nums focus:outline-none focus:border-neutral-400"
            />
          </label>

          <label className="space-y-1">
            <span className="block text-[11px] text-neutral-300">
              Take-Profit (% gain, 0=off)
            </span>
            <input
              type="number"
              min={0}
              max={500}
              step={10}
              value={config.takeProfitPct}
              onChange={(e) => updateNum('takeProfitPct', e.target.value, 50)}
              className="w-full h-10 bg-black/85 border border-white/[0.2] rounded-lg px-3 font-mono text-xs text-white tabular-nums focus:outline-none focus:border-neutral-400"
            />
          </label>
        </div>
      </section>

      {/* Historical Backtest + Monte Carlo Two-Column Results */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* Historical SQLite Backtest */}
        <section className="bg-black/75 backdrop-blur-md border border-white/[0.15] rounded-xl p-6 space-y-4">
          <div className="flex items-baseline justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-white">
                Historical Backtest (Your Stored Sequence)
              </h3>
              <p className="text-xs text-neutral-300 mt-0.5 font-mono tabular-nums">
                {backtest.roundsPlayed} rounds simulated · {backtest.stoppedReason}
              </p>
            </div>
            <span
              className={`font-mono text-sm font-semibold tabular-nums ${
                backtest.netProfit >= 0 ? 'text-emerald-400' : 'text-red-400'
              }`}
            >
              {backtest.netProfit >= 0 ? '+' : ''}
              {backtest.netProfit.toFixed(2)} ({backtest.roiPct >= 0 ? '+' : ''}
              {backtest.roiPct.toFixed(1)}%)
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs font-mono tabular-nums">
            <div className="rounded-lg bg-black/85 border border-white/[0.15] p-3">
              <div className="font-sans text-[11px] text-neutral-300">
                Final Bankroll
              </div>
              <div className="text-sm font-semibold text-white mt-0.5">
                {backtest.finalBankroll.toFixed(2)}
              </div>
            </div>
            <div className="rounded-lg bg-black/85 border border-white/[0.15] p-3">
              <div className="font-sans text-[11px] text-neutral-300">
                Win Rate
              </div>
              <div className="text-sm font-semibold text-white mt-0.5">
                {formatPercent(backtest.winRatePct)}
              </div>
            </div>
            <div className="rounded-lg bg-black/85 border border-white/[0.15] p-3">
              <div className="font-sans text-[11px] text-neutral-300">
                Max Drawdown
              </div>
              <div className="text-sm font-semibold text-amber-300 mt-0.5">
                -{formatPercent(backtest.maxDrawdownPct)}
              </div>
            </div>
            <div className="rounded-lg bg-black/85 border border-white/[0.15] p-3">
              <div className="font-sans text-[11px] text-neutral-300">
                Worst Loss Streak
              </div>
              <div className="text-sm font-semibold text-red-400 mt-0.5">
                {backtest.longestLossStreak}
              </div>
            </div>
          </div>

          {backtestSvg ? (
            <div className="rounded-lg bg-black/85 border border-white/[0.15] p-3 space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-mono text-neutral-300 tabular-nums">
                <span>Peak {backtestSvg.maxY.toFixed(0)}</span>
                <span>Start {backtest.startingBankroll.toFixed(0)} (dashed)</span>
                <span>Low {backtestSvg.minY.toFixed(0)}</span>
              </div>
              <svg
                viewBox={`0 0 ${backtestSvg.width} ${backtestSvg.height}`}
                className="w-full h-44"
                role="img"
                aria-label="Historical bankroll equity curve"
              >
                <line
                  x1={12}
                  x2={backtestSvg.width - 12}
                  y1={backtestSvg.baseY}
                  y2={backtestSvg.baseY}
                  stroke="rgba(255,255,255,0.25)"
                  strokeDasharray="4 4"
                  strokeWidth={1}
                />
                <polyline
                  fill="none"
                  stroke={backtest.netProfit >= 0 ? '#34D399' : '#F87171'}
                  strokeWidth={2}
                  strokeLinejoin="round"
                  points={backtestSvg.line}
                />
              </svg>
            </div>
          ) : (
            <div className="rounded-lg bg-black/85 border border-white/[0.15] p-6 text-center text-xs text-neutral-300">
              Add at least 2 rounds in SQLite to plot the historical equity curve.
            </div>
          )}
        </section>

        {/* Monte Carlo Risk Simulation */}
        <section className="bg-black/75 backdrop-blur-md border border-white/[0.15] rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-white">
                Monte Carlo Simulation (97% RTP i.i.d. Pareto)
              </h3>
              <p className="text-xs text-neutral-300 mt-0.5">
                Percentile bankroll distribution across independent sessions
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs font-mono">
              <select
                aria-label="Simulation count"
                value={mcSims}
                onChange={(e) => setMcSims(Number(e.target.value))}
                className="bg-black/85 border border-white/[0.2] rounded-md px-2 py-1 text-neutral-200"
              >
                <option value={100}>100 sims</option>
                <option value={500}>500 sims</option>
                <option value={1000}>1,000 sims</option>
                <option value={2000}>2,000 sims</option>
              </select>
              <select
                aria-label="Rounds per simulation"
                value={mcRounds}
                onChange={(e) => setMcRounds(Number(e.target.value))}
                className="bg-black/85 border border-white/[0.2] rounded-md px-2 py-1 text-neutral-200"
              >
                <option value={50}>50 rds</option>
                <option value={150}>150 rds</option>
                <option value={300}>300 rds</option>
                <option value={500}>500 rds</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs font-mono tabular-nums">
            <div className="rounded-lg bg-black/85 border border-white/[0.15] p-3">
              <div className="font-sans text-[11px] text-neutral-300">
                Median Final
              </div>
              <div className="text-sm font-semibold text-white mt-0.5">
                {mcResult.medianFinalBankroll.toFixed(1)}
              </div>
            </div>
            <div className="rounded-lg bg-black/85 border border-white/[0.15] p-3">
              <div className="font-sans text-[11px] text-neutral-300">
                Profit Prob
              </div>
              <div className="text-sm font-semibold text-emerald-400 mt-0.5">
                {formatPercent(mcResult.profitProbabilityPct)}
              </div>
            </div>
            <div className="rounded-lg bg-black/85 border border-white/[0.15] p-3">
              <div className="font-sans text-[11px] text-neutral-300">
                Ruin / SL Hit
              </div>
              <div className="text-sm font-semibold text-red-400 mt-0.5">
                {formatPercent(mcResult.ruinProbabilityPct)} /{' '}
                {formatPercent(mcResult.stopLossHitPct)}
              </div>
            </div>
            <div className="rounded-lg bg-black/85 border border-white/[0.15] p-3">
              <div className="font-sans text-[11px] text-neutral-300">
                Avg Max DD
              </div>
              <div className="text-sm font-semibold text-amber-300 mt-0.5">
                -{formatPercent(mcResult.avgMaxDrawdownPct)}
              </div>
            </div>
          </div>

          {mcSvg && (
            <div className="rounded-lg bg-black/85 border border-white/[0.15] p-3 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-neutral-300 tabular-nums">
                <span className="text-emerald-400">
                  P90: {mcResult.p90FinalBankroll.toFixed(0)}
                </span>
                <span className="text-sky-300">
                  P50 Median: {mcResult.medianFinalBankroll.toFixed(0)}
                </span>
                <span className="text-red-400">
                  P10: {mcResult.p10FinalBankroll.toFixed(0)}
                </span>
              </div>
              <svg
                viewBox={`0 0 ${mcSvg.width} ${mcSvg.height}`}
                className="w-full h-44"
                role="img"
                aria-label="Monte Carlo P10 P50 P90 percentile fan chart"
              >
                <polygon
                  points={mcSvg.areaPolygon}
                  fill="rgba(56,189,248,0.12)"
                />
                <line
                  x1={12}
                  x2={mcSvg.width - 12}
                  y1={mcSvg.baseY}
                  y2={mcSvg.baseY}
                  stroke="rgba(255,255,255,0.25)"
                  strokeDasharray="4 4"
                  strokeWidth={1}
                />
                <polyline
                  fill="none"
                  stroke="#34D399"
                  strokeWidth={1.5}
                  points={mcSvg.p90Line}
                />
                <polyline
                  fill="none"
                  stroke="#38BDF8"
                  strokeWidth={2.2}
                  points={mcSvg.p50Line}
                />
                <polyline
                  fill="none"
                  stroke="#F87171"
                  strokeWidth={1.5}
                  points={mcSvg.p10Line}
                />
              </svg>
            </div>
          )}
        </section>
      </div>

      {/* Mathematical Reality Footer */}
      <div className="rounded-xl bg-black/75 backdrop-blur-md border border-white/[0.15] px-5 py-3.5 flex items-start gap-3 text-xs text-neutral-300">
        <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          Under a 97% RTP Provably Fair model, every betting progression (including Martingale) carries a -3.0% expected value per unit wagered. Use Stop-Loss and bankroll percentage caps strictly to bound downside risk rather than expecting positive long-run EV.
        </p>
      </div>
    </div>
  );
};

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Brain,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import {
  SessionGuardState,
  evaluateLossProtection,
} from '../lib/lossProtection';

interface LossProtectionCardProps {
  chronologicalValues: number[];
  guard: SessionGuardState;
  onUpdateGuard: (next: SessionGuardState) => void;
}

export const LossProtectionCard: React.FC<LossProtectionCardProps> = ({
  chronologicalValues,
  guard,
  onUpdateGuard,
}) => {
  const [selectedExit, setSelectedExit] = useState<number>(1.4);
  const [showLimits, setShowLimits] = useState<boolean>(false);

  const report = useMemo(
    () => evaluateLossProtection(chronologicalValues, guard),
    [chronologicalValues, guard]
  );

  const activeExitOption =
    report.safeExitOptions.find((o) => o.target === selectedExit) ??
    report.safeExitOptions[1];

  const handleLogWin = () => {
    const stake = report.recommendedFlatStake;
    if (stake <= 0) return;
    const profit = Number((stake * (activeExitOption.target - 1)).toFixed(2));
    onUpdateGuard({
      ...guard,
      currentBankroll: Number((guard.currentBankroll + profit).toFixed(2)),
      roundsPlayed: guard.roundsPlayed + 1,
      consecutiveLosses: 0,
      totalWagered: Number((guard.totalWagered + stake).toFixed(2)),
    });
  };

  const handleLogLoss = () => {
    const stake = report.recommendedFlatStake;
    if (stake <= 0) return;
    onUpdateGuard({
      ...guard,
      currentBankroll: Number(
        Math.max(0, guard.currentBankroll - stake).toFixed(2)
      ),
      roundsPlayed: guard.roundsPlayed + 1,
      consecutiveLosses: guard.consecutiveLosses + 1,
      totalWagered: Number((guard.totalWagered + stake).toFixed(2)),
    });
  };

  const handleLogSkip = () => {
    onUpdateGuard({
      ...guard,
      roundsSkipped: guard.roundsSkipped + 1,
    });
  };

  const handleResetSession = () => {
    onUpdateGuard({
      ...guard,
      currentBankroll: guard.startBankroll,
      roundsPlayed: 0,
      roundsSkipped: 0,
      consecutiveLosses: 0,
      totalWagered: 0,
    });
  };

  const bannerClasses =
    report.action === 'STOP'
      ? 'bg-rose-500/12 border-rose-500/40'
      : report.action === 'SKIP' || report.action === 'CAUTION'
        ? 'bg-amber-500/10 border-amber-500/35'
        : 'bg-emerald-500/10 border-emerald-500/30';

  const titleColor =
    report.action === 'STOP'
      ? 'text-rose-300'
      : report.action === 'SKIP' || report.action === 'CAUTION'
        ? 'text-amber-300'
        : 'text-emerald-300';

  return (
    <div className={`rounded-xl border overflow-hidden ${bannerClasses}`}>
      {/* Primary Protection Verdict */}
      <div className="p-4 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            {report.action === 'STOP' ? (
              <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
            ) : report.action === 'SKIP' || report.action === 'CAUTION' ? (
              <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            ) : (
              <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
            )}
            <div className="min-w-0">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Loss-Protection Shield
              </div>
              <h3 className={`text-sm sm:text-base font-bold leading-snug ${titleColor}`}>
                {report.headline}
              </h3>
              <p className="text-xs text-slate-200 mt-1 leading-relaxed">
                {report.subheadline}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowLimits((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-slate-300 bg-[#0B0E14]/80 hover:bg-[#0B0E14] border border-white/[0.1] rounded-lg shrink-0 cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Limits
          </button>
        </div>

        {/* Psychology & House-Reality Insight Box */}
        <div className="rounded-lg bg-[#0B0E14]/85 border border-white/[0.08] p-3 space-y-1.5 text-xs">
          <div className="flex items-center gap-1.5 font-semibold text-slate-200">
            <Brain className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span>{report.psychologyTrapTitle}</span>
          </div>
          <p className="text-slate-300 leading-relaxed">
            {report.psychologyAdvice}
          </p>
          <p className="text-[11px] text-slate-400 leading-relaxed pt-1 border-t border-white/[0.06]">
            <strong className="text-slate-300">House Reality:</strong>{' '}
            {report.houseReality}
          </p>
        </div>

        {/* Safe Flat-Stake & Early Auto-Cashout Selector (Hidden during HARD STOP) */}
        {report.action !== 'STOP' && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-300 tabular-nums">
              <span>
                Max Flat Stake:{' '}
                <strong className="text-slate-50">
                  {report.recommendedFlatStake.toFixed(2)} ({guard.stakePct}%)
                </strong>{' '}
                · Never double
              </span>
              <span className="text-slate-400">
                Tap exit target below:
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {report.safeExitOptions.map((opt) => {
                const isSelected = opt.target === activeExitOption.target;
                return (
                  <button
                    key={opt.target}
                    type="button"
                    onClick={() => setSelectedExit(opt.target)}
                    className={`rounded-lg px-2.5 py-2 text-left border transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#141B29] border-emerald-400/50 text-slate-50'
                        : 'bg-[#0B0E14]/75 border-white/[0.08] text-slate-300 hover:border-white/20'
                    }`}
                  >
                    <div className="flex items-baseline justify-between gap-1">
                      <span className="font-mono text-sm font-bold tabular-nums">
                        {opt.target.toFixed(2)}x
                      </span>
                      <span className="text-[10px] text-slate-400 truncate">
                        {opt.label}
                      </span>
                    </div>
                    <div className="font-mono text-[11px] text-emerald-300 tabular-nums mt-0.5">
                      {opt.survivalPct.toFixed(1)}% safe
                    </div>
                    <div className="font-mono text-[10px] text-rose-300/90 tabular-nums">
                      {opt.crashRiskPct.toFixed(1)}% crash
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Session Bankroll & Tilt Tracker Controls */}
        <div className="pt-2.5 border-t border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-xs tabular-nums">
            <span className="text-slate-300">
              Bank:{' '}
              <strong className="text-slate-50">
                {guard.currentBankroll.toFixed(2)}
              </strong>
            </span>
            <span
              className={
                report.sessionPnl > 0
                  ? 'text-emerald-300'
                  : report.sessionPnl < 0
                    ? 'text-rose-300'
                    : 'text-slate-400'
              }
            >
              P&amp;L: {report.sessionPnl >= 0 ? '+' : ''}
              {report.sessionPnl.toFixed(2)} ({report.sessionPnlPct >= 0 ? '+' : ''}
              {report.sessionPnlPct.toFixed(1)}%)
            </span>
            <span className="text-slate-400 text-[11px]">
              {guard.roundsPlayed}/{guard.maxSessionRounds} played ·{' '}
              {guard.roundsSkipped} skipped
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {report.action === 'STOP' ? (
              <button
                type="button"
                onClick={handleResetSession}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-100 bg-white/[0.1] hover:bg-white/[0.16] rounded-lg cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Start New Session
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleLogSkip}
                  className="min-h-[38px] px-3 py-1.5 text-xs font-semibold text-slate-100 bg-white/[0.1] hover:bg-white/[0.16] border border-white/[0.1] rounded-lg cursor-pointer"
                >
                  Skipped (0 Risk)
                </button>
                <button
                  type="button"
                  onClick={handleLogWin}
                  className="min-h-[38px] px-3 py-1.5 text-xs font-semibold text-emerald-200 bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 rounded-lg cursor-pointer font-mono tabular-nums"
                >
                  Won +{activeExitOption.profitOnStake.toFixed(0)}
                </button>
                <button
                  type="button"
                  onClick={handleLogLoss}
                  className="min-h-[38px] px-3 py-1.5 text-xs font-semibold text-rose-200 bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 rounded-lg cursor-pointer font-mono tabular-nums"
                >
                  Lost -{report.recommendedFlatStake.toFixed(0)}
                </button>
              </>
            )}
          </div>
        </div>

        {/* Collapsible Bankroll Limits Editor */}
        {showLimits && (
          <div className="pt-3 border-t border-white/[0.08] grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
            <label className="space-y-1">
              <span className="text-[11px] text-slate-400">Start Bankroll</span>
              <input
                type="number"
                min={10}
                step={10}
                value={guard.startBankroll}
                onChange={(e) => {
                  const val = Math.max(10, Number(e.target.value) || 100);
                  onUpdateGuard({
                    ...guard,
                    startBankroll: val,
                    currentBankroll: val,
                    roundsPlayed: 0,
                    consecutiveLosses: 0,
                    totalWagered: 0,
                  });
                }}
                className="w-full h-9 bg-[#0B0E14] border border-white/[0.12] rounded-lg px-2.5 font-mono text-slate-100 tabular-nums focus:outline-none focus:border-slate-400"
              />
            </label>

            <label className="space-y-1">
              <span className="text-[11px] text-slate-400">Stop-Loss %</span>
              <input
                type="number"
                min={5}
                max={50}
                value={guard.stopLossPct}
                onChange={(e) =>
                  onUpdateGuard({
                    ...guard,
                    stopLossPct: Math.min(50, Math.max(5, Number(e.target.value) || 15)),
                  })
                }
                className="w-full h-9 bg-[#0B0E14] border border-white/[0.12] rounded-lg px-2.5 font-mono text-slate-100 tabular-nums focus:outline-none focus:border-slate-400"
              />
            </label>

            <label className="space-y-1">
              <span className="text-[11px] text-slate-400">Take-Profit %</span>
              <input
                type="number"
                min={5}
                max={100}
                value={guard.takeProfitPct}
                onChange={(e) =>
                  onUpdateGuard({
                    ...guard,
                    takeProfitPct: Math.min(
                      100,
                      Math.max(5, Number(e.target.value) || 25)
                    ),
                  })
                }
                className="w-full h-9 bg-[#0B0E14] border border-white/[0.12] rounded-lg px-2.5 font-mono text-slate-100 tabular-nums focus:outline-none focus:border-slate-400"
              />
            </label>

            <label className="space-y-1">
              <span className="text-[11px] text-slate-400">Flat Stake %</span>
              <input
                type="number"
                min={0.5}
                max={5}
                step={0.5}
                value={guard.stakePct}
                onChange={(e) =>
                  onUpdateGuard({
                    ...guard,
                    stakePct: Math.min(5, Math.max(0.5, Number(e.target.value) || 2)),
                  })
                }
                className="w-full h-9 bg-[#0B0E14] border border-white/[0.12] rounded-lg px-2.5 font-mono text-slate-100 tabular-nums focus:outline-none focus:border-slate-400"
              />
            </label>

            <div className="flex items-end">
              <button
                type="button"
                onClick={handleResetSession}
                className="w-full h-9 inline-flex items-center justify-center gap-1 text-xs font-medium text-slate-200 bg-white/[0.08] hover:bg-white/[0.14] rounded-lg cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

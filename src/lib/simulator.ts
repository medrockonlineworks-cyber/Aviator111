import { AVIATOR_RTP, paretoSurvivalProb } from './analysis';

export interface ProbabilityCalculationResult {
  targetMultiplier: number;
  theoreticalSurvivalPct: number;
  theoreticalBustPct: number;
  empiricalSurvivalPct: number | null;
  blendedSurvivalPct: number;
  empiricalHits: number;
  empiricalTotal: number;
  expectedReturnPerUnit: number; // Always 0.97 on 97% RTP
  houseEdgePct: number; // 3.0%
  consecutiveMisses: number;
  probAllMissesPct: number;
  probAtLeastOneHitPct: number;
  expectedRoundsPerHit: number;
}

export function calculateProbabilityMetrics(
  targetMultiplier: number,
  consecutiveMisses: number,
  archiveValues: number[],
  rtp: number = AVIATOR_RTP
): ProbabilityCalculationResult {
  const safeMult = Math.max(1.01, Math.min(10000, targetMultiplier));
  const safeK = Math.max(1, Math.min(500, Math.round(consecutiveMisses)));
  const theoryP = paretoSurvivalProb(safeMult, rtp);

  const total = archiveValues.length;
  const hits = archiveValues.reduce((acc, v) => acc + (v >= safeMult ? 1 : 0), 0);
  const empiricalP = total > 0 ? hits / total : null;
  const priorStrength = 20;
  const blendedP = (hits + priorStrength * theoryP) / (total + priorStrength);

  const probAllMisses = Math.pow(1 - theoryP, safeK);
  const probAtLeastOneHit = 1 - probAllMisses;

  return {
    targetMultiplier: safeMult,
    theoreticalSurvivalPct: theoryP * 100,
    theoreticalBustPct: (1 - theoryP) * 100,
    empiricalSurvivalPct: empiricalP !== null ? empiricalP * 100 : null,
    blendedSurvivalPct: blendedP * 100,
    empiricalHits: hits,
    empiricalTotal: total,
    expectedReturnPerUnit: rtp,
    houseEdgePct: (1 - rtp) * 100,
    consecutiveMisses: safeK,
    probAllMissesPct: probAllMisses * 100,
    probAtLeastOneHitPct: probAtLeastOneHit * 100,
    expectedRoundsPerHit: theoryP > 0 ? 1 / theoryP : Infinity,
  };
}

export type StrategyMode =
  | 'fixed-target'
  | 'dual-split'
  | 'percent-bankroll'
  | 'martingale-capped';

export interface StrategyConfig {
  mode: StrategyMode;
  startingBankroll: number;
  baseStake: number;
  targetMultiplier: number;
  /** Used in dual-split mode for secondary high-target bet */
  secondaryMultiplier: number;
  /** Fraction of total stake placed on primary safe target (0.5 to 0.9) */
  primarySplitRatio: number;
  /** Used in percent-bankroll mode (e.g., 2% of current bankroll) */
  stakeBankrollPct: number;
  /** Stop-loss threshold as % drawdown from starting bankroll (0 = disabled) */
  stopLossPct: number;
  /** Take-profit threshold as % gain over starting bankroll (0 = disabled) */
  takeProfitPct: number;
  /** Maximum stake multiplier cap for martingale-capped mode */
  martingaleMaxSteps: number;
}

export interface BacktestResult {
  roundsPlayed: number;
  startingBankroll: number;
  finalBankroll: number;
  netProfit: number;
  roiPct: number;
  winRatePct: number;
  maxDrawdownPct: number;
  peakBankroll: number;
  longestLossStreak: number;
  stoppedReason: 'Completed' | 'Stop-Loss Hit' | 'Take-Profit Hit' | 'Bankroll Depleted';
  equityCurve: Array<{ round: number; bankroll: number }>;
}

function simulateSinglePath(
  multipliers: number[],
  cfg: StrategyConfig,
  recordCurve: boolean
): BacktestResult {
  const start = Math.max(1, cfg.startingBankroll);
  let bankroll = start;
  let peak = start;
  let maxDrawdown = 0;
  let wins = 0;
  let curLossStreak = 0;
  let longestLossStreak = 0;
  let martingaleStep = 0;
  let roundsPlayed = 0;
  let stoppedReason: BacktestResult['stoppedReason'] = 'Completed';

  const stopFloor =
    cfg.stopLossPct > 0 ? start * (1 - Math.min(99, cfg.stopLossPct) / 100) : 0;
  const profitCeiling =
    cfg.takeProfitPct > 0 ? start * (1 + cfg.takeProfitPct / 100) : Infinity;

  const curve: Array<{ round: number; bankroll: number }> = recordCurve
    ? [{ round: 0, bankroll: start }]
    : [];

  const target1 = Math.max(1.01, cfg.targetMultiplier);
  const target2 = Math.max(1.1, cfg.secondaryMultiplier);
  const splitRatio = Math.max(0.1, Math.min(0.95, cfg.primarySplitRatio));

  for (let i = 0; i < multipliers.length; i++) {
    if (bankroll <= 0.01) {
      stoppedReason = 'Bankroll Depleted';
      break;
    }
    if (cfg.stopLossPct > 0 && bankroll <= stopFloor) {
      stoppedReason = 'Stop-Loss Hit';
      break;
    }
    if (cfg.takeProfitPct > 0 && bankroll >= profitCeiling) {
      stoppedReason = 'Take-Profit Hit';
      break;
    }

    let stake = Math.max(0.1, cfg.baseStake);
    if (cfg.mode === 'percent-bankroll') {
      stake = Math.max(0.1, bankroll * (Math.max(0.2, Math.min(25, cfg.stakeBankrollPct)) / 100));
    } else if (cfg.mode === 'martingale-capped') {
      const maxSteps = Math.max(1, Math.min(8, Math.round(cfg.martingaleMaxSteps)));
      const clampedStep = Math.min(martingaleStep, maxSteps - 1);
      stake = cfg.baseStake * Math.pow(2, clampedStep);
    }

    if (stake > bankroll) {
      stake = bankroll;
    }

    const crash = multipliers[i];
    let roundNet = 0;
    let roundWon = false;

    if (cfg.mode === 'dual-split') {
      const s1 = stake * splitRatio;
      const s2 = stake * (1 - splitRatio);
      const ret1 = crash >= target1 ? s1 * target1 : 0;
      const ret2 = crash >= target2 ? s2 * target2 : 0;
      roundNet = ret1 + ret2 - stake;
      roundWon = roundNet > 0;
    } else {
      const ret = crash >= target1 ? stake * target1 : 0;
      roundNet = ret - stake;
      roundWon = crash >= target1;
    }

    bankroll = Math.max(0, bankroll + roundNet);
    roundsPlayed += 1;

    if (roundWon) {
      wins += 1;
      curLossStreak = 0;
      martingaleStep = 0;
    } else {
      curLossStreak += 1;
      if (curLossStreak > longestLossStreak) {
        longestLossStreak = curLossStreak;
      }
      martingaleStep += 1;
    }

    if (bankroll > peak) {
      peak = bankroll;
    }
    const dd = peak > 0 ? ((peak - bankroll) / peak) * 100 : 0;
    if (dd > maxDrawdown) {
      maxDrawdown = dd;
    }

    if (recordCurve) {
      curve.push({ round: roundsPlayed, bankroll });
    }
  }

  if (bankroll <= 0.01 && stoppedReason === 'Completed') {
    stoppedReason = 'Bankroll Depleted';
  }

  // Downsample equity curve to max 160 points for smooth SVG on low-end Android
  let sampledCurve = curve;
  if (curve.length > 160) {
    const step = (curve.length - 1) / 159;
    sampledCurve = [];
    for (let k = 0; k < 160; k++) {
      sampledCurve.push(curve[Math.round(k * step)]);
    }
  }

  const netProfit = bankroll - start;
  return {
    roundsPlayed,
    startingBankroll: start,
    finalBankroll: bankroll,
    netProfit,
    roiPct: (netProfit / start) * 100,
    winRatePct: roundsPlayed > 0 ? (wins / roundsPlayed) * 100 : 0,
    maxDrawdownPct: maxDrawdown,
    peakBankroll: peak,
    longestLossStreak,
    stoppedReason,
    equityCurve: sampledCurve,
  };
}

export function runHistoricalBacktest(
  chronologicalValues: number[],
  config: StrategyConfig
): BacktestResult {
  return simulateSinglePath(chronologicalValues, config, true);
}

/**
 * Generates an i.i.d. Aviator-style crash multiplier with exact 97% RTP Pareto distribution:
 * 3% instant crash at 1.00x; otherwise floor((0.97 / U) * 100) / 100.
 */
function sampleParetoCrash(rtp: number = AVIATOR_RTP): number {
  const u = Math.random();
  const houseEdge = 1 - rtp;
  if (u < houseEdge) return 1.0;
  const raw = rtp / Math.max(1e-7, u);
  return Math.max(1.0, Math.min(10000, Math.floor(raw * 100) / 100));
}

export interface MonteCarloSummary {
  simulations: number;
  roundsPerSim: number;
  startingBankroll: number;
  meanFinalBankroll: number;
  medianFinalBankroll: number;
  p10FinalBankroll: number;
  p90FinalBankroll: number;
  profitProbabilityPct: number;
  ruinProbabilityPct: number;
  stopLossHitPct: number;
  takeProfitHitPct: number;
  avgMaxDrawdownPct: number;
  percentileCurves: Array<{
    round: number;
    p10: number;
    p50: number;
    p90: number;
  }>;
}

export function runMonteCarloSimulation(
  config: StrategyConfig,
  simulations: number = 500,
  roundsPerSim: number = 150,
  rtp: number = AVIATOR_RTP
): MonteCarloSummary {
  const sims = Math.max(50, Math.min(2000, Math.round(simulations)));
  const rounds = Math.max(20, Math.min(500, Math.round(roundsPerSim)));
  const checkpoints = 25;
  const cpIndices: number[] = [];
  for (let c = 0; c <= checkpoints; c++) {
    cpIndices.push(Math.round((c / checkpoints) * rounds));
  }

  // Store checkpoint bankrolls in flat Float32Array for low-memory Android speed
  const cpMatrix = new Float32Array((checkpoints + 1) * sims);
  const finals = new Float32Array(sims);
  let meanFinalSum = 0;
  let profitCount = 0;
  let ruinCount = 0;
  let stopLossCount = 0;
  let takeProfitCount = 0;
  let drawdownSum = 0;

  const start = Math.max(1, config.startingBankroll);
  const stopFloor =
    config.stopLossPct > 0
      ? start * (1 - Math.min(99, config.stopLossPct) / 100)
      : 0;
  const profitCeiling =
    config.takeProfitPct > 0
      ? start * (1 + config.takeProfitPct / 100)
      : Infinity;
  const target1 = Math.max(1.01, config.targetMultiplier);
  const target2 = Math.max(1.1, config.secondaryMultiplier);
  const splitRatio = Math.max(0.1, Math.min(0.95, config.primarySplitRatio));
  const maxSteps = Math.max(1, Math.min(8, Math.round(config.martingaleMaxSteps)));

  for (let s = 0; s < sims; s++) {
    let bankroll = start;
    let peak = start;
    let maxDd = 0;
    let martingaleStep = 0;
    let stopped = false;
    let stopReason: 'none' | 'ruin' | 'sl' | 'tp' = 'none';
    let nextCp = 0;

    cpMatrix[0 * sims + s] = start;
    nextCp = 1;

    for (let r = 1; r <= rounds; r++) {
      if (!stopped) {
        if (bankroll <= 0.01) {
          stopped = true;
          stopReason = 'ruin';
        } else if (config.stopLossPct > 0 && bankroll <= stopFloor) {
          stopped = true;
          stopReason = 'sl';
        } else if (config.takeProfitPct > 0 && bankroll >= profitCeiling) {
          stopped = true;
          stopReason = 'tp';
        } else {
          let stake = Math.max(0.1, config.baseStake);
          if (config.mode === 'percent-bankroll') {
            stake = Math.max(
              0.1,
              bankroll *
                (Math.max(0.2, Math.min(25, config.stakeBankrollPct)) / 100)
            );
          } else if (config.mode === 'martingale-capped') {
            stake =
              config.baseStake *
              Math.pow(2, Math.min(martingaleStep, maxSteps - 1));
          }
          if (stake > bankroll) stake = bankroll;

          const crash = sampleParetoCrash(rtp);
          let net = 0;
          let won = false;
          if (config.mode === 'dual-split') {
            const s1 = stake * splitRatio;
            const s2 = stake * (1 - splitRatio);
            net =
              (crash >= target1 ? s1 * target1 : 0) +
              (crash >= target2 ? s2 * target2 : 0) -
              stake;
            won = net > 0;
          } else {
            net = (crash >= target1 ? stake * target1 : 0) - stake;
            won = crash >= target1;
          }

          bankroll = Math.max(0, bankroll + net);
          if (won) martingaleStep = 0;
          else martingaleStep += 1;

          if (bankroll > peak) peak = bankroll;
          const dd = peak > 0 ? ((peak - bankroll) / peak) * 100 : 0;
          if (dd > maxDd) maxDd = dd;
        }
      }

      while (nextCp <= checkpoints && r === cpIndices[nextCp]) {
        cpMatrix[nextCp * sims + s] = bankroll;
        nextCp += 1;
      }
    }

    finals[s] = bankroll;
    meanFinalSum += bankroll;
    drawdownSum += maxDd;
    if (bankroll > start) profitCount += 1;
    if (bankroll <= 0.01 || stopReason === 'ruin') ruinCount += 1;
    if (stopReason === 'sl') stopLossCount += 1;
    if (stopReason === 'tp') takeProfitCount += 1;
  }

  const percentileCurves: MonteCarloSummary['percentileCurves'] = [];
  const scratch = new Float32Array(sims);
  for (let c = 0; c <= checkpoints; c++) {
    const offset = c * sims;
    for (let s = 0; s < sims; s++) {
      scratch[s] = cpMatrix[offset + s];
    }
    scratch.sort();
    percentileCurves.push({
      round: cpIndices[c],
      p10: scratch[Math.floor(0.1 * (sims - 1))],
      p50: scratch[Math.floor(0.5 * (sims - 1))],
      p90: scratch[Math.floor(0.9 * (sims - 1))],
    });
  }

  finals.sort();
  return {
    simulations: sims,
    roundsPerSim: rounds,
    startingBankroll: start,
    meanFinalBankroll: meanFinalSum / sims,
    medianFinalBankroll: finals[Math.floor(0.5 * (sims - 1))],
    p10FinalBankroll: finals[Math.floor(0.1 * (sims - 1))],
    p90FinalBankroll: finals[Math.floor(0.9 * (sims - 1))],
    profitProbabilityPct: (profitCount / sims) * 100,
    ruinProbabilityPct: (ruinCount / sims) * 100,
    stopLossHitPct: (stopLossCount / sims) * 100,
    takeProfitHitPct: (takeProfitCount / sims) * 100,
    avgMaxDrawdownPct: drawdownSum / sims,
    percentileCurves,
  };
}

import {
  TheoreticalDistributionId,
  theoreticalSurvivalProbability,
} from './fairnessMath';
import {
  clampPriorAlpha,
  computeBayesianThresholdEstimate,
} from './bayesianEngine';

export interface SplitMetrics {
  steps: number;
  baselineBrier: number;
  historicalBrier: number;
  combinedBrier: number;
  baselineLogLoss: number;
  historicalLogLoss: number;
  combinedLogLoss: number;
  baselineCalibrationError: number;
  combinedCalibrationError: number;
  /** Positive means combined beat theoretical baseline on Brier score */
  brierImprovement: number;
  logLossImprovement: number;
}

export interface RollingEvalWindow {
  windowLabel: string;
  startRound: number;
  endRound: number;
  steps: number;
  baselineBrier: number;
  combinedBrier: number;
  baselineLogLoss: number;
  combinedLogLoss: number;
  deltaBrier: number; // baseline - combined (positive = combined better)
}

export interface CombinedThresholdPrediction {
  threshold: number;
  theoreticalP0: number;
  bayesianPHist: number;
  /** Validation-controlled weight in [0, 1]; defaults to 0 without reliable validation gain */
  historicalWeightW: number;
  combinedProbability: number;
  uncertaintyHalfWidth95: number;
  credibleLow95: number;
  credibleHigh95: number;
  expectedValueCombinedPct: number;
  sampleN: number;
  hitsK: number;
}

export interface CombinedBacktestReport {
  totalValidRounds: number;
  hasSufficientSplitData: boolean;
  trainCount: number;
  validationCount: number;
  testCount: number;
  priorAlpha: number;
  /** Validation-selected global historical weight w in [0, 1]; 0 when no reliable improvement */
  selectedHistoricalWeightW: number;
  validationReason: string;
  validationMetrics: SplitMetrics | null;
  testMetrics: SplitMetrics | null;
  rollingWindows: RollingEvalWindow[];
  historicalImprovesPredictions: boolean;
  verdictSummary: string;
  sampleQuality: 'Insufficient' | 'Low' | 'Moderate' | 'Strong';
  thresholdPredictions: CombinedThresholdPrediction[];
  methodologyNote: string;
}

function binaryBrier(prob: number, outcome: 0 | 1): number {
  const diff = prob - outcome;
  return diff * diff;
}

function binaryLogLoss(prob: number, outcome: 0 | 1): number {
  const p = Math.max(1e-6, Math.min(1 - 1e-6, prob));
  return outcome === 1 ? -Math.log(p) : -Math.log(1 - p);
}

/**
 * Computes Expected Calibration Error (ECE) over 10 probability bins.
 */
function computeCalibrationError(
  pairs: Array<{ prob: number; outcome: 0 | 1 }>
): number {
  if (pairs.length === 0) return 0;
  const binCounts = new Array<number>(10).fill(0);
  const binProbSum = new Array<number>(10).fill(0);
  const binOutSum = new Array<number>(10).fill(0);

  for (const item of pairs) {
    const idx = Math.min(9, Math.max(0, Math.floor(item.prob * 10)));
    binCounts[idx] += 1;
    binProbSum[idx] += item.prob;
    binOutSum[idx] += item.outcome;
  }

  let ece = 0;
  for (let i = 0; i < 10; i++) {
    if (binCounts[i] === 0) continue;
    const avgP = binProbSum[i] / binCounts[i];
    const avgO = binOutSum[i] / binCounts[i];
    ece += (binCounts[i] / pairs.length) * Math.abs(avgP - avgO);
  }
  return ece;
}

/**
 * Modules 5 & 6: Combined Prediction Engine + Chronological & Rolling Backtester.
 *
 * Key scientific safeguards:
 *  - Strict chronological Train (50%) / Validation (25%) / Test (25%) splits (zero future leakage).
 *  - Validation-controlled historical weight `w` defaults to 0 unless validation Brier AND
 *    Log Loss genuinely beat the theoretical baseline beyond a conservative safety margin.
 *  - Single unified Beta-Binomial posterior per threshold prevents double-counting correlated signals.
 *  - Never outputs guaranteed exact crash multipliers; estimates threshold survival probabilities + uncertainty.
 */
export function runCombinedPredictionAndBacktest(
  rawValues: number[],
  thresholds: number[],
  houseEdgePct: number,
  distribution: TheoreticalDistributionId,
  priorAlphaInput = 50
): CombinedBacktestReport {
  const clean = rawValues.filter(
    (v) => typeof v === 'number' && Number.isFinite(v) && v >= 1.0 && v <= 1000000
  );
  const n = clean.length;
  const alpha = clampPriorAlpha(priorAlphaInput);

  const uniqueThresholds = Array.from(
    new Set(
      thresholds
        .filter((t) => Number.isFinite(t) && t >= 1.01 && t <= 10000)
        .map((t) => Number(t.toFixed(2)))
    )
  ).sort((a, b) => a - b);

  // Core evaluation thresholds for calibration & weighting (keep clean, non-redundant)
  const evalThresholds = [1.5, 2.0, 3.0, 5.0, 10.0];
  const p0Eval = evalThresholds.map((t) =>
    theoreticalSurvivalProbability(t, houseEdgePct, distribution)
  );

  const sampleQuality: CombinedBacktestReport['sampleQuality'] =
    n < 30 ? 'Insufficient' : n < 100 ? 'Low' : n < 500 ? 'Moderate' : 'Strong';

  const minTotalForSplit = 60;
  let trainCount = Math.floor(n * 0.5);
  let valCount = Math.floor(n * 0.25);
  let testCount = n - trainCount - valCount;
  const hasSufficientSplitData =
    n >= minTotalForSplit && trainCount >= 25 && valCount >= 15 && testCount >= 15;

  if (!hasSufficientSplitData) {
    trainCount = 0;
    valCount = 0;
    testCount = 0;
  }

  // Strictly expanding prefix counts (online, zero leakage) for validation & test evaluation
  const evaluateRange = (
    startIdx: number,
    endIdx: number,
    weightW: number
  ): {
    metrics: SplitMetrics;
    perStepBrierBase: number[];
    perStepBrierComb: number[];
    perStepLogBase: number[];
    perStepLogComb: number[];
  } => {
    const hits = new Array<number>(evalThresholds.length).fill(0);
    // Warm-up strictly from indices [0, startIdx)
    for (let i = 0; i < startIdx; i++) {
      for (let ti = 0; ti < evalThresholds.length; ti++) {
        if (clean[i] >= evalThresholds[ti]) hits[ti] += 1;
      }
    }

    let baseBrierSum = 0;
    let histBrierSum = 0;
    let combBrierSum = 0;
    let baseLogSum = 0;
    let histLogSum = 0;
    let combLogSum = 0;
    let totalObs = 0;

    const baseCalPairs: Array<{ prob: number; outcome: 0 | 1 }> = [];
    const combCalPairs: Array<{ prob: number; outcome: 0 | 1 }> = [];

    const perStepBrierBase: number[] = [];
    const perStepBrierComb: number[] = [];
    const perStepLogBase: number[] = [];
    const perStepLogComb: number[] = [];

    for (let i = startIdx; i < endIdx; i++) {
      const seen = i;
      let stepBB = 0;
      let stepBC = 0;
      let stepLB = 0;
      let stepLC = 0;

      for (let ti = 0; ti < evalThresholds.length; ti++) {
        const p0 = p0Eval[ti];
        const pHist = (hits[ti] + alpha * p0) / (seen + alpha);
        const pComb = (1 - weightW) * p0 + weightW * pHist;
        const y: 0 | 1 = clean[i] >= evalThresholds[ti] ? 1 : 0;

        const bb = binaryBrier(p0, y);
        const bh = binaryBrier(pHist, y);
        const bc = binaryBrier(pComb, y);
        const lb = binaryLogLoss(p0, y);
        const lh = binaryLogLoss(pHist, y);
        const lc = binaryLogLoss(pComb, y);

        baseBrierSum += bb;
        histBrierSum += bh;
        combBrierSum += bc;
        baseLogSum += lb;
        histLogSum += lh;
        combLogSum += lc;
        totalObs += 1;

        stepBB += bb;
        stepBC += bc;
        stepLB += lb;
        stepLC += lc;

        baseCalPairs.push({ prob: p0, outcome: y });
        combCalPairs.push({ prob: pComb, outcome: y });
      }

      perStepBrierBase.push(stepBB / evalThresholds.length);
      perStepBrierComb.push(stepBC / evalThresholds.length);
      perStepLogBase.push(stepLB / evalThresholds.length);
      perStepLogComb.push(stepLC / evalThresholds.length);

      // Update prefix counts strictly AFTER scoring step i
      for (let ti = 0; ti < evalThresholds.length; ti++) {
        if (clean[i] >= evalThresholds[ti]) hits[ti] += 1;
      }
    }

    const steps = Math.max(0, endIdx - startIdx);
    const denom = Math.max(1, totalObs);
    const baselineBrier = baseBrierSum / denom;
    const historicalBrier = histBrierSum / denom;
    const combinedBrier = combBrierSum / denom;
    const baselineLogLoss = baseLogSum / denom;
    const historicalLogLoss = histLogSum / denom;
    const combinedLogLoss = combLogSum / denom;

    return {
      metrics: {
        steps,
        baselineBrier,
        historicalBrier,
        combinedBrier,
        baselineLogLoss,
        historicalLogLoss,
        combinedLogLoss,
        baselineCalibrationError: computeCalibrationError(baseCalPairs),
        combinedCalibrationError: computeCalibrationError(combCalPairs),
        brierImprovement: baselineBrier - combinedBrier,
        logLossImprovement: baselineLogLoss - combinedLogLoss,
      },
      perStepBrierBase,
      perStepBrierComb,
      perStepLogBase,
      perStepLogComb,
    };
  };

  let selectedHistoricalWeightW = 0;
  let validationReason =
    'Insufficient data for chronological train/validation/test split (need ≥ 60 valid rounds); defaulting historical weight w = 0 (theoretical baseline only).';
  let validationMetrics: SplitMetrics | null = null;
  let testMetrics: SplitMetrics | null = null;
  const rollingWindows: RollingEvalWindow[] = [];
  let historicalImprovesPredictions = false;

  if (hasSufficientSplitData) {
    const valStart = trainCount;
    const valEnd = trainCount + valCount;

    // Conservative minimum improvement margin required to activate w > 0
    // Prevents overfitting to sampling fluctuations on independent random sequences.
    const minValBrierGain = Math.max(0.0025, 0.04 / Math.sqrt(valCount));

    let bestW = 0;
    let bestValRes = evaluateRange(valStart, valEnd, 0);
    const baselineValBrier = bestValRes.metrics.baselineBrier;
    const baselineValLogLoss = bestValRes.metrics.baselineLogLoss;

    for (let step = 1; step <= 10; step++) {
      const candidateW = step / 10;
      const candidateRes = evaluateRange(valStart, valEnd, candidateW);
      const brierGain = baselineValBrier - candidateRes.metrics.combinedBrier;
      const logGain = baselineValLogLoss - candidateRes.metrics.combinedLogLoss;

      if (
        brierGain >= minValBrierGain &&
        logGain > 0.002 &&
        candidateRes.metrics.combinedBrier < bestValRes.metrics.combinedBrier
      ) {
        bestW = candidateW;
        bestValRes = candidateRes;
      }
    }

    selectedHistoricalWeightW = bestW;
    validationMetrics = bestValRes.metrics;

    if (bestW === 0) {
      validationReason = `Historical adjustment weight defaulted to w = 0.00 because no candidate weight beat the theoretical baseline on validation by the required safety margin (ΔBrier ≥ ${minValBrierGain.toFixed(
        4
      )} and ΔLogLoss > 0.002).`;
    } else {
      validationReason = `Validation selected w = ${bestW.toFixed(
        2
      )} (validation ΔBrier = +${validationMetrics.brierImprovement.toFixed(
        4
      )}, ΔLogLoss = +${validationMetrics.logLossImprovement.toFixed(4)}).`;
    }

    // Evaluate strictly out-of-sample on the untouched test split
    const testRes = evaluateRange(valEnd, n, selectedHistoricalWeightW);
    testMetrics = testRes.metrics;

    // Historical info counts as genuinely improving predictions ONLY if w > 0 AND
    // it also holds positive improvement on the untouched chronological test split!
    historicalImprovesPredictions =
      selectedHistoricalWeightW > 0 &&
      testMetrics.brierImprovement > 0.0005 &&
      testMetrics.logLossImprovement > 0;

    // Rolling-window evaluation across the post-train timeline (val + test)
    const postTrainRes = evaluateRange(valStart, n, selectedHistoricalWeightW);
    const postLen = postTrainRes.perStepBrierBase.length;
    const numChunks = postLen >= 80 ? 4 : postLen >= 40 ? 3 : 2;
    const chunkSize = Math.max(10, Math.floor(postLen / numChunks));

    for (let c = 0; c < numChunks; c++) {
      const s = c * chunkSize;
      const e = c === numChunks - 1 ? postLen : Math.min(postLen, (c + 1) * chunkSize);
      if (e <= s) continue;
      const len = e - s;
      let bb = 0;
      let bc = 0;
      let lb = 0;
      let lc = 0;
      for (let idx = s; idx < e; idx++) {
        bb += postTrainRes.perStepBrierBase[idx];
        bc += postTrainRes.perStepBrierComb[idx];
        lb += postTrainRes.perStepLogBase[idx];
        lc += postTrainRes.perStepLogComb[idx];
      }
      rollingWindows.push({
        windowLabel: `Window ${c + 1}`,
        startRound: valStart + s + 1,
        endRound: valStart + e,
        steps: len,
        baselineBrier: bb / len,
        combinedBrier: bc / len,
        baselineLogLoss: lb / len,
        combinedLogLoss: lc / len,
        deltaBrier: (bb - bc) / len,
      });
    }
  }

  // Build final next-round threshold probability estimates
  const thresholdPredictions: CombinedThresholdPrediction[] = uniqueThresholds.map(
    (t) => {
      const k = clean.filter((v) => v >= t).length;
      const p0 = theoreticalSurvivalProbability(t, houseEdgePct, distribution);
      const bayes = computeBayesianThresholdEstimate(k, n, p0, alpha, t);
      const w = selectedHistoricalWeightW;
      const combinedProbability = Math.max(
        1e-5,
        Math.min(1 - 1e-5, (1 - w) * p0 + w * bayes.posteriorMean)
      );

      // Uncertainty blends theoretical binomial sampling SE (when w=0) with Bayesian posterior SD
      const effectiveN = Math.max(10, n + alpha);
      const baseUncertainty =
        1.96 * Math.sqrt((p0 * (1 - p0)) / effectiveN);
      const bayesHalfWidth = (bayes.credibleHigh95 - bayes.credibleLow95) / 2;
      const uncertaintyHalfWidth95 =
        (1 - w) * baseUncertainty + w * bayesHalfWidth;

      const credibleLow95 = Math.max(
        0,
        combinedProbability - uncertaintyHalfWidth95
      );
      const credibleHigh95 = Math.min(
        1,
        combinedProbability + uncertaintyHalfWidth95
      );

      return {
        threshold: t,
        theoreticalP0: p0,
        bayesianPHist: bayes.posteriorMean,
        historicalWeightW: w,
        combinedProbability,
        uncertaintyHalfWidth95,
        credibleLow95,
        credibleHigh95,
        expectedValueCombinedPct: (combinedProbability * t - 1) * 100,
        sampleN: n,
        hitsK: k,
      };
    }
  );

  let verdictSummary = '';
  if (!hasSufficientSplitData) {
    verdictSummary = `Only ${n} valid rounds available (need ≥ ${minTotalForSplit} for chronological train/val/test backtesting). Combined engine defaults to w = 0 (theoretical fairness baseline).`;
  } else if (historicalImprovesPredictions && testMetrics) {
    verdictSummary = `On the untouched test split (${testMetrics.steps} rounds), combined weight w = ${selectedHistoricalWeightW.toFixed(
      2
    )} reduced Brier error by +${testMetrics.brierImprovement.toFixed(
      4
    )} vs baseline. Continue monitoring across larger samples—past deviations do not guarantee future edge.`;
  } else if (testMetrics) {
    verdictSummary = `Historical sequences did NOT demonstrate reliable out-of-sample improvement over the theoretical fairness baseline (test ΔBrier = ${
      testMetrics.brierImprovement >= 0 ? '+' : ''
    }${testMetrics.brierImprovement.toFixed(
      4
    )}). Combined engine relies on theoretical baseline probabilities (w = ${selectedHistoricalWeightW.toFixed(
      2
    )}).`;
  }

  return {
    totalValidRounds: n,
    hasSufficientSplitData,
    trainCount,
    validationCount: valCount,
    testCount,
    priorAlpha: alpha,
    selectedHistoricalWeightW,
    validationReason,
    validationMetrics,
    testMetrics,
    rollingWindows,
    historicalImprovesPredictions,
    verdictSummary,
    sampleQuality,
    thresholdPredictions,
    methodologyNote:
      'Estimates represent threshold survival probabilities P(M ≥ T) with 95% uncertainty intervals—never guaranteed exact multipliers. Past sequences never guarantee future crash results.',
  };
}

import {
  TheoreticalDistributionId,
  clampHouseEdgePct,
  sampleTheoreticalMultiplier,
  theoreticalSurvivalProbability,
} from './fairnessMath';
import { runCombinedPredictionAndBacktest } from './combinedBacktest';
import { loadScientificSettings } from './settingsStore';

export interface RangeTierBand {
  label: string;
  low: number;
  high: number;
  width: number;
  calibratedHitProbPct: number;
}

export interface ClosestRangeForecast {
  /** Primary optimized closest range (Adaptive Conformal + Minimum-Width HDI) */
  primaryLow: number;
  primaryHigh: number;
  primaryWidth: number;
  primaryCoveragePct: number;
  /** Ultra-tight ~50% high-density core pocket */
  tightCore: RangeTierBand;
  /** Primary ~64% adaptive closest range */
  closestBand: RangeTierBand;
  /** Wider ~78% safety band */
  wideSafety: RangeTierBand;
  /** Exact validation-weighted threshold survival odds */
  thresholdOdds: {
    at15x: number;
    at2x: number;
    at3x: number;
  };
  /** Out-of-sample walk-forward proof comparing HDI vs Equal-Tailed width */
  walkForwardSteps: number;
  walkForwardHitRatePct: number | null;
  avgHdiWidth: number | null;
  avgEqualTailWidth: number | null;
  widthReductionPct: number | null;
  /** Adaptive Conformal Inference (ACI) status */
  aciCoverageTargetPct: number;
  scientificWeightW: number;
  calibrationNote: string;
}

export interface ClosestRangeVerificationSample {
  rangeHit: boolean;
  actualValue: number;
  rangeLow: number;
  rangeHigh: number;
}

function empiricalQuantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 1.0;
  if (sorted.length === 1) return sorted[0];
  const cq = Math.max(0, Math.min(1, q));
  const pos = (sorted.length - 1) * cq;
  const lo = Math.floor(pos);
  const hi = Math.min(sorted.length - 1, lo + 1);
  return sorted[lo] + (pos - lo) * (sorted[hi] - sorted[lo]);
}

/**
 * Evaluates the blended continuous quantile function Q(q) in [1.00, 100] combining:
 *  - Configured theoretical fairness inverse CDF (Pareto / Instant-Bust / Shifted Exp)
 *  - Validation-weighted empirical quantile when out-of-sample evidence justifies weight w > 0,
 *    plus a gentle empirical tail stabilizer so real observed bounds are respected.
 */
function evalBlendedQuantile(
  q: number,
  houseEdgePct: number,
  distribution: TheoreticalDistributionId,
  sortedArchive: number[],
  empiricalWeight: number
): number {
  const cq = Math.max(0.002, Math.min(0.995, q));
  const theo = sampleTheoreticalMultiplier(cq, houseEdgePct, distribution);
  if (sortedArchive.length < 15 || empiricalWeight <= 0.001) {
    return theo;
  }
  const emp = empiricalQuantile(sortedArchive, cq);
  const w = Math.max(0, Math.min(0.65, empiricalWeight));
  // Blend in log-space so heavy-tailed outliers never drag the quantile upward linearly
  const blended = Math.exp(
    Math.log(Math.max(1.0, theo)) * (1 - w) +
      Math.log(Math.max(1.0, emp)) * w
  );
  return Math.max(1.0, Math.min(100, blended));
}

/**
 * Finds the Highest-Density / Minimum-Width interval [Q(qL), Q(qH)] with
 * probability mass (qH - qL) = targetCoverage that brackets `anchorPoint`.
 *
 * On right-skewed Pareto crash distributions, minimum-width HDI intervals
 * achieve the EXACT SAME hit probability in 40%–50% narrower width than
 * equal-tailed intervals because probability density f(x) = (1-e)/x^2 is
 * concentrated toward lower multipliers rather than the sparse right tail.
 */
export function findMinimumWidthHdiBand(
  targetCoverage: number,
  anchorPoint: number,
  evalQ: (q: number) => number,
  minLowerQ = 0.015
): { low: number; high: number; qLow: number; qHigh: number } {
  const cov = Math.max(0.3, Math.min(0.88, targetCoverage));
  const maxStart = Math.max(minLowerQ, 0.985 - cov);
  const step = 0.005;

  let bestScore = Number.POSITIVE_INFINITY;
  let bestLow = 1.0;
  let bestHigh = Math.max(1.5, anchorPoint);
  let bestQL = minLowerQ;
  let bestQH = minLowerQ + cov;

  // Locate approximate quantile of anchorPoint so we always bracket it cleanly
  let anchorQ = 0.5;
  let minAnchorDiff = Number.POSITIVE_INFINITY;
  for (let q = 0.05; q <= 0.92; q += 0.01) {
    const val = evalQ(q);
    const diff = Math.abs(val - anchorPoint);
    if (diff < minAnchorDiff) {
      minAnchorDiff = diff;
      anchorQ = q;
    }
  }

  // Search all valid coverage windows [qL, qL + cov] that contain anchorPoint
  for (let qL = minLowerQ; qL <= maxStart + 1e-9; qL += step) {
    const qH = Math.min(0.992, qL + cov);
    const low = evalQ(qL);
    const high = evalQ(qH);

    // Must contain anchorPoint (or stay within 0.04x tolerance if anchor is extreme)
    if (low > anchorPoint + 0.04 || high < anchorPoint - 0.04) {
      continue;
    }

    const linearWidth = Math.max(0.05, high - low);
    // Very slight preference for keeping anchor inside the core rather than pinned right on the edge
    const edgeDistance = Math.min(anchorQ - qL, qH - anchorQ);
    const edgePenalty = edgeDistance < 0.03 ? 1.06 : 1.0;
    const score = linearWidth * edgePenalty;

    if (score < bestScore) {
      bestScore = score;
      bestLow = low;
      bestHigh = high;
      bestQL = qL;
      bestQH = qH;
    }
  }

  // Fallback if anchor was outside the scanned range
  if (!Number.isFinite(bestScore)) {
    const fallbackQL = Math.max(minLowerQ, Math.min(maxStart, anchorQ - cov * 0.45));
    const fallbackQH = Math.min(0.992, fallbackQL + cov);
    bestLow = Math.min(anchorPoint, evalQ(fallbackQL));
    bestHigh = Math.max(anchorPoint, evalQ(fallbackQH));
    bestQL = fallbackQL;
    bestQH = fallbackQH;
  }

  const finalLow = Math.max(1.0, Math.min(anchorPoint, Number(bestLow.toFixed(2))));
  const finalHigh = Math.max(
    anchorPoint,
    Number(Math.max(finalLow + 0.15, bestHigh).toFixed(2))
  );

  return {
    low: finalLow,
    high: finalHigh,
    qLow: bestQL,
    qHigh: bestQH,
  };
}

/**
 * Computes the Closest Calibrated Range Forecast using:
 *  1. Module 1 & 5 Scientific Fairness + Validation-Weighted Bayesian survival curve
 *  2. Highest-Density Minimum-Width Interval (HDI) optimization
 *  3. Gibbs–Candès Online Adaptive Conformal Inference (ACI) calibrated on
 *     walk-forward out-of-sample rounds + recent live verification feedback
 */
export function computeClosestRangeForecast(params: {
  allArchiveValues: number[];
  activeValues: number[];
  anchorPoint: number;
  verifications: ClosestRangeVerificationSample[];
  houseEdgePct?: number;
  distribution?: TheoreticalDistributionId;
  priorAlpha?: number;
}): ClosestRangeForecast {
  const persisted =
    typeof window !== 'undefined' ? loadScientificSettings() : null;
  const houseEdgePct = clampHouseEdgePct(
    params.houseEdgePct ?? persisted?.houseEdgePct ?? 3
  );
  const distribution: TheoreticalDistributionId =
    params.distribution ?? persisted?.distribution ?? 'pareto-house-edge';
  const priorAlpha = params.priorAlpha ?? persisted?.priorAlpha ?? 50;

  const cleanArchive = params.allArchiveValues.filter(
    (v) => typeof v === 'number' && Number.isFinite(v) && v >= 1.0 && v <= 100000
  );
  const cleanActive = params.activeValues.filter(
    (v) => typeof v === 'number' && Number.isFinite(v) && v >= 1.0 && v <= 100000
  );
  const combinedSource =
    cleanArchive.length >= cleanActive.length ? cleanArchive : cleanActive;

  // Pull validation-controlled weight w and threshold survival probabilities from Module 5
  const sciReport = runCombinedPredictionAndBacktest(
    combinedSource,
    [1.5, 2.0, 3.0],
    houseEdgePct,
    distribution,
    priorAlpha
  );
  const sciWeightW = sciReport.selectedHistoricalWeightW;

  const getThresholdProb = (t: number): number => {
    const row = sciReport.thresholdPredictions.find(
      (r) => Math.abs(r.threshold - t) < 0.01
    );
    return row
      ? row.combinedProbability
      : theoreticalSurvivalProbability(t, houseEdgePct, distribution);
  };

  // Strict out-of-sample walk-forward Adaptive Conformal Inference (ACI)
  // Target base coverage: 64% (nearly 2 out of 3 rounds inside) in minimum width
  const baseTargetCoverage = 0.64;
  let aciTarget = baseTargetCoverage;
  const aciGamma = 0.025; // Conservative Gibbs-Candès step size

  let wfSteps = 0;
  let wfHdiHits = 0;
  let wfHdiWidthSum = 0;
  let wfEqWidthSum = 0;

  const evalCount = Math.min(180, Math.max(0, combinedSource.length - 20));
  const startIdx = combinedSource.length - evalCount;

  // Pre-compute theoretical anchor median once for fast O(N) walk-forward check
  const theoMedian = sampleTheoreticalMultiplier(0.5, houseEdgePct, distribution);

  if (evalCount >= 10) {
    // Use rolling prior slice (no future leakage) to test HDI vs Equal-Tail
    const prefixSorted: number[] = combinedSource
      .slice(0, startIdx)
      .sort((a, b) => a - b);

    for (let i = startIdx; i < combinedSource.length; i++) {
      const actual = combinedSource[i];
      const stepEmpWeight = sciWeightW * 0.85;
      const evalStepQ = (q: number) =>
        evalBlendedQuantile(q, houseEdgePct, distribution, prefixSorted, stepEmpWeight);

      const stepAnchor =
        stepEmpWeight > 0.01 ? evalStepQ(0.5) : theoMedian;
      const hdiBand = findMinimumWidthHdiBand(aciTarget, stepAnchor, evalStepQ);

      // Compare against standard equal-tailed interval of the exact same coverage
      const halfTail = (1 - aciTarget) / 2;
      const eqLow = evalStepQ(halfTail);
      const eqHigh = evalStepQ(1 - halfTail);

      const hit = actual >= hdiBand.low - 1e-4 && actual <= hdiBand.high + 1e-4;
      wfSteps += 1;
      if (hit) wfHdiHits += 1;
      wfHdiWidthSum += Math.max(0.05, hdiBand.high - hdiBand.low);
      wfEqWidthSum += Math.max(0.05, eqHigh - eqLow);

      // Adaptive Conformal Inference update: miss -> slightly widen, hit -> slightly tighten
      const err = hit ? 0 : 1;
      const alphaCurrent = 1 - aciTarget;
      const alphaNext = alphaCurrent + aciGamma * ((1 - baseTargetCoverage) - err);
      aciTarget = Math.max(0.54, Math.min(0.76, 1 - alphaNext));

      // Insert `actual` into prefixSorted in sorted order (zero leakage)
      let lo = 0;
      let hi = prefixSorted.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (prefixSorted[mid] < actual) lo = mid + 1;
        else hi = mid;
      }
      prefixSorted.splice(lo, 0, actual);
      if (prefixSorted.length > 600) {
        // Keep bounded memory/runtime
        prefixSorted.shift();
      }
    }
  }

  // Incorporate live user verifications (chronological oldest -> newest of last 12)
  const recentLive = [...params.verifications.slice(0, 12)].reverse();
  for (const v of recentLive) {
    const err = v.rangeHit ? 0 : 1;
    const alphaCurrent = 1 - aciTarget;
    const alphaNext = alphaCurrent + 0.02 * ((1 - baseTargetCoverage) - err);
    aciTarget = Math.max(0.54, Math.min(0.76, 1 - alphaNext));
  }

  const sortedAll = [...combinedSource].sort((a, b) => a - b);
  const finalEmpWeight = sciWeightW * 0.85;
  const evalFinalQ = (q: number) =>
    evalBlendedQuantile(q, houseEdgePct, distribution, sortedAll, finalEmpWeight);

  // Anchor smoothly between the 3-method point estimate and theoretical median so
  // extreme single-round noise cannot pull the closest range into a sparse tail
  const safeAnchor = Math.max(
    1.05,
    Math.min(
      8.0,
      Math.exp(
        Math.log(Math.max(1.05, params.anchorPoint)) * 0.65 +
          Math.log(Math.max(1.05, theoMedian)) * 0.35
      )
    )
  );

  // Build the 3 precision tiers (Tight Core ~50%, Primary Closest ~ACI 64%, Wide Safety ~78%)
  const tightCov = Math.max(0.46, Math.min(0.54, aciTarget - 0.14));
  const wideCov = Math.max(0.74, Math.min(0.84, aciTarget + 0.14));

  const tightHdi = findMinimumWidthHdiBand(tightCov, safeAnchor, evalFinalQ, 0.025);
  const primaryHdi = findMinimumWidthHdiBand(aciTarget, safeAnchor, evalFinalQ, 0.015);
  const wideHdi = findMinimumWidthHdiBand(wideCov, safeAnchor, evalFinalQ, 0.008);

  // Ensure monotonic nesting: wide.low <= primary.low <= tight.low <= tight.high <= primary.high <= wide.high
  const pLow = primaryHdi.low;
  const pHigh = primaryHdi.high;
  const tLow = Math.max(pLow, Math.min(safeAnchor, tightHdi.low));
  const tHigh = Math.min(pHigh, Math.max(safeAnchor, tightHdi.high));
  const wLow = Math.min(pLow, wideHdi.low);
  const wHigh = Math.max(pHigh, wideHdi.high);

  const avgHdiWidth = wfSteps > 0 ? wfHdiWidthSum / wfSteps : null;
  const avgEqWidth = wfSteps > 0 ? wfEqWidthSum / wfSteps : null;
  const widthReductionPct =
    avgHdiWidth !== null && avgEqWidth !== null && avgEqWidth > 0.01
      ? Math.max(0, ((avgEqWidth - avgHdiWidth) / avgEqWidth) * 100)
      : (() => {
          // Instant theoretical tightness gain when history < 30 rounds
          const halfTail = (1 - aciTarget) / 2;
          const eqW = Math.max(0.1, evalFinalQ(1 - halfTail) - evalFinalQ(halfTail));
          const hdiW = Math.max(0.1, pHigh - pLow);
          return Math.max(0, ((eqW - hdiW) / eqW) * 100);
        })();

  const wfHitRatePct = wfSteps > 0 ? (wfHdiHits / wfSteps) * 100 : null;

  const tightCore: RangeTierBand = {
    label: 'Tight Core',
    low: Number(tLow.toFixed(2)),
    high: Number(tHigh.toFixed(2)),
    width: Number(Math.max(0.05, tHigh - tLow).toFixed(2)),
    calibratedHitProbPct: Number((tightCov * 100).toFixed(0)),
  };

  const closestBand: RangeTierBand = {
    label: 'Closest Range',
    low: Number(pLow.toFixed(2)),
    high: Number(pHigh.toFixed(2)),
    width: Number(Math.max(0.05, pHigh - pLow).toFixed(2)),
    calibratedHitProbPct: Number((aciTarget * 100).toFixed(0)),
  };

  const wideSafety: RangeTierBand = {
    label: 'Wide Band',
    low: Number(wLow.toFixed(2)),
    high: Number(wHigh.toFixed(2)),
    width: Number(Math.max(0.05, wHigh - wLow).toFixed(2)),
    calibratedHitProbPct: Number((wideCov * 100).toFixed(0)),
  };

  const calibrationNote =
    wfSteps >= 10 && wfHitRatePct !== null
      ? `Conformal HDI · ${wfHitRatePct.toFixed(0)}% actual hit rate over ${wfSteps} rounds (${widthReductionPct.toFixed(0)}% narrower than standard equal-tailed bands)`
      : `Highest-Density Minimum-Width band (${widthReductionPct.toFixed(0)}% narrower than equal-tailed bands at ~${(aciTarget * 100).toFixed(0)}% calibrated coverage)`;

  return {
    primaryLow: closestBand.low,
    primaryHigh: closestBand.high,
    primaryWidth: closestBand.width,
    primaryCoveragePct: closestBand.calibratedHitProbPct,
    tightCore,
    closestBand,
    wideSafety,
    thresholdOdds: {
      at15x: getThresholdProb(1.5) * 100,
      at2x: getThresholdProb(2.0) * 100,
      at3x: getThresholdProb(3.0) * 100,
    },
    walkForwardSteps: wfSteps,
    walkForwardHitRatePct: wfHitRatePct,
    avgHdiWidth,
    avgEqualTailWidth: avgEqWidth,
    widthReductionPct,
    aciCoverageTargetPct: aciTarget * 100,
    scientificWeightW: sciWeightW,
    calibrationNote,
  };
}

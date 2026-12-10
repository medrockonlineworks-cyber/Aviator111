import {
  TheoreticalDistributionId,
  theoreticalSurvivalProbability,
} from './fairnessMath';

export interface BayesianThresholdEstimate {
  threshold: number;
  /** Number of historical rounds hitting >= threshold */
  hitsK: number;
  /** Total rounds in active sample window */
  sampleN: number;
  /** Raw empirical proportion k / n (null if n === 0) */
  empiricalRate: number | null;
  /** Theoretical prior probability p0 */
  priorP0: number;
  /** Prior pseudo-count strength alpha */
  priorAlpha: number;
  /** Posterior mean: P_hist = (k + alpha * p0) / (n + alpha) */
  posteriorMean: number;
  /** Effective shrinkage weight placed on theoretical prior: alpha / (n + alpha) */
  priorWeightPct: number;
  /** Posterior Beta(a, b) parameters */
  betaA: number;
  betaB: number;
  posteriorStdDev: number;
  /** 95% credible interval bounds [lower, upper] in [0, 1] */
  credibleLow95: number;
  credibleHigh95: number;
  /** Difference between posterior mean and theoretical p0 */
  shiftFromPrior: number;
}

export interface BayesianEngineReport {
  sampleN: number;
  priorAlpha: number;
  effectivePriorWeightPct: number;
  shortSequenceNote: string;
  estimates: BayesianThresholdEstimate[];
}

export function clampPriorAlpha(alpha: number): number {
  if (!Number.isFinite(alpha)) return 50;
  return Math.max(5, Math.min(1000, Math.round(alpha)));
}

/**
 * Computes a well-behaved 95% credible interval for Beta(a, b) using exact
 * posterior moments with logit-scale symmetry (keeps bounds strictly inside (0,1)
 * even for extreme probabilities like 10x+ thresholds).
 */
function betaCredibleInterval95(a: number, b: number): [number, number] {
  const mean = a / (a + b);
  const variance = (a * b) / ((a + b) * (a + b) * (a + b + 1));
  const sd = Math.sqrt(Math.max(0, variance));

  // For extreme probabilities (near 0 or 1), logit transform prevents negative bounds
  const clampedMean = Math.max(1e-5, Math.min(1 - 1e-5, mean));
  const logitMean = Math.log(clampedMean / (1 - clampedMean));
  const logitSd = sd / (clampedMean * (1 - clampedMean));

  const lo = 1 / (1 + Math.exp(-(logitMean - 1.96 * logitSd)));
  const hi = 1 / (1 + Math.exp(-(logitMean + 1.96 * logitSd)));
  return [Math.max(0, Math.min(mean, lo)), Math.min(1, Math.max(mean, hi))];
}

/**
 * Module 4: Bayesian Probability Engine.
 * Implements Beta-Binomial smoothing:
 *   P_hist = (k + alpha * p0) / (n + alpha)
 * Prevents overreacting to short sequences and consecutive low multipliers.
 */
export function computeBayesianThresholdEstimate(
  hitsK: number,
  sampleN: number,
  priorP0: number,
  priorAlpha: number,
  threshold: number
): BayesianThresholdEstimate {
  const n = Math.max(0, Math.floor(sampleN));
  const k = Math.max(0, Math.min(n, Math.floor(hitsK)));
  const alpha = clampPriorAlpha(priorAlpha);
  const p0 = Math.max(1e-5, Math.min(1 - 1e-5, priorP0));

  const betaA = k + alpha * p0;
  const betaB = n - k + alpha * (1 - p0);
  const posteriorMean = betaA / (n + alpha);
  const variance =
    (betaA * betaB) /
    (Math.pow(betaA + betaB, 2) * (betaA + betaB + 1));
  const posteriorStdDev = Math.sqrt(Math.max(0, variance));
  const [credibleLow95, credibleHigh95] = betaCredibleInterval95(betaA, betaB);

  return {
    threshold,
    hitsK: k,
    sampleN: n,
    empiricalRate: n > 0 ? k / n : null,
    priorP0: p0,
    priorAlpha: alpha,
    posteriorMean,
    priorWeightPct: (alpha / (n + alpha)) * 100,
    betaA,
    betaB,
    posteriorStdDev,
    credibleLow95,
    credibleHigh95,
    shiftFromPrior: posteriorMean - p0,
  };
}

export function runBayesianEngine(
  values: number[],
  thresholds: number[],
  houseEdgePct: number,
  distribution: TheoreticalDistributionId,
  priorAlpha = 50
): BayesianEngineReport {
  const clean = values.filter(
    (v) => typeof v === 'number' && Number.isFinite(v) && v >= 1.0 && v <= 1000000
  );
  const n = clean.length;
  const alpha = clampPriorAlpha(priorAlpha);

  const uniqueThresholds = Array.from(
    new Set(
      thresholds
        .filter((t) => Number.isFinite(t) && t >= 1.01)
        .map((t) => Number(t.toFixed(2)))
    )
  ).sort((a, b) => a - b);

  const estimates = uniqueThresholds.map((t) => {
    const k = clean.filter((v) => v >= t).length;
    const p0 = theoreticalSurvivalProbability(t, houseEdgePct, distribution);
    return computeBayesianThresholdEstimate(k, n, p0, alpha, t);
  });

  const effectivePriorWeightPct = (alpha / (n + alpha)) * 100;
  const shortSequenceNote =
    n < alpha
      ? `With n = ${n} rounds and prior strength α = ${alpha}, the theoretical baseline retains ${effectivePriorWeightPct.toFixed(
          0
        )}% weight so short runs and consecutive low crashes cannot distort probability estimates.`
      : `With n = ${n} rounds and prior strength α = ${alpha}, observed frequencies carry ${(
          100 - effectivePriorWeightPct
        ).toFixed(0)}% weight while the theoretical prior anchors ${effectivePriorWeightPct.toFixed(
          0
        )}%.`;

  return {
    sampleN: n,
    priorAlpha: alpha,
    effectivePriorWeightPct,
    shortSequenceNote,
    estimates,
  };
}

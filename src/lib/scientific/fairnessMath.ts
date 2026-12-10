export type TheoreticalDistributionId =
  | 'pareto-house-edge'
  | 'instant-bust-pareto'
  | 'shifted-exponential-ref';

export interface FairnessMathConfig {
  distribution: TheoreticalDistributionId;
  /** House edge percentage (e.g. 3 => 97% RTP). Configurable 0% to 10%. */
  houseEdgePct: number;
  /** Standard plus optional custom thresholds */
  thresholds: number[];
}

export interface ThresholdFairnessRow {
  threshold: number;
  survivalProbability: number; // P(M >= T) in [0, 1]
  crashBelowProbability: number; // P(M < T) in [0, 1]
  fairOddsMultiplier: number; // 1 / P(M >= T)
  expectedReturnPerUnit: number; // E[return] = P(M >= T) * T - 1
  expectedReturnPct: number; // (E[return]) * 100
  isCustom: boolean;
}

export interface FairnessMathSummary {
  distribution: TheoreticalDistributionId;
  distributionName: string;
  modelClassification: 'Theoretical Reference Model (Not Provider-Verified)';
  houseEdgePct: number;
  rtpPct: number;
  instantBustProbability: number; // P(M = 1.00x)
  theoreticalMedian: number;
  formulaDescription: string;
  disclaimer: string;
  rows: ThresholdFairnessRow[];
}

export const STANDARD_THRESHOLDS: readonly number[] = [1.5, 2.0, 3.0, 5.0, 10.0];

export function clampHouseEdgePct(houseEdgePct: number): number {
  if (!Number.isFinite(houseEdgePct)) return 3;
  return Math.max(0, Math.min(10, houseEdgePct));
}

/**
 * Exact theoretical survival probability P(M >= threshold) for the selected
 * mathematical crash-game model. Clearly separated from verified provider math.
 */
export function theoreticalSurvivalProbability(
  threshold: number,
  houseEdgePct: number,
  distribution: TheoreticalDistributionId = 'pareto-house-edge'
): number {
  const t = Math.max(1.0, threshold);
  const edge = clampHouseEdgePct(houseEdgePct) / 100;
  const rtp = 1 - edge;

  if (t <= 1.0) return 1.0;

  if (distribution === 'pareto-house-edge') {
    // Classic continuous heavy-tailed crash law with instant-bust probability = edge:
    // P(M >= T) = (1 - edge) / T  for T > 1
    return Math.max(0, Math.min(1, rtp / t));
  }

  if (distribution === 'instant-bust-pareto') {
    // Discrete 1-in-k instant bust floor (e.g., 1/33 for ~3.03% edge) + continuous Pareto tail
    const instantBust = edge > 0 ? Math.min(0.25, edge) : 0;
    const surviveStart = 1 - instantBust;
    // Conditional on surviving instant bust, P(M >= T | M > 1) = 1 / T
    return Math.max(0, Math.min(1, surviveStart / t));
  }

  // Shifted exponential reference distribution (lighter tail than Pareto, for comparison only)
  // Scaled so P(M >= 2.0) matches (1 - edge) / 2
  const targetAt2 = Math.max(0.05, Math.min(0.95, rtp / 2));
  const lambda = -Math.log(targetAt2); // since exp(-lambda * (2 - 1)) = targetAt2
  return Math.max(0, Math.min(1, Math.exp(-lambda * (t - 1))));
}

/**
 * Inverse CDF for sampling synthetic independent multipliers from the configured
 * theoretical distribution (used by Module 9 simulation & testing).
 */
export function sampleTheoreticalMultiplier(
  u: number,
  houseEdgePct: number,
  distribution: TheoreticalDistributionId = 'pareto-house-edge'
): number {
  const unit = Math.max(1e-12, Math.min(1 - 1e-12, u));
  const edge = clampHouseEdgePct(houseEdgePct) / 100;
  const rtp = 1 - edge;

  if (distribution === 'shifted-exponential-ref') {
    const targetAt2 = Math.max(0.05, Math.min(0.95, rtp / 2));
    const lambda = -Math.log(targetAt2);
    const raw = 1 - Math.log(1 - unit) / lambda;
    return Math.max(1.0, Math.min(10000, Math.floor(raw * 100) / 100));
  }

  // Pareto & instant-bust Pareto: probability `edge` of instant 1.00x crash
  if (unit < edge) return 1.0;
  const tailU = (unit - edge) / Math.max(1e-9, 1 - edge);
  const raw = 1 / Math.max(1e-9, 1 - tailU);
  return Math.max(1.0, Math.min(10000, Math.floor(raw * 100) / 100));
}

export function computeFairnessMathSummary(
  config: FairnessMathConfig
): FairnessMathSummary {
  const houseEdgePct = clampHouseEdgePct(config.houseEdgePct);
  const rtpPct = Number((100 - houseEdgePct).toFixed(2));
  const edge = houseEdgePct / 100;

  const uniqueThresholds = Array.from(
    new Set(
      config.thresholds
        .filter((t) => Number.isFinite(t) && t >= 1.01 && t <= 10000)
        .map((t) => Number(t.toFixed(2)))
    )
  ).sort((a, b) => a - b);

  const rows: ThresholdFairnessRow[] = uniqueThresholds.map((threshold) => {
    const pSurv = theoreticalSurvivalProbability(
      threshold,
      houseEdgePct,
      config.distribution
    );
    const ev = pSurv * threshold - 1;
    return {
      threshold,
      survivalProbability: pSurv,
      crashBelowProbability: 1 - pSurv,
      fairOddsMultiplier: pSurv > 0 ? 1 / pSurv : Infinity,
      expectedReturnPerUnit: ev,
      expectedReturnPct: ev * 100,
      isCustom: !STANDARD_THRESHOLDS.some((s) => Math.abs(s - threshold) < 1e-6),
    };
  });

  const distributionMeta: Record<
    TheoreticalDistributionId,
    { name: string; formula: string; median: number; instantBust: number }
  > = {
    'pareto-house-edge': {
      name: 'Heavy-Tailed Pareto (Inverse-Uniform House Edge)',
      formula: `P(M ≥ T) = (1 - ${edge.toFixed(3)}) / T  for T > 1.00x`,
      median: Math.max(1.0, (1 - edge) / 0.5),
      instantBust: edge,
    },
    'instant-bust-pareto': {
      name: 'Discrete Instant-Bust Floor + Pareto Tail',
      formula: `P(M = 1.00x) = ${(edge * 100).toFixed(2)}%,  P(M ≥ T | M > 1) = 1 / T`,
      median: Math.max(1.0, (1 - edge) / 0.5),
      instantBust: edge,
    },
    'shifted-exponential-ref': {
      name: 'Shifted Exponential Reference (Light-Tail Comparison)',
      formula: `P(M ≥ T) = exp(-λ · (T - 1)) matched at T = 2.00x`,
      median:
        1 +
        Math.log(2) /
          Math.max(1e-6, -Math.log(Math.max(0.05, (1 - edge) / 2))),
      instantBust: 0,
    },
  };

  const meta = distributionMeta[config.distribution];

  return {
    distribution: config.distribution,
    distributionName: meta.name,
    modelClassification: 'Theoretical Reference Model (Not Provider-Verified)',
    houseEdgePct,
    rtpPct,
    instantBustProbability: meta.instantBust,
    theoreticalMedian: Number(meta.median.toFixed(2)),
    formulaDescription: meta.formula,
    disclaimer:
      'These survival curves represent configurable theoretical crash-game mathematics. Do not assume they match SPRIBE Aviator’s exact internal code without verified provider documentation and cryptographic seed verification.',
    rows,
  };
}

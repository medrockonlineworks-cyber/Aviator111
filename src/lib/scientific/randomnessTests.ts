import {
  TheoreticalDistributionId,
  theoreticalSurvivalProbability,
} from './fairnessMath';

export interface StatisticalTestResult {
  id:
    | 'chi-square'
    | 'runs-test'
    | 'autocorrelation'
    | 'conditional-freq'
    | 'change-point';
  name: string;
  sampleSize: number;
  sufficientSample: boolean;
  statisticDisplay: string;
  pValue: number | null;
  status: 'insufficient' | 'consistent' | 'notable';
  summary: string;
  assumptions: string;
  limitation: string;
}

export interface AutocorrelationLag {
  lag: number;
  r: number;
  zScore: number;
  pValue: number;
  within95Bounds: boolean;
}

export interface RandomnessTestSuiteReport {
  sampleSize: number;
  autocorrelationLags: AutocorrelationLag[];
  changePointIndex: number | null; // 1-based index of max shift if notable
  tests: StatisticalTestResult[];
  globalDisclaimer: string;
}

/** Standard normal CDF upper-tail two-sided p-value (Abramowitz & Stegun 7.1.26) */
function twoTailedNormalP(z: number): number {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const erfc =
    t *
    (0.254829592 +
      t *
        (-0.284496736 +
          t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) *
    Math.exp(-x * x);
  return Math.max(0, Math.min(1, erfc));
}

function upperTailNormalP(z: number): number {
  if (z <= 0) return 1 - 0.5 * twoTailedNormalP(z);
  return 0.5 * twoTailedNormalP(z);
}

/**
 * Chi-square upper-tail p-value approximation using Wilson-Hilferty cube-root
 * transformation (accurate for df >= 1; exact for df = 1 and df = 2).
 */
function chiSquarePValue(chi2: number, df: number): number {
  if (chi2 <= 0 || df <= 0) return 1;
  if (df === 1) return twoTailedNormalP(Math.sqrt(chi2));
  if (df === 2) return Math.exp(-chi2 / 2);
  const ratio = chi2 / df;
  const term = 2 / (9 * df);
  const z = (Math.cbrt(ratio) - (1 - term)) / Math.sqrt(term);
  return Math.max(0, Math.min(1, upperTailNormalP(z)));
}

/**
 * Module 3: Randomness and Independence Testing Suite.
 * Runs Chi-square GOF, Wald-Wolfowitz Runs Test, Log-Multiplier Autocorrelation
 * (lags 1-3), Conditional Frequency Independence (2x2), and Change-Point Detection.
 * Never interprets a low p-value as proof of manipulation or predictive edge.
 */
export function runRandomnessTestSuite(
  values: number[],
  houseEdgePct: number,
  distribution: TheoreticalDistributionId
): RandomnessTestSuiteReport {
  const clean = values.filter(
    (v) => typeof v === 'number' && Number.isFinite(v) && v >= 1.0 && v <= 1000000
  );
  const n = clean.length;
  const tests: StatisticalTestResult[] = [];

  // 1. Chi-Square Goodness-of-Fit across 6 intervals
  const edges = [1.0, 1.5, 2.0, 3.0, 5.0, 10.0, Infinity];
  const minChiSample = 30;
  if (n >= minChiSample) {
    let chi2 = 0;
    let validBins = 0;
    for (let b = 0; b < edges.length - 1; b++) {
      const lo = edges[b];
      const hi = edges[b + 1];
      const pLo = theoreticalSurvivalProbability(lo, houseEdgePct, distribution);
      const pHi = Number.isFinite(hi)
        ? theoreticalSurvivalProbability(hi, houseEdgePct, distribution)
        : 0;
      const expectedProb = Math.max(1e-6, pLo - pHi);
      const expected = n * expectedProb;
      const observed = clean.filter((v) => v >= lo && v < hi).length;
      if (expected > 0) {
        chi2 += Math.pow(observed - expected, 2) / expected;
        validBins += 1;
      }
    }
    const df = Math.max(1, validBins - 1);
    const pVal = chiSquarePValue(chi2, df);
    tests.push({
      id: 'chi-square',
      name: 'Chi-Square Goodness-of-Fit',
      sampleSize: n,
      sufficientSample: true,
      statisticDisplay: `χ² = ${chi2.toFixed(2)} (df = ${df})`,
      pValue: pVal,
      status: pVal < 0.05 ? 'notable' : 'consistent',
      summary:
        pVal < 0.05
          ? `Interval frequencies differ from the configured ${(
              100 - houseEdgePct
            ).toFixed(1)}% RTP theoretical curve (p = ${pVal.toFixed(4)}).`
          : `Observed interval frequencies are consistent with the configured ${(
              100 - houseEdgePct
            ).toFixed(1)}% RTP theoretical curve (p = ${pVal.toFixed(3)}).`,
      assumptions:
        'Assumes independent draws and expected bin counts ≥ 5 (the 10x+ bin needs n ≥ 52 for ≥ 5 expected hits).',
      limitation:
        'A low p-value reflects sample deviation or a mismatch with the assumed theoretical curve—it does not prove manipulation or yield a predictive edge.',
    });
  } else {
    tests.push({
      id: 'chi-square',
      name: 'Chi-Square Goodness-of-Fit',
      sampleSize: n,
      sufficientSample: false,
      statisticDisplay: `n = ${n} (need ≥ ${minChiSample})`,
      pValue: null,
      status: 'insufficient',
      summary: `Record at least ${minChiSample} valid rounds to evaluate goodness-of-fit across multiplier intervals.`,
      assumptions: 'Requires n ≥ 30 (ideally ≥ 100) for reliable chi-square approximation.',
      limitation:
        'Small samples cannot separate normal variance from distribution differences.',
    });
  }

  // 2. Wald-Wolfowitz Runs Test (binary indicator: >= 2.00x vs < 2.00x)
  const binary2x = clean.map((v) => (v >= 2.0 ? 1 : 0));
  const n1 = binary2x.filter((b) => b === 1).length;
  const n0 = n - n1;
  if (n >= 20 && n1 >= 4 && n0 >= 4) {
    let runs = 1;
    for (let i = 1; i < n; i++) {
      if (binary2x[i] !== binary2x[i - 1]) runs += 1;
    }
    const expRuns = (2 * n1 * n0) / n + 1;
    const varRuns =
      (2 * n1 * n0 * (2 * n1 * n0 - n)) / (n * n * (n - 1));
    const z = varRuns > 0 ? (runs - expRuns) / Math.sqrt(varRuns) : 0;
    const pVal = twoTailedNormalP(z);
    tests.push({
      id: 'runs-test',
      name: 'Wald-Wolfowitz Runs Test (≥ 2.00x)',
      sampleSize: n,
      sufficientSample: true,
      statisticDisplay: `${runs} runs (exp ${expRuns.toFixed(1)}, Z = ${z.toFixed(2)})`,
      pValue: pVal,
      status: pVal < 0.05 ? 'notable' : 'consistent',
      summary:
        pVal < 0.05
          ? z < 0
            ? `Fewer alternations than expected (p = ${pVal.toFixed(4)}), indicating temporary streak clustering in this sample.`
            : `More alternations than expected (p = ${pVal.toFixed(4)}), indicating rapid switching in this sample.`
          : `Streak alternations around 2.00x are consistent with independent random rounds (p = ${pVal.toFixed(3)}).`,
      assumptions:
        'Tests sequential ordering of binary outcomes (<2x vs ≥2x) conditional on observed counts.',
      limitation:
        'Even fair i.i.d. sequences trigger p < 0.05 about 5% of the time by chance alone; past streaks do not predict future rounds.',
    });
  } else {
    tests.push({
      id: 'runs-test',
      name: 'Wald-Wolfowitz Runs Test (≥ 2.00x)',
      sampleSize: n,
      sufficientSample: false,
      statisticDisplay: `n = ${n} (need ≥ 20 mixed)`,
      pValue: null,
      status: 'insufficient',
      summary: 'Need at least 20 rounds with both <2.00x and ≥2.00x outcomes.',
      assumptions: 'Normal approximation requires n ≥ 20 and ≥ 4 observations in each class.',
      limitation: 'Cannot assess run independence on very short or single-class sequences.',
    });
  }

  // 3. Autocorrelation on log(M) for lags 1, 2, 3
  const autocorrelationLags: AutocorrelationLag[] = [];
  if (n >= 20) {
    const logs = clean.map((v) => Math.log(v));
    const meanL = logs.reduce((a, b) => a + b, 0) / n;
    let denom = 0;
    for (const x of logs) denom += (x - meanL) * (x - meanL);

    const bound = 1.96 / Math.sqrt(n);
    let maxAbsZ = 0;
    let worstLag = 1;
    let worstR = 0;

    for (const lag of [1, 2, 3]) {
      let num = 0;
      for (let i = lag; i < n; i++) {
        num += (logs[i] - meanL) * (logs[i - lag] - meanL);
      }
      const r = denom > 1e-12 ? num / denom : 0;
      const z = r * Math.sqrt(n);
      const p = twoTailedNormalP(z);
      autocorrelationLags.push({
        lag,
        r,
        zScore: z,
        pValue: p,
        within95Bounds: Math.abs(r) <= bound,
      });
      if (Math.abs(z) > maxAbsZ) {
        maxAbsZ = Math.abs(z);
        worstLag = lag;
        worstR = r;
      }
    }

    // Bonferroni-adjusted p-value across 3 lags
    const adjP = Math.min(1, twoTailedNormalP(maxAbsZ) * 3);
    tests.push({
      id: 'autocorrelation',
      name: 'Log-Multiplier Autocorrelation (Lags 1–3)',
      sampleSize: n,
      sufficientSample: true,
      statisticDisplay: `Lag-${worstLag} r = ${worstR >= 0 ? '+' : ''}${worstR.toFixed(
        3
      )} (95% ±${bound.toFixed(2)})`,
      pValue: adjP,
      status: adjP < 0.05 ? 'notable' : 'consistent',
      summary:
        adjP < 0.05
          ? `Lag-${worstLag} correlation (${worstR.toFixed(
              3
            )}) exceeds 95% Bonferroni bounds (adj p = ${adjP.toFixed(4)}).`
          : `Lags 1–3 show no linear dependence beyond white-noise bounds (adj p = ${adjP.toFixed(
              3
            )}).`,
      assumptions:
        'Computed on ln(multiplier) to stabilize heavy Pareto tails; uses Bartlett white-noise bounds ±1.96/√n.',
      limitation:
        'Spurious lag correlations occur regularly in finite samples and rarely hold out-of-sample.',
    });
  } else {
    tests.push({
      id: 'autocorrelation',
      name: 'Log-Multiplier Autocorrelation (Lags 1–3)',
      sampleSize: n,
      sufficientSample: false,
      statisticDisplay: `n = ${n} (need ≥ 20)`,
      pValue: null,
      status: 'insufficient',
      summary: 'Need at least 20 valid rounds to compute lag 1–3 autocorrelation.',
      assumptions: 'Bartlett white-noise confidence intervals assume n ≥ 20.',
      limitation: 'Short windows produce noisy correlation estimates.',
    });
  }

  // 4. Conditional Frequency Independence Test (2x2 contingency on >= 2.00x)
  if (n >= 25) {
    let a = 0; // prev < 2, cur < 2
    let b = 0; // prev < 2, cur >= 2
    let c = 0; // prev >= 2, cur < 2
    let d = 0; // prev >= 2, cur >= 2
    for (let i = 1; i < n; i++) {
      const prev = binary2x[i - 1];
      const cur = binary2x[i];
      if (prev === 0 && cur === 0) a += 1;
      else if (prev === 0 && cur === 1) b += 1;
      else if (prev === 1 && cur === 0) c += 1;
      else d += 1;
    }
    const m = a + b + c + d;
    const row1 = a + b;
    const row2 = c + d;
    const col1 = a + c;
    const col2 = b + d;
    const denom = row1 * row2 * col1 * col2;
    const chi2 =
      denom > 0 ? (m * Math.pow(a * d - b * c, 2)) / denom : 0;
    const pVal = chiSquarePValue(chi2, 1);
    const pAfterLow = row1 > 0 ? (b / row1) * 100 : 0;
    const pAfterHigh = row2 > 0 ? (d / row2) * 100 : 0;

    tests.push({
      id: 'conditional-freq',
      name: 'Conditional Transition Independence (2×2)',
      sampleSize: m,
      sufficientSample: true,
      statisticDisplay: `χ² = ${chi2.toFixed(2)} (${pAfterLow.toFixed(
        1
      )}% vs ${pAfterHigh.toFixed(1)}%)`,
      pValue: pVal,
      status: pVal < 0.05 ? 'notable' : 'consistent',
      summary:
        pVal < 0.05
          ? `P(≥2x | prev <2x) = ${pAfterLow.toFixed(1)}% vs P(≥2x | prev ≥2x) = ${pAfterHigh.toFixed(
              1
            )}% (p = ${pVal.toFixed(4)}).`
          : `Next-round ≥2x rate after <2x (${pAfterLow.toFixed(
              1
            )}%) and after ≥2x (${pAfterHigh.toFixed(1)}%) are statistically indistinguishable (p = ${pVal.toFixed(
              3
            )}).`,
      assumptions: '2×2 Pearson chi-square test on adjacent transition pairs (df = 1).',
      limitation:
        'Tests only lag-1 pairwise transitions; any observed gap must be validated strictly out-of-sample.',
    });
  } else {
    tests.push({
      id: 'conditional-freq',
      name: 'Conditional Transition Independence (2×2)',
      sampleSize: Math.max(0, n - 1),
      sufficientSample: false,
      statisticDisplay: `n = ${n} (need ≥ 25)`,
      pValue: null,
      status: 'insufficient',
      summary: 'Need at least 25 rounds to compare conditional transition rates.',
      assumptions: 'Requires ≥ 5 expected transitions per cell.',
      limitation: 'Too few transition pairs to evaluate sequential dependence.',
    });
  }

  // 5. Change-Point Detection (Max two-sample split Z-score on >= 2.00x rate)
  let changePointIndex: number | null = null;
  if (n >= 40) {
    const minSeg = Math.max(15, Math.floor(n * 0.2));
    const prefix = new Array<number>(n + 1).fill(0);
    for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i] + binary2x[i];
    const totalHits = prefix[n];
    const pooledP = totalHits / n;

    let maxZ = 0;
    let bestSplit = minSeg;
    let leftRate = pooledP;
    let rightRate = pooledP;

    for (let k = minSeg; k <= n - minSeg; k++) {
      const p1 = prefix[k] / k;
      const p2 = (totalHits - prefix[k]) / (n - k);
      const se = Math.sqrt(pooledP * (1 - pooledP) * (1 / k + 1 / (n - k)));
      const z = se > 1e-9 ? Math.abs(p1 - p2) / se : 0;
      if (z > maxZ) {
        maxZ = z;
        bestSplit = k;
        leftRate = p1;
        rightRate = p2;
      }
    }

    // Approximate effective independent tests penalty for scanning multiple split points
    const effectiveTests = Math.max(2, Math.sqrt(n - 2 * minSeg + 1));
    const adjP = Math.min(1, twoTailedNormalP(maxZ) * effectiveTests);
    if (adjP < 0.05) {
      changePointIndex = bestSplit;
    }

    tests.push({
      id: 'change-point',
      name: 'Regime Change-Point Scan (≥ 2.00x Shift)',
      sampleSize: n,
      sufficientSample: true,
      statisticDisplay: `Max |Z| = ${maxZ.toFixed(2)} at #${bestSplit} (${(
        leftRate * 100
      ).toFixed(0)}% → ${(rightRate * 100).toFixed(0)}%)`,
      pValue: adjP,
      status: adjP < 0.05 ? 'notable' : 'consistent',
      summary:
        adjP < 0.05
          ? `Detected a rate shift near round #${bestSplit} (${(
              leftRate * 100
            ).toFixed(1)}% vs ${(rightRate * 100).toFixed(
              1
            )}%, adj p = ${adjP.toFixed(4)}).`
          : `No statistically significant structural shift in ≥2.00x frequency detected across the sequence (adj p = ${adjP.toFixed(
              3
            )}).`,
      assumptions:
        'Scans interior split points (20%–80% of sample) using pooled two-proportion Z with multiple-testing adjustment.',
      limitation:
        'A change-point in observed history can arise from natural clustering or spliced sessions—not proof of a rigged seed or future regime.',
    });
  } else {
    tests.push({
      id: 'change-point',
      name: 'Regime Change-Point Scan (≥ 2.00x Shift)',
      sampleSize: n,
      sufficientSample: false,
      statisticDisplay: `n = ${n} (need ≥ 40)`,
      pValue: null,
      status: 'insufficient',
      summary: 'Need at least 40 rounds to scan for regime change-points.',
      assumptions: 'Requires at least 15 rounds on each side of a candidate split.',
      limitation: 'Cannot detect structural shifts reliably on short sequences.',
    });
  }

  return {
    sampleSize: n,
    autocorrelationLags,
    changePointIndex,
    tests,
    globalDisclaimer:
      'Statistical tests measure whether this finite sample resembles an independent theoretical process. A p-value < 0.05 is NOT proof of game manipulation and does NOT establish a reliable predictive advantage.',
  };
}

import {
  AVIATOR_COLOR_ORDER,
  AVIATOR_RTP,
  AviatorColor,
  classifyAviatorColor,
  getParetoColorProbs,
} from './analysis';

export interface OutOfSampleModelMetric {
  id: 'pareto-baseline' | 'color-pattern' | 'numeric-rolling' | 'combined-adaptive';
  name: string;
  role: 'Mathematical Baseline' | 'Pattern Model' | 'Adaptive Ensemble';
  stepsEvaluated: number;
  brierScore: number; // Lower is better (0 = perfect, ~0.575 = Pareto baseline)
  logLoss: number; // Lower is better (nats)
  colorHitRatePct: number;
  bandHitRatePct: number;
  skillVsBaselinePct: number; // (1 - modelBrier / baselineBrier) * 100
  verdict: string;
}

export interface AnomalyCheckItem {
  id: string;
  title: string;
  status: 'nominal' | 'watch' | 'anomaly';
  statisticLabel: string;
  pValueApprox: number | null;
  summary: string;
}

export interface FlaggedRoundAnomaly {
  roundIndex: number; // 1-based chronological index
  value: number;
  color: AviatorColor;
  reason: string;
  severity: 'watch' | 'anomaly';
}

export interface AiEvaluationReport {
  totalRounds: number;
  evaluatedSteps: number;
  hasEnoughData: boolean;
  models: OutOfSampleModelMetric[];
  bestModelId: OutOfSampleModelMetric['id'];
  baselineComparisonSummary: string;
  anomalies: AnomalyCheckItem[];
  flaggedRounds: FlaggedRoundAnomaly[];
  observedColorRates: Record<AviatorColor, number>;
  theoreticalColorRates: Record<AviatorColor, number>;
}

type ColorDist = Record<AviatorColor, number>;

function emptyCounts(): Record<AviatorColor, number> {
  return { Blue: 0, Purple: 0, Pink: 0 };
}

function smooth(
  counts: Record<AviatorColor, number>,
  prior: ColorDist,
  strength: number
): ColorDist {
  const total = counts.Blue + counts.Purple + counts.Pink;
  const denom = total + strength;
  return {
    Blue: (counts.Blue + prior.Blue * strength) / denom,
    Purple: (counts.Purple + prior.Purple * strength) / denom,
    Pink: (counts.Pink + prior.Pink * strength) / denom,
  };
}

function brier(dist: ColorDist, actual: AviatorColor): number {
  let s = 0;
  for (const c of AVIATOR_COLOR_ORDER) {
    const d = dist[c] - (c === actual ? 1 : 0);
    s += d * d;
  }
  return s;
}

function crossEntropy(dist: ColorDist, actual: AviatorColor): number {
  const p = Math.max(1e-6, Math.min(1, dist[actual]));
  return -Math.log(p);
}

function topColor(dist: ColorDist): AviatorColor {
  let best: AviatorColor = 'Blue';
  let bestP = -1;
  for (const c of AVIATOR_COLOR_ORDER) {
    if (dist[c] > bestP) {
      bestP = dist[c];
      best = c;
    }
  }
  return best;
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 1.34;
  if (sorted.length === 1) return sorted[0];
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  return sorted[base + 1] !== undefined
    ? sorted[base] + rest * (sorted[base + 1] - sorted[base])
    : sorted[base];
}

const DEFAULT_BANDS: Record<AviatorColor, [number, number]> = {
  Blue: [1.14, 1.66],
  Purple: [2.4, 5.2],
  Pink: [13.0, 34.0],
};

function getColorBand(samples: number[], color: AviatorColor): [number, number] {
  if (samples.length < 4) return DEFAULT_BANDS[color];
  const logs = samples
    .filter((v) => v >= 1)
    .map((v) => Math.log(v))
    .sort((a, b) => a - b);
  if (logs.length < 4) return DEFAULT_BANDS[color];
  return [Math.exp(quantile(logs, 0.22)), Math.exp(quantile(logs, 0.78))];
}

/** Standard normal survival approximation (Abramowitz & Stegun 7.1.26) for two-tailed p-value */
function twoTailedNormalPValue(z: number): number {
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const erfcApprox =
    t *
    (0.254829592 +
      t *
        (-0.284496736 +
          t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) *
    Math.exp(-x * x);
  return Math.max(0, Math.min(1, erfcApprox));
}

/**
 * Runs strict out-of-sample (prequential walk-forward) evaluation comparing
 * adaptive AI/pattern models directly against the 97% RTP Pareto baseline,
 * plus statistical anomaly & randomness diagnostics.
 */
export function evaluateModelsAndAnomalies(
  chronologicalValues: number[]
): AiEvaluationReport {
  const total = chronologicalValues.length;
  const pareto = getParetoColorProbs(AVIATOR_RTP);
  const colors = chronologicalValues.map(classifyAviatorColor);

  const observedCounts = emptyCounts();
  for (const c of colors) observedCounts[c] += 1;
  const observedColorRates: Record<AviatorColor, number> = {
    Blue: total > 0 ? (observedCounts.Blue / total) * 100 : pareto.Blue * 100,
    Purple:
      total > 0 ? (observedCounts.Purple / total) * 100 : pareto.Purple * 100,
    Pink: total > 0 ? (observedCounts.Pink / total) * 100 : pareto.Pink * 100,
  };
  const theoreticalColorRates: Record<AviatorColor, number> = {
    Blue: pareto.Blue * 100,
    Purple: pareto.Purple * 100,
    Pink: pareto.Pink * 100,
  };

  // Online tables strictly updated AFTER scoring step i
  const overall = emptyCounts();
  const markov1: Record<AviatorColor, Record<AviatorColor, number>> = {
    Blue: emptyCounts(),
    Purple: emptyCounts(),
    Pink: emptyCounts(),
  };
  const bigram = new Map<string, Record<AviatorColor, number>>();
  const trigram = new Map<string, Record<AviatorColor, number>>();
  const valuesByColor: Record<AviatorColor, number[]> = {
    Blue: [],
    Purple: [],
    Pink: [],
  };

  const acc = {
    pareto: { steps: 0, brier: 0, logLoss: 0, hits: 0, bandHits: 0 },
    color: { steps: 0, brier: 0, logLoss: 0, hits: 0, bandHits: 0 },
    numeric: { steps: 0, brier: 0, logLoss: 0, hits: 0, bandHits: 0 },
    combined: { steps: 0, brier: 0, logLoss: 0, hits: 0, bandHits: 0 },
  };

  // Online adaptive Hedge weights for combined model
  let wPareto = 0.4;
  let wColor = 0.35;
  let wNumeric = 0.25;
  const eta = 0.35;

  const warmup = 10;

  for (let i = 0; i < total; i++) {
    const val = chronologicalValues[i];
    const col = colors[i];

    if (i >= warmup) {
      const c1 = colors[i - 1];
      const c2 = i >= 2 ? colors[i - 2] : null;
      const c3 = i >= 3 ? colors[i - 3] : null;

      // 1. Mathematical Pareto 97% RTP Baseline (memoryless)
      const dPareto: ColorDist = { ...pareto };
      const pPred = topColor(dPareto);
      const pBand = DEFAULT_BANDS[pPred];

      // 2. Color Pattern Model (Markov + Bigram + Trigram smoothed to Pareto prior)
      const basePrior = smooth(overall, pareto, 8);
      const m1 = smooth(markov1[c1], basePrior, 4);
      const b2Counts = c2 ? bigram.get(`${c2}>${c1}`) : undefined;
      const b2 = b2Counts ? smooth(b2Counts, m1, 4) : m1;
      const t3Counts = c3 && c2 ? trigram.get(`${c3}>${c2}>${c1}`) : undefined;
      const t3 = t3Counts ? smooth(t3Counts, b2, 4) : b2;
      const dColor: ColorDist = {
        Blue: m1.Blue * 0.35 + b2.Blue * 0.35 + t3.Blue * 0.3,
        Purple: m1.Purple * 0.35 + b2.Purple * 0.35 + t3.Purple * 0.3,
        Pink: m1.Pink * 0.35 + b2.Pink * 0.35 + t3.Pink * 0.3,
      };
      const cPred = topColor(dColor);
      const cBand = getColorBand(valuesByColor[cPred], cPred);

      // 3. Numeric Rolling Window Model (last 24 values)
      const winStart = Math.max(0, i - 24);
      const winCounts = emptyCounts();
      const winValsByColor: Record<AviatorColor, number[]> = {
        Blue: [],
        Purple: [],
        Pink: [],
      };
      for (let j = winStart; j < i; j++) {
        winCounts[colors[j]] += 1;
        winValsByColor[colors[j]].push(chronologicalValues[j]);
      }
      const dNumeric = smooth(winCounts, pareto, 6);
      const nPred = topColor(dNumeric);
      const nBand = getColorBand(winValsByColor[nPred], nPred);

      // 4. Combined Adaptive Ensemble (Hedge weights learned strictly on past steps)
      const dCombined: ColorDist = {
        Blue:
          dPareto.Blue * wPareto +
          dColor.Blue * wColor +
          dNumeric.Blue * wNumeric,
        Purple:
          dPareto.Purple * wPareto +
          dColor.Purple * wColor +
          dNumeric.Purple * wNumeric,
        Pink:
          dPareto.Pink * wPareto +
          dColor.Pink * wColor +
          dNumeric.Pink * wNumeric,
      };
      const combPred = topColor(dCombined);
      const combBand = getColorBand(valuesByColor[combPred], combPred);

      const bP = brier(dPareto, col);
      const bC = brier(dColor, col);
      const bN = brier(dNumeric, col);
      const bComb = brier(dCombined, col);

      acc.pareto.steps += 1;
      acc.pareto.brier += bP;
      acc.pareto.logLoss += crossEntropy(dPareto, col);
      if (pPred === col) acc.pareto.hits += 1;
      if (val >= pBand[0] && val <= pBand[1]) acc.pareto.bandHits += 1;

      acc.color.steps += 1;
      acc.color.brier += bC;
      acc.color.logLoss += crossEntropy(dColor, col);
      if (cPred === col) acc.color.hits += 1;
      if (val >= cBand[0] && val <= cBand[1]) acc.color.bandHits += 1;

      acc.numeric.steps += 1;
      acc.numeric.brier += bN;
      acc.numeric.logLoss += crossEntropy(dNumeric, col);
      if (nPred === col) acc.numeric.hits += 1;
      if (val >= nBand[0] && val <= nBand[1]) acc.numeric.bandHits += 1;

      acc.combined.steps += 1;
      acc.combined.brier += bComb;
      acc.combined.logLoss += crossEntropy(dCombined, col);
      if (combPred === col) acc.combined.hits += 1;
      if (val >= combBand[0] && val <= combBand[1]) acc.combined.bandHits += 1;

      // Update Hedge weights using out-of-sample Brier loss
      const nextP = Math.max(0.08, wPareto * Math.exp(-eta * bP));
      const nextC = Math.max(0.08, wColor * Math.exp(-eta * bC));
      const nextN = Math.max(0.08, wNumeric * Math.exp(-eta * bN));
      const wSum = nextP + nextC + nextN;
      wPareto = nextP / wSum;
      wColor = nextC / wSum;
      wNumeric = nextN / wSum;
    }

    // Update online tables strictly after scoring
    if (i >= 1) {
      const c1 = colors[i - 1];
      const c2 = i >= 2 ? colors[i - 2] : null;
      const c3 = i >= 3 ? colors[i - 3] : null;
      markov1[c1][col] += 1;
      if (c2) {
        const k = `${c2}>${c1}`;
        const rec = bigram.get(k) ?? emptyCounts();
        rec[col] += 1;
        bigram.set(k, rec);
      }
      if (c3 && c2) {
        const k = `${c3}>${c2}>${c1}`;
        const rec = trigram.get(k) ?? emptyCounts();
        rec[col] += 1;
        trigram.set(k, rec);
      }
    }
    overall[col] += 1;
    valuesByColor[col].push(val);
  }

  const evaluatedSteps = acc.pareto.steps;
  const hasEnoughData = evaluatedSteps >= 10;
  const baselineBrier =
    evaluatedSteps > 0 ? acc.pareto.brier / evaluatedSteps : 0.575;

  const makeMetric = (
    id: OutOfSampleModelMetric['id'],
    name: string,
    role: OutOfSampleModelMetric['role'],
    bucket: typeof acc.pareto
  ): OutOfSampleModelMetric => {
    const steps = bucket.steps;
    const avgBrier = steps > 0 ? bucket.brier / steps : baselineBrier;
    const avgLogLoss = steps > 0 ? bucket.logLoss / steps : 0.95;
    const hitPct = steps > 0 ? (bucket.hits / steps) * 100 : 0;
    const bandPct = steps > 0 ? (bucket.bandHits / steps) * 100 : 0;
    const skill =
      id === 'pareto-baseline' || baselineBrier <= 0
        ? 0
        : (1 - avgBrier / baselineBrier) * 100;

    let verdict = 'Mathematical reference benchmark (memoryless 97% RTP)';
    if (id !== 'pareto-baseline') {
      if (steps < 10) {
        verdict = 'Need ≥ 20 rounds for out-of-sample evaluation';
      } else if (skill > 2.5) {
        verdict =
          steps < 150
            ? 'Slight short-sample lift vs baseline — validate on 200+ rounds'
            : 'Lower Brier error than baseline on stored history';
      } else if (skill >= -2.5) {
        verdict = 'Performs inline with memoryless 97% RTP randomness';
      } else {
        verdict = 'Trails 97% RTP baseline (local pattern noise/overfitting)';
      }
    }

    return {
      id,
      name,
      role,
      stepsEvaluated: steps,
      brierScore: avgBrier,
      logLoss: avgLogLoss,
      colorHitRatePct: hitPct,
      bandHitRatePct: bandPct,
      skillVsBaselinePct: skill,
      verdict,
    };
  };

  const models: OutOfSampleModelMetric[] = [
    makeMetric(
      'pareto-baseline',
      'Pareto 97% RTP Baseline',
      'Mathematical Baseline',
      acc.pareto
    ),
    makeMetric(
      'color-pattern',
      'Color Pattern (Blue/Purple/Pink)',
      'Pattern Model',
      acc.color
    ),
    makeMetric(
      'numeric-rolling',
      'Rolling Numeric Window',
      'Pattern Model',
      acc.numeric
    ),
    makeMetric(
      'combined-adaptive',
      'Adaptive Hedge Ensemble',
      'Adaptive Ensemble',
      acc.combined
    ),
  ];

  const sortedByBrier = [...models].sort((a, b) => a.brierScore - b.brierScore);
  const bestModel = sortedByBrier[0];

  let baselineComparisonSummary =
    'Record at least 20 rounds to benchmark adaptive models out-of-sample against the 97% RTP Pareto baseline.';
  if (hasEnoughData) {
    const adaptive = models.find((m) => m.id === 'combined-adaptive')!;
    if (bestModel.id === 'pareto-baseline') {
      baselineComparisonSummary = `Across ${evaluatedSteps} out-of-sample steps, the memoryless 97% RTP Pareto baseline achieved the lowest Brier error (${baselineBrier.toFixed(
        3
      )}), consistent with independent Provably Fair rounds.`;
    } else {
      baselineComparisonSummary = `Across ${evaluatedSteps} out-of-sample steps, ${bestModel.name} scored ${bestModel.brierScore.toFixed(
        3
      )} Brier (${bestModel.skillVsBaselinePct >= 0 ? '+' : ''}${bestModel.skillVsBaselinePct.toFixed(
        1
      )}% vs baseline ${baselineBrier.toFixed(
        3
      )}). Adaptive ensemble skill: ${adaptive.skillVsBaselinePct >= 0 ? '+' : ''}${adaptive.skillVsBaselinePct.toFixed(
        1
      )}%.`;
    }
  }

  // --- Statistical Anomaly Detection Suite ---
  const anomalies: AnomalyCheckItem[] = [];
  const flaggedRounds: FlaggedRoundAnomaly[] = [];

  // 1. Chi-Square Goodness-of-Fit vs 97% RTP Pareto (df = 2 => exact p = exp(-chi2 / 2))
  if (total >= 15) {
    const expBlue = total * pareto.Blue;
    const expPurple = total * pareto.Purple;
    const expPink = total * pareto.Pink;
    const chi2 =
      Math.pow(observedCounts.Blue - expBlue, 2) / expBlue +
      Math.pow(observedCounts.Purple - expPurple, 2) / expPurple +
      Math.pow(observedCounts.Pink - expPink, 2) / expPink;
    const pVal = Math.exp(-chi2 / 2);
    const status: AnomalyCheckItem['status'] =
      pVal < 0.01 ? 'anomaly' : pVal < 0.05 ? 'watch' : 'nominal';
    anomalies.push({
      id: 'chi-square',
      title: 'Color Distribution Fit (Chi-Square vs 97% RTP)',
      status,
      statisticLabel: `χ² = ${chi2.toFixed(2)} (df=2)`,
      pValueApprox: pVal,
      summary:
        status === 'nominal'
          ? `Observed Blue/Purple/Pink counts (${observedColorRates.Blue.toFixed(
              1
            )}% / ${observedColorRates.Purple.toFixed(1)}% / ${observedColorRates.Pink.toFixed(
              1
            )}%) fit the 97% RTP Pareto curve well.`
          : `Observed color proportions deviate noticeably from 51.5% / 38.8% / 9.7% theoretical rates (p = ${pVal.toFixed(
              3
            )}).`,
    });
  } else {
    anomalies.push({
      id: 'chi-square',
      title: 'Color Distribution Fit (Chi-Square vs 97% RTP)',
      status: 'nominal',
      statisticLabel: `n = ${total} (< 15)`,
      pValueApprox: null,
      summary: 'Need at least 15 rounds to test distribution fit reliably.',
    });
  }

  // 2. Wald-Wolfowitz Runs Test for Independence (Blue vs >= 2x)
  const n1 = observedCounts.Blue;
  const n2 = total - n1;
  if (total >= 15 && n1 >= 3 && n2 >= 3) {
    let runs = 1;
    for (let i = 1; i < total; i++) {
      const prevBlue = colors[i - 1] === 'Blue';
      const curBlue = colors[i] === 'Blue';
      if (prevBlue !== curBlue) runs += 1;
    }
    const expectedRuns = (2 * n1 * n2) / total + 1;
    const varianceRuns =
      (2 * n1 * n2 * (2 * n1 * n2 - total)) / (total * total * (total - 1));
    const zRuns =
      varianceRuns > 0 ? (runs - expectedRuns) / Math.sqrt(varianceRuns) : 0;
    const pRuns = twoTailedNormalPValue(zRuns);
    const status: AnomalyCheckItem['status'] =
      pRuns < 0.01 ? 'anomaly' : pRuns < 0.05 ? 'watch' : 'nominal';
    anomalies.push({
      id: 'runs-test',
      title: 'Streak Independence (Wald-Wolfowitz Runs Test)',
      status,
      statisticLabel: `${runs} runs (exp ${expectedRuns.toFixed(1)}, Z=${zRuns.toFixed(
        2
      )})`,
      pValueApprox: pRuns,
      summary:
        status === 'nominal'
          ? 'Alternations between Blue (<2x) and 2x+ rounds show no statistically significant autocorrelation.'
          : zRuns < 0
            ? 'Fewer runs than expected — rounds show heavier streak clustering than typical.'
            : 'More runs than expected — rounds are alternating more rapidly than typical.',
    });
  } else {
    anomalies.push({
      id: 'runs-test',
      title: 'Streak Independence (Wald-Wolfowitz Runs Test)',
      status: 'nominal',
      statisticLabel: `n = ${total}`,
      pValueApprox: null,
      summary: 'Need at least 15 mixed rounds to test streak independence.',
    });
  }

  // 3. Rolling 20-Round Bust Cluster Z-Score
  const recentN = Math.min(20, total);
  if (recentN >= 8) {
    const recentSlice = colors.slice(-recentN);
    const recentBlues = recentSlice.filter((c) => c === 'Blue').length;
    const pBlue = pareto.Blue;
    const sd = Math.sqrt((pBlue * (1 - pBlue)) / recentN);
    const zBlue = (recentBlues / recentN - pBlue) / sd;
    const pVal = twoTailedNormalPValue(zBlue);
    const status: AnomalyCheckItem['status'] =
      Math.abs(zBlue) >= 2.5 ? 'anomaly' : Math.abs(zBlue) >= 1.8 ? 'watch' : 'nominal';
    anomalies.push({
      id: 'rolling-z',
      title: `Recent ${recentN}-Round Volatility Z-Score`,
      status,
      statisticLabel: `Z = ${zBlue >= 0 ? '+' : ''}${zBlue.toFixed(2)} (${recentBlues}/${recentN} Blue)`,
      pValueApprox: pVal,
      summary:
        status === 'nominal'
          ? `Recent ${recentN}-round Blue rate (${((recentBlues / recentN) * 100).toFixed(
              0
            )}%) is within normal binomial variance.`
          : zBlue > 0
            ? `Elevated recent Blue bust cluster (${((recentBlues / recentN) * 100).toFixed(
                0
              )}% vs 51.5% expected) — high Martingale drawdown hazard.`
            : `Unusually strong 2x+ cluster recently (${(
                (1 - recentBlues / recentN) *
                100
              ).toFixed(0)}% ≥ 2.00x).`,
    });
  }

  // 4. Pink Drought & Extreme Outlier Flags
  let curBlueStreak = 0;
  let roundsSincePink = 0;
  let maxPinkDrought = 0;
  for (let i = 0; i < total; i++) {
    const v = chronologicalValues[i];
    const c = colors[i];
    if (c === 'Blue') {
      curBlueStreak += 1;
      if (curBlueStreak === 7 || curBlueStreak === 10) {
        flaggedRounds.push({
          roundIndex: i + 1,
          value: v,
          color: c,
          reason: `${curBlueStreak} consecutive Blue (<2x) rounds — extreme bust streak`,
          severity: curBlueStreak >= 9 ? 'anomaly' : 'watch',
        });
      }
    } else {
      curBlueStreak = 0;
    }

    if (c === 'Pink') {
      roundsSincePink = 0;
      if (v >= 50) {
        flaggedRounds.push({
          roundIndex: i + 1,
          value: v,
          color: c,
          reason: `Extreme Pareto tail outlier (${v.toFixed(2)}x, theoretical prob ${(
            (0.97 / v) *
            100
          ).toFixed(2)}%)`,
          severity: v >= 100 ? 'anomaly' : 'watch',
        });
      }
    } else {
      roundsSincePink += 1;
      if (roundsSincePink > maxPinkDrought) maxPinkDrought = roundsSincePink;
    }
  }

  const pinkDroughtStatus: AnomalyCheckItem['status'] =
    roundsSincePink >= 35
      ? 'anomaly'
      : roundsSincePink >= 22
        ? 'watch'
        : 'nominal';
  anomalies.push({
    id: 'pink-drought',
    title: 'Pink (10x+) Tail Gap Monitor',
    status: pinkDroughtStatus,
    statisticLabel: `${roundsSincePink} since Pink (max ${maxPinkDrought})`,
    pValueApprox: Math.pow(1 - pareto.Pink, roundsSincePink),
    summary:
      pinkDroughtStatus === 'nominal'
        ? 'Current gap since last 10x+ round is inside typical geometric tail expectations (median gap ~7 rounds).'
        : `A gap of ${roundsSincePink} rounds without 10x+ occurs ~${(
            Math.pow(1 - pareto.Pink, roundsSincePink) * 100
          ).toFixed(1)}% of the time by chance; next-round Pink odds remain ~9.7%.`,
  });

  return {
    totalRounds: total,
    evaluatedSteps,
    hasEnoughData,
    models,
    bestModelId: bestModel.id,
    baselineComparisonSummary,
    anomalies,
    flaggedRounds: flaggedRounds.slice(-12).reverse(),
    observedColorRates,
    theoreticalColorRates,
  };
}

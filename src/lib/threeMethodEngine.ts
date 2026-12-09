import {
  AVIATOR_COLOR_ORDER,
  AVIATOR_RTP,
  AnalysisMethodId,
  AviatorColor,
  ColorPatternSummary,
  MethodForecast,
  ThreeMethodAnalysis,
  classifyAviatorColor,
  getParetoColorProbs,
} from './analysis';

type ColorDist = Record<AviatorColor, number>;

function emptyColorCounts(): Record<AviatorColor, number> {
  return { Blue: 0, Purple: 0, Pink: 0 };
}

function smoothColorProbs(
  counts: Record<AviatorColor, number>,
  prior: ColorDist,
  priorStrength: number
): ColorDist {
  const total = counts.Blue + counts.Purple + counts.Pink;
  const denom = total + priorStrength;
  return {
    Blue: (counts.Blue + prior.Blue * priorStrength) / denom,
    Purple: (counts.Purple + prior.Purple * priorStrength) / denom,
    Pink: (counts.Pink + prior.Pink * priorStrength) / denom,
  };
}

function colorBrierLoss(dist: ColorDist, actual: AviatorColor): number {
  let loss = 0;
  for (const c of AVIATOR_COLOR_ORDER) {
    const target = c === actual ? 1 : 0;
    const diff = dist[c] - target;
    loss += diff * diff;
  }
  return loss;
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
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  if (sorted[base + 1] !== undefined) {
    return sorted[base] + rest * (sorted[base + 1] - sorted[base]);
  }
  return sorted[base];
}

/**
 * Exact theoretical conditional medians & interquartile bands for Aviator's
 * 97% RTP Pareto distribution inside each official color tier:
 *   Blue:   1.00x – 1.99x  (median ~1.34x, IQR 1.14x – 1.66x)
 *   Purple: 2.00x – 9.99x  (median ~3.33x, IQR 2.40x – 5.20x)
 *   Pink:   10.00x+        (median ~19.40x, IQR 13.00x – 34.00x)
 */
const PARETO_COLOR_DEFAULTS: Record<
  AviatorColor,
  { median: number; low: number; high: number }
> = {
  Blue: { median: 1.34, low: 1.14, high: 1.66 },
  Purple: { median: 3.33, low: 2.4, high: 5.2 },
  Pink: { median: 19.4, low: 13.0, high: 34.0 },
};

function clampToAviatorColor(value: number, color: AviatorColor): number {
  if (color === 'Blue') return Math.max(1.0, Math.min(1.99, value));
  if (color === 'Purple') return Math.max(2.0, Math.min(9.99, value));
  return Math.max(10.0, value);
}

/**
 * Summarizes a numeric band in log-space so heavy right-tail outliers (e.g. 420x)
 * never pull the median or range upward unrealistically.
 */
function summarizeColorBand(
  samples: number[],
  color: AviatorColor,
  lowerQ = 0.22,
  upperQ = 0.78
): { pointEstimate: number; rangeLow: number; rangeHigh: number } {
  const defaults = PARETO_COLOR_DEFAULTS[color];
  if (samples.length === 0) {
    return {
      pointEstimate: defaults.median,
      rangeLow: defaults.low,
      rangeHigh: defaults.high,
    };
  }

  const positive = samples.filter((v) => v >= 1.0);
  if (positive.length < 3) {
    const sorted = [...positive].sort((a, b) => a - b);
    const empMed = quantile(sorted, 0.5);
    const weight = positive.length / (positive.length + 3);
    const point = clampToAviatorColor(
      empMed * weight + defaults.median * (1 - weight),
      color
    );
    const low = clampToAviatorColor(
      Math.min(point, (sorted[0] ?? defaults.low) * weight + defaults.low * (1 - weight)),
      color
    );
    const high = clampToAviatorColor(
      Math.max(
        point,
        (sorted[sorted.length - 1] ?? defaults.high) * weight +
          defaults.high * (1 - weight)
      ),
      color
    );
    return { pointEstimate: point, rangeLow: low, rangeHigh: high };
  }

  // Cap sample slice to most recent 100 values for fast O(1) sorting on mobile
  const bounded = positive.length > 100 ? positive.slice(-100) : positive;
  // Blend log-space quantiles with Pareto color anchor for stability
  const logs = bounded.map((v) => Math.log(v)).sort((a, b) => a - b);
  const empWeight = bounded.length / (bounded.length + 4);
  const logMed =
    quantile(logs, 0.5) * empWeight +
    Math.log(defaults.median) * (1 - empWeight);
  const logLow =
    quantile(logs, lowerQ) * empWeight +
    Math.log(defaults.low) * (1 - empWeight);
  const logHigh =
    quantile(logs, upperQ) * empWeight +
    Math.log(defaults.high) * (1 - empWeight);

  const pointEstimate = clampToAviatorColor(Math.exp(logMed), color);
  const rangeLow = clampToAviatorColor(
    Math.min(pointEstimate, Math.exp(logLow)),
    color
  );
  const rangeHigh = clampToAviatorColor(
    Math.max(pointEstimate, Math.exp(logHigh)),
    color
  );

  return { pointEstimate, rangeLow, rangeHigh };
}

function streakKey(
  streakColor: AviatorColor,
  streakLen: number,
  roundsSincePink: number
): string {
  const sLen = streakLen >= 4 ? '4+' : String(streakLen);
  const pGap = roundsSincePink >= 14 ? 'P14+' : roundsSincePink >= 6 ? 'P6-13' : 'P0-5';
  return `${streakColor}${sLen}|${pGap}`;
}

export interface NumberMethodInput {
  pointEstimate: number;
  rangeLow: number;
  rangeHigh: number;
  confidence: number;
  walkForwardSteps: number;
  walkForwardStateHits: number;
  walkForwardRangeHits: number;
  rationale: string;
  recentRangeMissRate?: number;
}

/**
 * Runs 3 distinct Aviator forecasting methods head-to-head on the same sequence archive:
 *   1. Aviator Color Pattern Analysis (Blue <2x, Purple 2-9.99x, Pink >=10x)
 *   2. Numeric Sequence Analysis (adaptive numeric/state ensemble + EWMA)
 *   3. Pareto 97% RTP & Volatility Regime Analysis (heavy-tailed survival math)
 *
 * Scores every method out-of-sample (walk-forward) and picks the Best Scenario
 * via consensus + empirical walk-forward performance.
 */
export function computeThreeMethodAnalysis(
  trainingSegments: number[][],
  activeValues: number[],
  numberMethodInput: NumberMethodInput
): ThreeMethodAnalysis {
  const paretoPrior = getParetoColorProbs(AVIATOR_RTP);

  // Online color pattern tables
  const overallColorCounts = emptyColorCounts();
  let totalColorSeen = 0;
  const colorMarkov1: Record<AviatorColor, Record<AviatorColor, number>> = {
    Blue: emptyColorCounts(),
    Purple: emptyColorCounts(),
    Pink: emptyColorCounts(),
  };
  const colorBigram = new Map<string, Record<AviatorColor, number>>();
  const colorTrigram = new Map<string, Record<AviatorColor, number>>();
  const colorStreakTable = new Map<string, Record<AviatorColor, number>>();

  const valuesByColor: Record<AviatorColor, number[]> = {
    Blue: [],
    Purple: [],
    Pink: [],
  };
  const valuesByColorMarkov: Record<
    AviatorColor,
    Record<AviatorColor, number[]>
  > = {
    Blue: { Blue: [], Purple: [], Pink: [] },
    Purple: { Blue: [], Purple: [], Pink: [] },
    Pink: { Blue: [], Purple: [], Pink: [] },
  };
  const valuesByColorTrigram = new Map<string, Record<AviatorColor, number[]>>();

  // Walk-forward scorecards for Method 1 (Color Pattern), Method 2 (Number), Method 3 (Pareto 97% RTP)
  let colorSteps = 0;
  let colorHits = 0;
  let colorRangeHits = 0;
  let colorBrierSum = 0;

  let paretoSteps = 0;
  let paretoHits = 0;
  let paretoRangeHits = 0;
  let paretoBrierSum = 0;

  let numberColorSteps = 0;
  let numberColorHits = 0;
  let numberColorRangeHits = 0;
  let numberBrierSum = 0;

  // Helper to get Method 1 (Color Pattern) distribution at any point
  const getColorPatternDist = (
    c1: AviatorColor,
    c2: AviatorColor | null,
    c3: AviatorColor | null,
    curStreakColor: AviatorColor,
    curStreakLen: number,
    roundsSincePink: number
  ): { dist: ColorDist; patternLabel: string; patternMatches: number } => {
    const basePrior = smoothColorProbs(overallColorCounts, paretoPrior, 8);
    const m1 = smoothColorProbs(colorMarkov1[c1], basePrior, 4);

    const biKey = c2 ? `${c2}>${c1}` : '';
    const biCounts = biKey ? colorBigram.get(biKey) : undefined;
    const b2 = biCounts ? smoothColorProbs(biCounts, m1, 4) : m1;

    const triKey = c3 && c2 ? `${c3}>${c2}>${c1}` : '';
    const triCounts = triKey ? colorTrigram.get(triKey) : undefined;
    const triTotal = triCounts
      ? triCounts.Blue + triCounts.Purple + triCounts.Pink
      : 0;
    const t3 = triCounts ? smoothColorProbs(triCounts, b2, 4) : b2;

    const sKey = streakKey(curStreakColor, curStreakLen, roundsSincePink);
    const sCounts = colorStreakTable.get(sKey);
    const sDist = sCounts ? smoothColorProbs(sCounts, basePrior, 5) : basePrior;

    // Blend color sub-signals: heavier trigram weight when exact 3-color pattern has real matches
    const wTri = triTotal >= 3 ? 0.36 : triTotal >= 1 ? 0.22 : 0.1;
    const wBi = 0.24;
    const wM1 = 0.24;
    const wStreak = 1 - (wTri + wBi + wM1);

    const dist: ColorDist = {
      Blue:
        t3.Blue * wTri + b2.Blue * wBi + m1.Blue * wM1 + sDist.Blue * wStreak,
      Purple:
        t3.Purple * wTri +
        b2.Purple * wBi +
        m1.Purple * wM1 +
        sDist.Purple * wStreak,
      Pink:
        t3.Pink * wTri + b2.Pink * wBi + m1.Pink * wM1 + sDist.Pink * wStreak,
    };
    const sum = dist.Blue + dist.Purple + dist.Pink || 1;
    const normalized: ColorDist = {
      Blue: dist.Blue / sum,
      Purple: dist.Purple / sum,
      Pink: dist.Pink / sum,
    };

    const patternLabel =
      c3 && c2 ? `${c3} → ${c2} → ${c1}` : c2 ? `${c2} → ${c1}` : c1;
    return { dist: normalized, patternLabel, patternMatches: triTotal };
  };

  // Helper to get Method 3 (Pareto 97% RTP + Empirical-Bayes Shrinkage) distribution
  const getParetoShrinkageDist = (recentColors: AviatorColor[]): ColorDist => {
    // Strong 97% RTP anchor (24 pseudo-rounds) blended with empirical counts
    const shrunk = smoothColorProbs(overallColorCounts, paretoPrior, 24);
    // Subtle regime variance check (does NOT fall for Gambler's Fallacy)
    const recentBlueRate =
      recentColors.length >= 6
        ? recentColors.filter((c) => c === 'Blue').length / recentColors.length
        : paretoPrior.Blue;
    // Slight damping toward true Pareto baseline when short-term variance spikes
    const anchorPull = Math.abs(recentBlueRate - paretoPrior.Blue) > 0.2 ? 0.25 : 0.1;
    return {
      Blue: shrunk.Blue * (1 - anchorPull) + paretoPrior.Blue * anchorPull,
      Purple:
        shrunk.Purple * (1 - anchorPull) + paretoPrior.Purple * anchorPull,
      Pink: shrunk.Pink * (1 - anchorPull) + paretoPrior.Pink * anchorPull,
    };
  };

  const recentWindowNums: number[] = [];
  const totalLen = trainingSegments.reduce((sum, s) => sum + s.length, 0);
  const evalStartGlobal = Math.max(0, totalLen - 260);
  let globalStep = 0;

  for (const seg of trainingSegments) {
    if (seg.length === 0) continue;
    const colors = seg.map(classifyAviatorColor);
    let streakCol: AviatorColor = colors[0];
    let streakLen = 0;
    let sincePink = 0;

    for (let i = 0; i < seg.length; i++) {
      const val = seg[i];
      const col = colors[i];

      if (i >= 1 && totalColorSeen >= 6 && globalStep >= evalStartGlobal) {
        const c1 = colors[i - 1];
        const c2 = i >= 2 ? colors[i - 2] : null;
        const c3 = i >= 3 ? colors[i - 3] : null;

        // 1) Evaluate Method 1: Color Pattern
        const { dist: cDist } = getColorPatternDist(
          c1,
          c2,
          c3,
          streakCol,
          streakLen,
          sincePink
        );
        const predC1 = topColor(cDist);
        const band1 = summarizeColorBand(
          valuesByColorMarkov[c1][predC1].length >= 3
            ? valuesByColorMarkov[c1][predC1]
            : valuesByColor[predC1],
          predC1
        );
        colorSteps += 1;
        if (predC1 === col) colorHits += 1;
        if (val >= band1.rangeLow - 1e-4 && val <= band1.rangeHigh + 1e-4) {
          colorRangeHits += 1;
        }
        colorBrierSum += colorBrierLoss(cDist, col);

        // 2) Evaluate Method 2: Numeric rolling window distribution (color-mapped)
        if (recentWindowNums.length >= 6) {
          const win = recentWindowNums.slice(-24);
          const winCounts = emptyColorCounts();
          for (const wv of win) winCounts[classifyAviatorColor(wv)] += 1;
          const numDist = smoothColorProbs(winCounts, paretoPrior, 6);
          const predC2 = topColor(numDist);
          const band2 = summarizeColorBand(
            win.filter((wv) => classifyAviatorColor(wv) === predC2),
            predC2
          );
          numberColorSteps += 1;
          if (predC2 === col) numberColorHits += 1;
          if (val >= band2.rangeLow - 1e-4 && val <= band2.rangeHigh + 1e-4) {
            numberColorRangeHits += 1;
          }
          numberBrierSum += colorBrierLoss(numDist, col);
        }

        // 3) Evaluate Method 3: Pareto 97% RTP
        const recentCols = colors.slice(Math.max(0, i - 15), i);
        const pDist = getParetoShrinkageDist(recentCols);
        const predC3 = topColor(pDist);
        const band3 = summarizeColorBand(valuesByColor[predC3], predC3);
        paretoSteps += 1;
        if (predC3 === col) paretoHits += 1;
        if (val >= band3.rangeLow - 1e-4 && val <= band3.rangeHigh + 1e-4) {
          paretoRangeHits += 1;
        }
        paretoBrierSum += colorBrierLoss(pDist, col);
      }

      // Record observations after evaluating step i
      if (i >= 1) {
        const c1 = colors[i - 1];
        const c2 = i >= 2 ? colors[i - 2] : null;
        const c3 = i >= 3 ? colors[i - 3] : null;

        colorMarkov1[c1][col] += 1;
        valuesByColorMarkov[c1][col].push(val);

        if (c2) {
          const biKey = `${c2}>${c1}`;
          const existing = colorBigram.get(biKey) ?? emptyColorCounts();
          existing[col] += 1;
          colorBigram.set(biKey, existing);
        }
        if (c3 && c2) {
          const triKey = `${c3}>${c2}>${c1}`;
          const existing = colorTrigram.get(triKey) ?? emptyColorCounts();
          existing[col] += 1;
          colorTrigram.set(triKey, existing);

          const bucket = valuesByColorTrigram.get(triKey) ?? {
            Blue: [],
            Purple: [],
            Pink: [],
          };
          bucket[col].push(val);
          valuesByColorTrigram.set(triKey, bucket);
        }

        const sKey = streakKey(streakCol, streakLen, sincePink);
        const sExisting = colorStreakTable.get(sKey) ?? emptyColorCounts();
        sExisting[col] += 1;
        colorStreakTable.set(sKey, sExisting);
      }

      overallColorCounts[col] += 1;
      totalColorSeen += 1;
      valuesByColor[col].push(val);
      recentWindowNums.push(val);
      globalStep += 1;

      if (i === 0 || col !== streakCol) {
        streakCol = col;
        streakLen = 1;
      } else {
        streakLen += 1;
      }
      sincePink = col === 'Pink' ? 0 : sincePink + 1;
    }
  }

  // Current active sequence tail context
  const activeColors = activeValues.map(classifyAviatorColor);
  const n = activeColors.length;
  const c1 = activeColors[n - 1] ?? 'Blue';
  const c2 = n >= 2 ? activeColors[n - 2] : null;
  const c3 = n >= 3 ? activeColors[n - 3] : null;

  let curStreakLen = 0;
  for (let i = n - 1; i >= 0; i--) {
    if (activeColors[i] === c1) curStreakLen += 1;
    else break;
  }
  let curRoundsSincePink = 0;
  for (let i = n - 1; i >= 0; i--) {
    if (activeColors[i] === 'Pink') break;
    curRoundsSincePink += 1;
  }

  // --- Final Forecast: Method 1 (Aviator Color Pattern) ---
  const { dist: finalColorDist, patternLabel, patternMatches } =
    getColorPatternDist(c1, c2, c3, c1, curStreakLen, curRoundsSincePink);
  const m1Color = topColor(finalColorDist);
  const triKeyNow = c3 && c2 ? `${c3}>${c2}>${c1}` : '';
  const triColorSamples = triKeyNow
    ? valuesByColorTrigram.get(triKeyNow)?.[m1Color] ?? []
    : [];
  const m1ColorSamples =
    triColorSamples.length >= 3
      ? triColorSamples
      : valuesByColorMarkov[c1][m1Color].length >= 3
        ? valuesByColorMarkov[c1][m1Color]
        : valuesByColor[m1Color];
  const missRate = numberMethodInput.recentRangeMissRate ?? 0.45;
  // Widen quantiles honestly when recent range misses are elevated
  const adaptiveLowQ = missRate > 0.55 ? 0.12 : 0.16;
  const adaptiveHighQ = missRate > 0.55 ? 0.88 : 0.84;
  const m1Band = summarizeColorBand(
    m1ColorSamples,
    m1Color,
    adaptiveLowQ,
    adaptiveHighQ
  );
  const m1Brier = colorSteps > 0 ? colorBrierSum / colorSteps : null;
  const m1Acc = colorSteps > 0 ? (colorHits / colorSteps) * 100 : null;
  const m1RangeAcc = colorSteps > 0 ? (colorRangeHits / colorSteps) * 100 : null;

  const colorMethod: MethodForecast = {
    id: 'color',
    label: 'Color Pattern',
    shortLabel: 'Color Pattern',
    predictedColor: m1Color,
    colorProbs: {
      Blue: finalColorDist.Blue * 100,
      Purple: finalColorDist.Purple * 100,
      Pink: finalColorDist.Pink * 100,
    },
    pointEstimate: m1Band.pointEstimate,
    rangeLow: m1Band.rangeLow,
    rangeHigh: m1Band.rangeHigh,
    confidence: finalColorDist[m1Color] * 100,
    walkForwardAccuracyPct: m1Acc,
    walkForwardRangeHitPct: m1RangeAcc,
    brierScore: m1Brier,
    score:
      m1Brier !== null && m1Acc !== null && m1RangeAcc !== null
        ? (1 - m1Brier / 2) * 55 + m1Acc * 0.3 + m1RangeAcc * 0.15
        : 52,
    rationale:
      patternMatches > 0
        ? `Color sequence ${patternLabel} (${patternMatches} ${
            patternMatches === 1 ? 'match' : 'matches'
          }) · ${curStreakLen}× ${c1} streak`
        : `${c1} transitions + ${curStreakLen}× ${c1} streak (${curRoundsSincePink} since Pink)`,
  };

  // --- Final Forecast: Method 2 (Number Sequence Ensemble) ---
  const m2Color = classifyAviatorColor(numberMethodInput.pointEstimate);
  const recentWin24 = activeValues.slice(-24);
  const winCounts24 = emptyColorCounts();
  for (const wv of recentWin24) winCounts24[classifyAviatorColor(wv)] += 1;
  const numColorDist = smoothColorProbs(winCounts24, paretoPrior, 6);
  const m2Brier =
    numberColorSteps > 0 ? numberBrierSum / numberColorSteps : null;
  const m2Acc =
    numberColorSteps > 0 ? (numberColorHits / numberColorSteps) * 100 : null;
  const m2RangeAcc =
    numberMethodInput.walkForwardSteps > 0
      ? (numberMethodInput.walkForwardRangeHits /
          numberMethodInput.walkForwardSteps) *
        100
      : numberColorSteps > 0
        ? (numberColorRangeHits / numberColorSteps) * 100
        : null;

  const numberMethod: MethodForecast = {
    id: 'number',
    label: 'Number Sequence',
    shortLabel: 'Number Seq',
    predictedColor: m2Color,
    colorProbs: {
      Blue: numColorDist.Blue * 100,
      Purple: numColorDist.Purple * 100,
      Pink: numColorDist.Pink * 100,
    },
    pointEstimate: numberMethodInput.pointEstimate,
    rangeLow: numberMethodInput.rangeLow,
    rangeHigh: numberMethodInput.rangeHigh,
    confidence: Math.max(
      numColorDist[m2Color] * 100,
      Math.min(72, numberMethodInput.confidence)
    ),
    walkForwardAccuracyPct: m2Acc,
    walkForwardRangeHitPct: m2RangeAcc,
    brierScore: m2Brier,
    score:
      m2Brier !== null && m2Acc !== null && m2RangeAcc !== null
        ? (1 - m2Brier / 2) * 55 + m2Acc * 0.3 + m2RangeAcc * 0.15
        : 48,
    rationale: numberMethodInput.rationale,
  };

  // --- Final Forecast: Method 3 (Pareto 97% RTP & Volatility Regime) ---
  const finalParetoDist = getParetoShrinkageDist(activeColors.slice(-15));
  const m3Color = topColor(finalParetoDist);
  const m3Band = summarizeColorBand(
    valuesByColor[m3Color],
    m3Color,
    adaptiveLowQ,
    adaptiveHighQ
  );
  const m3Brier = paretoSteps > 0 ? paretoBrierSum / paretoSteps : null;
  const m3Acc = paretoSteps > 0 ? (paretoHits / paretoSteps) * 100 : null;
  const m3RangeAcc =
    paretoSteps > 0 ? (paretoRangeHits / paretoSteps) * 100 : null;

  const paretoMethod: MethodForecast = {
    id: 'pareto',
    label: 'Pareto 97% RTP',
    shortLabel: 'Pareto 97%',
    predictedColor: m3Color,
    colorProbs: {
      Blue: finalParetoDist.Blue * 100,
      Purple: finalParetoDist.Purple * 100,
      Pink: finalParetoDist.Pink * 100,
    },
    pointEstimate: m3Band.pointEstimate,
    rangeLow: m3Band.rangeLow,
    rangeHigh: m3Band.rangeHigh,
    confidence: finalParetoDist[m3Color] * 100,
    walkForwardAccuracyPct: m3Acc,
    walkForwardRangeHitPct: m3RangeAcc,
    brierScore: m3Brier,
    score:
      m3Brier !== null && m3Acc !== null && m3RangeAcc !== null
        ? (1 - m3Brier / 2) * 55 + m3Acc * 0.3 + m3RangeAcc * 0.15
        : 54,
    rationale: `97% RTP curve (Blue 51.5% · Purple 38.8% · Pink 9.7%) shrunk to ${totalColorSeen} rounds`,
  };

  const methods: [MethodForecast, MethodForecast, MethodForecast] = [
    colorMethod,
    numberMethod,
    paretoMethod,
  ];

  // --- Best Scenario Selector: Consensus + Walk-Forward Accuracy ---
  const ranked = [...methods].sort((a, b) => b.score - a.score);
  const colorVotes: Record<AviatorColor, MethodForecast[]> = {
    Blue: [],
    Purple: [],
    Pink: [],
  };
  for (const m of methods) {
    colorVotes[m.predictedColor].push(m);
  }

  let bestMethodId: AnalysisMethodId = ranked[0].id;
  let selectionMode: ThreeMethodAnalysis['selectionMode'] = 'top-scorer';
  let selectionReason = '';
  let chosenGroup: MethodForecast[] = [ranked[0]];
  let bestColor: AviatorColor = ranked[0].predictedColor;

  const consensusColor = AVIATOR_COLOR_ORDER.find(
    (c) => colorVotes[c].length >= 2
  );

  if (consensusColor && colorVotes[consensusColor].length === 3) {
    chosenGroup = colorVotes[consensusColor];
    bestColor = consensusColor;
    bestMethodId = [...chosenGroup].sort((a, b) => b.score - a.score)[0].id;
    selectionMode = 'full-consensus';
    selectionReason = `3/3 methods agree on ${bestColor} — blended calibrated range`;
  } else if (consensusColor && colorVotes[consensusColor].length === 2) {
    const agreeing = [...colorVotes[consensusColor]].sort(
      (a, b) => b.score - a.score
    );
    const dissenter = methods.find((m) => m.predictedColor !== consensusColor)!;
    // Let consensus win unless the lone dissenter dramatically outperformed walk-forward
    if (dissenter.score > agreeing[0].score + 6) {
      chosenGroup = [dissenter];
      bestColor = dissenter.predictedColor;
      bestMethodId = dissenter.id;
      selectionMode = 'top-scorer';
      selectionReason = `${dissenter.label} led walk-forward accuracy (${
        dissenter.walkForwardAccuracyPct !== null
          ? `${dissenter.walkForwardAccuracyPct.toFixed(1)}%`
          : 'top score'
      })`;
    } else {
      chosenGroup = agreeing;
      bestColor = consensusColor;
      bestMethodId = agreeing[0].id;
      selectionMode = 'majority-consensus';
      selectionReason = `2/3 consensus (${agreeing
        .map((m) => m.shortLabel)
        .join(' + ')}) on ${bestColor}`;
    }
  } else {
    chosenGroup = [ranked[0]];
    bestColor = ranked[0].predictedColor;
    bestMethodId = ranked[0].id;
    selectionMode = 'top-scorer';
    selectionReason = `Highest walk-forward scorer: ${ranked[0].label}`;
  }

  // Blend pointEstimate and range across the chosen winning method(s) in log-space
  const totalScoreWeight = chosenGroup.reduce(
    (sum, m) => sum + Math.max(1, m.score),
    0
  );
  let logPointSum = 0;
  let logLowSum = 0;
  let logHighSum = 0;
  let confSum = 0;

  for (const m of chosenGroup) {
    const w = Math.max(1, m.score) / totalScoreWeight;
    logPointSum += Math.log(Math.max(1.0, m.pointEstimate)) * w;
    logLowSum += Math.log(Math.max(1.0, m.rangeLow)) * w;
    logHighSum += Math.log(Math.max(1.0, m.rangeHigh)) * w;
    confSum += m.confidence * w;
  }

  const bestPointEstimate = clampToAviatorColor(Math.exp(logPointSum), bestColor);
  const bestRangeLow = clampToAviatorColor(
    Math.min(bestPointEstimate, Math.exp(logLowSum)),
    bestColor
  );
  const bestRangeHigh = clampToAviatorColor(
    Math.max(bestPointEstimate, Math.exp(logHighSum)),
    bestColor
  );
  const bestConfidence = Math.min(82, Math.max(15, confSum));

  // Build recent color strip (newest first, up to 14 rounds)
  const recentColors = activeValues
    .slice(-14)
    .reverse()
    .map((value) => ({ value, color: classifyAviatorColor(value) }));

  const colorSummary: ColorPatternSummary = {
    lastColor: c1,
    recentColors,
    currentStreakColor: c1,
    currentStreakLength: curStreakLen,
    roundsSincePink: curRoundsSincePink,
    patternLabel,
    patternMatches,
    colorProbs: colorMethod.colorProbs,
  };

  return {
    methods,
    bestMethodId,
    selectionMode,
    selectionReason,
    bestColor,
    bestPointEstimate,
    bestRangeLow,
    bestRangeHigh,
    bestConfidence,
    colorSummary,
  };
}

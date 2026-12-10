import type { ClosestRangeForecast } from './scientific/closestRangeEngine';
import type { ColorRhythmForecast } from './colorRhythmEngine';

export type StateCategory = 'Low' | 'Medium' | 'High';

export const STATE_ORDER: readonly StateCategory[] = ['Low', 'Medium', 'High'] as const;

/** Official Aviator color bands: Blue (<2.00x), Purple (2.00x–9.99x), Pink (>=10.00x) */
export type AviatorColor = 'Blue' | 'Purple' | 'Pink';

export const AVIATOR_COLOR_ORDER: readonly AviatorColor[] = [
  'Blue',
  'Purple',
  'Pink',
] as const;

export interface AviatorColorTheme {
  label: AviatorColor;
  rangeLabel: string;
  hex: string;
  textClass: string;
  barClass: string;
  softBgClass: string;
  borderClass: string;
}

export const AVIATOR_COLOR_THEMES: Record<AviatorColor, AviatorColorTheme> = {
  Blue: {
    label: 'Blue',
    rangeLabel: '1.00x – 1.99x',
    hex: '#38BDF8',
    textClass: 'text-sky-400',
    barClass: 'bg-sky-400',
    softBgClass: 'bg-sky-500/12',
    borderClass: 'border-sky-400/30',
  },
  Purple: {
    label: 'Purple',
    rangeLabel: '2.00x – 9.99x',
    hex: '#C084FC',
    textClass: 'text-purple-400',
    barClass: 'bg-purple-400',
    softBgClass: 'bg-purple-500/12',
    borderClass: 'border-purple-400/30',
  },
  Pink: {
    label: 'Pink',
    rangeLabel: '10.00x+',
    hex: '#F472B6',
    textClass: 'text-pink-400',
    barClass: 'bg-pink-400',
    softBgClass: 'bg-pink-500/12',
    borderClass: 'border-pink-400/30',
  },
};

export function classifyAviatorColor(value: number): AviatorColor {
  if (value < 2.0) return 'Blue';
  if (value < 10.0) return 'Purple';
  return 'Pink';
}

export interface Thresholds {
  lowMax: number;
  highMin: number;
}

export const DEFAULT_THRESHOLDS: Thresholds = {
  lowMax: 1.5,
  highMin: 3.0,
};

export const SAMPLE_NUMBERS: readonly number[] = [
  1.12, 2.34, 1.05, 1.41, 2.18,
  4.65, 1.29, 1.08, 1.44, 1.19,
  1.36, 2.85, 1.72, 3.92, 1.24,
  1.15, 2.41, 1.32, 1.09, 2.04,
  1.48, 8.15, 1.63, 2.27, 1.11,
  1.38, 2.59, 3.45, 1.04, 1.96,
  1.22, 1.47, 2.12, 1.35, 1.07,
  5.30, 1.31, 2.74, 1.16, 1.42,
  1.03, 1.27, 3.68, 1.54, 12.40,
  1.39, 2.08, 1.18, 1.34, 2.15,
];

export const SAMPLE_DATA_TEXT = [
  '1.12, 2.34, 1.05, 1.41, 2.18, 4.65, 1.29, 1.08, 1.44, 1.19',
  '1.36, 2.85, 1.72, 3.92, 1.24, 1.15, 2.41, 1.32, 1.09, 2.04',
  '1.48, 8.15, 1.63, 2.27, 1.11, 1.38, 2.59, 3.45, 1.04, 1.96',
  '1.22, 1.47, 2.12, 1.35, 1.07, 5.30, 1.31, 2.74, 1.16, 1.42',
  '1.03, 1.27, 3.68, 1.54, 12.40, 1.39, 2.08, 1.18, 1.34, 2.15',
].join('\n');

export interface StateTheme {
  label: StateCategory;
  shortLabel: string;
  hex: string;
  textClass: string;
  mutedTextClass: string;
  barClass: string;
  activeBtnClass: string;
  subtleBgRgba: (alpha: number) => string;
}

export const STATE_THEMES: Record<StateCategory, StateTheme> = {
  Low: {
    label: 'Low',
    shortLabel: 'L',
    hex: '#FB7185',
    textClass: 'text-rose-400',
    mutedTextClass: 'text-rose-300/80',
    barClass: 'bg-rose-400',
    activeBtnClass: 'bg-rose-500/20 text-rose-200 border-rose-400/40',
    subtleBgRgba: (alpha: number) => `rgba(251, 113, 133, ${alpha.toFixed(3)})`,
  },
  Medium: {
    label: 'Medium',
    shortLabel: 'M',
    hex: '#A78BFA',
    textClass: 'text-violet-400',
    mutedTextClass: 'text-violet-300/80',
    barClass: 'bg-violet-400',
    activeBtnClass: 'bg-violet-500/20 text-violet-200 border-violet-400/40',
    subtleBgRgba: (alpha: number) => `rgba(167, 139, 250, ${alpha.toFixed(3)})`,
  },
  High: {
    label: 'High',
    shortLabel: 'H',
    hex: '#FBBF24',
    textClass: 'text-amber-400',
    mutedTextClass: 'text-amber-300/80',
    barClass: 'bg-amber-400',
    activeBtnClass: 'bg-amber-500/20 text-amber-200 border-amber-400/40',
    subtleBgRgba: (alpha: number) => `rgba(251, 191, 36, ${alpha.toFixed(3)})`,
  },
};

export interface ParseResult {
  values: number[];
  invalidTokens: string[];
}

/**
 * Parses numbers separated by commas, spaces, tabs, semicolons, or newlines.
 * Also strips trailing multiplier suffix 'x' / 'X' if pasted from multiplier logs.
 */
export function parseNumberInput(raw: string): ParseResult {
  const tokens = raw
    .split(/[\s,;]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  const values: number[] = [];
  const invalidTokens: string[] = [];

  for (const token of tokens) {
    const cleaned = token.replace(/[xX]$/, '');
    if (/^[+-]?(\d+(\.\d+)?|\.\d+)$/.test(cleaned)) {
      const parsed = Number(cleaned);
      if (Number.isFinite(parsed)) {
        values.push(parsed);
        continue;
      }
    }
    invalidTokens.push(token);
  }

  return { values, invalidTokens };
}

export function classifyValue(value: number, thresholds: Thresholds): StateCategory {
  if (value < thresholds.lowMax) return 'Low';
  if (value > thresholds.highMin) return 'High';
  return 'Medium';
}

export interface StreakInfo {
  length: number;
  startRound: number | null; // 1-based inclusive
  endRound: number | null;   // 1-based inclusive
}

export interface HighGapStats {
  averageGap: number | null;      // Average intervening rounds between High outcomes
  averageInterval: number | null; // Average round distance (gap + 1)
  highCount: number;
  roundsSinceLastHigh: number | null;
  gaps: number[];
}

export interface MarkovCell {
  from: StateCategory;
  to: StateCategory;
  count: number;
  probability: number; // 0 to 100
}

export interface MarkovRow {
  from: StateCategory;
  rowTotal: number;
  cells: Record<StateCategory, MarkovCell>;
}

export interface SequenceAnalysis {
  values: number[];
  states: StateCategory[];
  thresholds: Thresholds;
  total: number;
  min: number | null;
  max: number | null;
  mean: number | null;
  median: number | null;
  counts: Record<StateCategory, number>;
  percentages: Record<StateCategory, number>;
  longestLowStreak: StreakInfo;
  currentStreak: { state: StateCategory | null; length: number };
  highGapStats: HighGapStats;
  markov: Record<StateCategory, MarkovRow>;
  totalTransitions: number;
  lastThreeStates: [StateCategory, StateCategory, StateCategory] | null;
  lastThreeValues: [number, number, number] | null;
}

export function analyzeSequence(values: number[], thresholds: Thresholds): SequenceAnalysis {
  const total = values.length;
  const states = values.map((v) => classifyValue(v, thresholds));

  const counts: Record<StateCategory, number> = { Low: 0, Medium: 0, High: 0 };
  for (const s of states) {
    counts[s] += 1;
  }

  const percentages: Record<StateCategory, number> = {
    Low: total > 0 ? (counts.Low / total) * 100 : 0,
    Medium: total > 0 ? (counts.Medium / total) * 100 : 0,
    High: total > 0 ? (counts.High / total) * 100 : 0,
  };

  // Summary descriptive stats
  let min: number | null = null;
  let max: number | null = null;
  let mean: number | null = null;
  let median: number | null = null;

  if (total > 0) {
    const sorted = [...values].sort((a, b) => a - b);
    min = sorted[0];
    max = sorted[sorted.length - 1];
    mean = values.reduce((acc, v) => acc + v, 0) / total;
    const mid = Math.floor(sorted.length / 2);
    median = sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
  }

  // Longest consecutive Low streak
  let maxLowLen = 0;
  let maxLowStart = -1;
  let maxLowEnd = -1;
  let curLowLen = 0;
  let curLowStart = -1;

  for (let i = 0; i < states.length; i++) {
    if (states[i] === 'Low') {
      if (curLowLen === 0) curLowStart = i;
      curLowLen += 1;
      if (curLowLen > maxLowLen) {
        maxLowLen = curLowLen;
        maxLowStart = curLowStart;
        maxLowEnd = i;
      }
    } else {
      curLowLen = 0;
      curLowStart = -1;
    }
  }

  const longestLowStreak: StreakInfo = {
    length: maxLowLen,
    startRound: maxLowLen > 0 ? maxLowStart + 1 : null,
    endRound: maxLowLen > 0 ? maxLowEnd + 1 : null,
  };

  // Current trailing streak
  let currentStreakState: StateCategory | null = null;
  let currentStreakLen = 0;
  if (total > 0) {
    currentStreakState = states[total - 1];
    for (let i = total - 1; i >= 0; i--) {
      if (states[i] === currentStreakState) {
        currentStreakLen += 1;
      } else {
        break;
      }
    }
  }

  // Average gap between High outcomes
  const highIndices: number[] = [];
  for (let i = 0; i < states.length; i++) {
    if (states[i] === 'High') highIndices.push(i);
  }

  const gaps: number[] = [];
  for (let i = 1; i < highIndices.length; i++) {
    gaps.push(highIndices[i] - highIndices[i - 1] - 1);
  }

  const averageGap =
    gaps.length > 0 ? gaps.reduce((acc, g) => acc + g, 0) / gaps.length : null;
  const averageInterval = averageGap !== null ? averageGap + 1 : null;
  const roundsSinceLastHigh =
    highIndices.length > 0 ? total - 1 - highIndices[highIndices.length - 1] : null;

  // Markov chain transition matrix (1st order)
  const transitionCounts: Record<StateCategory, Record<StateCategory, number>> = {
    Low: { Low: 0, Medium: 0, High: 0 },
    Medium: { Low: 0, Medium: 0, High: 0 },
    High: { Low: 0, Medium: 0, High: 0 },
  };

  for (let i = 0; i < states.length - 1; i++) {
    const from = states[i];
    const to = states[i + 1];
    transitionCounts[from][to] += 1;
  }

  const markov = {} as Record<StateCategory, MarkovRow>;
  for (const from of STATE_ORDER) {
    const rowTotal =
      transitionCounts[from].Low +
      transitionCounts[from].Medium +
      transitionCounts[from].High;

    const cells = {} as Record<StateCategory, MarkovCell>;
    for (const to of STATE_ORDER) {
      const count = transitionCounts[from][to];
      cells[to] = {
        from,
        to,
        count,
        probability: rowTotal > 0 ? (count / rowTotal) * 100 : 0,
      };
    }

    markov[from] = {
      from,
      rowTotal,
      cells,
    };
  }

  const lastThreeStates: [StateCategory, StateCategory, StateCategory] | null =
    total >= 3 ? [states[total - 3], states[total - 2], states[total - 1]] : null;

  const lastThreeValues: [number, number, number] | null =
    total >= 3 ? [values[total - 3], values[total - 2], values[total - 1]] : null;

  return {
    values,
    states,
    thresholds,
    total,
    min,
    max,
    mean,
    median,
    counts,
    percentages,
    longestLowStreak,
    currentStreak: { state: currentStreakState, length: currentStreakLen },
    highGapStats: {
      averageGap,
      averageInterval,
      highCount: highIndices.length,
      roundsSinceLastHigh,
      gaps,
    },
    markov,
    totalTransitions: Math.max(0, total - 1),
    lastThreeStates,
    lastThreeValues,
  };
}

export interface NGramOccurrence {
  startRound: number; // 1-based start of 3-gram
  endRound: number;   // 1-based end of 3-gram
  nextRound: number;  // 1-based round immediately after
  matchedValues: [number, number, number];
  nextValue: number;
  nextState: StateCategory;
}

export interface NGramMatchResult {
  pattern: [StateCategory, StateCategory, StateCategory];
  totalMatches: number;
  nextCounts: Record<StateCategory, number>;
  nextPercentages: Record<StateCategory, number>;
  occurrences: NGramOccurrence[];
}

export function matchThreeGram(
  states: StateCategory[],
  values: number[],
  pattern: [StateCategory, StateCategory, StateCategory]
): NGramMatchResult {
  const nextCounts: Record<StateCategory, number> = { Low: 0, Medium: 0, High: 0 };
  const occurrences: NGramOccurrence[] = [];

  for (let i = 0; i <= states.length - 4; i++) {
    if (
      states[i] === pattern[0] &&
      states[i + 1] === pattern[1] &&
      states[i + 2] === pattern[2]
    ) {
      const nextState = states[i + 3];
      nextCounts[nextState] += 1;
      occurrences.push({
        startRound: i + 1,
        endRound: i + 3,
        nextRound: i + 4,
        matchedValues: [values[i], values[i + 1], values[i + 2]],
        nextValue: values[i + 3],
        nextState,
      });
    }
  }

  const totalMatches = occurrences.length;
  const nextPercentages: Record<StateCategory, number> = {
    Low: totalMatches > 0 ? (nextCounts.Low / totalMatches) * 100 : 0,
    Medium: totalMatches > 0 ? (nextCounts.Medium / totalMatches) * 100 : 0,
    High: totalMatches > 0 ? (nextCounts.High / totalMatches) * 100 : 0,
  };

  return {
    pattern,
    totalMatches,
    nextCounts,
    nextPercentages,
    occurrences,
  };
}

export const AVIATOR_RTP = 0.97;

export function paretoSurvivalProb(
  multiplier: number,
  rtp: number = AVIATOR_RTP
): number {
  if (multiplier <= 1) return rtp;
  return Math.max(0, Math.min(1, rtp / multiplier));
}

export function getParetoStateProbs(
  thresholds: Thresholds,
  rtp: number = AVIATOR_RTP
): Record<StateCategory, number> {
  const pAtLeastLow = paretoSurvivalProb(thresholds.lowMax, rtp);
  const pAtLeastHigh = paretoSurvivalProb(thresholds.highMin, rtp);
  const pLow = Math.max(0.01, 1 - pAtLeastLow);
  const pHigh = Math.max(0.01, pAtLeastHigh);
  const pMedium = Math.max(0.01, pAtLeastLow - pAtLeastHigh);
  const sum = pLow + pMedium + pHigh;
  return {
    Low: pLow / sum,
    Medium: pMedium / sum,
    High: pHigh / sum,
  };
}

export interface TargetSurvivalMetric {
  multiplier: number;
  label: string;
  theoreticalPct: number;
  blendedPct: number;
  empiricalPct: number;
}

export interface ExpertInsights {
  regime: 'low-cluster' | 'balanced' | 'high-variance';
  regimeLabel: string;
  regimeSummary: string;
  safeExitTarget: number;
  safeExitSurvivalPct: number;
  balancedExitTarget: number;
  balancedExitSurvivalPct: number;
  targets: TargetSurvivalMetric[];
  recentWindowCount: number;
  recentLowRatePct: number;
  recentHighRatePct: number;
}

export function computeExpertInsights(
  archiveValues: number[],
  activeValues: number[],
  thresholds: Thresholds
): ExpertInsights {
  const pool = archiveValues.length > 0 ? archiveValues : activeValues;
  const total = pool.length;
  const priorStrength = 20; // Empirical-Bayes pseudo-rounds anchored to 97% RTP Pareto

  const checkpoints: Array<{ multiplier: number; label: string }> = [
    { multiplier: 1.25, label: 'Conservative' },
    { multiplier: 1.5, label: 'Low Cutoff' },
    { multiplier: 2.0, label: 'Median Zone' },
    { multiplier: 3.0, label: 'High Cutoff' },
    { multiplier: 10.0, label: 'Tail Spike' },
  ];

  const targets: TargetSurvivalMetric[] = checkpoints.map(({ multiplier, label }) => {
    const theory = paretoSurvivalProb(multiplier);
    const hits = pool.reduce((acc, v) => acc + (v >= multiplier ? 1 : 0), 0);
    const empirical = total > 0 ? hits / total : theory;
    const blended = (hits + priorStrength * theory) / (total + priorStrength);
    return {
      multiplier,
      label,
      theoreticalPct: theory * 100,
      blendedPct: blended * 100,
      empiricalPct: empirical * 100,
    };
  });

  // Recent 20-round volatility regime diagnostic
  const recentWindow = activeValues.slice(-20);
  const recentCount = recentWindow.length;
  const recentLows = recentWindow.filter((v) => v < thresholds.lowMax).length;
  const recentHighs = recentWindow.filter((v) => v > thresholds.highMin).length;
  const hasRecentTailSpike = recentWindow.some((v) => v >= 10);

  const recentLowRate = recentCount > 0 ? recentLows / recentCount : 0.353;
  const recentHighRate = recentCount > 0 ? recentHighs / recentCount : 0.323;

  let regime: ExpertInsights['regime'] = 'balanced';
  let regimeLabel = 'Balanced Regime';
  let regimeSummary =
    'Recent rounds track near the 97% RTP Pareto baseline (1.94x theoretical median). Rounds remain cryptographically independent.';

  if (recentCount >= 6 && recentLowRate >= 0.5) {
    regime = 'low-cluster';
    regimeLabel = 'Low-Cluster Variance';
    regimeSummary = `Last ${recentCount} rounds show ${(recentLowRate * 100).toFixed(0)}% Low busts (vs 35% baseline). Avoid Martingale doubling — past busts do not force an immediate spike.`;
  } else if (
    recentCount >= 6 &&
    (recentHighRate >= 0.45 || hasRecentTailSpike)
  ) {
    regime = 'high-variance';
    regimeLabel = 'Elevated Tail Variance';
    regimeSummary = `Last ${recentCount} rounds include ${(recentHighRate * 100).toFixed(0)}% High outcomes${
      hasRecentTailSpike ? ' with a 10x+ Pareto tail spike' : ''
    }. Expect heavy-tailed swings rather than smooth streaks.`;
  }

  // Dual-tier disciplined exit targets grounded in Pareto quantiles + empirical shrinkage
  // Conservative target aims for ~70-75% blended survival; balanced target centers near 1.94x median
  const safeExitTarget = regime === 'low-cluster' ? 1.25 : 1.35;
  const safeHits = pool.reduce((acc, v) => acc + (v >= safeExitTarget ? 1 : 0), 0);
  const safeTheory = paretoSurvivalProb(safeExitTarget);
  const safeExitSurvivalPct =
    ((safeHits + priorStrength * safeTheory) / (total + priorStrength)) * 100;

  const balancedExitTarget = 1.94; // Exact 97% RTP Pareto 50th percentile (0.97 / 0.50)
  const balHits = pool.reduce((acc, v) => acc + (v >= balancedExitTarget ? 1 : 0), 0);
  const balTheory = paretoSurvivalProb(balancedExitTarget);
  const balancedExitSurvivalPct =
    ((balHits + priorStrength * balTheory) / (total + priorStrength)) * 100;

  return {
    regime,
    regimeLabel,
    regimeSummary,
    safeExitTarget,
    safeExitSurvivalPct,
    balancedExitTarget,
    balancedExitSurvivalPct,
    targets,
    recentWindowCount: recentCount,
    recentLowRatePct: recentLowRate * 100,
    recentHighRatePct: recentHighRate * 100,
  };
}

export function getParetoColorProbs(
  rtp: number = AVIATOR_RTP
): Record<AviatorColor, number> {
  const pAtLeast2 = paretoSurvivalProb(2.0, rtp); // 0.485
  const pAtLeast10 = paretoSurvivalProb(10.0, rtp); // 0.097
  return {
    Blue: 1 - pAtLeast2, // 0.515
    Purple: pAtLeast2 - pAtLeast10, // 0.388
    Pink: pAtLeast10, // 0.097
  };
}

export type AnalysisMethodId = 'color' | 'number' | 'pareto';

export interface MethodForecast {
  id: AnalysisMethodId;
  label: string;
  shortLabel: string;
  predictedColor: AviatorColor;
  colorProbs: Record<AviatorColor, number>; // percentages 0..100
  pointEstimate: number;
  rangeLow: number;
  rangeHigh: number;
  confidence: number; // percentage 0..100
  walkForwardAccuracyPct: number | null;
  walkForwardRangeHitPct: number | null;
  brierScore: number | null;
  score: number; // composite ranking score (higher is better)
  rationale: string;
}

export interface ColorPatternSummary {
  lastColor: AviatorColor;
  recentColors: Array<{ value: number; color: AviatorColor }>;
  currentStreakColor: AviatorColor;
  currentStreakLength: number;
  roundsSincePink: number;
  patternLabel: string;
  patternMatches: number;
  colorProbs: Record<AviatorColor, number>; // percentages 0..100
}

export interface ThreeMethodAnalysis {
  methods: [MethodForecast, MethodForecast, MethodForecast];
  bestMethodId: AnalysisMethodId;
  selectionMode: 'full-consensus' | 'majority-consensus' | 'top-scorer';
  selectionReason: string;
  bestColor: AviatorColor;
  bestPointEstimate: number;
  bestRangeLow: number;
  bestRangeHigh: number;
  bestConfidence: number;
  colorSummary: ColorPatternSummary;
}

export interface StateEstimateScenario {
  state: StateCategory;
  probability: number;
  pointEstimate: number | null;
  rangeLow: number | null;
  rangeHigh: number | null;
  sampleCount: number;
}

export interface NextRoundPrediction {
  nextRoundNumber: number;
  lastValue: number;
  lastState: StateCategory;
  predictedState: StateCategory;
  predictedColor?: AviatorColor;
  pointEstimate: number;
  rangeLow: number;
  rangeHigh: number;
  confidence: number;
  scenarios: Record<StateCategory, StateEstimateScenario>;
  basisSummary: string;
  threeGramMatches: number;
  markovTransitions: number;
  expertInsights?: ExpertInsights;
  threeMethods?: ThreeMethodAnalysis;
  closestRange?: ClosestRangeForecast;
  colorRhythm?: ColorRhythmForecast;
}

function computeQuantile(sorted: number[], q: number): number {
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

function summarizeNumericBand(samples: number[]): {
  pointEstimate: number | null;
  rangeLow: number | null;
  rangeHigh: number | null;
} {
  if (samples.length === 0) {
    return { pointEstimate: null, rangeLow: null, rangeHigh: null };
  }
  const sorted = [...samples].sort((a, b) => a - b);
  if (sorted.length === 1) {
    return { pointEstimate: sorted[0], rangeLow: sorted[0], rangeHigh: sorted[0] };
  }
  if (sorted.length === 2) {
    return {
      pointEstimate: (sorted[0] + sorted[1]) / 2,
      rangeLow: sorted[0],
      rangeHigh: sorted[1],
    };
  }
  return {
    pointEstimate: computeQuantile(sorted, 0.5),
    rangeLow: computeQuantile(sorted, 0.25),
    rangeHigh: computeQuantile(sorted, 0.75),
  };
}

export function computeNextRoundPrediction(
  analysis: SequenceAnalysis
): NextRoundPrediction | null {
  const { values, states, total, markov, percentages, lastThreeStates } = analysis;
  if (total < 2) return null;

  const lastState = states[total - 1];
  const markovRow = markov[lastState];
  const hasMarkov = markovRow.rowTotal > 0;

  const baseProbs: Record<StateCategory, number> = {
    Low: hasMarkov ? markovRow.cells.Low.probability : percentages.Low,
    Medium: hasMarkov ? markovRow.cells.Medium.probability : percentages.Medium,
    High: hasMarkov ? markovRow.cells.High.probability : percentages.High,
  };

  const threeGram = lastThreeStates
    ? matchThreeGram(states, values, lastThreeStates)
    : null;
  const threeGramMatches = threeGram?.totalMatches ?? 0;

  // Smoothly blend 3-gram conditional probabilities with 1st-order Markov transitions
  const threeGramWeight =
    threeGramMatches > 0 ? Math.min(threeGramMatches / 5, 1) * 0.65 : 0;
  const baseWeight = 1 - threeGramWeight;

  const blendedProbs: Record<StateCategory, number> = {
    Low:
      baseProbs.Low * baseWeight +
      (threeGram ? threeGram.nextPercentages.Low * threeGramWeight : 0),
    Medium:
      baseProbs.Medium * baseWeight +
      (threeGram ? threeGram.nextPercentages.Medium * threeGramWeight : 0),
    High:
      baseProbs.High * baseWeight +
      (threeGram ? threeGram.nextPercentages.High * threeGramWeight : 0),
  };

  // Collect historical values conditioned by 3-gram, 1st-order Markov, and overall dataset
  const threeGramByState: Record<StateCategory, number[]> = {
    Low: [],
    Medium: [],
    High: [],
  };
  if (threeGram) {
    for (const occ of threeGram.occurrences) {
      threeGramByState[occ.nextState].push(occ.nextValue);
    }
  }

  const markovByState: Record<StateCategory, number[]> = {
    Low: [],
    Medium: [],
    High: [],
  };
  for (let i = 0; i < total - 1; i++) {
    if (states[i] === lastState) {
      markovByState[states[i + 1]].push(values[i + 1]);
    }
  }

  const overallByState: Record<StateCategory, number[]> = {
    Low: [],
    Medium: [],
    High: [],
  };
  for (let i = 0; i < total; i++) {
    overallByState[states[i]].push(values[i]);
  }

  const scenarios = {} as Record<StateCategory, StateEstimateScenario>;
  for (const s of STATE_ORDER) {
    const preferredSamples =
      threeGramByState[s].length >= 2
        ? threeGramByState[s]
        : markovByState[s].length >= 2
          ? markovByState[s]
          : overallByState[s];

    const band = summarizeNumericBand(preferredSamples);
    scenarios[s] = {
      state: s,
      probability: blendedProbs[s],
      pointEstimate: band.pointEstimate,
      rangeLow: band.rangeLow,
      rangeHigh: band.rangeHigh,
      sampleCount: preferredSamples.length,
    };
  }

  // Choose highest-probability category that has observed numeric samples
  let predictedState: StateCategory = 'Low';
  let bestScore = -1;
  for (const s of STATE_ORDER) {
    if (scenarios[s].pointEstimate === null) continue;
    const score = blendedProbs[s] + percentages[s] * 0.0001; // deterministic tie-breaker
    if (score > bestScore) {
      bestScore = score;
      predictedState = s;
    }
  }

  const topScenario = scenarios[predictedState];
  const fallbackMedian = analysis.median ?? values[total - 1];
  const pointEstimate = topScenario.pointEstimate ?? fallbackMedian;
  const rangeLow = topScenario.rangeLow ?? pointEstimate;
  const rangeHigh = topScenario.rangeHigh ?? pointEstimate;

  let basisSummary = '';
  if (threeGramMatches > 0 && lastThreeStates) {
    basisSummary = `Blended from ${threeGramMatches} ${
      threeGramMatches === 1 ? 'match' : 'matches'
    } of ${lastThreeStates.join(' → ')} and ${markovRow.rowTotal} transitions after ${lastState}`;
  } else if (hasMarkov) {
    basisSummary = `Based on ${markovRow.rowTotal} historical transitions after ${lastState}${
      lastThreeStates ? ` (no prior matches for ${lastThreeStates.join(' → ')})` : ''
    }`;
  } else {
    basisSummary = `Based on overall frequency across ${total} historical rounds`;
  }

  return {
    nextRoundNumber: total + 1,
    lastValue: values[total - 1],
    lastState,
    predictedState,
    pointEstimate,
    rangeLow,
    rangeHigh,
    confidence: blendedProbs[predictedState],
    scenarios,
    basisSummary,
    threeGramMatches,
    markovTransitions: markovRow.rowTotal,
    expertInsights: computeExpertInsights(values, values, analysis.thresholds),
  };
}

function numbersMatch(a: number, b: number): boolean {
  return Math.abs(a - b) < 1e-4;
}

/**
 * Removes adjacent/consecutive replicated multi-number blocks (length >= minBlockLen)
 * inside a single pasted sequence, e.g. [A, B, C, D, B, C, D, E] -> [A, B, C, D, E],
 * without deleting naturally repeating single values like two 1.00s in a row.
 */
export function deduplicateRepeatedBlocks(
  values: number[],
  minBlockLen = 3
): { values: number[]; removedCount: number } {
  let current = [...values];
  let removedCount = 0;

  let changed = true;
  while (changed) {
    changed = false;
    const n = current.length;
    const maxLen = Math.floor(n / 2);

    outer: for (let len = maxLen; len >= minBlockLen; len--) {
      for (let i = 0; i <= n - 2 * len; i++) {
        let identical = true;
        for (let k = 0; k < len; k++) {
          if (!numbersMatch(current[i + k], current[i + len + k])) {
            identical = false;
            break;
          }
        }
        if (identical) {
          current.splice(i + len, len);
          removedCount += len;
          changed = true;
          break outer;
        }
      }
    }
  }

  return { values: current, removedCount };
}

function containsSubsequence(haystack: number[], needle: number[]): boolean {
  if (needle.length === 0 || needle.length > haystack.length) return false;
  for (let i = 0; i <= haystack.length - needle.length; i++) {
    let ok = true;
    for (let j = 0; j < needle.length; j++) {
      if (!numbersMatch(haystack[i + j], needle[j])) {
        ok = false;
        break;
      }
    }
    if (ok) return true;
  }
  return false;
}

function findEdgeOverlap(left: number[], right: number[], minOverlap = 2): number {
  const maxOverlap = Math.min(left.length, right.length);
  for (let len = maxOverlap; len >= minOverlap; len--) {
    let ok = true;
    for (let i = 0; i < len; i++) {
      if (!numbersMatch(left[left.length - len + i], right[i])) {
        ok = false;
        break;
      }
    }
    if (ok) return len;
  }
  return 0;
}

export interface MergeSequenceResult {
  merged: number[];
  addedCount: number;
  removedDuplicates: number;
}

/**
 * Merges an incoming pasted or screenshot-extracted sequence with an existing input sequence,
 * automatically detecting prefix/suffix overlaps or full containment and removing replicated odds.
 */
export function mergeSequencesDeduplicated(
  existing: number[],
  incomingRaw: number[],
  orderMode: 'newest-first' | 'oldest-first'
): MergeSequenceResult {
  const cleanedIncoming = deduplicateRepeatedBlocks(incomingRaw, 3);
  const incoming = cleanedIncoming.values;
  let removedDuplicates = cleanedIncoming.removedCount;

  if (existing.length === 0) {
    return {
      merged: incoming,
      addedCount: incoming.length,
      removedDuplicates,
    };
  }

  if (incoming.length === 0) {
    return {
      merged: [...existing],
      addedCount: 0,
      removedDuplicates,
    };
  }

  // Case 1: Incoming sequence is already fully inside existing sequence
  if (incoming.length >= 2 && containsSubsequence(existing, incoming)) {
    return {
      merged: [...existing],
      addedCount: 0,
      removedDuplicates: removedDuplicates + incoming.length,
    };
  }

  // Case 2: Existing sequence is fully inside the new incoming sequence
  if (existing.length >= 2 && containsSubsequence(incoming, existing)) {
    return {
      merged: [...incoming],
      addedCount: incoming.length - existing.length,
      removedDuplicates: removedDuplicates + existing.length,
    };
  }

  // Case 3: Check overlap between incoming tail -> existing head (newer screenshot prepended on top)
  // and existing tail -> incoming head (older screenshot appended on bottom, or chronological extension)
  const incomingTailToExistingHead = findEdgeOverlap(incoming, existing, 2);
  const existingTailToIncomingHead = findEdgeOverlap(existing, incoming, 2);

  if (incomingTailToExistingHead > 0 || existingTailToIncomingHead > 0) {
    if (incomingTailToExistingHead >= existingTailToIncomingHead) {
      const newPrefix = incoming.slice(0, incoming.length - incomingTailToExistingHead);
      const rawMerged = [...newPrefix, ...existing];
      const finalClean = deduplicateRepeatedBlocks(rawMerged, 3);
      return {
        merged: finalClean.values,
        addedCount: newPrefix.length,
        removedDuplicates:
          removedDuplicates + incomingTailToExistingHead + finalClean.removedCount,
      };
    } else {
      const newSuffix = incoming.slice(existingTailToIncomingHead);
      const rawMerged = [...existing, ...newSuffix];
      const finalClean = deduplicateRepeatedBlocks(rawMerged, 3);
      return {
        merged: finalClean.values,
        addedCount: newSuffix.length,
        removedDuplicates:
          removedDuplicates + existingTailToIncomingHead + finalClean.removedCount,
      };
    }
  }

  // Case 4: No overlap found — place newer batch at top in newest-first mode, or bottom in oldest-first mode
  const combined =
    orderMode === 'newest-first'
      ? [...incoming, ...existing]
      : [...existing, ...incoming];
  const finalClean = deduplicateRepeatedBlocks(combined, 3);
  return {
    merged: finalClean.values,
    addedCount: Math.max(0, finalClean.values.length - existing.length),
    removedDuplicates: removedDuplicates + finalClean.removedCount,
  };
}

export function formatNumber(value: number, decimals = 2): string {
  return value.toFixed(decimals);
}

export function formatPercent(value: number, decimals = 1): string {
  return `${value.toFixed(decimals)}%`;
}

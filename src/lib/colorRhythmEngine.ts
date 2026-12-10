import {
  AVIATOR_COLOR_ORDER,
  AVIATOR_RTP,
  AviatorColor,
  classifyAviatorColor,
  getParetoColorProbs,
} from './analysis';

export type DetectedPatternType =
  | 'alternating'
  | 'paired-wave'
  | 'periodic-cycle'
  | 'purple-series'
  | 'blue-series'
  | 'pink-cluster'
  | 'pink-watch'
  | 'ngram-match'
  | 'balanced';

export type ColorExpertId =
  | 'rhythm'
  | 'streak'
  | 'ngram'
  | 'flow'
  | 'pink'
  | 'baseline';

export interface ColorExpertWeightInfo {
  id: ColorExpertId;
  label: string;
  /** Current online-adapted weight percentage (0..100, sums to 100 across all 6 experts) */
  weightPct: number;
  /** Weight shift caused by studying the most recent round (e.g. +3.4 or -2.1) */
  deltaPct: number;
  /** Strictly out-of-sample color hit rate for this expert across recent studied rounds */
  recentAccuracyPct: number | null;
  /** Color this expert is voting for on the upcoming round */
  voteColor: AviatorColor;
  /** Confidence (0..100) of this expert's vote */
  voteConfidencePct: number;
}

export interface RoundAdaptationRecord {
  roundNumber: number;
  actualValue: number;
  actualColor: AviatorColor;
  predictedColor: AviatorColor;
  predictedPoint: number;
  rangeLow: number;
  rangeHigh: number;
  colorHit: boolean;
  rangeHit: boolean;
  distanceFromRange: number;
  patternLabel: string;
  leadingExpertLabel: string;
}

export interface AdaptiveLearningSnapshot {
  experts: ColorExpertWeightInfo[];
  leadingExpertId: ColorExpertId;
  leadingExpertLabel: string;
  /** Concrete plain-English summary of how the engine reacted to the latest round */
  lastRoundReaction: string;
  rangeScaleAdjustment: 'tightened' | 'widened' | 'steady';
  rangeScaleFactor: number;
  roundsStudied: number;
  walkForwardColorHits: number;
  walkForwardRangeHits: number;
  walkForwardColorHitRatePct: number | null;
  walkForwardRangeHitRatePct: number | null;
  /** Strictly causal (out-of-sample) audit log of the latest studied rounds, newest first */
  recentAuditTrail: RoundAdaptationRecord[];
}

export interface ColorRhythmForecast {
  patternType: DetectedPatternType;
  patternTitle: string;
  patternDetail: string;
  /** Live color probabilities in percentages (0..100, sum = 100) */
  colorProbs: Record<AviatorColor, number>;
  predictedColor: AviatorColor;
  /** Dynamic pattern-driven center estimate & 3 nested ranges (NOT static/predetermined) */
  pointEstimate: number;
  rangeLow: number;
  rangeHigh: number;
  tightCoreLow: number;
  tightCoreHigh: number;
  wideSafeLow: number;
  wideSafeHigh: number;
  /** Pink pattern tracker */
  roundsSincePink: number;
  avgPinkGap: number | null;
  pinkWatchLevel: 'normal' | 'elevated' | 'high';
  pinkWatchNote: string;
  /** Matched exact suffix n-gram summary */
  matchedNGramLength: number;
  matchedNGramCount: number;
  /** Active streak summary */
  streakColor: AviatorColor;
  streakLength: number;
  /** Confidence score (0..100) reflecting pattern strength & match support */
  patternStrengthPct: number;
  /** Live online round-by-round self-adaptation telemetry & real out-of-sample results */
  adaptiveLearning: AdaptiveLearningSnapshot;
}

type BinaryColor = 'Blue' | 'High'; // Blue (<2x) vs Purple/Pink (>=2x)
type ColorDist = Record<AviatorColor, number>;

const EXPERT_ORDER: ColorExpertId[] = [
  'rhythm',
  'streak',
  'ngram',
  'flow',
  'pink',
  'baseline',
];

const EXPERT_LABELS: Record<ColorExpertId, string> = {
  rhythm: 'Color Rhythm',
  streak: 'Streak & Rebound',
  ngram: 'Exact N-Gram',
  flow: 'Recent Flow',
  pink: 'Pink Cadence',
  baseline: '97% RTP Base',
};

const INITIAL_EXPERT_WEIGHTS: Record<ColorExpertId, number> = {
  rhythm: 0.24,
  streak: 0.18,
  ngram: 0.18,
  flow: 0.16,
  pink: 0.1,
  baseline: 0.14,
};

function toBinary(c: AviatorColor): BinaryColor {
  return c === 'Blue' ? 'Blue' : 'High';
}

function colorShort(c: AviatorColor): string {
  if (c === 'Blue') return 'B';
  if (c === 'Purple') return 'P';
  return 'K';
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 1.0;
  if (sorted.length === 1) return sorted[0];
  const cq = Math.max(0, Math.min(1, q));
  const pos = (sorted.length - 1) * cq;
  const lo = Math.floor(pos);
  const hi = Math.min(sorted.length - 1, lo + 1);
  return sorted[lo] + (pos - lo) * (sorted[hi] - sorted[lo]);
}

function paretoConditionalQuantile(color: AviatorColor, u: number): number {
  const cu = Math.max(0.01, Math.min(0.99, u));
  if (color === 'Blue') {
    const val = AVIATOR_RTP / Math.max(0.485, 1 - 0.515 * cu);
    return Math.max(1.01, Math.min(1.99, val));
  }
  if (color === 'Purple') {
    const val = AVIATOR_RTP / Math.max(0.097, 0.485 - 0.388 * cu);
    return Math.max(2.0, Math.min(9.85, val));
  }
  const val = 10.0 / Math.max(0.12, 1 - cu * 0.88);
  return Math.max(10.0, Math.min(45.0, val));
}

function clampColorMultiplier(val: number, color: AviatorColor): number {
  if (color === 'Blue') return Math.max(1.0, Math.min(1.99, val));
  if (color === 'Purple') return Math.max(2.0, Math.min(9.99, val));
  return Math.max(10.0, Math.min(60.0, val));
}

function getColorSamplesQuantile(
  samples: number[],
  color: AviatorColor,
  u: number
): number {
  const theo = paretoConditionalQuantile(color, u);
  if (samples.length === 0) return theo;
  const bounded = samples.length > 80 ? samples.slice(-80) : samples;
  const logs = bounded
    .filter((v) => v >= 1.0)
    .map((v) => Math.log(v))
    .sort((a, b) => a - b);
  if (logs.length === 0) return theo;

  const empW = logs.length / (logs.length + 4);
  const blended = Math.exp(quantile(logs, u) * empW + Math.log(theo) * (1 - empW));
  return clampColorMultiplier(blended, color);
}

function normalizeDist(d: ColorDist): ColorDist {
  const b = Math.max(0.01, d.Blue);
  const p = Math.max(0.01, d.Purple);
  const k = Math.max(0.01, d.Pink);
  const s = b + p + k;
  return { Blue: b / s, Purple: p / s, Pink: k / s };
}

function pickPredictedColor(dist: ColorDist): AviatorColor {
  const highProb = dist.Purple + dist.Pink;
  if (dist.Pink >= 0.32 && dist.Pink >= dist.Purple * 0.72) {
    return 'Pink';
  }
  return highProb > dist.Blue ? 'Purple' : 'Blue';
}

function colorBrierLoss(dist: ColorDist, actual: AviatorColor): number {
  let loss = 0;
  for (const c of AVIATOR_COLOR_ORDER) {
    const target = c === actual ? 1 : 0;
    const diff = dist[c] - target;
    loss += diff * diff;
  }
  return loss; // 0 (perfect) to 2 (worst)
}

function normalizeExpertWeights(
  raw: Record<ColorExpertId, number>
): Record<ColorExpertId, number> {
  const out = { ...raw };
  let sum = 0;
  for (const id of EXPERT_ORDER) {
    out[id] = Math.max(0.04, out[id]);
    sum += out[id];
  }
  for (const id of EXPERT_ORDER) {
    out[id] = out[id] / sum;
  }
  return out;
}

interface PeriodicRhythmMatch {
  period: number;
  expectedBinary: BinaryColor;
  matches: number;
  comparisons: number;
  accuracy: number;
  motifLabel: string;
  kind: 'alternating' | 'paired-wave' | 'periodic-cycle';
}

/**
 * Detects repeating visual color rhythms in the most recent sequence tail:
 *  - Period 2: Alternating (B P B P B P ...)
 *  - Period 4: Paired Wave (P P B B P P B ... or B B P P B B P ...)
 *  - Period 3 / 5 / 6: Repeating color cycles (e.g. B B P B B P, P P B P P B)
 */
function detectPeriodicRhythm(
  recentColors: AviatorColor[]
): PeriodicRhythmMatch | null {
  const bin = recentColors.map(toBinary);
  const n = bin.length;
  if (n < 4) return null;

  const candidates: PeriodicRhythmMatch[] = [];

  // 1. Check Period-2 Alternation (B P B P ...) over trailing window
  {
    let altRun = 1;
    for (let i = n - 1; i >= 1; i--) {
      if (bin[i] !== bin[i - 1]) altRun += 1;
      else break;
    }
    if (altRun >= 4) {
      const last = bin[n - 1];
      const expectedBinary: BinaryColor = last === 'Blue' ? 'High' : 'Blue';
      candidates.push({
        period: 2,
        expectedBinary,
        matches: altRun - 1,
        comparisons: altRun - 1,
        accuracy: 1.0,
        motifLabel: `Alternating ${recentColors
          .slice(-Math.min(6, altRun))
          .map(colorShort)
          .join('·')}`,
        kind: 'alternating',
      });
    } else if (n >= 6) {
      const tail = bin.slice(-Math.min(8, n));
      let fl = 0;
      for (let i = 1; i < tail.length; i++) {
        if (tail[i] !== tail[i - 1]) fl += 1;
      }
      const acc = fl / (tail.length - 1);
      if (acc >= 0.8 && bin[n - 1] !== bin[n - 2]) {
        const expectedBinary: BinaryColor = bin[n - 1] === 'Blue' ? 'High' : 'Blue';
        candidates.push({
          period: 2,
          expectedBinary,
          matches: fl,
          comparisons: tail.length - 1,
          accuracy: acc,
          motifLabel: `Alternating rhythm (${fl}/${tail.length - 1} flips)`,
          kind: 'alternating',
        });
      }
    }
  }

  // 2. Check Period-4 Paired Wave (PP BB PP B... or BB PP BB P...)
  if (n >= 6) {
    const windowLen = Math.min(n, 12);
    const tail = bin.slice(-windowLen);
    let match4 = 0;
    let total4 = 0;
    let distinct2 = 0;
    let total2 = 0;
    for (let i = 4; i < tail.length; i++) {
      total4 += 1;
      if (tail[i] === tail[i - 4]) match4 += 1;
    }
    for (let i = 2; i < tail.length; i++) {
      total2 += 1;
      if (tail[i] !== tail[i - 2]) distinct2 += 1;
    }
    const acc4 = total4 > 0 ? match4 / total4 : 0;
    const accDistinct2 = total2 > 0 ? distinct2 / total2 : 0;

    let hasPair = false;
    for (let i = 1; i < tail.length; i++) {
      if (tail[i] === tail[i - 1]) {
        hasPair = true;
        break;
      }
    }

    if (hasPair && total4 >= 2 && acc4 >= 0.78 && accDistinct2 >= 0.7) {
      const expectedBinary = bin[n - 4];
      candidates.push({
        period: 4,
        expectedBinary,
        matches: match4,
        comparisons: total4,
        accuracy: acc4,
        motifLabel: `Paired wave ${recentColors
          .slice(-Math.min(8, n))
          .map(colorShort)
          .join('·')}`,
        kind: 'paired-wave',
      });
    }
  }

  // 3. Check Period-3, Period-5, Period-6 repeating color motifs (e.g. B B P B B P)
  for (const period of [3, 5, 6]) {
    if (n < period + 2) continue;
    const windowLen = Math.min(n, period * 3);
    const tail = bin.slice(-windowLen);
    const allSame = tail.every((x) => x === tail[0]);
    if (allSame) continue;

    let matches = 0;
    let comparisons = 0;
    for (let i = period; i < tail.length; i++) {
      comparisons += 1;
      if (tail[i] === tail[i - period]) matches += 1;
    }
    const acc = comparisons > 0 ? matches / comparisons : 0;
    if (comparisons >= 3 && acc >= 0.8) {
      const expectedBinary = bin[n - period];
      candidates.push({
        period,
        expectedBinary,
        matches,
        comparisons,
        accuracy: acc,
        motifLabel: `${period}-step cycle ${recentColors
          .slice(-Math.min(period * 2, n))
          .map(colorShort)
          .join('·')}`,
        kind: 'periodic-cycle',
      });
    }
  }

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    const bonusA = a.kind === 'alternating' || a.kind === 'paired-wave' ? 0.08 : 0;
    const bonusB = b.kind === 'alternating' || b.kind === 'paired-wave' ? 0.08 : 0;
    const scoreA = a.accuracy + Math.min(0.25, a.matches * 0.04) + bonusA;
    const scoreB = b.accuracy + Math.min(0.25, b.matches * 0.04) + bonusB;
    return scoreB - scoreA;
  });

  return candidates[0];
}

interface NGramMatchInfo {
  length: number;
  matches: number;
  counts: Record<AviatorColor, number>;
  nextValues: Record<AviatorColor, number[]>;
}

/**
 * Incremental online state maintained strictly causally across rounds so
 * round-by-round adaptive learning runs in O(1) per round (< 2ms on mobile).
 */
interface OnlineColorMemory {
  ngramCounts: Map<string, Record<AviatorColor, number>>;
  ngramValues: Map<string, Record<AviatorColor, number[]>>;
  streakTransitions: Map<string, Record<AviatorColor, number>>;
  valuesByColor: Record<AviatorColor, number[]>;
  ewmaFlow: ColorDist;
  pinkIndices: number[];
  pinkClusterHits: number;
  pinkClusterOpps: number;
}

function emptyColorCounts(): Record<AviatorColor, number> {
  return { Blue: 0, Purple: 0, Pink: 0 };
}

function emptyColorValues(): Record<AviatorColor, number[]> {
  return { Blue: [], Purple: [], Pink: [] };
}

function createOnlineColorMemory(paretoPrior: ColorDist): OnlineColorMemory {
  return {
    ngramCounts: new Map(),
    ngramValues: new Map(),
    streakTransitions: new Map(),
    valuesByColor: emptyColorValues(),
    ewmaFlow: { ...paretoPrior },
    pinkIndices: [],
    pinkClusterHits: 0,
    pinkClusterOpps: 0,
  };
}

function makeNGramKey(colors: AviatorColor[], endExclusive: number, order: number): string {
  let key = '';
  for (let j = endExclusive - order; j < endExclusive; j++) {
    key += colorShort(colors[j]);
  }
  return key;
}

function lookupOnlineNGram(
  mem: OnlineColorMemory,
  recentColors: AviatorColor[]
): NGramMatchInfo {
  const maxOrder = Math.min(5, recentColors.length);
  for (let order = maxOrder; order >= 2; order--) {
    const key = makeNGramKey(recentColors, recentColors.length, order);
    const counts = mem.ngramCounts.get(key);
    if (!counts) continue;
    const total = counts.Blue + counts.Purple + counts.Pink;
    if (total >= 2) {
      return {
        length: order,
        matches: total,
        counts,
        nextValues: mem.ngramValues.get(key) ?? emptyColorValues(),
      };
    }
  }
  return {
    length: 0,
    matches: 0,
    counts: emptyColorCounts(),
    nextValues: emptyColorValues(),
  };
}

interface StepContextAnalysis {
  experts: Record<ColorExpertId, ColorDist>;
  periodicMatch: PeriodicRhythmMatch | null;
  ngram: NGramMatchInfo;
  binaryStreakLen: number;
  lastColor: AviatorColor;
  streakLength: number;
  roundsSincePink: number;
  avgPinkGap: number | null;
  pinkClusterRate: number;
  isRecentPinkCluster: boolean;
  pinkWatchLevel: 'normal' | 'elevated' | 'high';
  pinkWatchNote: string;
}

/**
 * Evaluates all 6 specialized color experts using ONLY information observed up to
 * `prefixColors` (strictly causal — zero future leakage).
 */
function evaluateAllExperts(
  prefixColors: AviatorColor[],
  mem: OnlineColorMemory,
  paretoPrior: ColorDist
): StepContextAnalysis {
  const n = prefixColors.length;
  const lastColor = prefixColors[n - 1] ?? 'Blue';
  const lastBin = toBinary(lastColor);

  // Active streaks
  let streakLength = 0;
  for (let i = n - 1; i >= 0; i--) {
    if (prefixColors[i] === lastColor) streakLength += 1;
    else break;
  }
  let binaryStreakLen = 0;
  for (let i = n - 1; i >= 0; i--) {
    if (toBinary(prefixColors[i]) === lastBin) binaryStreakLen += 1;
    else break;
  }

  // Pink cadence metrics
  let roundsSincePink = 0;
  for (let i = n - 1; i >= 0; i--) {
    if (prefixColors[i] === 'Pink') break;
    roundsSincePink += 1;
  }
  let avgPinkGap: number | null = null;
  if (mem.pinkIndices.length >= 2) {
    let gapSum = 0;
    for (let i = 1; i < mem.pinkIndices.length; i++) {
      gapSum += mem.pinkIndices[i] - mem.pinkIndices[i - 1];
    }
    avgPinkGap = gapSum / (mem.pinkIndices.length - 1);
  }
  const referencePinkGap = avgPinkGap ?? 10.3;
  const pinkClusterRate =
    mem.pinkClusterOpps >= 4
      ? (mem.pinkClusterHits + 0.4) / (mem.pinkClusterOpps + 4)
      : paretoPrior.Pink;
  const isRecentPinkCluster =
    roundsSincePink >= 1 && roundsSincePink <= 3 && pinkClusterRate >= 0.16;
  const pinkWatchLevel: 'normal' | 'elevated' | 'high' =
    roundsSincePink >= Math.max(12, Math.round(referencePinkGap * 1.45)) ||
    isRecentPinkCluster
      ? 'high'
      : roundsSincePink >= Math.max(8, Math.round(referencePinkGap * 0.95))
        ? 'elevated'
        : 'normal';

  const pinkWatchNote = isRecentPinkCluster
    ? `Recent Pink ${roundsSincePink} rd${roundsSincePink === 1 ? '' : 's'} ago · cluster rate ${(pinkClusterRate * 100).toFixed(0)}%`
    : avgPinkGap !== null
      ? `${roundsSincePink} rds since Pink (avg every ${avgPinkGap.toFixed(1)} rds)`
      : `${roundsSincePink} rds since Pink (typical ~10 rds)`;

  // Expert 1: Rhythm & Cycle Expert (Alternating B↔P, Paired Wave PP↔BB, Periodic Cycles)
  const tailForRhythm = n > 18 ? prefixColors.slice(-18) : prefixColors;
  const periodicMatch = detectPeriodicRhythm(tailForRhythm);
  let rhythmDist: ColorDist = { ...paretoPrior };
  if (periodicMatch) {
    const confidence = Math.min(
      0.86,
      0.64 + (periodicMatch.accuracy - 0.75) * 0.65 + Math.min(0.12, periodicMatch.matches * 0.025)
    );
    if (periodicMatch.expectedBinary === 'Blue') {
      rhythmDist = normalizeDist({
        Blue: confidence,
        Purple: (1 - confidence) * 0.82,
        Pink: (1 - confidence) * 0.18,
      });
    } else {
      rhythmDist = normalizeDist({
        Blue: 1 - confidence,
        Purple: confidence * 0.82,
        Pink: confidence * 0.18,
      });
    }
  } else {
    // Mild local flip-rate estimator when no exact cycle is locked
    const tail8 = n > 8 ? prefixColors.slice(-8) : prefixColors;
    let flips = 0;
    for (let i = 1; i < tail8.length; i++) {
      if (toBinary(tail8[i]) !== toBinary(tail8[i - 1])) flips += 1;
    }
    const flipRate = tail8.length > 1 ? flips / (tail8.length - 1) : 0.5;
    const expectFlip = flipRate >= 0.5;
    const targetBin: BinaryColor = expectFlip
      ? lastBin === 'Blue'
        ? 'High'
        : 'Blue'
      : lastBin;
    const lean = Math.min(0.12, Math.abs(flipRate - 0.5) * 0.45);
    if (targetBin === 'Blue') {
      rhythmDist = normalizeDist({
        Blue: paretoPrior.Blue + lean,
        Purple: paretoPrior.Purple - lean * 0.82,
        Pink: paretoPrior.Pink - lean * 0.18,
      });
    } else {
      rhythmDist = normalizeDist({
        Blue: paretoPrior.Blue - lean,
        Purple: paretoPrior.Purple + lean * 0.82,
        Pink: paretoPrior.Pink + lean * 0.18,
      });
    }
  }

  // Expert 2: Streak & Rebound Expert
  const streakKey = `${lastBin}:${Math.min(binaryStreakLen, 4)}`;
  const stCounts = mem.streakTransitions.get(streakKey);
  const stTotal = stCounts ? stCounts.Blue + stCounts.Purple + stCounts.Pink : 0;
  let streakDist: ColorDist = { ...paretoPrior };
  if (stTotal >= 3 && binaryStreakLen >= 2) {
    streakDist = normalizeDist({
      Blue: (stCounts!.Blue + paretoPrior.Blue * 1.5) / (stTotal + 1.5),
      Purple: (stCounts!.Purple + paretoPrior.Purple * 1.5) / (stTotal + 1.5),
      Pink: (stCounts!.Pink + paretoPrior.Pink * 1.5) / (stTotal + 1.5),
    });
  } else if (binaryStreakLen >= 3) {
    const shift = Math.min(0.24, 0.1 + (binaryStreakLen - 2) * 0.045);
    if (lastBin === 'High') {
      streakDist = normalizeDist({
        Blue: Math.max(0.14, paretoPrior.Blue - shift),
        Purple: paretoPrior.Purple + shift * 0.8,
        Pink: paretoPrior.Pink + shift * 0.2,
      });
    } else if (binaryStreakLen >= 4) {
      // Extended cold Blue series -> rebound watch toward Purple/Pink
      streakDist = normalizeDist({
        Blue: Math.max(0.16, paretoPrior.Blue - shift),
        Purple: paretoPrior.Purple + shift * 0.82,
        Pink: paretoPrior.Pink + shift * 0.18,
      });
    } else {
      streakDist = normalizeDist({
        Blue: paretoPrior.Blue + shift * 0.6,
        Purple: Math.max(0.12, paretoPrior.Purple - shift * 0.5),
        Pink: Math.max(0.03, paretoPrior.Pink - shift * 0.1),
      });
    }
  }

  // Expert 3: Exact Variable-Order Color N-Gram Expert (5-gram down to 2-gram)
  const ngram = lookupOnlineNGram(mem, prefixColors);
  const ngramDist: ColorDist =
    ngram.matches >= 2
      ? normalizeDist({
          Blue: (ngram.counts.Blue + paretoPrior.Blue * 1.4) / (ngram.matches + 1.4),
          Purple:
            (ngram.counts.Purple + paretoPrior.Purple * 1.4) / (ngram.matches + 1.4),
          Pink: (ngram.counts.Pink + paretoPrior.Pink * 1.4) / (ngram.matches + 1.4),
        })
      : { ...paretoPrior };

  // Expert 4: Fast EWMA Recent Flow Expert
  const flowDist = normalizeDist({
    Blue: mem.ewmaFlow.Blue * 0.78 + paretoPrior.Blue * 0.22,
    Purple: mem.ewmaFlow.Purple * 0.78 + paretoPrior.Purple * 0.22,
    Pink: mem.ewmaFlow.Pink * 0.78 + paretoPrior.Pink * 0.22,
  });

  // Expert 5: Pink Cadence & Cluster Expert
  let pinkDist: ColorDist = { ...paretoPrior };
  if (isRecentPinkCluster) {
    const targetPink = Math.min(0.46, Math.max(0.24, pinkClusterRate * 1.15));
    const rem = 1 - targetPink;
    pinkDist = normalizeDist({
      Blue: rem * 0.45,
      Purple: rem * 0.55,
      Pink: targetPink,
    });
  } else if (pinkWatchLevel === 'high') {
    const targetPink = Math.min(0.24, paretoPrior.Pink + 0.11);
    const rem = 1 - targetPink;
    pinkDist = normalizeDist({
      Blue: rem * 0.48,
      Purple: rem * 0.52,
      Pink: targetPink,
    });
  } else if (pinkWatchLevel === 'elevated') {
    const targetPink = paretoPrior.Pink + 0.045;
    const rem = 1 - targetPink;
    pinkDist = normalizeDist({
      Blue: rem * 0.51,
      Purple: rem * 0.49,
      Pink: targetPink,
    });
  }

  // Expert 6: Theoretical 97% RTP Pareto Baseline Expert
  const baselineDist: ColorDist = { ...paretoPrior };

  return {
    experts: {
      rhythm: rhythmDist,
      streak: streakDist,
      ngram: ngramDist,
      flow: flowDist,
      pink: pinkDist,
      baseline: baselineDist,
    },
    periodicMatch,
    ngram,
    binaryStreakLen,
    lastColor,
    streakLength,
    roundsSincePink,
    avgPinkGap,
    pinkClusterRate,
    isRecentPinkCluster,
    pinkWatchLevel,
    pinkWatchNote,
  };
}

/**
 * Combines the 6 online-weighted experts with dynamic situation boosts when a
 * crystal-clear rhythm (Alternating / Paired Wave / Pink Cluster) is live.
 */
function blendEnsembleDist(
  ctx: StepContextAnalysis,
  weights: Record<ColorExpertId, number>
): ColorDist {
  let b = 0;
  let p = 0;
  let k = 0;
  for (const id of EXPERT_ORDER) {
    const w = weights[id];
    const d = ctx.experts[id];
    b += d.Blue * w;
    p += d.Purple * w;
    k += d.Pink * w;
  }

  // Amplify crisp active visual rhythms so the engine responds immediately on live tables
  if (ctx.periodicMatch) {
    const rhythmShare = Math.min(
      0.52,
      0.26 + (ctx.periodicMatch.accuracy - 0.75) * 0.55 + weights.rhythm * 0.4
    );
    b = b * (1 - rhythmShare) + ctx.experts.rhythm.Blue * rhythmShare;
    p = p * (1 - rhythmShare) + ctx.experts.rhythm.Purple * rhythmShare;
    k = k * (1 - rhythmShare) + ctx.experts.rhythm.Pink * rhythmShare;
  } else if (ctx.isRecentPinkCluster) {
    const pinkShare = Math.min(0.42, 0.22 + weights.pink * 0.65);
    b = b * (1 - pinkShare) + ctx.experts.pink.Blue * pinkShare;
    p = p * (1 - pinkShare) + ctx.experts.pink.Purple * pinkShare;
    k = k * (1 - pinkShare) + ctx.experts.pink.Pink * pinkShare;
  } else if (ctx.binaryStreakLen >= 3) {
    const stShare = Math.min(0.42, 0.18 + weights.streak * 0.55);
    b = b * (1 - stShare) + ctx.experts.streak.Blue * stShare;
    p = p * (1 - stShare) + ctx.experts.streak.Purple * stShare;
    k = k * (1 - stShare) + ctx.experts.streak.Pink * stShare;
  }

  return normalizeDist({ Blue: b, Purple: p, Pink: k });
}

interface DynamicRangeResult {
  predictedColor: AviatorColor;
  pointEstimate: number;
  tightCoreLow: number;
  tightCoreHigh: number;
  rangeLow: number;
  rangeHigh: number;
  wideSafeLow: number;
  wideSafeHigh: number;
}

function buildDynamicRanges(
  normDist: ColorDist,
  mem: OnlineColorMemory,
  ngram: NGramMatchInfo,
  rangeScaleFactor: number
): DynamicRangeResult {
  const predictedColor = pickPredictedColor(normDist);
  const highProb = normDist.Purple + normDist.Pink;

  const samplesFor = (col: AviatorColor): number[] => {
    if (ngram.nextValues[col].length >= 2) return ngram.nextValues[col];
    return mem.valuesByColor[col];
  };

  const evalLiveMixtureQ = (q: number): number => {
    const cq = Math.max(0.01, Math.min(0.99, q));
    const b = normDist.Blue;
    const p = normDist.Purple;
    const k = normDist.Pink;
    if (cq <= b && b > 0.001) {
      return getColorSamplesQuantile(samplesFor('Blue'), 'Blue', cq / b);
    }
    if (cq <= b + p && p > 0.001) {
      return getColorSamplesQuantile(samplesFor('Purple'), 'Purple', (cq - b) / p);
    }
    return getColorSamplesQuantile(
      samplesFor('Pink'),
      'Pink',
      k > 0.001 ? (cq - b - p) / k : 0.5
    );
  };

  const mixtureMedian = evalLiveMixtureQ(0.5);
  const predictedColorMedian = getColorSamplesQuantile(
    samplesFor(predictedColor),
    predictedColor,
    0.5
  );
  const dominantConfidence =
    predictedColor === 'Blue'
      ? normDist.Blue
      : predictedColor === 'Pink'
        ? normDist.Pink
        : highProb;

  const focusWeight = Math.max(
    0.35,
    Math.min(0.85, (dominantConfidence - 0.45) * 1.8 + 0.4)
  );
  const rawCenter = Math.exp(
    Math.log(predictedColorMedian) * focusWeight +
      Math.log(mixtureMedian) * (1 - focusWeight)
  );
  const pointEstimate = Number(
    clampColorMultiplier(rawCenter, predictedColor).toFixed(2)
  );

  let tightCoreLow: number;
  let tightCoreHigh: number;
  let rangeLow: number;
  let rangeHigh: number;
  let wideSafeLow: number;
  let wideSafeHigh: number;

  if (predictedColor === 'Blue') {
    const blueSamples = samplesFor('Blue');
    const cTightLow = getColorSamplesQuantile(blueSamples, 'Blue', 0.2);
    const cTightHigh = getColorSamplesQuantile(blueSamples, 'Blue', 0.85);
    const mixCloseHigh = evalLiveMixtureQ(Math.min(0.76, normDist.Blue + 0.16));

    tightCoreLow = Math.max(1.02, Math.min(pointEstimate - 0.08, cTightLow));
    tightCoreHigh = Math.min(1.99, Math.max(pointEstimate + 0.12, cTightHigh));

    rangeLow = Math.max(
      1.01,
      Math.min(tightCoreLow, getColorSamplesQuantile(blueSamples, 'Blue', 0.08))
    );
    rangeHigh =
      normDist.Blue >= 0.62
        ? Math.min(2.15, Math.max(tightCoreHigh + 0.12, mixCloseHigh))
        : Math.min(3.1, Math.max(tightCoreHigh + 0.25, mixCloseHigh));

    wideSafeLow = 1.0;
    wideSafeHigh = Math.max(rangeHigh + 0.45, Math.min(5.2, evalLiveMixtureQ(0.84)));
  } else if (predictedColor === 'Purple') {
    const purpleSamples = samplesFor('Purple');
    const p20 = getColorSamplesQuantile(purpleSamples, 'Purple', 0.15);
    const p65 = getColorSamplesQuantile(purpleSamples, 'Purple', 0.62);
    const p82 = getColorSamplesQuantile(purpleSamples, 'Purple', 0.78);

    tightCoreLow = Math.max(1.85, Math.min(pointEstimate - 0.25, p20));
    tightCoreHigh = Math.min(6.5, Math.max(pointEstimate + 0.45, p65));

    rangeLow =
      highProb >= 0.6
        ? Math.max(1.65, Math.min(tightCoreLow, evalLiveMixtureQ(0.24)))
        : Math.max(1.32, Math.min(tightCoreLow, evalLiveMixtureQ(0.18)));
    rangeHigh = Math.min(8.8, Math.max(tightCoreHigh + 0.5, p82));

    wideSafeLow = Math.max(1.08, Math.min(rangeLow - 0.25, evalLiveMixtureQ(0.1)));
    wideSafeHigh = Math.min(
      12.5,
      Math.max(rangeHigh + 1.2, evalLiveMixtureQ(0.88))
    );
  } else {
    const pinkSamples = samplesFor('Pink');
    const k20 = getColorSamplesQuantile(pinkSamples, 'Pink', 0.2);
    const k70 = getColorSamplesQuantile(pinkSamples, 'Pink', 0.7);
    tightCoreLow = Math.max(8.5, Math.min(pointEstimate - 1.2, k20));
    tightCoreHigh = Math.min(25.0, Math.max(pointEstimate + 2.5, k70));
    rangeLow = Math.max(5.5, Math.min(tightCoreLow, evalLiveMixtureQ(0.35)));
    rangeHigh = Math.min(
      35.0,
      Math.max(tightCoreHigh + 2.5, getColorSamplesQuantile(pinkSamples, 'Pink', 0.85))
    );
    wideSafeLow = Math.max(2.2, evalLiveMixtureQ(0.18));
    wideSafeHigh = Math.min(50.0, rangeHigh * 1.35);
  }

  // Apply online-learned range scale factor around pointEstimate in log space (bounded [0.85 .. 1.28])
  const scale = Math.max(0.85, Math.min(1.28, rangeScaleFactor));
  if (Math.abs(scale - 1.0) > 0.01) {
    const logCenter = Math.log(Math.max(1.01, pointEstimate));
    const logLow = Math.log(Math.max(1.0, rangeLow));
    const logHigh = Math.log(Math.max(pointEstimate, rangeHigh));
    const scaledLow = Math.exp(logCenter - (logCenter - logLow) * scale);
    const scaledHigh = Math.exp(logCenter + (logHigh - logCenter) * scale);
    rangeLow = Math.max(1.0, scaledLow);
    rangeHigh = Math.min(predictedColor === 'Pink' ? 42 : predictedColor === 'Purple' ? 9.6 : 3.4, scaledHigh);
  }

  const round2 = (x: number) => Number(x.toFixed(2));
  const fWideLow = round2(Math.max(1.0, Math.min(wideSafeLow, rangeLow)));
  const fCloseLow = round2(Math.max(fWideLow, Math.min(pointEstimate, rangeLow)));
  const fTightLow = round2(Math.max(fCloseLow, Math.min(pointEstimate, tightCoreLow)));
  const fTightHigh = round2(Math.max(pointEstimate, tightCoreHigh));
  const fCloseHigh = round2(Math.max(fTightHigh, rangeHigh));
  const fWideHigh = round2(Math.max(fCloseHigh, wideSafeHigh));

  return {
    predictedColor,
    pointEstimate,
    tightCoreLow: fTightLow,
    tightCoreHigh: fTightHigh,
    rangeLow: fCloseLow,
    rangeHigh: fCloseHigh,
    wideSafeLow: fWideLow,
    wideSafeHigh: fWideHigh,
  };
}

function recordRoundIntoMemory(
  mem: OnlineColorMemory,
  colors: AviatorColor[],
  values: number[],
  idx: number
): void {
  const c = colors[idx];
  const v = values[idx];

  // Record exact N-grams (orders 2..5) ending at idx - 1 -> next is idx
  for (let order = 2; order <= 5; order++) {
    if (idx < order) continue;
    const key = makeNGramKey(colors, idx, order);
    let counts = mem.ngramCounts.get(key);
    if (!counts) {
      counts = emptyColorCounts();
      mem.ngramCounts.set(key, counts);
    }
    counts[c] += 1;

    let vals = mem.ngramValues.get(key);
    if (!vals) {
      vals = emptyColorValues();
      mem.ngramValues.set(key, vals);
    }
    vals[c].push(v);
    if (vals[c].length > 40) vals[c].shift();
  }

  // Record streak transition from idx - 1 -> idx
  if (idx >= 1) {
    const prevBin = toBinary(colors[idx - 1]);
    let prevLen = 1;
    for (let j = idx - 2; j >= 0 && prevLen < 4; j--) {
      if (toBinary(colors[j]) === prevBin) prevLen += 1;
      else break;
    }
    const stKey = `${prevBin}:${prevLen}`;
    let stCounts = mem.streakTransitions.get(stKey);
    if (!stCounts) {
      stCounts = emptyColorCounts();
      mem.streakTransitions.set(stKey, stCounts);
    }
    stCounts[c] += 1;

    // Pink cluster opportunity tracking
    const nearPink =
      colors[idx - 1] === 'Pink' ||
      (idx >= 2 && colors[idx - 2] === 'Pink') ||
      (idx >= 3 && colors[idx - 3] === 'Pink');
    if (nearPink) {
      mem.pinkClusterOpps += 1;
      if (c === 'Pink') mem.pinkClusterHits += 1;
    }
  }

  if (c === 'Pink') {
    mem.pinkIndices.push(idx);
  }

  // Update bounded color value reservoir
  mem.valuesByColor[c].push(v);
  if (mem.valuesByColor[c].length > 90) {
    mem.valuesByColor[c].shift();
  }

  // Fast EWMA local flow update (alpha = 0.22 -> immediate reaction to live wave shifts)
  const alpha = 0.22;
  mem.ewmaFlow = {
    Blue: mem.ewmaFlow.Blue * (1 - alpha) + (c === 'Blue' ? alpha : 0),
    Purple: mem.ewmaFlow.Purple * (1 - alpha) + (c === 'Purple' ? alpha : 0),
    Pink: mem.ewmaFlow.Pink * (1 - alpha) + (c === 'Pink' ? alpha : 0),
  };
}

function describePatternShort(
  ctx: StepContextAnalysis,
  predictedColor: AviatorColor
): { type: DetectedPatternType; title: string; detail: string } {
  if (ctx.periodicMatch) {
    if (ctx.periodicMatch.kind === 'alternating') {
      return {
        type: 'alternating',
        title: 'Alternating Rhythm (B ↔ P)',
        detail: `${ctx.periodicMatch.motifLabel} detected — cycle points to ${predictedColor} next.`,
      };
    }
    if (ctx.periodicMatch.kind === 'paired-wave') {
      return {
        type: 'paired-wave',
        title: 'Paired Wave (PP ↔ BB)',
        detail: `${ctx.periodicMatch.motifLabel} detected — paired sequence favors ${predictedColor} next.`,
      };
    }
    return {
      type: 'periodic-cycle',
      title: `${ctx.periodicMatch.period}-Step Color Cycle`,
      detail: `${ctx.periodicMatch.motifLabel} (${(ctx.periodicMatch.accuracy * 100).toFixed(0)}% match) — next phase leans ${predictedColor}.`,
    };
  }
  if (ctx.isRecentPinkCluster) {
    return {
      type: 'pink-cluster',
      title: 'Pink Cluster Window',
      detail: `${ctx.pinkWatchNote} — leaning ${predictedColor} with elevated Pink tail.`,
    };
  }
  if (ctx.binaryStreakLen >= 3) {
    if (toBinary(ctx.lastColor) === 'High') {
      return {
        type: 'purple-series',
        title: `Purple/High Series (${ctx.binaryStreakLen}× in a row)`,
        detail: `${ctx.binaryStreakLen} consecutive ≥2.00x rounds — history favors ${predictedColor} next.`,
      };
    }
    return {
      type: 'blue-series',
      title: `Blue Series (${ctx.binaryStreakLen}× in a row)`,
      detail: `${ctx.binaryStreakLen} consecutive <2.00x rounds — leaning ${predictedColor} (${
        predictedColor === 'Blue' ? 'cold wave continuing' : 'rebound watch'
      }).`,
    };
  }
  if (ctx.ngram.matches >= 2) {
    return {
      type: 'ngram-match',
      title: `Matched ${ctx.ngram.length}-Color Pattern`,
      detail: `Seen ${ctx.ngram.matches}× in history (Blue ${ctx.ngram.counts.Blue}, Purple ${ctx.ngram.counts.Purple}, Pink ${ctx.ngram.counts.Pink}) → leaning ${predictedColor}.`,
    };
  }
  if (ctx.pinkWatchLevel === 'high') {
    return {
      type: 'pink-watch',
      title: `Pink Watch (${ctx.roundsSincePink} rds without Pink)`,
      detail: `${ctx.pinkWatchNote} — main call ${predictedColor} with Pink alert.`,
    };
  }
  return {
    type: 'balanced',
    title: 'Adaptive Multi-Expert Flow',
    detail: `Live ensemble adapting round-by-round — leaning ${predictedColor} next.`,
  };
}

/**
 * Expert Color-Rhythm & Online Round-by-Round Self-Learning Engine.
 *
 * Studies EVERY round strictly causally using 6 competing color experts
 * (Color Rhythm, Streak & Rebound, Exact N-Gram, Recent Flow, Pink Cadence,
 * and 97% RTP Baseline). After every round, each expert's weight is updated
 * via discounted Multiplicative Weights (Hedge on Brier score) and the
 * closest-range scale tightens or widens automatically.
 */
export function computeColorRhythmForecast(
  allArchiveValues: number[],
  activeValues: number[]
): ColorRhythmForecast {
  const cleanArchive = allArchiveValues.filter(
    (v) => typeof v === 'number' && Number.isFinite(v) && v >= 1.0 && v <= 1000000
  );
  const cleanActive = activeValues.filter(
    (v) => typeof v === 'number' && Number.isFinite(v) && v >= 1.0 && v <= 1000000
  );
  const sourceValues =
    cleanArchive.length >= cleanActive.length ? cleanArchive : cleanActive;
  const sourceColors = sourceValues.map(classifyAviatorColor);
  const activeColors = cleanActive.map(classifyAviatorColor);
  const n = activeColors.length;

  const paretoPrior = getParetoColorProbs(AVIATOR_RTP);

  if (n < 2) {
    const emptyExperts: ColorExpertWeightInfo[] = EXPERT_ORDER.map((id) => ({
      id,
      label: EXPERT_LABELS[id],
      weightPct: Number((INITIAL_EXPERT_WEIGHTS[id] * 100).toFixed(1)),
      deltaPct: 0,
      recentAccuracyPct: null,
      voteColor: 'Blue',
      voteConfidencePct: Math.round(paretoPrior.Blue * 100),
    }));
    return {
      patternType: 'balanced',
      patternTitle: 'Building Pattern History',
      patternDetail:
        'Add more rounds to start round-by-round adaptive learning and pattern detection.',
      colorProbs: {
        Blue: Number((paretoPrior.Blue * 100).toFixed(1)),
        Purple: Number((paretoPrior.Purple * 100).toFixed(1)),
        Pink: Number((paretoPrior.Pink * 100).toFixed(1)),
      },
      predictedColor: 'Blue',
      pointEstimate: 1.94,
      rangeLow: 1.08,
      rangeHigh: 2.95,
      tightCoreLow: 1.2,
      tightCoreHigh: 2.25,
      wideSafeLow: 1.02,
      wideSafeHigh: 4.5,
      roundsSincePink: n,
      avgPinkGap: null,
      pinkWatchLevel: 'normal',
      pinkWatchNote: 'Awaiting more rounds for Pink spacing.',
      matchedNGramLength: 0,
      matchedNGramCount: 0,
      streakColor: activeColors[n - 1] ?? 'Blue',
      streakLength: n,
      patternStrengthPct: 50,
      adaptiveLearning: {
        experts: emptyExperts,
        leadingExpertId: 'rhythm',
        leadingExpertLabel: EXPERT_LABELS.rhythm,
        lastRoundReaction:
          'Add at least 2 rounds so the engine can study outcomes and adjust weights live.',
        rangeScaleAdjustment: 'steady',
        rangeScaleFactor: 1.0,
        roundsStudied: 0,
        walkForwardColorHits: 0,
        walkForwardRangeHits: 0,
        walkForwardColorHitRatePct: null,
        walkForwardRangeHitRatePct: null,
        recentAuditTrail: [],
      },
    };
  }

  // Run fast strictly-causal online learning loop across the sequence
  const mem = createOnlineColorMemory(paretoPrior);
  let weights: Record<ColorExpertId, number> = { ...INITIAL_EXPERT_WEIGHTS };
  let prevWeights: Record<ColorExpertId, number> = { ...INITIAL_EXPERT_WEIGHTS };

  const expertHits: Record<ColorExpertId, number> = {
    rhythm: 0,
    streak: 0,
    ngram: 0,
    flow: 0,
    pink: 0,
    baseline: 0,
  };
  const expertTrials: Record<ColorExpertId, number> = {
    rhythm: 0,
    streak: 0,
    ngram: 0,
    flow: 0,
    pink: 0,
    baseline: 0,
  };

  let rangeScaleFactor = 1.0;
  let lastRangeAdjustment: 'tightened' | 'widened' | 'steady' = 'steady';
  let roundsStudied = 0;
  let walkForwardColorHits = 0;
  let walkForwardRangeHits = 0;
  const auditTrail: RoundAdaptationRecord[] = [];

  // Keep full-archive memory warmed up while running active online Hedge over recent <= 120 rounds
  const totalLen = sourceColors.length;
  const onlineStart = Math.max(3, totalLen - 120);
  const eta = 0.72; // Responsive learning rate so each round visibly shifts expert weights
  const decay = 0.94; // Mild forgetting factor so the engine adapts quickly when game regimes shift

  let lastStudiedRecord: RoundAdaptationRecord | null = null;

  for (let i = 0; i < totalLen; i++) {
    if (i >= onlineStart) {
      const prefix = sourceColors.slice(Math.max(0, i - 24), i);
      const stepCtx = evaluateAllExperts(prefix, mem, paretoPrior);
      const stepDist = blendEnsembleDist(stepCtx, weights);
      const stepRanges = buildDynamicRanges(
        stepDist,
        mem,
        stepCtx.ngram,
        rangeScaleFactor
      );

      const actualVal = sourceValues[i];
      const actualCol = sourceColors[i];
      const colorHit = stepRanges.predictedColor === actualCol;
      const rangeHit =
        actualVal >= stepRanges.rangeLow - 1e-4 &&
        actualVal <= stepRanges.rangeHigh + 1e-4;
      const distanceFromRange = rangeHit
        ? 0
        : actualVal < stepRanges.rangeLow
          ? Number((stepRanges.rangeLow - actualVal).toFixed(2))
          : Number((actualVal - stepRanges.rangeHigh).toFixed(2));

      roundsStudied += 1;
      if (colorHit) walkForwardColorHits += 1;
      if (rangeHit) walkForwardRangeHits += 1;

      // Track current leading expert before updating
      let stepLead: ColorExpertId = 'rhythm';
      for (const id of EXPERT_ORDER) {
        if (weights[id] > weights[stepLead]) stepLead = id;
      }

      const patternBrief = describePatternShort(stepCtx, stepRanges.predictedColor);
      const rec: RoundAdaptationRecord = {
        roundNumber: i + 1,
        actualValue: Number(actualVal.toFixed(2)),
        actualColor: actualCol,
        predictedColor: stepRanges.predictedColor,
        predictedPoint: stepRanges.pointEstimate,
        rangeLow: stepRanges.rangeLow,
        rangeHigh: stepRanges.rangeHigh,
        colorHit,
        rangeHit,
        distanceFromRange,
        patternLabel: patternBrief.title,
        leadingExpertLabel: EXPERT_LABELS[stepLead],
      };
      auditTrail.push(rec);
      if (auditTrail.length > 12) auditTrail.shift();
      lastStudiedRecord = rec;

      // Update each expert's online weight using Brier loss on the true outcome
      prevWeights = { ...weights };
      const updatedRaw = { ...weights };
      for (const id of EXPERT_ORDER) {
        const expDist = stepCtx.experts[id];
        const expVote = pickPredictedColor(expDist);
        expertTrials[id] += 1;
        if (expVote === actualCol) expertHits[id] += 1;

        const loss = colorBrierLoss(expDist, actualCol);
        // Discounted Hedge: gently pull toward uniform prior while rewarding accurate experts
        const decayed = Math.pow(weights[id], decay);
        updatedRaw[id] = decayed * Math.exp(-eta * loss);
      }
      weights = normalizeExpertWeights(updatedRaw);

      // Online adaptive conformal range calibration
      if (!rangeHit) {
        const nextScale = Math.min(1.26, rangeScaleFactor + 0.045);
        lastRangeAdjustment = nextScale > rangeScaleFactor + 0.001 ? 'widened' : 'steady';
        rangeScaleFactor = nextScale;
      } else {
        const nextScale = Math.max(0.86, rangeScaleFactor - 0.022);
        lastRangeAdjustment = nextScale < rangeScaleFactor - 0.001 ? 'tightened' : 'steady';
        rangeScaleFactor = nextScale;
      }
    }

    // Ingest round i into causal memory AFTER grading round i
    recordRoundIntoMemory(mem, sourceColors, sourceValues, i);
  }

  // Final Live Forecast for the Upcoming Round (n + 1) using the freshly adapted weights
  const livePrefix = activeColors.slice(-Math.min(24, n));
  const finalCtx = evaluateAllExperts(livePrefix, mem, paretoPrior);
  const normDist = blendEnsembleDist(finalCtx, weights);
  const ranges = buildDynamicRanges(
    normDist,
    mem,
    finalCtx.ngram,
    rangeScaleFactor
  );

  const patternInfo = describePatternShort(finalCtx, ranges.predictedColor);
  let patternDetail = patternInfo.detail;
  if (patternInfo.type === 'ngram-match') {
    const seqStr = activeColors
      .slice(-finalCtx.ngram.length)
      .map(colorShort)
      .join('→');
    patternDetail = `Sequence ${seqStr} seen ${finalCtx.ngram.matches}× (Blue ${finalCtx.ngram.counts.Blue}, Purple ${finalCtx.ngram.counts.Purple}, Pink ${finalCtx.ngram.counts.Pink}) → leaning ${ranges.predictedColor}.`;
  }

  // Assemble expert weight telemetry with exact last-round deltas
  const expertInfos: ColorExpertWeightInfo[] = EXPERT_ORDER.map((id) => {
    const expDist = finalCtx.experts[id];
    const voteColor = pickPredictedColor(expDist);
    const voteConf =
      voteColor === 'Blue'
        ? expDist.Blue
        : voteColor === 'Pink'
          ? expDist.Pink
          : expDist.Purple + expDist.Pink;
    const wPct = Number((weights[id] * 100).toFixed(1));
    const prevPct = Number((prevWeights[id] * 100).toFixed(1));
    return {
      id,
      label: EXPERT_LABELS[id],
      weightPct: wPct,
      deltaPct: roundsStudied > 0 ? Number((wPct - prevPct).toFixed(1)) : 0,
      recentAccuracyPct:
        expertTrials[id] > 0
          ? Number(((expertHits[id] / expertTrials[id]) * 100).toFixed(0))
          : null,
      voteColor,
      voteConfidencePct: Math.round(voteConf * 100),
    };
  });

  const sortedByWeight = [...expertInfos].sort((a, b) => b.weightPct - a.weightPct);
  const leading = sortedByWeight[0];
  const biggestGainer = [...expertInfos].sort((a, b) => b.deltaPct - a.deltaPct)[0];
  const biggestLoser = [...expertInfos].sort((a, b) => a.deltaPct - b.deltaPct)[0];

  let lastRoundReaction = `Active lead: ${leading.label} (${leading.weightPct.toFixed(0)}%) — add rounds to watch live round-by-round weight updates.`;
  if (lastStudiedRecord) {
    const verdictWord = lastStudiedRecord.rangeHit
      ? 'HIT in range'
      : lastStudiedRecord.colorHit
        ? `Color HIT, off range by ${lastStudiedRecord.distanceFromRange.toFixed(2)}x`
        : `MISSED (${lastStudiedRecord.predictedColor} called, off by ${lastStudiedRecord.distanceFromRange.toFixed(2)}x)`;
    const shiftParts: string[] = [];
    if (biggestGainer && biggestGainer.deltaPct >= 0.3) {
      shiftParts.push(`${biggestGainer.label} +${biggestGainer.deltaPct.toFixed(1)}%`);
    }
    if (biggestLoser && biggestLoser.deltaPct <= -0.3) {
      shiftParts.push(`${biggestLoser.label} ${biggestLoser.deltaPct.toFixed(1)}%`);
    }
    const rangeNote =
      lastRangeAdjustment === 'tightened'
        ? 'tightened band'
        : lastRangeAdjustment === 'widened'
          ? 'widened band'
          : 'held band';
    lastRoundReaction = `Studied ${lastStudiedRecord.actualValue.toFixed(2)}x (${lastStudiedRecord.actualColor}): ${verdictWord}${
      shiftParts.length > 0 ? ` · ${shiftParts.join(', ')}` : ''
    } · ${rangeNote}.`;
  }

  const highProb = normDist.Purple + normDist.Pink;
  const maxProb = Math.max(normDist.Blue, normDist.Purple, normDist.Pink);
  const patternStrengthPct = Math.round(
    Math.min(
      84,
      Math.max(46, (ranges.predictedColor === 'Purple' ? highProb : maxProb) * 100)
    )
  );

  const probsPct: Record<AviatorColor, number> = {
    Blue: Number((normDist.Blue * 100).toFixed(1)),
    Purple: Number((normDist.Purple * 100).toFixed(1)),
    Pink: Number((normDist.Pink * 100).toFixed(1)),
  };
  const pctTotal = AVIATOR_COLOR_ORDER.reduce((s, c) => s + probsPct[c], 0);
  if (Math.abs(pctTotal - 100) > 0.05) {
    probsPct.Blue = Number((probsPct.Blue + (100 - pctTotal)).toFixed(1));
  }

  return {
    patternType: patternInfo.type,
    patternTitle: patternInfo.title,
    patternDetail,
    colorProbs: probsPct,
    predictedColor: ranges.predictedColor,
    pointEstimate: ranges.pointEstimate,
    rangeLow: ranges.rangeLow,
    rangeHigh: ranges.rangeHigh,
    tightCoreLow: ranges.tightCoreLow,
    tightCoreHigh: ranges.tightCoreHigh,
    wideSafeLow: ranges.wideSafeLow,
    wideSafeHigh: ranges.wideSafeHigh,
    roundsSincePink: finalCtx.roundsSincePink,
    avgPinkGap: finalCtx.avgPinkGap,
    pinkWatchLevel: finalCtx.pinkWatchLevel,
    pinkWatchNote: finalCtx.pinkWatchNote,
    matchedNGramLength: finalCtx.ngram.length,
    matchedNGramCount: finalCtx.ngram.matches,
    streakColor: finalCtx.lastColor,
    streakLength: finalCtx.streakLength,
    patternStrengthPct,
    adaptiveLearning: {
      experts: sortedByWeight,
      leadingExpertId: leading.id,
      leadingExpertLabel: leading.label,
      lastRoundReaction,
      rangeScaleAdjustment: lastRangeAdjustment,
      rangeScaleFactor: Number(rangeScaleFactor.toFixed(2)),
      roundsStudied,
      walkForwardColorHits,
      walkForwardRangeHits,
      walkForwardColorHitRatePct:
        roundsStudied > 0
          ? Number(((walkForwardColorHits / roundsStudied) * 100).toFixed(1))
          : null,
      walkForwardRangeHitRatePct:
        roundsStudied > 0
          ? Number(((walkForwardRangeHits / roundsStudied) * 100).toFixed(1))
          : null,
      recentAuditTrail: [...auditTrail].reverse(),
    },
  };
}

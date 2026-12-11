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
  | 'block-echo'
  | 'time-cycle'
  | 'purple-series'
  | 'blue-series'
  | 'pink-cluster'
  | 'pink-watch'
  | 'ngram-match'
  | 'technical-squeeze'
  | 'balanced';

export type ColorExpertId =
  | 'blockEcho'
  | 'timeCycle'
  | 'rhythm'
  | 'ngram'
  | 'technical'
  | 'flow'
  | 'baseline';

export interface ColorExpertWeightInfo {
  id: ColorExpertId;
  label: string;
  /** Current online-adapted weight percentage (0..100, sums to 100 across all 7 experts) */
  weightPct: number;
  /** Weight shift caused by studying the most recent round (e.g. +1.8 or -1.4) */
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
  /** Pink & time-gap pattern tracker */
  roundsSincePink: number;
  avgPinkGap: number | null;
  pinkWatchLevel: 'normal' | 'elevated' | 'high';
  pinkWatchNote: string;
  /** 5/10/15/20/30 minute time-gap cycle telemetry */
  minutesSincePink: number | null;
  activeTimeWindowMin: number | null;
  timeWindowColor: 'Pink' | 'Purple' | null;
  timeCycleNote: string;
  /** Run-length mirror / block-echo telemetry (e.g. 4P -> 4P, 4B -> 4B) */
  activeEchoTarget: {
    color: 'Blue' | 'Purple';
    currentLen: number;
    targetLen: number;
    phase: 'building' | 'completed' | 'overextended';
  } | null;
  blockEchoNote: string;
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

const TIME_CYCLE_TARGETS_MIN = [5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60] as const;

const EXPERT_ORDER: ColorExpertId[] = [
  'blockEcho',
  'timeCycle',
  'rhythm',
  'ngram',
  'technical',
  'flow',
  'baseline',
];

const EXPERT_LABELS: Record<ColorExpertId, string> = {
  blockEcho: 'Block Mirror (4B/4P)',
  timeCycle: '5–60m Time Cycle',
  rhythm: 'Color Rhythm',
  ngram: 'Exact Color Pattern',
  technical: 'Tech Volatility & RSI',
  flow: 'Recent Flow',
  baseline: '97% RTP Anchor',
};

const INITIAL_EXPERT_WEIGHTS: Record<ColorExpertId, number> = {
  blockEcho: 0.22,
  timeCycle: 0.14,
  rhythm: 0.17,
  ngram: 0.16,
  technical: 0.15,
  flow: 0.08,
  baseline: 0.08,
};

/**
 * Estimates a realistic Aviator round duration in milliseconds from its crash multiplier:
 * ~8.5s betting countdown + crash reset, plus exponential flight time ln(m)/0.062 seconds.
 * Matches observed live cadence (~12–16s per Blue round, ~25–35s for 3–5x Purple, ~45–65s for Pink).
 */
export function estimateAviatorRoundDurationMs(multiplier: number): number {
  const m = Number.isFinite(multiplier) && multiplier >= 1.0 ? multiplier : 1.0;
  const flightSec = Math.min(88, Math.log(m) / 0.062);
  return Math.round((8.5 + flightSec) * 1000);
}

/**
 * Generates realistic backwards timestamps ending at `endTimeMs` for sequences imported
 * in bulk (e.g. screenshot OCR or pasted history) where per-round clock times were absent.
 */
export function buildBackfilledTimestamps(
  values: number[],
  endTimeMs: number = Date.now()
): number[] {
  const n = values.length;
  if (n === 0) return [];
  const out = new Array<number>(n);
  out[n - 1] = endTimeMs;
  for (let i = n - 2; i >= 0; i--) {
    const dur = estimateAviatorRoundDurationMs(values[i + 1]);
    out[i] = out[i + 1] - dur;
  }
  return out;
}

/**
 * Ensures we always have a clean monotonically increasing timestamp array aligned 1:1 with `values`.
 * Real wall-clock timestamps from live round logging are preserved; flat/duplicate bulk timestamps
 * are automatically repaired using Aviator's flight-duration physics.
 */
export function ensureMonotonicTimestamps(
  values: number[],
  provided?: number[],
  endTimeMs: number = Date.now()
): number[] {
  const n = values.length;
  if (n === 0) return [];
  if (!provided || provided.length !== n) {
    return buildBackfilledTimestamps(values, endTimeMs);
  }

  // Check if timestamps are all identical (e.g. legacy bulk import with one shared timestamp)
  const first = provided[0];
  const last = provided[n - 1];
  const validAll = provided.every((t) => typeof t === 'number' && Number.isFinite(t) && t > 0);
  if (!validAll || (n >= 2 && last - first < 1500)) {
    const anchor = validAll && last > 0 ? last : endTimeMs;
    return buildBackfilledTimestamps(values, anchor);
  }

  // Preserve real live gaps, and smoothly backfill any flat contiguous blocks inside the array
  const out = [...provided];
  let idx = n - 1;
  while (idx > 0) {
    if (out[idx] - out[idx - 1] < 1000) {
      // Find start of flat/non-monotonic plateau ending at idx
      let start = idx - 1;
      while (start > 0 && out[idx] - out[start - 1] < 1000) {
        start -= 1;
      }
      // Backfill start..idx-1 from out[idx]
      for (let j = idx - 1; j >= start; j--) {
        out[j] = out[j + 1] - estimateAviatorRoundDurationMs(values[j + 1]);
      }
      idx = start;
    } else {
      idx -= 1;
    }
  }
  return out;
}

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

  const empW = logs.length / (logs.length + 3.5);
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
  // Allow genuine Pink calls when Pink time-window + cluster/pattern align strongly
  if (dist.Pink >= 0.24 && dist.Pink >= dist.Purple * 0.58 && highProb >= dist.Blue * 0.9) {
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
  return loss;
}

function normalizeExpertWeights(
  raw: Record<ColorExpertId, number>
): Record<ColorExpertId, number> {
  const out = { ...raw };
  let sum = 0;
  for (const id of EXPERT_ORDER) {
    // Keep weights bounded [0.055 .. 0.34] to prevent whipsawing after 2 noisy rounds
    out[id] = Math.max(0.055, Math.min(0.34, out[id]));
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

function detectPeriodicRhythm(
  recentColors: AviatorColor[]
): PeriodicRhythmMatch | null {
  const bin = recentColors.map(toBinary);
  const n = bin.length;
  if (n < 4) return null;

  const candidates: PeriodicRhythmMatch[] = [];

  // 1. Period-2 Alternation (B P B P ...)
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

  // 2. Period-4 Paired Wave (PP BB PP B... or BB PP BB P...)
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

  // 3. Period-3, Period-5, Period-6 repeating color cycles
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

interface CompletedRunRecord {
  color: BinaryColor;
  length: number;
  precededByPink: boolean;
  endedAtIdx: number;
}

interface NGramMatchInfo {
  length: number;
  matches: number;
  counts: Record<AviatorColor, number>;
  nextValues: Record<AviatorColor, number[]>;
  usedBinaryFallback: boolean;
}

interface OnlineColorMemory {
  // Recency-weighted exact 3-color n-grams (orders 2..6)
  ngramCounts: Map<string, Record<AviatorColor, number>>;
  ngramWeighted: Map<string, Record<AviatorColor, number>>;
  ngramValues: Map<string, Record<AviatorColor, number[]>>;
  // Binary (B/H) n-grams (orders 3..5) for structural fallback
  binNGramWeighted: Map<string, Record<AviatorColor, number>>;
  binNGramCounts: Map<string, number>;
  // Completed run-length history for Block-Mirror Echoes (e.g. 4P -> 4P, 4B -> 4B)
  completedRuns: Record<BinaryColor, CompletedRunRecord[]>;
  activeRunColor: BinaryColor | null;
  activeRunLen: number;
  activeRunPrecededByPink: boolean;
  // Post-Pink lag behavior (lags 1..4 after any Pink >= 10x)
  postPinkLagCounts: Record<number, Record<AviatorColor, number>>;
  // Value reservoirs & technical indicators
  valuesByColor: Record<AviatorColor, number[]>;
  recentLogVals: number[];
  recentBinaryWindow: BinaryColor[];
  emaFastLog: number;
  emaSlowLog: number;
  ewmaFlow: ColorDist;
  // Pink & Strong-Purple timestamps for 5/10/15/20/30m Time-Gap Cycle expert
  pinkIndices: number[];
  pinkTimestamps: number[];
  strongPurpleTimestamps: number[]; // Purple >= 3.5x surges
  anyPurpleTimestamps: number[];
  pinkClusterHits: number;
  pinkClusterOpps: number;
  totalRecorded: number;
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
    ngramWeighted: new Map(),
    ngramValues: new Map(),
    binNGramWeighted: new Map(),
    binNGramCounts: new Map(),
    completedRuns: { Blue: [], High: [] },
    activeRunColor: null,
    activeRunLen: 0,
    activeRunPrecededByPink: false,
    postPinkLagCounts: {
      1: emptyColorCounts(),
      2: emptyColorCounts(),
      3: emptyColorCounts(),
      4: emptyColorCounts(),
    },
    valuesByColor: emptyColorValues(),
    recentLogVals: [],
    recentBinaryWindow: [],
    emaFastLog: Math.log(1.94),
    emaSlowLog: Math.log(1.94),
    ewmaFlow: { ...paretoPrior },
    pinkIndices: [],
    pinkTimestamps: [],
    strongPurpleTimestamps: [],
    anyPurpleTimestamps: [],
    pinkClusterHits: 0,
    pinkClusterOpps: 0,
    totalRecorded: 0,
  };
}

function makeNGramKey(colors: AviatorColor[], endExclusive: number, order: number): string {
  let key = '';
  for (let j = endExclusive - order; j < endExclusive; j++) {
    key += colorShort(colors[j]);
  }
  return key;
}

function makeBinNGramKey(colors: AviatorColor[], endExclusive: number, order: number): string {
  let key = '';
  for (let j = endExclusive - order; j < endExclusive; j++) {
    key += toBinary(colors[j]) === 'Blue' ? 'B' : 'H';
  }
  return key;
}

function lookupOnlineNGram(
  mem: OnlineColorMemory,
  recentColors: AviatorColor[]
): NGramMatchInfo {
  const maxOrder = Math.min(6, recentColors.length);
  for (let order = maxOrder; order >= 2; order--) {
    const key = makeNGramKey(recentColors, recentColors.length, order);
    const rawCounts = mem.ngramCounts.get(key);
    const weighted = mem.ngramWeighted.get(key);
    if (!rawCounts || !weighted) continue;
    const total = rawCounts.Blue + rawCounts.Purple + rawCounts.Pink;
    if (total >= 2) {
      return {
        length: order,
        matches: total,
        counts: { ...weighted },
        nextValues: mem.ngramValues.get(key) ?? emptyColorValues(),
        usedBinaryFallback: false,
      };
    }
  }

  // Binary structural fallback (orders 5 down to 3)
  const maxBin = Math.min(5, recentColors.length);
  for (let order = maxBin; order >= 3; order--) {
    const bKey = makeBinNGramKey(recentColors, recentColors.length, order);
    const bCount = mem.binNGramCounts.get(bKey) ?? 0;
    const bWeighted = mem.binNGramWeighted.get(bKey);
    if (bCount >= 2 && bWeighted) {
      return {
        length: order,
        matches: bCount,
        counts: { ...bWeighted },
        nextValues: emptyColorValues(),
        usedBinaryFallback: true,
      };
    }
  }

  return {
    length: 0,
    matches: 0,
    counts: emptyColorCounts(),
    nextValues: emptyColorValues(),
    usedBinaryFallback: false,
  };
}

function findMatchingTimeTargetMin(minutesElapsed: number): {
  targetMin: number;
  distanceMin: number;
  closeness: number; // 0..1 (1 = dead center)
} | null {
  if (!Number.isFinite(minutesElapsed) || minutesElapsed < 3.4 || minutesElapsed > 64) {
    return null;
  }
  let best: { targetMin: number; distanceMin: number; closeness: number } | null = null;
  for (const target of TIME_CYCLE_TARGETS_MIN) {
    const tol = target <= 10 ? 1.2 : 1.55;
    const dist = Math.abs(minutesElapsed - target);
    if (dist <= tol) {
      const closeness = 1 - dist / tol;
      if (!best || closeness > best.closeness) {
        best = { targetMin: target, distanceMin: dist, closeness };
      }
    }
  }
  return best;
}

function computeHarmonicAlignmentStats(timestamps: number[]): {
  gapCount: number;
  harmonicHits: number;
  harmonicRate: number;
  matchedTargets: Set<number>;
  recentGapsMin: number[];
} {
  const matchedTargets = new Set<number>();
  const recentGapsMin: number[] = [];
  if (timestamps.length < 2) {
    return {
      gapCount: 0,
      harmonicHits: 0,
      harmonicRate: 0,
      matchedTargets,
      recentGapsMin,
    };
  }

  let harmonicHits = 0;
  let gapCount = 0;
  const start = Math.max(1, timestamps.length - 16);
  for (let i = start; i < timestamps.length; i++) {
    const gapMin = (timestamps[i] - timestamps[i - 1]) / 60000;
    if (gapMin < 1.5 || gapMin > 65) continue;
    gapCount += 1;
    recentGapsMin.push(gapMin);
    const match = findMatchingTimeTargetMin(gapMin);
    if (match) {
      harmonicHits += 1;
      matchedTargets.add(match.targetMin);
    }
  }

  return {
    gapCount,
    harmonicHits,
    harmonicRate: gapCount > 0 ? harmonicHits / gapCount : 0,
    matchedTargets,
    recentGapsMin,
  };
}

interface BlockEchoEvaluation {
  dist: ColorDist;
  activeEchoTarget: {
    color: 'Blue' | 'Purple';
    currentLen: number;
    targetLen: number;
    phase: 'building' | 'completed' | 'overextended';
  } | null;
  strength: number; // 0..1
  note: string;
}

/**
 * Expert 1 — Block-Mirror & Run-Length Echo Expert:
 * Directly models the recurring sequence-length behavior:
 * "If 4 Purple (or 4 Blue) happened in history, a matching 4 Purple (or 4 Blue)
 * sequence tends to echo later — continue while building toward the mirrored length,
 * then flip cleanly once the mirrored block completes or overextends."
 */
function evaluateBlockEchoExpert(
  mem: OnlineColorMemory,
  lastBin: BinaryColor,
  binaryStreakLen: number,
  precededByPink: boolean,
  paretoPrior: ColorDist
): BlockEchoEvaluation {
  const runs = mem.completedRuns[lastBin];
  const colorLabel: 'Blue' | 'Purple' = lastBin === 'Blue' ? 'Blue' : 'Purple';

  // Compute recency-weighted run length histogram & survival probability
  let weightGeCurrent = 0;
  let weightGtCurrent = 0;
  const lengthScores = new Map<number, number>();
  let anchorTargetLen: number | null = null;
  let anchorBestScore = 0;

  const recentSlice = runs.length > 32 ? runs.slice(-32) : runs;
  const m = recentSlice.length;

  for (let i = 0; i < m; i++) {
    const rec = recentSlice[i];
    const ageFromLatest = m - 1 - i;
    const recencyW = Math.pow(0.88, ageFromLatest);
    const anchorBoost =
      precededByPink && rec.precededByPink && rec.length >= 3 ? 2.1 : 1.0;
    const w = recencyW * anchorBoost;

    if (rec.length >= binaryStreakLen) {
      weightGeCurrent += w;
      if (rec.length > binaryStreakLen) {
        weightGtCurrent += w;
      }
    }

    if (rec.length >= 3) {
      // Score candidate mirror block lengths >= 3 (especially 3, 4, 5)
      const prevScore = lengthScores.get(rec.length) ?? 0;
      const nextScore = prevScore + w;
      lengthScores.set(rec.length, nextScore);

      if (precededByPink && rec.precededByPink && w > anchorBestScore) {
        anchorBestScore = w;
        anchorTargetLen = rec.length;
      }
    }
  }

  // Pick the strongest historical block length T >= 3 for this color
  let dominantTargetLen: number | null = anchorTargetLen;
  let dominantScore = anchorBestScore;
  for (const [len, score] of lengthScores.entries()) {
    // Require either recent sighting (score >= 0.45) or repeated occurrences
    if (score > dominantScore && score >= 0.42) {
      dominantScore = score;
      dominantTargetLen = len;
    }
  }

  // Check if the most recent completed run of this color was >= 3 (strong immediate mirror)
  const latestRun = recentSlice[m - 1];
  if (
    latestRun &&
    latestRun.length >= 3 &&
    (dominantTargetLen === null ||
      (binaryStreakLen >= 2 && latestRun.length >= binaryStreakLen))
  ) {
    // Prefer the latest run if it is still attainable or just matched
    if (dominantTargetLen === null || (precededByPink && latestRun.precededByPink)) {
      dominantTargetLen = latestRun.length;
      dominantScore = Math.max(dominantScore, 1.0);
    }
  }

  // Smooth empirical continuation probability
  const geoPrior = lastBin === 'Blue' ? 0.48 : 0.46;
  const empiricalCont =
    (weightGtCurrent + geoPrior * 1.8) / (weightGeCurrent + 1.8);

  const makeDistForBinary = (contProb: number): ColorDist => {
    const pSame = Math.max(0.14, Math.min(0.84, contProb));
    const pFlip = 1 - pSame;
    if (lastBin === 'Blue') {
      return normalizeDist({
        Blue: pSame,
        Purple: pFlip * 0.81,
        Pink: pFlip * 0.19,
      });
    }
    return normalizeDist({
      Blue: pFlip,
      Purple: pSame * 0.82,
      Pink: pSame * 0.18,
    });
  };

  // Case 1: Active multi-round run (L >= 2) with a clear historical block mirror T >= 3
  if (dominantTargetLen !== null && binaryStreakLen >= 2) {
    if (binaryStreakLen < dominantTargetLen) {
      // BUILDING toward the mirrored block (e.g. at 2/4 or 3/4 of a historical 4P or 4B run!)
      const closenessBoost = Math.min(0.18, dominantScore * 0.09);
      const contProb = Math.min(
        0.79,
        Math.max(0.63, empiricalCont * 0.5 + 0.34 + closenessBoost)
      );
      return {
        dist: makeDistForBinary(contProb),
        activeEchoTarget: {
          color: colorLabel,
          currentLen: binaryStreakLen,
          targetLen: dominantTargetLen,
          phase: 'building',
        },
        strength: Math.min(0.92, 0.55 + dominantScore * 0.15),
        note: `Mirroring ${dominantTargetLen}× ${colorLabel} block (${binaryStreakLen}/${dominantTargetLen}) → continue ${colorLabel}`,
      };
    }

    if (binaryStreakLen === dominantTargetLen) {
      // COMPLETED exact mirrored block (e.g. 4/4 Blues or 4/4 Purples) -> flip cleanly!
      const hasLongerEcho = Array.from(lengthScores.entries()).some(
        ([len, sc]) => len > dominantTargetLen! && sc >= dominantScore * 0.85
      );
      const flipProb = hasLongerEcho
        ? Math.max(0.55, 1 - empiricalCont)
        : Math.min(0.78, Math.max(0.65, 1 - empiricalCont * 0.65));
      const nextColor = lastBin === 'Blue' ? 'Purple' : 'Blue';
      return {
        dist: makeDistForBinary(1 - flipProb),
        activeEchoTarget: {
          color: colorLabel,
          currentLen: binaryStreakLen,
          targetLen: dominantTargetLen,
          phase: 'completed',
        },
        strength: Math.min(0.9, 0.6 + dominantScore * 0.14),
        note: `Completed ${dominantTargetLen}× ${colorLabel} mirror (${binaryStreakLen}/${dominantTargetLen}) → switch to ${nextColor}`,
      };
    }

    // OVEREXTENDED past the mirrored block (e.g. 5th Blue after 4B mirror) -> strong exhaustion flip!
    const overshoot = binaryStreakLen - dominantTargetLen;
    const flipProb = Math.min(0.85, 0.72 + overshoot * 0.06);
    const nextColor = lastBin === 'Blue' ? 'Purple' : 'Blue';
    return {
      dist: makeDistForBinary(1 - flipProb),
      activeEchoTarget: {
        color: colorLabel,
        currentLen: binaryStreakLen,
        targetLen: dominantTargetLen,
        phase: 'overextended',
      },
      strength: 0.92,
      note: `${binaryStreakLen}× ${colorLabel} exceeded ${dominantTargetLen}× mirror → strong rebound to ${nextColor}`,
    };
  }

  // Case 2: L === 1 right after Pink or when recent runs of this color strongly tend to form blocks
  if (binaryStreakLen === 1 && dominantTargetLen !== null && dominantTargetLen >= 3) {
    if (precededByPink && anchorTargetLen !== null && anchorTargetLen >= 3) {
      return {
        dist: makeDistForBinary(0.64),
        activeEchoTarget: {
          color: colorLabel,
          currentLen: 1,
          targetLen: anchorTargetLen,
          phase: 'building',
        },
        strength: 0.62,
        note: `Post-Pink ${anchorTargetLen}× ${colorLabel} pattern seen before (1/${anchorTargetLen}) → continue ${colorLabel}`,
      };
    }
    if (empiricalCont >= 0.56) {
      return {
        dist: makeDistForBinary(Math.min(0.65, empiricalCont)),
        activeEchoTarget: null,
        strength: 0.35,
        note: `${colorLabel} blocks often extend past 1 round (${Math.round(empiricalCont * 100)}% follow-through)`,
      };
    }
  }

  // Case 3: No T >= 3 mirror found yet, use empirical survival + natural exhaustion at L >= 4
  if (binaryStreakLen >= 4) {
    const flipProb = Math.min(0.82, 0.65 + (binaryStreakLen - 4) * 0.06);
    const nextColor = lastBin === 'Blue' ? 'Purple' : 'Blue';
    return {
      dist: makeDistForBinary(1 - flipProb),
      activeEchoTarget: null,
      strength: 0.72,
      note: `${binaryStreakLen}× ${colorLabel} run extended → rebound lean toward ${nextColor}`,
    };
  }

  if (weightGeCurrent >= 2.5) {
    return {
      dist: makeDistForBinary(empiricalCont),
      activeEchoTarget: null,
      strength: 0.32,
      note: `Historical ${colorLabel} run continuation ${Math.round(empiricalCont * 100)}%`,
    };
  }

  return {
    dist: { ...paretoPrior },
    activeEchoTarget: null,
    strength: 0,
    note: 'Tracking color block lengths (e.g. 4P / 4B mirrors)',
  };
}

interface TimeCycleEvaluation {
  dist: ColorDist;
  minutesSincePink: number | null;
  activeTimeWindowMin: number | null;
  timeWindowColor: 'Pink' | 'Purple' | null;
  timeCycleNote: string;
  windowStrength: number; // 0..1
  isRecentPinkCluster: boolean;
  pinkWatchLevel: 'normal' | 'elevated' | 'high';
  pinkWatchNote: string;
}

/**
 * Expert 2 — 5 / 10 / 15 / 20 / 30 Minute Time-Gap Cycle Expert (Pink & Purple):
 * Tracks exact elapsed minutes since the last Pink (>= 10x) and Strong Purple (>= 3.5x),
 * evaluates whether the current round sits inside a 5/10/15/20/30-minute cycle window,
 * and adaptively scales conviction based on whether THIS session's own history shows
 * those minute gaps ("not always, but sometimes").
 */
function evaluateTimeCycleExpert(
  mem: OnlineColorMemory,
  currentTs: number,
  roundsSincePink: number,
  avgPinkGap: number | null,
  paretoPrior: ColorDist
): TimeCycleEvaluation {
  const pinkClusterRate =
    mem.pinkClusterOpps >= 4
      ? (mem.pinkClusterHits + 0.4) / (mem.pinkClusterOpps + 4)
      : paretoPrior.Pink;
  const isRecentPinkCluster =
    roundsSincePink >= 1 && roundsSincePink <= 3 && pinkClusterRate >= 0.16;

  const lastPinkTs =
    mem.pinkTimestamps.length > 0
      ? mem.pinkTimestamps[mem.pinkTimestamps.length - 1]
      : null;
  const minutesSincePink =
    lastPinkTs !== null ? Math.max(0, (currentTs - lastPinkTs) / 60000) : null;

  const pinkHarmonics = computeHarmonicAlignmentStats(mem.pinkTimestamps);
  const pinkWindow =
    minutesSincePink !== null ? findMatchingTimeTargetMin(minutesSincePink) : null;

  // Also check if current elapsed time matches the session's own most recent Pink minute-gap
  const latestPinkGapMin =
    pinkHarmonics.recentGapsMin.length > 0
      ? pinkHarmonics.recentGapsMin[pinkHarmonics.recentGapsMin.length - 1]
      : null;
  const matchesSessionPinkGap =
    minutesSincePink !== null &&
    latestPinkGapMin !== null &&
    latestPinkGapMin >= 4 &&
    Math.abs(minutesSincePink - latestPinkGapMin) <= 1.2;

  // Silent Purple time-gap check across ALL recent tracked Purples (same 5–60m theory as Pink Time)
  const purpleHarmonics = computeHarmonicAlignmentStats(
    mem.anyPurpleTimestamps.length >= 2
      ? mem.anyPurpleTimestamps
      : mem.strongPurpleTimestamps
  );
  const strongPurpleSet = new Set(mem.strongPurpleTimestamps);
  const curMinuteIdx = Math.floor(currentTs / 60000);
  let bestPurpleWindow: {
    targetMin: number;
    distanceMin: number;
    closeness: number;
    elapsedMin: number;
    isStrong: boolean;
  } | null = null;
  let alignedPurpleCount = 0;

  const recentPurpleTs =
    mem.anyPurpleTimestamps.length > 60
      ? mem.anyPurpleTimestamps.slice(-60)
      : mem.anyPurpleTimestamps;

  for (let i = 0; i < recentPurpleTs.length; i++) {
    const pTs = recentPurpleTs[i];
    const elapsedMin = (currentTs - pTs) / 60000;
    if (elapsedMin < 3.4 || elapsedMin > 62) continue;

    let matchedThisPurple = false;
    for (const target of TIME_CYCLE_TARGETS_MIN) {
      const targetMs = pTs + target * 60000;
      const targetMinIdx = Math.floor(targetMs / 60000);
      const targetMinStart = targetMinIdx * 60000;
      const targetMinEnd = Math.max(targetMinStart + 59999, targetMs + 15000);
      const distMin = Math.abs(elapsedMin - target);
      const inTargetMin =
        curMinuteIdx === targetMinIdx ||
        (currentTs >= targetMinStart && currentTs <= targetMinEnd) ||
        distMin <= 0.75;
      if (!inTargetMin) continue;

      // Skip if a newer Purple already occurred inside this target minute window
      let satisfied = false;
      for (let j = i + 1; j < recentPurpleTs.length; j++) {
        const newerTs = recentPurpleTs[j];
        if (newerTs >= targetMinStart && newerTs <= targetMinEnd && newerTs <= currentTs) {
          satisfied = true;
          break;
        }
      }
      if (satisfied) continue;

      matchedThisPurple = true;
      const closeness = Math.max(0, Math.min(1, 1 - distMin / 1.1));
      const isStrong = strongPurpleSet.has(pTs);
      if (
        !bestPurpleWindow ||
        (isStrong && !bestPurpleWindow.isStrong) ||
        closeness > bestPurpleWindow.closeness
      ) {
        bestPurpleWindow = {
          targetMin: target,
          distanceMin: distMin,
          closeness,
          elapsedMin,
          isStrong,
        };
      }
    }
    if (matchedThisPurple) {
      alignedPurpleCount += 1;
    }
  }

  const referencePinkGap = avgPinkGap ?? 10.3;
  const pinkWatchLevel: 'normal' | 'elevated' | 'high' =
    pinkWindow !== null ||
    isRecentPinkCluster ||
    roundsSincePink >= Math.max(12, Math.round(referencePinkGap * 1.45))
      ? 'high'
      : roundsSincePink >= Math.max(8, Math.round(referencePinkGap * 0.95))
        ? 'elevated'
        : 'normal';

  // Priority 1: Active 5/10/15/20/30-min Pink Time-Gap Window
  if (pinkWindow) {
    const confirmedByHistory =
      pinkHarmonics.matchedTargets.has(pinkWindow.targetMin) ||
      pinkHarmonics.harmonicRate >= 0.35 ||
      matchesSessionPinkGap;

    const targetPink = confirmedByHistory
      ? Math.min(0.56, 0.36 + pinkWindow.closeness * 0.18)
      : Math.min(0.3, 0.2 + pinkWindow.closeness * 0.09);
    const rem = 1 - targetPink;
    const purpleShare = confirmedByHistory ? 0.62 : 0.55;

    const dist = normalizeDist({
      Blue: rem * (1 - purpleShare),
      Purple: rem * purpleShare,
      Pink: targetPink,
    });
    const minStr = minutesSincePink!.toFixed(1);
    const note = confirmedByHistory
      ? `${minStr}m since Pink — active ${pinkWindow.targetMin}m Pink cycle (confirmed in session)`
      : `${minStr}m since Pink — entering ${pinkWindow.targetMin}m Pink time window`;

    return {
      dist,
      minutesSincePink,
      activeTimeWindowMin: pinkWindow.targetMin,
      timeWindowColor: 'Pink',
      timeCycleNote: note,
      windowStrength: confirmedByHistory
        ? 0.78 + pinkWindow.closeness * 0.2
        : 0.45 + pinkWindow.closeness * 0.2,
      isRecentPinkCluster,
      pinkWatchLevel: 'high',
      pinkWatchNote: note,
    };
  }

  // Priority 2: Active Pink Cluster (1-3 rounds after a Pink when clustering is observed)
  if (isRecentPinkCluster) {
    const targetPink = Math.min(0.4, Math.max(0.23, pinkClusterRate * 1.15));
    const rem = 1 - targetPink;
    const note = `Recent Pink ${roundsSincePink} rd${roundsSincePink === 1 ? '' : 's'} ago · cluster rate ${(pinkClusterRate * 100).toFixed(0)}%`;
    return {
      dist: normalizeDist({
        Blue: rem * 0.44,
        Purple: rem * 0.56,
        Pink: targetPink,
      }),
      minutesSincePink,
      activeTimeWindowMin: null,
      timeWindowColor: 'Pink',
      timeCycleNote: note,
      windowStrength: 0.62,
      isRecentPinkCluster: true,
      pinkWatchLevel: 'high',
      pinkWatchNote: note,
    };
  }

  // Priority 3: Silent 5–60m Purple Time-Gap Window (uses exact tracked Purple crash times silently)
  if (bestPurpleWindow) {
    const confirmedPurple =
      alignedPurpleCount >= 2 ||
      purpleHarmonics.matchedTargets.has(bestPurpleWindow.targetMin) ||
      purpleHarmonics.harmonicRate >= 0.35;
    const convergenceBoost = Math.min(0.08, Math.max(0, alignedPurpleCount - 1) * 0.04);
    const purpleProb = confirmedPurple
      ? Math.min(0.68, 0.54 + bestPurpleWindow.closeness * 0.1 + convergenceBoost)
      : Math.min(0.58, 0.48 + bestPurpleWindow.closeness * 0.07);
    const pinkProb = Math.min(0.14, paretoPrior.Pink + 0.02);
    const blueProb = Math.max(0.22, 1 - purpleProb - pinkProb);
    const minStr = bestPurpleWindow.elapsedMin.toFixed(1);
    const note = `${minStr}m since Purple — ${bestPurpleWindow.targetMin}m Purple cycle alignment`;

    return {
      dist: normalizeDist({
        Blue: blueProb,
        Purple: purpleProb,
        Pink: pinkProb,
      }),
      minutesSincePink,
      activeTimeWindowMin: bestPurpleWindow.targetMin,
      timeWindowColor: 'Purple',
      timeCycleNote: note,
      windowStrength: confirmedPurple ? 0.64 : 0.42,
      isRecentPinkCluster: false,
      pinkWatchLevel,
      pinkWatchNote:
        minutesSincePink !== null
          ? `${minutesSincePink.toFixed(1)}m (${roundsSincePink} rds) since Pink`
          : `${roundsSincePink} rds since Pink`,
    };
  }

  // Priority 4: Round-count Pink watch fallback when elapsed minutes are between windows
  let dist: ColorDist = { ...paretoPrior };
  if (pinkWatchLevel === 'high') {
    const targetPink = Math.min(0.22, paretoPrior.Pink + 0.095);
    const rem = 1 - targetPink;
    dist = normalizeDist({
      Blue: rem * 0.48,
      Purple: rem * 0.52,
      Pink: targetPink,
    });
  } else if (pinkWatchLevel === 'elevated') {
    const targetPink = paretoPrior.Pink + 0.04;
    const rem = 1 - targetPink;
    dist = normalizeDist({
      Blue: rem * 0.51,
      Purple: rem * 0.49,
      Pink: targetPink,
    });
  }

  const nextTarget =
    minutesSincePink !== null
      ? TIME_CYCLE_TARGETS_MIN.find((m) => m > minutesSincePink) ?? 30
      : 5;
  const pinkWatchNote =
    minutesSincePink !== null
      ? `${minutesSincePink.toFixed(1)}m (${roundsSincePink} rds) since Pink · next ${nextTarget}m mark`
      : avgPinkGap !== null
        ? `${roundsSincePink} rds since Pink (avg every ${avgPinkGap.toFixed(1)} rds)`
        : `${roundsSincePink} rds since Pink (tracking 5–30m cycles)`;

  return {
    dist,
    minutesSincePink,
    activeTimeWindowMin: null,
    timeWindowColor: null,
    timeCycleNote: pinkWatchNote,
    windowStrength: 0,
    isRecentPinkCluster: false,
    pinkWatchLevel,
    pinkWatchNote,
  };
}

interface TechnicalEvaluation {
  dist: ColorDist;
  isSqueezeBreakout: boolean;
  note: string;
}

/**
 * Expert 5 — Technical Quantitative Expert:
 * Uses actual log-multipliers ln(m) rather than colors alone:
 *  - Volatility Squeeze Ratio (5-round vs 24-round log-stddev)
 *  - Color RSI (10-round High ratio) & Log-EMA(4) vs Log-EMA(14) momentum
 *  - Learned Post-Pink Signature (lags +1..+4 after Pink >= 10x)
 */
function evaluateTechnicalExpert(
  mem: OnlineColorMemory,
  lastBin: BinaryColor,
  binaryStreakLen: number,
  roundsSincePink: number,
  paretoPrior: ColorDist
): TechnicalEvaluation {
  const logs = mem.recentLogVals;
  const n = logs.length;
  if (n < 5) {
    return {
      dist: { ...paretoPrior },
      isSqueezeBreakout: false,
      note: 'Warming up volatility & EMA indicators',
    };
  }

  // 1. Volatility Squeeze (short 5-round std vs baseline 24-round std of ln(m))
  const stdOf = (arr: number[]): number => {
    if (arr.length < 2) return 0;
    const mean = arr.reduce((s, x) => s + x, 0) / arr.length;
    const v = arr.reduce((s, x) => s + (x - mean) * (x - mean), 0) / arr.length;
    return Math.sqrt(v);
  };
  const shortVol = stdOf(logs.slice(-5));
  const baseVol = Math.max(0.25, stdOf(logs));
  const volRatio = shortVol / baseVol;

  // 2. Color RSI over last 10 rounds (% of High rounds)
  const win10 = mem.recentBinaryWindow.slice(-10);
  const highCount10 = win10.filter((b) => b === 'High').length;
  const colorRsi = win10.length > 0 ? highCount10 / win10.length : 0.485;

  // 3. Log-EMA momentum spread
  const emaSpread = mem.emaFastLog - mem.emaSlowLog;

  let blueProb = paretoPrior.Blue;
  let purpleProb = paretoPrior.Purple;
  let pinkProb = paretoPrior.Pink;
  let isSqueezeBreakout = false;
  let note = `Log-EMA ${emaSpread >= 0 ? '+' : ''}${emaSpread.toFixed(2)} · RSI ${Math.round(colorRsi * 100)}%`;

  // Post-Pink lag signature (lags 1..4 right after a Pink)
  if (roundsSincePink >= 1 && roundsSincePink <= 4) {
    const lagCounts = mem.postPinkLagCounts[roundsSincePink];
    const lagTotal = lagCounts.Blue + lagCounts.Purple + lagCounts.Pink;
    if (lagTotal >= 2) {
      const lagBlue = (lagCounts.Blue + paretoPrior.Blue * 1.2) / (lagTotal + 1.2);
      const lagPurple =
        (lagCounts.Purple + paretoPrior.Purple * 1.2) / (lagTotal + 1.2);
      const lagPink = (lagCounts.Pink + paretoPrior.Pink * 1.2) / (lagTotal + 1.2);
      // Blend learned post-Pink signature strongly when table shows clear behavior
      blueProb = blueProb * 0.42 + lagBlue * 0.58;
      purpleProb = purpleProb * 0.42 + lagPurple * 0.58;
      pinkProb = pinkProb * 0.42 + lagPink * 0.58;
      note = `Post-Pink +${roundsSincePink} signature (${lagCounts.Blue}B/${lagCounts.Purple}P/${lagCounts.Pink}K)`;
    }
  }

  // Volatility squeeze + oversold Blue exhaustion -> breakout toward Purple/Pink
  if (lastBin === 'Blue' && binaryStreakLen >= 4 && (volRatio < 0.55 || colorRsi <= 0.25)) {
    const squeezeBoost = Math.min(0.28, 0.14 + (binaryStreakLen - 4) * 0.05 + (0.6 - Math.min(0.6, volRatio)) * 0.2);
    blueProb = Math.max(0.18, blueProb - squeezeBoost);
    purpleProb += squeezeBoost * 0.78;
    pinkProb += squeezeBoost * 0.22;
    isSqueezeBreakout = true;
    note = `Volatility squeeze (${(volRatio * 100).toFixed(0)}%) + ${binaryStreakLen}B oversold → Purple/Pink breakout`;
  } else if (lastBin === 'High' && binaryStreakLen >= 4 && colorRsi >= 0.75) {
    // Hot overbought exhaustion -> cooldown toward Blue
    const coolBoost = Math.min(0.25, 0.13 + (binaryStreakLen - 4) * 0.05);
    blueProb += coolBoost;
    purpleProb = Math.max(0.14, purpleProb - coolBoost * 0.8);
    pinkProb = Math.max(0.03, pinkProb - coolBoost * 0.2);
    note = `Overbought RSI ${Math.round(colorRsi * 100)}% (${binaryStreakLen}× High) → Blue cooldown`;
  } else {
    // Mild Log-EMA regime confirmation
    const momShift = Math.max(-0.08, Math.min(0.08, emaSpread * 0.18));
    blueProb = Math.max(0.2, blueProb - momShift);
    purpleProb = Math.max(0.15, purpleProb + momShift * 0.82);
    pinkProb = Math.max(0.04, pinkProb + momShift * 0.18);
  }

  return {
    dist: normalizeDist({ Blue: blueProb, Purple: purpleProb, Pink: pinkProb }),
    isSqueezeBreakout,
    note,
  };
}

interface StepContextAnalysis {
  experts: Record<ColorExpertId, ColorDist>;
  blockEcho: BlockEchoEvaluation;
  timeCycle: TimeCycleEvaluation;
  periodicMatch: PeriodicRhythmMatch | null;
  ngram: NGramMatchInfo;
  technical: TechnicalEvaluation;
  binaryStreakLen: number;
  lastColor: AviatorColor;
  streakLength: number;
  roundsSincePink: number;
  avgPinkGap: number | null;
}

/**
 * Evaluates all 7 specialized experts strictly causally using ONLY information
 * observed up to `prefixColors` and `currentTs` (zero future leakage).
 */
function evaluateAllExperts(
  prefixColors: AviatorColor[],
  currentTs: number,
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
  const runStartIdx = n - binaryStreakLen;
  const precededByPink =
    runStartIdx > 0 && prefixColors[runStartIdx - 1] === 'Pink';

  // Rounds since Pink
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

  // Expert 1: Block-Mirror & Run-Length Echo (4P -> 4P, 4B -> 4B)
  const blockEcho = evaluateBlockEchoExpert(
    mem,
    lastBin,
    binaryStreakLen,
    precededByPink,
    paretoPrior
  );

  // Expert 2: 5/10/15/20/30-Min Pink & Purple Time-Gap Cycle
  const timeCycle = evaluateTimeCycleExpert(
    mem,
    currentTs,
    roundsSincePink,
    avgPinkGap,
    paretoPrior
  );

  // Expert 3: Visual Color Rhythm (Alternating B↔P, Paired Wave PP↔BB, Periodic Cycles)
  const tailForRhythm = n > 18 ? prefixColors.slice(-18) : prefixColors;
  const periodicMatch = detectPeriodicRhythm(tailForRhythm);
  let rhythmDist: ColorDist = { ...paretoPrior };
  if (periodicMatch) {
    const confidence = Math.min(
      0.84,
      0.64 + (periodicMatch.accuracy - 0.75) * 0.6 + Math.min(0.11, periodicMatch.matches * 0.024)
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
    const lean = Math.min(0.1, Math.abs(flipRate - 0.5) * 0.4);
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

  // Expert 4: Recency-Weighted Exact Color Pattern (6-gram down to 2-gram + binary fallback)
  const ngram = lookupOnlineNGram(mem, prefixColors);
  const ngSum = ngram.counts.Blue + ngram.counts.Purple + ngram.counts.Pink;
  const ngramDist: ColorDist =
    ngram.matches >= 2 && ngSum > 0.2
      ? normalizeDist({
          Blue: (ngram.counts.Blue + paretoPrior.Blue * 1.1) / (ngSum + 1.1),
          Purple: (ngram.counts.Purple + paretoPrior.Purple * 1.1) / (ngSum + 1.1),
          Pink: (ngram.counts.Pink + paretoPrior.Pink * 1.1) / (ngSum + 1.1),
        })
      : { ...paretoPrior };

  // Expert 5: Technical Volatility Squeeze, Log-EMA, Color RSI & Post-Pink Signature
  const technical = evaluateTechnicalExpert(
    mem,
    lastBin,
    binaryStreakLen,
    roundsSincePink,
    paretoPrior
  );

  // Expert 6: Smooth Short-Term Local Flow (EWMA)
  const flowDist = normalizeDist({
    Blue: mem.ewmaFlow.Blue * 0.72 + paretoPrior.Blue * 0.28,
    Purple: mem.ewmaFlow.Purple * 0.72 + paretoPrior.Purple * 0.28,
    Pink: mem.ewmaFlow.Pink * 0.72 + paretoPrior.Pink * 0.28,
  });

  // Expert 7: 97% RTP Theoretical Pareto Anchor
  const baselineDist: ColorDist = { ...paretoPrior };

  return {
    experts: {
      blockEcho: blockEcho.dist,
      timeCycle: timeCycle.dist,
      rhythm: rhythmDist,
      ngram: ngramDist,
      technical: technical.dist,
      flow: flowDist,
      baseline: baselineDist,
    },
    blockEcho,
    timeCycle,
    periodicMatch,
    ngram,
    technical,
    binaryStreakLen,
    lastColor,
    streakLength,
    roundsSincePink,
    avgPinkGap,
  };
}

/**
 * Combines all 7 online-weighted experts with disciplined situational boosts when
 * a crystal-clear Block Mirror (e.g. 4P/4B echo), 5–30m Time Window, Alternating/Paired
 * Rhythm, or Volatility Squeeze Breakout is live.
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

  // Situational priority boosts (strictly bounded so ensemble stays balanced)
  if (ctx.periodicMatch) {
    const share = Math.min(
      0.46,
      0.24 + (ctx.periodicMatch.accuracy - 0.75) * 0.5 + weights.rhythm * 0.35
    );
    b = b * (1 - share) + ctx.experts.rhythm.Blue * share;
    p = p * (1 - share) + ctx.experts.rhythm.Purple * share;
    k = k * (1 - share) + ctx.experts.rhythm.Pink * share;
  } else if (ctx.blockEcho.activeEchoTarget && ctx.blockEcho.strength >= 0.55) {
    // Strong active Block Mirror (building 3/4 of a 4P/4B, completed 4/4, or overextended 5/4)
    const share = Math.min(
      0.52,
      0.28 + ctx.blockEcho.strength * 0.2 + weights.blockEcho * 0.3
    );
    b = b * (1 - share) + ctx.experts.blockEcho.Blue * share;
    p = p * (1 - share) + ctx.experts.blockEcho.Purple * share;
    k = k * (1 - share) + ctx.experts.blockEcho.Pink * share;
  }

  // Apply 5/10/15/20/30-min Pink or Purple Time-Gap boost cleanly when active
  if (ctx.timeCycle.windowStrength >= 0.35) {
    const share = Math.min(
      0.56,
      0.18 + ctx.timeCycle.windowStrength * 0.34 + weights.timeCycle * 0.35
    );
    b = b * (1 - share) + ctx.experts.timeCycle.Blue * share;
    p = p * (1 - share) + ctx.experts.timeCycle.Purple * share;
    k = k * (1 - share) + ctx.experts.timeCycle.Pink * share;
  }

  // Apply Volatility Squeeze Breakout confirmation when active
  if (ctx.technical.isSqueezeBreakout) {
    const share = 0.24;
    b = b * (1 - share) + ctx.experts.technical.Blue * share;
    p = p * (1 - share) + ctx.experts.technical.Purple * share;
    k = k * (1 - share) + ctx.experts.technical.Pink * share;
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
    if (!ngram.usedBinaryFallback && ngram.nextValues[col].length >= 2) {
      return ngram.nextValues[col];
    }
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
    0.45,
    Math.min(0.88, (dominantConfidence - 0.42) * 1.7 + 0.48)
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
    const cTightLow = getColorSamplesQuantile(blueSamples, 'Blue', 0.18);
    const cTightHigh = getColorSamplesQuantile(blueSamples, 'Blue', 0.84);
    const mixCloseHigh = evalLiveMixtureQ(Math.min(0.74, normDist.Blue + 0.12));

    tightCoreLow = Math.max(1.01, Math.min(pointEstimate - 0.08, cTightLow));
    tightCoreHigh = Math.min(1.99, Math.max(pointEstimate + 0.12, cTightHigh));

    rangeLow = Math.max(
      1.0,
      Math.min(tightCoreLow, getColorSamplesQuantile(blueSamples, 'Blue', 0.06))
    );
    rangeHigh =
      normDist.Blue >= 0.6
        ? Math.min(2.15, Math.max(tightCoreHigh + 0.1, mixCloseHigh))
        : Math.min(2.75, Math.max(tightCoreHigh + 0.22, mixCloseHigh));

    wideSafeLow = 1.0;
    wideSafeHigh = Math.max(rangeHigh + 0.45, Math.min(4.6, evalLiveMixtureQ(0.82)));
  } else if (predictedColor === 'Purple') {
    const purpleSamples = samplesFor('Purple');
    const p20 = getColorSamplesQuantile(purpleSamples, 'Purple', 0.16);
    const p65 = getColorSamplesQuantile(purpleSamples, 'Purple', 0.64);
    const p82 = getColorSamplesQuantile(purpleSamples, 'Purple', 0.8);

    tightCoreLow = Math.max(1.92, Math.min(pointEstimate - 0.22, p20));
    tightCoreHigh = Math.min(6.4, Math.max(pointEstimate + 0.45, p65));

    // Keep Purple closest range genuinely anchored near Purple (never collapsing to 1.04x)
    rangeLow =
      highProb >= 0.62
        ? Math.max(1.85, Math.min(tightCoreLow, p20 * 0.92))
        : Math.max(1.55, Math.min(tightCoreLow, evalLiveMixtureQ(0.24)));
    rangeHigh = Math.min(8.4, Math.max(tightCoreHigh + 0.45, p82));

    wideSafeLow = Math.max(1.15, Math.min(rangeLow - 0.25, evalLiveMixtureQ(0.12)));
    wideSafeHigh = Math.min(
      12.5,
      Math.max(rangeHigh + 1.2, evalLiveMixtureQ(0.88))
    );
  } else {
    const pinkSamples = samplesFor('Pink');
    const k20 = getColorSamplesQuantile(pinkSamples, 'Pink', 0.2);
    const k70 = getColorSamplesQuantile(pinkSamples, 'Pink', 0.72);
    tightCoreLow = Math.max(8.8, Math.min(pointEstimate - 1.2, k20));
    tightCoreHigh = Math.min(24.0, Math.max(pointEstimate + 2.5, k70));
    rangeLow = Math.max(6.2, Math.min(tightCoreLow, evalLiveMixtureQ(0.36)));
    rangeHigh = Math.min(
      34.0,
      Math.max(tightCoreHigh + 2.5, getColorSamplesQuantile(pinkSamples, 'Pink', 0.85))
    );
    wideSafeLow = Math.max(2.4, evalLiveMixtureQ(0.2));
    wideSafeHigh = Math.min(50.0, rangeHigh * 1.35);
  }

  // Apply gentle online-learned range scale factor in log space (bounded [0.88 .. 1.18])
  const scale = Math.max(0.88, Math.min(1.18, rangeScaleFactor));
  if (Math.abs(scale - 1.0) > 0.01) {
    const logCenter = Math.log(Math.max(1.01, pointEstimate));
    const logLow = Math.log(Math.max(1.0, rangeLow));
    const logHigh = Math.log(Math.max(pointEstimate, rangeHigh));
    const scaledLow = Math.exp(logCenter - (logCenter - logLow) * scale);
    const scaledHigh = Math.exp(logCenter + (logHigh - logCenter) * scale);
    const minFloor =
      predictedColor === 'Pink' ? 5.8 : predictedColor === 'Purple' ? 1.5 : 1.0;
    const maxCeil =
      predictedColor === 'Pink' ? 38.0 : predictedColor === 'Purple' ? 9.2 : 2.95;
    rangeLow = Math.max(minFloor, scaledLow);
    rangeHigh = Math.min(maxCeil, scaledHigh);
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
  timestamps: number[],
  idx: number,
  totalLen: number
): void {
  const c = colors[idx];
  const v = values[idx];
  const ts = timestamps[idx];
  const bin = toBinary(c);

  // Exponential recency weight so recent sessions dominate over very old rounds
  const distanceFromEnd = Math.max(0, totalLen - 1 - idx);
  const recencyW = Math.max(0.25, Math.pow(0.988, distanceFromEnd));

  // 1. Exact color N-grams (orders 2..6)
  for (let order = 2; order <= 6; order++) {
    if (idx < order) continue;
    const key = makeNGramKey(colors, idx, order);
    let counts = mem.ngramCounts.get(key);
    if (!counts) {
      counts = emptyColorCounts();
      mem.ngramCounts.set(key, counts);
    }
    counts[c] += 1;

    let weighted = mem.ngramWeighted.get(key);
    if (!weighted) {
      weighted = emptyColorCounts();
      mem.ngramWeighted.set(key, weighted);
    }
    weighted[c] += recencyW;

    let vals = mem.ngramValues.get(key);
    if (!vals) {
      vals = emptyColorValues();
      mem.ngramValues.set(key, vals);
    }
    vals[c].push(v);
    if (vals[c].length > 40) vals[c].shift();
  }

  // 2. Binary structural N-grams (orders 3..5)
  for (let order = 3; order <= 5; order++) {
    if (idx < order) continue;
    const bKey = makeBinNGramKey(colors, idx, order);
    mem.binNGramCounts.set(bKey, (mem.binNGramCounts.get(bKey) ?? 0) + 1);
    let bW = mem.binNGramWeighted.get(bKey);
    if (!bW) {
      bW = emptyColorCounts();
      mem.binNGramWeighted.set(bKey, bW);
    }
    bW[c] += recencyW;
  }

  // 3. Completed Run-Length tracking for Block-Mirror Echoes
  if (mem.activeRunColor === null) {
    mem.activeRunColor = bin;
    mem.activeRunLen = 1;
    mem.activeRunPrecededByPink = idx > 0 && colors[idx - 1] === 'Pink';
  } else if (mem.activeRunColor === bin) {
    mem.activeRunLen += 1;
  } else {
    // Active run just ended -> record it in completedRuns
    const bucket = mem.completedRuns[mem.activeRunColor];
    bucket.push({
      color: mem.activeRunColor,
      length: mem.activeRunLen,
      precededByPink: mem.activeRunPrecededByPink,
      endedAtIdx: idx - 1,
    });
    if (bucket.length > 60) bucket.shift();

    mem.activeRunColor = bin;
    mem.activeRunLen = 1;
    mem.activeRunPrecededByPink = idx > 0 && colors[idx - 1] === 'Pink';
  }

  // 4. Post-Pink lag behavior (lags 1..4) & Pink Cluster opportunities
  if (idx >= 1) {
    for (let lag = 1; lag <= 4; lag++) {
      if (idx >= lag && colors[idx - lag] === 'Pink') {
        mem.postPinkLagCounts[lag][c] += 1;
      }
    }
    const nearPink =
      colors[idx - 1] === 'Pink' ||
      (idx >= 2 && colors[idx - 2] === 'Pink') ||
      (idx >= 3 && colors[idx - 3] === 'Pink');
    if (nearPink) {
      mem.pinkClusterOpps += 1;
      if (c === 'Pink') mem.pinkClusterHits += 1;
    }
  }

  // 5. Pink & Purple timestamps for 5/10/15/20/30-min cycle detection
  if (c === 'Pink') {
    mem.pinkIndices.push(idx);
    mem.pinkTimestamps.push(ts);
  } else if (c === 'Purple') {
    mem.anyPurpleTimestamps.push(ts);
    if (v >= 3.5) {
      mem.strongPurpleTimestamps.push(ts);
    }
  }

  // 6. Value reservoir & technical indicators
  mem.valuesByColor[c].push(v);
  if (mem.valuesByColor[c].length > 90) {
    mem.valuesByColor[c].shift();
  }

  const logV = Math.log(Math.max(1.0, v));
  mem.recentLogVals.push(logV);
  if (mem.recentLogVals.length > 26) mem.recentLogVals.shift();

  mem.recentBinaryWindow.push(bin);
  if (mem.recentBinaryWindow.length > 16) mem.recentBinaryWindow.shift();

  if (mem.totalRecorded === 0) {
    mem.emaFastLog = logV;
    mem.emaSlowLog = logV;
  } else {
    mem.emaFastLog = mem.emaFastLog * 0.6 + logV * 0.4; // ~4-round EMA
    mem.emaSlowLog = mem.emaSlowLog * 0.867 + logV * 0.133; // ~14-round EMA
  }

  // Smooth EWMA local flow (alpha = 0.16 — responsive without whipsawing)
  const alpha = 0.16;
  mem.ewmaFlow = {
    Blue: mem.ewmaFlow.Blue * (1 - alpha) + (c === 'Blue' ? alpha : 0),
    Purple: mem.ewmaFlow.Purple * (1 - alpha) + (c === 'Purple' ? alpha : 0),
    Pink: mem.ewmaFlow.Pink * (1 - alpha) + (c === 'Pink' ? alpha : 0),
  };

  mem.totalRecorded += 1;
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

  if (ctx.timeCycle.activeTimeWindowMin !== null && ctx.timeCycle.windowStrength >= 0.4) {
    return {
      type: 'time-cycle',
      title: `${ctx.timeCycle.activeTimeWindowMin}m ${ctx.timeCycle.timeWindowColor ?? 'Pink'} Time-Gap Window`,
      detail: `${ctx.timeCycle.timeCycleNote} → leaning ${predictedColor}.`,
    };
  }

  if (ctx.blockEcho.activeEchoTarget) {
    const t = ctx.blockEcho.activeEchoTarget;
    return {
      type: 'block-echo',
      title: `${t.targetLen}× ${t.color} Mirror (${t.currentLen}/${t.targetLen})`,
      detail: `${ctx.blockEcho.note}.`,
    };
  }

  if (ctx.technical.isSqueezeBreakout) {
    return {
      type: 'technical-squeeze',
      title: 'Volatility Squeeze Breakout',
      detail: `${ctx.technical.note}.`,
    };
  }

  if (ctx.timeCycle.isRecentPinkCluster) {
    return {
      type: 'pink-cluster',
      title: 'Pink Cluster Window',
      detail: `${ctx.timeCycle.pinkWatchNote} — leaning ${predictedColor} with elevated Pink tail.`,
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
      detail: `${ctx.binaryStreakLen} consecutive <2.00x rounds — leaning ${predictedColor}.`,
    };
  }

  if (ctx.ngram.matches >= 2) {
    return {
      type: 'ngram-match',
      title: `Matched ${ctx.ngram.length}-Color Sequence`,
      detail: `Pattern seen ${ctx.ngram.matches}× in history → leaning ${predictedColor}.`,
    };
  }

  if (ctx.timeCycle.pinkWatchLevel === 'high') {
    return {
      type: 'pink-watch',
      title: `Pink Watch (${ctx.roundsSincePink} rds without Pink)`,
      detail: `${ctx.timeCycle.pinkWatchNote} — main call ${predictedColor}.`,
    };
  }

  return {
    type: 'balanced',
    title: '7-Expert Adaptive Flow',
    detail: `Live multi-expert ensemble (${ctx.technical.note}) → leaning ${predictedColor}.`,
  };
}

/**
 * Expert Color-Sequence, Block-Mirror, 5–30m Time-Gap & Technical Online Learning Engine.
 *
 * Strictly causal round-by-round evaluation across 7 competing experts:
 *  1. Block Mirror (4P → 4P, 4B → 4B run-length echoes & completion flips)
 *  2. 5–30m Time Cycle (5/10/15/20/30-minute Pink & Purple time-gap tracker)
 *  3. Color Rhythm (Alternating B↔P, Paired Wave PP↔BB, Periodic cycles)
 *  4. Exact Color Pattern (Recency-weighted 2–6 color n-grams + binary structural fallback)
 *  5. Tech Volatility & RSI (Log-volatility squeeze, Log-EMA momentum, Color RSI, Post-Pink lag)
 *  6. Recent Flow (Smooth EWMA color balance)
 *  7. 97% RTP Anchor (Pareto theoretical stabilizer)
 */
export function computeColorRhythmForecast(
  allArchiveValues: number[],
  activeValues: number[],
  allArchiveTimestamps?: number[],
  activeTimestamps?: number[],
  extraPinkTimestamps?: number[]
): ColorRhythmForecast {
  const cleanArchive: number[] = [];
  const cleanArchiveTs: number[] = [];
  const hasArchiveTs =
    Array.isArray(allArchiveTimestamps) &&
    allArchiveTimestamps.length === allArchiveValues.length;
  for (let i = 0; i < allArchiveValues.length; i++) {
    const v = allArchiveValues[i];
    if (typeof v === 'number' && Number.isFinite(v) && v >= 1.0 && v <= 1000000) {
      cleanArchive.push(v);
      if (hasArchiveTs) cleanArchiveTs.push(allArchiveTimestamps![i]);
    }
  }

  const cleanActive: number[] = [];
  const cleanActiveTs: number[] = [];
  const hasActiveTs =
    Array.isArray(activeTimestamps) &&
    activeTimestamps.length === activeValues.length;
  for (let i = 0; i < activeValues.length; i++) {
    const v = activeValues[i];
    if (typeof v === 'number' && Number.isFinite(v) && v >= 1.0 && v <= 1000000) {
      cleanActive.push(v);
      if (hasActiveTs) cleanActiveTs.push(activeTimestamps![i]);
    }
  }

  const useArchive = cleanArchive.length >= cleanActive.length;
  const sourceValues = useArchive ? cleanArchive : cleanActive;
  const rawSourceTs = useArchive
    ? hasArchiveTs
      ? cleanArchiveTs
      : undefined
    : hasActiveTs
      ? cleanActiveTs
      : undefined;

  const sourceTimestamps = ensureMonotonicTimestamps(sourceValues, rawSourceTs);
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
        'Add more rounds to start block-mirror, time-cycle, and technical adaptive learning.',
      colorProbs: {
        Blue: Number((paretoPrior.Blue * 100).toFixed(1)),
        Purple: Number((paretoPrior.Purple * 100).toFixed(1)),
        Pink: Number((paretoPrior.Pink * 100).toFixed(1)),
      },
      predictedColor: 'Blue',
      pointEstimate: 1.54,
      rangeLow: 1.04,
      rangeHigh: 2.35,
      tightCoreLow: 1.15,
      tightCoreHigh: 1.92,
      wideSafeLow: 1.01,
      wideSafeHigh: 4.2,
      roundsSincePink: n,
      avgPinkGap: null,
      pinkWatchLevel: 'normal',
      pinkWatchNote: 'Awaiting more rounds for Pink spacing.',
      minutesSincePink: null,
      activeTimeWindowMin: null,
      timeWindowColor: null,
      timeCycleNote: 'Tracking 5 / 10 / 15 / 20 / 30 min Pink & Purple windows.',
      activeEchoTarget: null,
      blockEchoNote: 'Tracking recurring 4P / 4B color sequences.',
      matchedNGramLength: 0,
      matchedNGramCount: 0,
      streakColor: activeColors[n - 1] ?? 'Blue',
      streakLength: n,
      patternStrengthPct: 50,
      adaptiveLearning: {
        experts: emptyExperts,
        leadingExpertId: 'blockEcho',
        leadingExpertLabel: EXPERT_LABELS.blockEcho,
        lastRoundReaction:
          'Add at least 2 rounds so the 7-expert engine can study outcomes and adjust weights live.',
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
    blockEcho: 0,
    timeCycle: 0,
    rhythm: 0,
    ngram: 0,
    technical: 0,
    flow: 0,
    baseline: 0,
  };
  const expertTrials: Record<ColorExpertId, number> = {
    blockEcho: 0,
    timeCycle: 0,
    rhythm: 0,
    ngram: 0,
    technical: 0,
    flow: 0,
    baseline: 0,
  };

  let rangeScaleFactor = 1.0;
  let lastRangeAdjustment: 'tightened' | 'widened' | 'steady' = 'steady';
  let roundsStudied = 0;
  let walkForwardColorHits = 0;
  let walkForwardRangeHits = 0;
  const auditTrail: RoundAdaptationRecord[] = [];

  const totalLen = sourceColors.length;
  const onlineStart = Math.max(3, totalLen - 120);
  // Smooth anti-whipsaw Hedge hyperparameters: adapts every round without flipping blindly after 2 misses
  const eta = 0.38;
  const decay = 0.97;

  let lastStudiedRecord: RoundAdaptationRecord | null = null;

  for (let i = 0; i < totalLen; i++) {
    if (i >= onlineStart) {
      const prefix = sourceColors.slice(Math.max(0, i - 28), i);
      const stepCtx = evaluateAllExperts(
        prefix,
        sourceTimestamps[i],
        mem,
        paretoPrior
      );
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

      let stepLead: ColorExpertId = 'blockEcho';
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

      // Update each expert's online weight via smoothed Hedge on Brier score
      prevWeights = { ...weights };
      const updatedRaw = { ...weights };
      for (const id of EXPERT_ORDER) {
        const expDist = stepCtx.experts[id];
        const expVote = pickPredictedColor(expDist);
        expertTrials[id] += 1;
        if (expVote === actualCol) expertHits[id] += 1;

        const loss = colorBrierLoss(expDist, actualCol);
        const decayed = Math.pow(weights[id], decay);
        updatedRaw[id] = decayed * Math.exp(-eta * loss);
      }
      weights = normalizeExpertWeights(updatedRaw);

      // Gentle conformal range calibration
      if (!rangeHit) {
        const nextScale = Math.min(1.16, rangeScaleFactor + 0.025);
        lastRangeAdjustment =
          nextScale > rangeScaleFactor + 0.001 ? 'widened' : 'steady';
        rangeScaleFactor = nextScale;
      } else {
        const nextScale = Math.max(0.89, rangeScaleFactor - 0.015);
        lastRangeAdjustment =
          nextScale < rangeScaleFactor - 0.001 ? 'tightened' : 'steady';
        rangeScaleFactor = nextScale;
      }
    }

    // Ingest round i into causal memory AFTER grading round i
    recordRoundIntoMemory(mem, sourceColors, sourceValues, sourceTimestamps, i, totalLen);
  }

  // Merge persisted APK Pink crash timestamps into causal memory for richer 5–60m cycle harmonics
  if (Array.isArray(extraPinkTimestamps) && extraPinkTimestamps.length > 0) {
    const merged = [...mem.pinkTimestamps];
    for (const rawTs of extraPinkTimestamps) {
      if (!Number.isFinite(rawTs) || rawTs <= 0) continue;
      const alreadyNear = merged.some((t) => Math.abs(t - rawTs) <= 15000);
      if (!alreadyNear) {
        merged.push(rawTs);
      }
    }
    merged.sort((a, b) => a - b);
    mem.pinkTimestamps = merged.slice(-250);
  }

  // Final Live Forecast for the Upcoming Round (n + 1)
  const livePrefix = activeColors.slice(-Math.min(28, n));
  const lastRecordedTs = sourceTimestamps[sourceTimestamps.length - 1] ?? Date.now();
  // Upcoming round completes roughly ~15s after the last recorded round (or live clock if newer)
  const upcomingTs = Math.max(Date.now(), lastRecordedTs + 15000);
  const finalCtx = evaluateAllExperts(livePrefix, upcomingTs, mem, paretoPrior);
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
    patternDetail = `Sequence ${seqStr} seen ${finalCtx.ngram.matches}× in history → leaning ${ranges.predictedColor}.`;
  }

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

  let lastRoundReaction = `Active lead: ${leading.label} (${leading.weightPct.toFixed(0)}%) — studying block echoes, 5–30m gaps & volatility live.`;
  if (lastStudiedRecord) {
    const verdictWord = lastStudiedRecord.rangeHit
      ? 'HIT in range'
      : lastStudiedRecord.colorHit
        ? `Color HIT, off range by ${lastStudiedRecord.distanceFromRange.toFixed(2)}x`
        : `MISSED (${lastStudiedRecord.predictedColor} called, off by ${lastStudiedRecord.distanceFromRange.toFixed(2)}x)`;
    const shiftParts: string[] = [];
    if (biggestGainer && biggestGainer.deltaPct >= 0.2) {
      shiftParts.push(`${biggestGainer.label} +${biggestGainer.deltaPct.toFixed(1)}%`);
    }
    if (biggestLoser && biggestLoser.deltaPct <= -0.2) {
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
      85,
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
    pinkWatchLevel: finalCtx.timeCycle.pinkWatchLevel,
    pinkWatchNote: finalCtx.timeCycle.pinkWatchNote,
    minutesSincePink:
      finalCtx.timeCycle.minutesSincePink !== null
        ? Number(finalCtx.timeCycle.minutesSincePink.toFixed(1))
        : null,
    activeTimeWindowMin: finalCtx.timeCycle.activeTimeWindowMin,
    timeWindowColor: finalCtx.timeCycle.timeWindowColor,
    timeCycleNote: finalCtx.timeCycle.timeCycleNote,
    activeEchoTarget: finalCtx.blockEcho.activeEchoTarget,
    blockEchoNote: finalCtx.blockEcho.note,
    matchedNGramLength: finalCtx.ngram.length,
    matchedNGramCount: finalCtx.ngram.matches,
    streakColor: finalCtx.lastColor,
    streakLength: finalCtx.streakLength,
    patternStrengthPct,
    adaptiveLearning: {
      experts: expertInfos,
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

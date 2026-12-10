import {
  AviatorColor,
  NextRoundPrediction,
  STATE_ORDER,
  StateCategory,
  StateEstimateScenario,
  Thresholds,
  analyzeSequence,
  classifyAviatorColor,
  classifyValue,
  computeExpertInsights,
  computeNextRoundPrediction,
  getParetoStateProbs,
} from './analysis';
import { computeThreeMethodAnalysis } from './threeMethodEngine';
import { computeClosestRangeForecast } from './scientific/closestRangeEngine';
import {
  buildBackfilledTimestamps,
  computeColorRhythmForecast,
  ensureMonotonicTimestamps,
} from './colorRhythmEngine';

const STORAGE_KEY = 'sequencelab_adaptive_memory_v1';
const MAX_SEGMENTS = 60;
const MAX_TOTAL_ROUNDS = 4000;
const MAX_VERIFICATION_LOG = 40;

export interface SequenceSegment {
  id: string;
  values: number[];
  /** Per-round epoch timestamps (ms) aligned 1:1 with values for 5/10/15/20/30m cycle tracking */
  timestamps?: number[];
  source: 'manual' | 'screenshot' | 'sample';
  createdAt: number;
  updatedAt: number;
}

export interface ExpertWeights {
  paretoRtp: number;
  markov1: number;
  bigram2: number;
  trigram3: number;
  streakGap: number;
}

export interface VerificationEntry {
  id: string;
  timestamp: number;
  predictedValue: number;
  rangeLow: number;
  rangeHigh: number;
  predictedState: StateCategory;
  predictedColor?: AviatorColor;
  actualValue: number;
  actualState: StateCategory;
  actualColor?: AviatorColor;
  stateHit: boolean;
  colorHit?: boolean;
  rangeHit: boolean;
  distanceFromRange?: number;
  errorDelta?: number;
  source: 'manual' | 'auto-overlap';
}

export interface CalibrationState {
  weights: ExpertWeights;
  /** Per-category numeric median residual correction (EWMA) */
  biasByState: Record<StateCategory, number>;
  /** Lower quantile for range band (0.10 to 0.35); upper is 1 - lowerQuantile */
  lowerQuantile: number;
  /** Real walk-forward self-test stats across the stored background archive */
  walkForwardSteps: number;
  walkForwardStateHits: number;
  walkForwardRangeHits: number;
}

export interface AdaptiveMemoryStore {
  enabled: boolean;
  segments: SequenceSegment[];
  verifications: VerificationEntry[];
  lastPendingPrediction: {
    tailSignature: number[]; // last up to 5 numbers when prediction was made
    predictedValue: number;
    rangeLow: number;
    rangeHigh: number;
    predictedState: StateCategory;
    thresholds: Thresholds;
  } | null;
}

export interface AdaptivePredictionResult {
  prediction: NextRoundPrediction | null;
  calibration: CalibrationState;
  backgroundRoundCount: number;
  segmentCount: number;
}

const DEFAULT_WEIGHTS: ExpertWeights = {
  paretoRtp: 0.25,
  markov1: 0.22,
  bigram2: 0.18,
  trigram3: 0.2,
  streakGap: 0.15,
};

export function createEmptyMemoryStore(): AdaptiveMemoryStore {
  return {
    enabled: true,
    segments: [],
    verifications: [],
    lastPendingPrediction: null,
  };
}

export function loadMemoryStore(): AdaptiveMemoryStore {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createEmptyMemoryStore();
    const parsed = JSON.parse(raw) as Partial<AdaptiveMemoryStore>;
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : true,
      segments: Array.isArray(parsed.segments) ? parsed.segments : [],
      verifications: Array.isArray(parsed.verifications)
        ? parsed.verifications
        : [],
      lastPendingPrediction: parsed.lastPendingPrediction ?? null,
    };
  } catch {
    return createEmptyMemoryStore();
  }
}

export function saveMemoryStore(store: AdaptiveMemoryStore): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function clearMemoryStore(): AdaptiveMemoryStore {
  const empty = createEmptyMemoryStore();
  saveMemoryStore(empty);
  return empty;
}

function approxEqual(a: number, b: number): boolean {
  return Math.abs(a - b) < 1e-4;
}

/**
 * Finds the largest suffix of `prev` that matches a prefix of `next` (min overlap 3).
 * Used to stitch overlapping screenshots and auto-detect newly arrived rounds.
 */
export function findSequenceOverlap(prev: number[], next: number[]): number {
  const maxOverlap = Math.min(prev.length, next.length, 40);
  for (let len = maxOverlap; len >= 3; len--) {
    let matches = true;
    for (let i = 0; i < len; i++) {
      if (!approxEqual(prev[prev.length - len + i], next[i])) {
        matches = false;
        break;
      }
    }
    if (matches) return len;
  }
  return 0;
}

/**
 * Checks if `next` contains `signature` followed by at least one new value.
 * Tries full signature first (up to 5 values), then falls back to the last 3
 * and last 2 values so consecutive screenshots reliably grade previous predictions.
 */
function findValueAfterSignature(
  sequence: number[],
  signature: number[]
): number | null {
  if (signature.length < 2 || sequence.length <= 2) return null;

  const subLengths: number[] = [];
  if (signature.length >= 3) subLengths.push(signature.length);
  if (signature.length > 3) subLengths.push(3);
  subLengths.push(2);

  for (const subLen of subLengths) {
    if (sequence.length <= subLen) continue;
    const subSig = signature.slice(-subLen);
    for (let i = sequence.length - subLen - 1; i >= 0; i--) {
      let ok = true;
      for (let j = 0; j < subLen; j++) {
        if (!approxEqual(sequence[i + j], subSig[j])) {
          ok = false;
          break;
        }
      }
      if (ok) {
        return sequence[i + subLen];
      }
    }
  }
  return null;
}

export interface IngestResult {
  store: AdaptiveMemoryStore;
  addedRounds: number;
  mergedWithPrevious: boolean;
  autoVerified: VerificationEntry | null;
}

/**
 * Ingests a newly analyzed or uploaded sequence into the persistent background archive.
 * - Automatically detects overlapping tails from consecutive screenshots and stitches them.
 * - Automatically grades any pending prediction when the true next round appears.
 */
export function ingestSequenceToMemory(
  store: AdaptiveMemoryStore,
  values: number[],
  thresholds: Thresholds,
  source: 'manual' | 'screenshot' | 'sample'
): IngestResult {
  if (!store.enabled || values.length === 0) {
    return {
      store,
      addedRounds: 0,
      mergedWithPrevious: false,
      autoVerified: null,
    };
  }

  const now = Date.now();
  let segments = store.segments.map((s) => ({
    ...s,
    values: [...s.values],
    timestamps: s.timestamps ? [...s.timestamps] : undefined,
  }));
  let verifications = [...store.verifications];
  let autoVerified: VerificationEntry | null = null;
  let lastPendingPrediction = store.lastPendingPrediction;

  // 1. Check if this new upload contains the true next round for our last pending prediction
  if (
    lastPendingPrediction &&
    lastPendingPrediction.tailSignature.length >= 2
  ) {
    const actualNext = findValueAfterSignature(
      values,
      lastPendingPrediction.tailSignature
    );
    if (actualNext !== null) {
      const actualState = classifyValue(actualNext, thresholds);
      const predictedColor = classifyAviatorColor(
        lastPendingPrediction.predictedValue
      );
      const actualColor = classifyAviatorColor(actualNext);
      const stateHit = actualState === lastPendingPrediction.predictedState;
      const colorHit = actualColor === predictedColor;
      const rangeHit =
        actualNext >= lastPendingPrediction.rangeLow - 1e-4 &&
        actualNext <= lastPendingPrediction.rangeHigh + 1e-4;
      const distanceFromRange = rangeHit
        ? 0
        : actualNext < lastPendingPrediction.rangeLow
          ? lastPendingPrediction.rangeLow - actualNext
          : actualNext - lastPendingPrediction.rangeHigh;

      autoVerified = {
        id: `v-${now}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: now,
        predictedValue: lastPendingPrediction.predictedValue,
        rangeLow: lastPendingPrediction.rangeLow,
        rangeHigh: lastPendingPrediction.rangeHigh,
        predictedState: lastPendingPrediction.predictedState,
        predictedColor,
        actualValue: actualNext,
        actualState,
        actualColor,
        stateHit,
        colorHit,
        rangeHit,
        distanceFromRange: Number(distanceFromRange.toFixed(2)),
        errorDelta: actualNext - lastPendingPrediction.predictedValue,
        source: 'auto-overlap',
      };
      verifications = [autoVerified, ...verifications].slice(
        0,
        MAX_VERIFICATION_LOG
      );
      lastPendingPrediction = null;
    }
  }

  // 2. Deduplicate / stitch into background segments
  let addedRounds = 0;
  let mergedWithPrevious = false;

  const latestSeg = segments[segments.length - 1];
  if (latestSeg) {
    // Exact duplicate of the latest segment? Skip adding.
    const isExactSame =
      latestSeg.values.length === values.length &&
      latestSeg.values.every((v, idx) => approxEqual(v, values[idx]));

    if (isExactSame) {
      return {
        store: { ...store, verifications, lastPendingPrediction },
        addedRounds: 0,
        mergedWithPrevious: false,
        autoVerified,
      };
    }

    // Check if new sequence is a direct extension of the latest segment (exact prefix match)
    const isDirectExtension =
      values.length > latestSeg.values.length &&
      latestSeg.values.every((v, idx) => approxEqual(v, values[idx]));

    if (isDirectExtension) {
      const newTail = values.slice(latestSeg.values.length);
      const baseTs = ensureMonotonicTimestamps(
        latestSeg.values,
        latestSeg.timestamps,
        latestSeg.updatedAt || now
      );
      const tailTs =
        newTail.length === 1
          ? [Math.max(now, (baseTs[baseTs.length - 1] ?? now - 12000) + 4000)]
          : (() => {
              const built = buildBackfilledTimestamps(newTail, now);
              const prevEnd = baseTs[baseTs.length - 1] ?? 0;
              const shift = built[0] <= prevEnd ? prevEnd + 8000 - built[0] : 0;
              return built.map((t) => t + shift);
            })();
      latestSeg.values.push(...newTail);
      latestSeg.timestamps = [...baseTs, ...tailTs];
      latestSeg.updatedAt = now;
      addedRounds = newTail.length;
      mergedWithPrevious = true;
    } else {
      // Check suffix-to-prefix overlap (e.g. scrolled screenshot)
      const overlap = findSequenceOverlap(latestSeg.values, values);
      if (overlap >= 3) {
        const newTail = values.slice(overlap);
        if (newTail.length > 0) {
          const baseTs = ensureMonotonicTimestamps(
            latestSeg.values,
            latestSeg.timestamps,
            latestSeg.updatedAt || now
          );
          const built = buildBackfilledTimestamps(newTail, now);
          const prevEnd = baseTs[baseTs.length - 1] ?? 0;
          const shift = built[0] <= prevEnd ? prevEnd + 8000 - built[0] : 0;
          latestSeg.values.push(...newTail);
          latestSeg.timestamps = [...baseTs, ...built.map((t) => t + shift)];
          latestSeg.updatedAt = now;
          addedRounds = newTail.length;
          mergedWithPrevious = true;
        }
      } else {
        segments.push({
          id: `seg-${now}-${Math.random().toString(36).slice(2, 7)}`,
          values: [...values],
          timestamps: buildBackfilledTimestamps(values, now),
          source,
          createdAt: now,
          updatedAt: now,
        });
        addedRounds = values.length;
      }
    }
  } else {
    segments.push({
      id: `seg-${now}-${Math.random().toString(36).slice(2, 7)}`,
      values: [...values],
      timestamps: buildBackfilledTimestamps(values, now),
      source,
      createdAt: now,
      updatedAt: now,
    });
    addedRounds = values.length;
  }

  // Enforce bounded memory size
  if (segments.length > MAX_SEGMENTS) {
    segments = segments.slice(segments.length - MAX_SEGMENTS);
  }
  let totalRounds = segments.reduce((sum, s) => sum + s.values.length, 0);
  while (totalRounds > MAX_TOTAL_ROUNDS && segments.length > 1) {
    const removed = segments.shift();
    totalRounds -= removed ? removed.values.length : 0;
  }

  return {
    store: {
      ...store,
      segments,
      verifications,
      lastPendingPrediction,
    },
    addedRounds,
    mergedWithPrevious,
    autoVerified,
  };
}

/**
 * Records a manually verified actual outcome right after a prediction,
 * appends it to the active sequence memory, and logs the hit/miss for self-correction.
 */
export function recordManualVerification(
  store: AdaptiveMemoryStore,
  prediction: NextRoundPrediction,
  actualValue: number,
  thresholds: Thresholds
): { store: AdaptiveMemoryStore; entry: VerificationEntry } {
  const now = Date.now();
  const actualState = classifyValue(actualValue, thresholds);
  const predictedColor =
    prediction.predictedColor ?? classifyAviatorColor(prediction.pointEstimate);
  const actualColor = classifyAviatorColor(actualValue);
  const stateHit = actualState === prediction.predictedState;
  const colorHit = actualColor === predictedColor;
  const rangeHit =
    actualValue >= prediction.rangeLow - 1e-4 &&
    actualValue <= prediction.rangeHigh + 1e-4;
  const distanceFromRange = rangeHit
    ? 0
    : actualValue < prediction.rangeLow
      ? prediction.rangeLow - actualValue
      : actualValue - prediction.rangeHigh;

  const entry: VerificationEntry = {
    id: `v-${now}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: now,
    predictedValue: prediction.pointEstimate,
    rangeLow: prediction.rangeLow,
    rangeHigh: prediction.rangeHigh,
    predictedState: prediction.predictedState,
    predictedColor,
    actualValue,
    actualState,
    actualColor,
    stateHit,
    colorHit,
    rangeHit,
    distanceFromRange: Number(distanceFromRange.toFixed(2)),
    errorDelta: actualValue - prediction.pointEstimate,
    source: 'manual',
  };

  const verifications = [entry, ...store.verifications].slice(
    0,
    MAX_VERIFICATION_LOG
  );

  return {
    store: {
      ...store,
      verifications,
      lastPendingPrediction: null,
    },
    entry,
  };
}

// --- Internal Online Learning & Multi-Expert Ensemble Math ---

type ProbDist = Record<StateCategory, number>;

function normalizeProbs(counts: Record<StateCategory, number>, prior: ProbDist, priorStrength = 1.5): ProbDist {
  const total = counts.Low + counts.Medium + counts.High;
  const denom = total + priorStrength;
  return {
    Low: (counts.Low + prior.Low * priorStrength) / denom,
    Medium: (counts.Medium + prior.Medium * priorStrength) / denom,
    High: (counts.High + prior.High * priorStrength) / denom,
  };
}

function emptyCounts(): Record<StateCategory, number> {
  return { Low: 0, Medium: 0, High: 0 };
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

function streakGapBucket(lowStreak: number, roundsSinceHigh: number): string {
  const lowBucket = lowStreak >= 4 ? 'L4+' : lowStreak >= 2 ? 'L2-3' : `L${lowStreak}`;
  const highBucket =
    roundsSinceHigh >= 8 ? 'H8+' : roundsSinceHigh >= 4 ? 'H4-7' : 'H0-3';
  return `${lowBucket}|${highBucket}`;
}

interface OnlineTables {
  overallCounts: Record<StateCategory, number>;
  totalSeen: number;
  markov1: Record<StateCategory, Record<StateCategory, number>>;
  bigram2: Map<string, Record<StateCategory, number>>;
  trigram3: Map<string, Record<StateCategory, number>>;
  streakGap: Map<string, Record<StateCategory, number>>;
  valuesByState: Record<StateCategory, number[]>;
  valuesByMarkov1: Record<StateCategory, Record<StateCategory, number[]>>;
  valuesByTrigram: Map<string, Record<StateCategory, number[]>>;
}

function createOnlineTables(): OnlineTables {
  return {
    overallCounts: emptyCounts(),
    totalSeen: 0,
    markov1: {
      Low: emptyCounts(),
      Medium: emptyCounts(),
      High: emptyCounts(),
    },
    bigram2: new Map(),
    trigram3: new Map(),
    streakGap: new Map(),
    valuesByState: { Low: [], Medium: [], High: [] },
    valuesByMarkov1: {
      Low: { Low: [], Medium: [], High: [] },
      Medium: { Low: [], Medium: [], High: [] },
      High: { Low: [], Medium: [], High: [] },
    },
    valuesByTrigram: new Map(),
  };
}

function getPrior(tables: OnlineTables, thresholds: Thresholds): ProbDist {
  const paretoPrior = getParetoStateProbs(thresholds);
  const priorStrength = 6.0; // Anchor small samples to 97% RTP Pareto distribution
  if (tables.totalSeen === 0) {
    return paretoPrior;
  }
  const denom = tables.totalSeen + priorStrength;
  return {
    Low: (tables.overallCounts.Low + paretoPrior.Low * priorStrength) / denom,
    Medium:
      (tables.overallCounts.Medium + paretoPrior.Medium * priorStrength) / denom,
    High: (tables.overallCounts.High + paretoPrior.High * priorStrength) / denom,
  };
}

function getExpertDistributions(
  tables: OnlineTables,
  thresholds: Thresholds,
  s1: StateCategory,
  s2: StateCategory | null,
  s3: StateCategory | null,
  lowStreak: number,
  roundsSinceHigh: number
): {
  paretoRtp: ProbDist;
  markov1: ProbDist;
  bigram2: ProbDist;
  trigram3: ProbDist;
  streakGap: ProbDist;
} {
  const paretoRtp = getParetoStateProbs(thresholds);
  const prior = getPrior(tables, thresholds);

  const m1 = normalizeProbs(tables.markov1[s1], prior, 2.5);

  const biKey = s2 ? `${s2}>${s1}` : '';
  const biCounts = biKey ? tables.bigram2.get(biKey) : undefined;
  const b2 = biCounts ? normalizeProbs(biCounts, m1, 2.5) : m1;

  const triKey = s3 && s2 ? `${s3}>${s2}>${s1}` : '';
  const triCounts = triKey ? tables.trigram3.get(triKey) : undefined;
  const t3 = triCounts ? normalizeProbs(triCounts, b2, 2.5) : b2;

  const sgKey = streakGapBucket(lowStreak, roundsSinceHigh);
  const sgCounts = tables.streakGap.get(sgKey);
  const sg = sgCounts ? normalizeProbs(sgCounts, prior, 3.0) : prior;

  return { paretoRtp, markov1: m1, bigram2: b2, trigram3: t3, streakGap: sg };
}

function normalizeWeights(w: ExpertWeights): ExpertWeights {
  const sum = w.paretoRtp + w.markov1 + w.bigram2 + w.trigram3 + w.streakGap;
  if (sum <= 0) return { ...DEFAULT_WEIGHTS };
  return {
    paretoRtp: w.paretoRtp / sum,
    markov1: w.markov1 / sum,
    bigram2: w.bigram2 / sum,
    trigram3: w.trigram3 / sum,
    streakGap: w.streakGap / sum,
  };
}

function combineExperts(
  experts: {
    paretoRtp: ProbDist;
    markov1: ProbDist;
    bigram2: ProbDist;
    trigram3: ProbDist;
    streakGap: ProbDist;
  },
  weights: ExpertWeights
): ProbDist {
  const out: ProbDist = { Low: 0, Medium: 0, High: 0 };
  for (const s of STATE_ORDER) {
    out[s] =
      experts.paretoRtp[s] * weights.paretoRtp +
      experts.markov1[s] * weights.markov1 +
      experts.bigram2[s] * weights.bigram2 +
      experts.trigram3[s] * weights.trigram3 +
      experts.streakGap[s] * weights.streakGap;
  }
  const sum = out.Low + out.Medium + out.High || 1;
  return {
    Low: out.Low / sum,
    Medium: out.Medium / sum,
    High: out.High / sum,
  };
}

function brierLoss(dist: ProbDist, actual: StateCategory): number {
  let loss = 0;
  for (const s of STATE_ORDER) {
    const target = s === actual ? 1 : 0;
    const diff = dist[s] - target;
    loss += diff * diff;
  }
  return loss; // ranges from 0 (perfect) to 2 (worst)
}

function clampToCategory(
  value: number,
  state: StateCategory,
  thresholds: Thresholds,
  minObserved: number,
  maxObserved: number
): number {
  if (state === 'Low') {
    const upper = Math.min(thresholds.lowMax - 0.01, maxObserved);
    return Math.max(minObserved, Math.min(upper, value));
  }
  if (state === 'High') {
    const lower = Math.max(thresholds.highMin + 0.01, minObserved);
    return Math.min(maxObserved, Math.max(lower, value));
  }
  return Math.max(thresholds.lowMax, Math.min(thresholds.highMin, value));
}

/**
 * Trains the 4-expert ensemble online across the stored background archive + active sequence,
 * self-correcting expert weights via Multiplicative Weights (Brier loss),
 * numeric median bias via EWMA, and range width via hit-rate calibration.
 */
export function computeAdaptivePrediction(
  activeValues: number[],
  thresholds: Thresholds,
  store: AdaptiveMemoryStore,
  savedTimestamps?: {
    activeTimestamps?: number[];
    pinkTimestamps?: number[];
  }
): AdaptivePredictionResult {
  const backgroundRoundCount = store.segments.reduce(
    (sum, seg) => sum + seg.values.length,
    0
  );

  // If background learning is disabled, fall back cleanly to single-sequence 3-method prediction
  if (!store.enabled) {
    const singleAnalysis = analyzeSequence(activeValues, thresholds);
    const basePred = computeNextRoundPrediction(singleAnalysis);
    if (!basePred) {
      return {
        prediction: null,
        calibration: {
          weights: { ...DEFAULT_WEIGHTS },
          biasByState: { Low: 0, Medium: 0, High: 0 },
          lowerQuantile: 0.25,
          walkForwardSteps: 0,
          walkForwardStateHits: 0,
          walkForwardRangeHits: 0,
        },
        backgroundRoundCount,
        segmentCount: store.segments.length,
      };
    }

    const threeMethods = computeThreeMethodAnalysis([activeValues], activeValues, {
      pointEstimate: basePred.pointEstimate,
      rangeLow: basePred.rangeLow,
      rangeHigh: basePred.rangeHigh,
      confidence: basePred.confidence,
      walkForwardSteps: 0,
      walkForwardStateHits: 0,
      walkForwardRangeHits: 0,
      rationale: basePred.basisSummary,
    });

    const colorRhythm = computeColorRhythmForecast(
      activeValues,
      activeValues,
      savedTimestamps?.activeTimestamps,
      savedTimestamps?.activeTimestamps,
      savedTimestamps?.pinkTimestamps
    );
    const closestBase = computeClosestRangeForecast({
      allArchiveValues: activeValues,
      activeValues,
      anchorPoint: colorRhythm.pointEstimate,
      verifications: store.verifications,
    });
    const dynamicClosest = {
      ...closestBase,
      primaryLow: colorRhythm.rangeLow,
      primaryHigh: colorRhythm.rangeHigh,
      primaryWidth: Number(
        Math.max(0.05, colorRhythm.rangeHigh - colorRhythm.rangeLow).toFixed(2)
      ),
      primaryCoveragePct: colorRhythm.patternStrengthPct,
      tightCore: {
        ...closestBase.tightCore,
        low: colorRhythm.tightCoreLow,
        high: colorRhythm.tightCoreHigh,
        width: Number(
          Math.max(0.05, colorRhythm.tightCoreHigh - colorRhythm.tightCoreLow).toFixed(2)
        ),
      },
      closestBand: {
        ...closestBase.closestBand,
        low: colorRhythm.rangeLow,
        high: colorRhythm.rangeHigh,
        width: Number(
          Math.max(0.05, colorRhythm.rangeHigh - colorRhythm.rangeLow).toFixed(2)
        ),
        calibratedHitProbPct: colorRhythm.patternStrengthPct,
      },
      wideSafety: {
        ...closestBase.wideSafety,
        low: colorRhythm.wideSafeLow,
        high: colorRhythm.wideSafeHigh,
        width: Number(
          Math.max(0.05, colorRhythm.wideSafeHigh - colorRhythm.wideSafeLow).toFixed(2)
        ),
      },
    };
    const bestState = classifyValue(colorRhythm.pointEstimate, thresholds);

    return {
      prediction: {
        ...basePred,
        predictedState: bestState,
        predictedColor: colorRhythm.predictedColor,
        pointEstimate: colorRhythm.pointEstimate,
        rangeLow: colorRhythm.rangeLow,
        rangeHigh: colorRhythm.rangeHigh,
        confidence: colorRhythm.patternStrengthPct,
        basisSummary: `${colorRhythm.patternTitle} · ${colorRhythm.patternDetail}`,
        threeMethods: {
          ...threeMethods,
          bestPointEstimate: colorRhythm.pointEstimate,
          bestRangeLow: colorRhythm.rangeLow,
          bestRangeHigh: colorRhythm.rangeHigh,
          bestColor: colorRhythm.predictedColor,
        },
        closestRange: dynamicClosest,
        colorRhythm,
      },
      calibration: {
        weights: { ...DEFAULT_WEIGHTS },
        biasByState: { Low: 0, Medium: 0, High: 0 },
        lowerQuantile: 0.25,
        walkForwardSteps: 0,
        walkForwardStateHits: 0,
        walkForwardRangeHits: 0,
      },
      backgroundRoundCount,
      segmentCount: store.segments.length,
    };
  }

  // Build ordered list of training segments + aligned per-round timestamps
  const trainingSegments: number[][] = store.segments.map((s) => s.values);
  const trainingTimestamps: number[][] = store.segments.map((s) =>
    ensureMonotonicTimestamps(s.values, s.timestamps, s.updatedAt || Date.now())
  );
  if (activeValues.length > 0) {
    const lastSeg = trainingSegments[trainingSegments.length - 1];
    const alreadyPresent =
      lastSeg &&
      lastSeg.length >= activeValues.length &&
      activeValues.every((v, idx) =>
        approxEqual(v, lastSeg[lastSeg.length - activeValues.length + idx])
      );
    if (!alreadyPresent) {
      trainingSegments.push(activeValues);
      trainingTimestamps.push(buildBackfilledTimestamps(activeValues, Date.now()));
    }
  }

  const tables = createOnlineTables();
  let weights: ExpertWeights = { ...DEFAULT_WEIGHTS };
  const biasByState: Record<StateCategory, number> = {
    Low: 0,
    Medium: 0,
    High: 0,
  };
  let lowerQuantile = 0.25;
  let walkForwardSteps = 0;
  let walkForwardStateHits = 0;
  let walkForwardRangeHits = 0;

  const learningRate = 0.35; // Hedge step size for Multiplicative Weights

  // Keep walk-forward scoring fast (<3ms on low-end Android) by capping quantile evaluation
  // to the most recent 260 rounds across segments while still ingesting all counts
  const totalTrainingLen = trainingSegments.reduce((s, seg) => s + seg.length, 0);
  const evalStartGlobal = Math.max(0, totalTrainingLen - 260);
  let globalIdx = 0;

  for (const seg of trainingSegments) {
    if (seg.length === 0) continue;
    const states = seg.map((v) => classifyValue(v, thresholds));

    let lowStreak = 0;
    let roundsSinceHigh = 0;

    for (let i = 0; i < seg.length; i++) {
      const val = seg[i];
      const st = states[i];

      // Evaluate & self-correct against actual step i using ONLY knowledge from steps < i
      if (i >= 1) {
        const s1 = states[i - 1];
        const s2 = i >= 2 ? states[i - 2] : null;
        const s3 = i >= 3 ? states[i - 3] : null;

        if (tables.totalSeen >= 8 && globalIdx >= evalStartGlobal) {
          const experts = getExpertDistributions(
            tables,
            thresholds,
            s1,
            s2,
            s3,
            lowStreak,
            roundsSinceHigh
          );
          const combined = combineExperts(experts, weights);

          let predState: StateCategory = 'Low';
          let bestP = -1;
          for (const candidate of STATE_ORDER) {
            if (combined[candidate] > bestP) {
              bestP = combined[candidate];
              predState = candidate;
            }
          }

          walkForwardSteps += 1;
          if (predState === st) {
            walkForwardStateHits += 1;
          }

          // Bounded slice (last 80 samples) keeps sorting O(1) per step
          const catSamples = tables.valuesByState[predState];
          if (catSamples.length >= 3) {
            const recentCat =
              catSamples.length > 80 ? catSamples.slice(-80) : catSamples;
            const sorted = [...recentCat].sort((a, b) => a - b);
            const rawMedian = computeQuantile(sorted, 0.5) + biasByState[predState];
            const qLow = computeQuantile(sorted, lowerQuantile);
            const qHigh = computeQuantile(sorted, 1 - lowerQuantile);

            const hitRange = val >= qLow - 1e-4 && val <= qHigh + 1e-4;
            if (hitRange) {
              walkForwardRangeHits += 1;
            }

            if (predState === st) {
              const residual = val - rawMedian;
              const nextBias = biasByState[st] * 0.88 + residual * 0.12;
              const span = Math.max(0.1, qHigh - qLow);
              biasByState[st] = Math.max(-span * 0.35, Math.min(span * 0.35, nextBias));

              if (!hitRange) {
                lowerQuantile = Math.max(0.1, lowerQuantile - 0.01);
              } else {
                lowerQuantile = Math.min(0.28, lowerQuantile + 0.004);
              }
            }
          }

          const lPareto = brierLoss(experts.paretoRtp, st);
          const lM1 = brierLoss(experts.markov1, st);
          const lB2 = brierLoss(experts.bigram2, st);
          const lT3 = brierLoss(experts.trigram3, st);
          const lSG = brierLoss(experts.streakGap, st);

          weights = normalizeWeights({
            paretoRtp: Math.max(0.05, weights.paretoRtp * Math.exp(-learningRate * lPareto)),
            markov1: Math.max(0.05, weights.markov1 * Math.exp(-learningRate * lM1)),
            bigram2: Math.max(0.05, weights.bigram2 * Math.exp(-learningRate * lB2)),
            trigram3: Math.max(0.05, weights.trigram3 * Math.exp(-learningRate * lT3)),
            streakGap: Math.max(0.05, weights.streakGap * Math.exp(-learningRate * lSG)),
          });
        }
        globalIdx += 1;

        // Now record the real transition into online tables
        tables.markov1[s1][st] += 1;
        tables.valuesByMarkov1[s1][st].push(val);

        if (s2) {
          const biKey = `${s2}>${s1}`;
          const existing = tables.bigram2.get(biKey) ?? emptyCounts();
          existing[st] += 1;
          tables.bigram2.set(biKey, existing);
        }

        if (s3 && s2) {
          const triKey = `${s3}>${s2}>${s1}`;
          const existing = tables.trigram3.get(triKey) ?? emptyCounts();
          existing[st] += 1;
          tables.trigram3.set(triKey, existing);

          const valBucket = tables.valuesByTrigram.get(triKey) ?? {
            Low: [],
            Medium: [],
            High: [],
          };
          valBucket[st].push(val);
          tables.valuesByTrigram.set(triKey, valBucket);
        }

        const sgKey = streakGapBucket(lowStreak, roundsSinceHigh);
        const sgExisting = tables.streakGap.get(sgKey) ?? emptyCounts();
        sgExisting[st] += 1;
        tables.streakGap.set(sgKey, sgExisting);
      }

      // Update overall counts and streak/gap trackers
      tables.overallCounts[st] += 1;
      tables.totalSeen += 1;
      tables.valuesByState[st].push(val);

      if (st === 'Low') {
        lowStreak += 1;
      } else {
        lowStreak = 0;
      }
      if (st === 'High') {
        roundsSinceHigh = 0;
      } else {
        roundsSinceHigh += 1;
      }
    }
  }

  // Incorporate live manual/auto verification log feedback into range calibration
  for (const v of store.verifications.slice(0, 15)) {
    if (v.stateHit) {
      if (!v.rangeHit) {
        lowerQuantile = Math.max(0.12, lowerQuantile - 0.012);
      } else {
        lowerQuantile = Math.min(0.32, lowerQuantile + 0.006);
      }
    }
  }

  const calibration: CalibrationState = {
    weights,
    biasByState,
    lowerQuantile,
    walkForwardSteps,
    walkForwardStateHits,
    walkForwardRangeHits,
  };

  if (activeValues.length < 2) {
    return {
      prediction: null,
      calibration,
      backgroundRoundCount,
      segmentCount: store.segments.length,
    };
  }

  // Generate final adaptive prediction for the next round after `activeValues`
  const activeStates = activeValues.map((v) => classifyValue(v, thresholds));
  const n = activeStates.length;
  const s1 = activeStates[n - 1];
  const s2 = n >= 2 ? activeStates[n - 2] : null;
  const s3 = n >= 3 ? activeStates[n - 3] : null;

  let curLowStreak = 0;
  for (let i = n - 1; i >= 0; i--) {
    if (activeStates[i] === 'Low') curLowStreak += 1;
    else break;
  }
  let curRoundsSinceHigh = 0;
  for (let i = n - 1; i >= 0; i--) {
    if (activeStates[i] === 'High') break;
    curRoundsSinceHigh += 1;
  }

  const experts = getExpertDistributions(
    tables,
    thresholds,
    s1,
    s2,
    s3,
    curLowStreak,
    curRoundsSinceHigh
  );
  const finalProbs = combineExperts(experts, weights);

  const triKey = s3 && s2 ? `${s3}>${s2}>${s1}` : '';
  const triValBuckets = triKey ? tables.valuesByTrigram.get(triKey) : undefined;
  const triCounts = triKey ? tables.trigram3.get(triKey) : undefined;
  const totalTriMatches = triCounts
    ? triCounts.Low + triCounts.Medium + triCounts.High
    : 0;
  const totalMarkovTransitions =
    tables.markov1[s1].Low + tables.markov1[s1].Medium + tables.markov1[s1].High;

  const scenarios = {} as Record<StateCategory, StateEstimateScenario>;
  for (const s of STATE_ORDER) {
    const triSamples = triValBuckets ? triValBuckets[s] : [];
    const m1Samples = tables.valuesByMarkov1[s1][s];
    const allSamples = tables.valuesByState[s];

    const chosen =
      triSamples.length >= 3
        ? triSamples
        : m1Samples.length >= 3
          ? m1Samples
          : allSamples;

    if (chosen.length === 0) {
      scenarios[s] = {
        state: s,
        probability: finalProbs[s] * 100,
        pointEstimate: null,
        rangeLow: null,
        rangeHigh: null,
        sampleCount: 0,
      };
      continue;
    }

    const sorted = [...chosen].sort((a, b) => a - b);
    const minObs = sorted[0];
    const maxObs = sorted[sorted.length - 1];
    const rawMedian = computeQuantile(sorted, 0.5) + biasByState[s];
    const pointEstimate = clampToCategory(
      rawMedian,
      s,
      thresholds,
      minObs,
      maxObs
    );
    const rangeLow =
      sorted.length <= 2
        ? minObs
        : computeQuantile(sorted, lowerQuantile);
    const rangeHigh =
      sorted.length <= 2
        ? maxObs
        : computeQuantile(sorted, 1 - lowerQuantile);

    scenarios[s] = {
      state: s,
      probability: finalProbs[s] * 100,
      pointEstimate,
      rangeLow: Math.min(rangeLow, pointEstimate),
      rangeHigh: Math.max(rangeHigh, pointEstimate),
      sampleCount: chosen.length,
    };
  }

  // Compute exact mixture CDF quantiles across Low, Medium, and High weighted by
  // finalProbs so Method 2 is not trapped in Low (< 1.50x) when Medium + High > 50%.
  const stateSorted: Record<StateCategory, number[]> = {
    Low: [],
    Medium: [],
    High: [],
  };
  for (const s of STATE_ORDER) {
    const triSamples = triValBuckets ? triValBuckets[s] : [];
    const m1Samples = tables.valuesByMarkov1[s1][s];
    const allSamples = tables.valuesByState[s];
    const chosen =
      triSamples.length >= 3
        ? triSamples
        : m1Samples.length >= 3
          ? m1Samples
          : allSamples;
    const bounded = chosen.length > 100 ? chosen.slice(-100) : chosen;
    stateSorted[s] = [...bounded].sort((a, b) => a - b);
  }

  const evalStateMixtureQuantile = (q: number): number | null => {
    const pL = Math.max(0, finalProbs.Low);
    const pM = Math.max(0, finalProbs.Medium);
    const pH = Math.max(0, finalProbs.High);
    const totalP = pL + pM + pH || 1;
    const nL = pL / totalP;
    const nM = pM / totalP;
    const nH = pH / totalP;
    const cq = Math.max(0.01, Math.min(0.99, q));

    const stateDefault = (s: StateCategory, u: number): number => {
      if (s === 'Low') return 1.0 + u * Math.max(0.1, thresholds.lowMax - 1.0);
      if (s === 'Medium') {
        return (
          thresholds.lowMax +
          u * Math.max(0.2, thresholds.highMin - thresholds.lowMax)
        );
      }
      return thresholds.highMin / Math.max(0.12, 1 - u * 0.85);
    };

    const pick = (s: StateCategory, u: number): number => {
      const arr = stateSorted[s];
      if (arr.length === 0) return stateDefault(s, u);
      return computeQuantile(arr, u);
    };

    if (cq <= nL && nL > 0) return pick('Low', cq / nL);
    if (cq <= nL + nM && nM > 0) return pick('Medium', (cq - nL) / nM);
    return pick('High', nH > 0 ? (cq - nL - nM) / nH : 0.5);
  };

  const fallbackVal = activeValues[n - 1];
  const pointEstimate = Math.max(
    1.0,
    evalStateMixtureQuantile(0.5) ?? fallbackVal
  );
  const rangeLow = Math.max(
    1.0,
    Math.min(pointEstimate, evalStateMixtureQuantile(lowerQuantile) ?? pointEstimate)
  );
  const rangeHigh = Math.max(
    pointEstimate,
    evalStateMixtureQuantile(1 - lowerQuantile) ?? pointEstimate
  );
  const predictedState: StateCategory = classifyValue(pointEstimate, thresholds);
  const top = scenarios[predictedState];

  const allArchiveValues = trainingSegments.flat();
  const expertInsights = computeExpertInsights(
    allArchiveValues,
    activeValues,
    thresholds
  );

  const numberRationale = `${tables.totalSeen.toLocaleString()} rounds · ${totalTriMatches} 3-gram matches · ${totalMarkovTransitions} transitions after ${s1}`;

  // Compute recent miss ratio so range calibration adapts honestly after misses
  const recentVerifications = store.verifications.slice(0, 12);
  const recentRangeMissRate =
    recentVerifications.length >= 2
      ? recentVerifications.filter((v) => !v.rangeHit).length /
        recentVerifications.length
      : 0.45;

  const threeMethods = computeThreeMethodAnalysis(
    trainingSegments,
    activeValues,
    {
      pointEstimate,
      rangeLow,
      rangeHigh,
      confidence: top.probability,
      walkForwardSteps,
      walkForwardStateHits,
      walkForwardRangeHits,
      rationale: numberRationale,
      recentRangeMissRate,
    }
  );

  const allArchiveTimestamps = trainingTimestamps.flat();
  const hasRealActiveTs =
    Array.isArray(savedTimestamps?.activeTimestamps) &&
    savedTimestamps!.activeTimestamps!.length === activeValues.length;
  const activeTimestamps = hasRealActiveTs
    ? savedTimestamps!.activeTimestamps!
    : allArchiveTimestamps.length >= activeValues.length
      ? allArchiveTimestamps.slice(-activeValues.length)
      : buildBackfilledTimestamps(activeValues, Date.now());
  const alignedArchiveTimestamps =
    hasRealActiveTs && allArchiveTimestamps.length >= activeValues.length
      ? [
          ...allArchiveTimestamps.slice(
            0,
            allArchiveTimestamps.length - activeValues.length
          ),
          ...activeTimestamps,
        ]
      : allArchiveTimestamps;
  const colorRhythm = computeColorRhythmForecast(
    allArchiveValues,
    activeValues,
    alignedArchiveTimestamps,
    activeTimestamps,
    savedTimestamps?.pinkTimestamps
  );
  const closestBase = computeClosestRangeForecast({
    allArchiveValues,
    activeValues,
    anchorPoint: colorRhythm.pointEstimate,
    verifications: store.verifications,
  });

  const dynamicClosest = {
    ...closestBase,
    primaryLow: colorRhythm.rangeLow,
    primaryHigh: colorRhythm.rangeHigh,
    primaryWidth: Number(
      Math.max(0.05, colorRhythm.rangeHigh - colorRhythm.rangeLow).toFixed(2)
    ),
    primaryCoveragePct: colorRhythm.patternStrengthPct,
    tightCore: {
      ...closestBase.tightCore,
      low: colorRhythm.tightCoreLow,
      high: colorRhythm.tightCoreHigh,
      width: Number(
        Math.max(0.05, colorRhythm.tightCoreHigh - colorRhythm.tightCoreLow).toFixed(2)
      ),
    },
    closestBand: {
      ...closestBase.closestBand,
      low: colorRhythm.rangeLow,
      high: colorRhythm.rangeHigh,
      width: Number(
        Math.max(0.05, colorRhythm.rangeHigh - colorRhythm.rangeLow).toFixed(2)
      ),
      calibratedHitProbPct: colorRhythm.patternStrengthPct,
    },
    wideSafety: {
      ...closestBase.wideSafety,
      low: colorRhythm.wideSafeLow,
      high: colorRhythm.wideSafeHigh,
      width: Number(
        Math.max(0.05, colorRhythm.wideSafeHigh - colorRhythm.wideSafeLow).toFixed(2)
      ),
    },
  };

  const bestColor = colorRhythm.predictedColor;
  const calibratedPoint = colorRhythm.pointEstimate;
  const bestState = classifyValue(calibratedPoint, thresholds);
  const basisSummary = `${colorRhythm.patternTitle} · ${colorRhythm.patternDetail}`;

  return {
    prediction: {
      nextRoundNumber: n + 1,
      lastValue: activeValues[n - 1],
      lastState: s1,
      predictedState: bestState,
      predictedColor: bestColor,
      pointEstimate: calibratedPoint,
      rangeLow: colorRhythm.rangeLow,
      rangeHigh: colorRhythm.rangeHigh,
      confidence: colorRhythm.patternStrengthPct,
      scenarios,
      basisSummary,
      threeGramMatches: totalTriMatches,
      markovTransitions: totalMarkovTransitions,
      expertInsights,
      threeMethods: {
        ...threeMethods,
        bestColor,
        bestPointEstimate: calibratedPoint,
        bestRangeLow: colorRhythm.rangeLow,
        bestRangeHigh: colorRhythm.rangeHigh,
        colorSummary: {
          ...threeMethods.colorSummary,
          colorProbs: colorRhythm.colorProbs,
        },
      },
      closestRange: dynamicClosest,
      colorRhythm,
    },
    calibration,
    backgroundRoundCount: tables.totalSeen,
    segmentCount: store.segments.length,
  };
}

import { StoredRoundRow } from '../sqliteDb';

export type SampleWindowOption = 50 | 100 | 500 | 1000 | 'all';

export interface DataQualityAudit {
  totalRawInputs: number;
  validCount: number;
  invalidCount: number;
  consecutiveDuplicateCount: number;
  repeatedBlockCount: number;
  missingRoundGaps: number;
  sampleQualityGrade: 'Insufficient' | 'Low' | 'Moderate' | 'Strong';
  warnings: string[];
}

export interface ThresholdFrequencyStats {
  threshold: number;
  countAbove: number;
  total: number;
  rate: number;
  longTermRate: number;
  recentVsLongTermDelta: number;
  recentVsLongTermZ: number | null;
  currentStreakBelow: number;
  maxStreakBelow: number;
  maxStreakAbove: number;
  /** P(M_t >= T | M_{t-1} < T) */
  condProbAfterBelow: number | null;
  condCountAfterBelow: number;
  /** P(M_t >= T | M_{t-1} >= T) */
  condProbAfterAbove: number | null;
  condCountAfterAbove: number;
}

export interface HistogramBin {
  label: string;
  min: number;
  max: number | null;
  count: number;
  pct: number;
}

export interface RollingWindowPoint {
  roundIndex: number;
  sma5: number;
  sma20: number;
  rollingAbove2xPct: number;
}

export interface HistoricalAnalysisReport {
  windowRequested: SampleWindowOption;
  windowUsedCount: number;
  totalValidCount: number;
  mean: number;
  geometricMean: number;
  median: number;
  min: number;
  max: number;
  stdDevLog: number;
  sma5Latest: number | null;
  sma20Latest: number | null;
  thresholds: ThresholdFrequencyStats[];
  histogram: HistogramBin[];
  rollingTail: RollingWindowPoint[];
  dataQuality: DataQualityAudit;
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const pos = (sorted.length - 1) * Math.max(0, Math.min(1, q));
  const lo = Math.floor(pos);
  const hi = Math.min(sorted.length - 1, lo + 1);
  return sorted[lo] + (pos - lo) * (sorted[hi] - sorted[lo]);
}

/**
 * Audits raw multiplier arrays and optional SQLite metadata for invalid entries,
 * repeated blocks, consecutive exact duplicates, and missing sequence gaps.
 */
export function auditDataQuality(
  rawValues: number[],
  sqliteRows?: StoredRoundRow[]
): DataQualityAudit {
  let validCount = 0;
  let invalidCount = 0;
  const clean: number[] = [];

  for (const v of rawValues) {
    if (typeof v === 'number' && Number.isFinite(v) && v >= 1.0 && v <= 1000000) {
      validCount += 1;
      clean.push(v);
    } else {
      invalidCount += 1;
    }
  }

  let consecutiveDuplicateCount = 0;
  for (let i = 1; i < clean.length; i++) {
    // 1.00x repeats naturally ~3% of the time, so only flag exact non-1.00x repeats as suspicious duplicates
    if (clean[i] > 1.0 && Math.abs(clean[i] - clean[i - 1]) < 1e-6) {
      consecutiveDuplicateCount += 1;
    }
  }

  // Detect repeated 4-element contiguous blocks (typical double-screenshot import error)
  let repeatedBlockCount = 0;
  if (clean.length >= 8) {
    const seenBlocks = new Set<string>();
    for (let i = 0; i <= clean.length - 4; i++) {
      const key = `${clean[i].toFixed(2)}|${clean[i + 1].toFixed(2)}|${clean[i + 2].toFixed(2)}|${clean[i + 3].toFixed(2)}`;
      if (seenBlocks.has(key)) {
        repeatedBlockCount += 1;
      } else {
        seenBlocks.add(key);
      }
    }
  }

  // Detect missing round sequence gaps when SQLite seqOrder metadata is available
  let missingRoundGaps = 0;
  if (sqliteRows && sqliteRows.length >= 2) {
    for (let i = 1; i < sqliteRows.length; i++) {
      const diff = sqliteRows[i].seqOrder - sqliteRows[i - 1].seqOrder;
      if (diff > 1) {
        missingRoundGaps += diff - 1;
      }
    }
  }

  const warnings: string[] = [];
  if (invalidCount > 0) {
    warnings.push(
      `${invalidCount} invalid or out-of-range value(s) (< 1.00x or non-numeric) were excluded from calculations.`
    );
  }
  if (repeatedBlockCount > 0) {
    warnings.push(
      `Detected ${repeatedBlockCount} repeated 4-round sequence block(s) — check for overlapping duplicate imports.`
    );
  }
  if (consecutiveDuplicateCount > Math.max(2, clean.length * 0.03)) {
    warnings.push(
      `Elevated consecutive identical multipliers (${consecutiveDuplicateCount}) — verify no double-logged rounds.`
    );
  }
  if (missingRoundGaps > 0) {
    warnings.push(
      `Detected ${missingRoundGaps} missing round gap(s) in stored sequence indices (rounds deleted or skipped).`
    );
  }

  const sampleQualityGrade: DataQualityAudit['sampleQualityGrade'] =
    validCount < 30
      ? 'Insufficient'
      : validCount < 100
        ? 'Low'
        : validCount < 500
          ? 'Moderate'
          : 'Strong';

  if (validCount < 50) {
    warnings.push(
      `Sample size (${validCount}) is small — statistical tests and historical proportions have wide uncertainty.`
    );
  }

  return {
    totalRawInputs: rawValues.length,
    validCount,
    invalidCount,
    consecutiveDuplicateCount,
    repeatedBlockCount,
    missingRoundGaps,
    sampleQualityGrade,
    warnings,
  };
}

/**
 * Module 2: Historical Sequence Analyzer.
 * Supports configurable sample windows (50, 100, 500, 1000, all) and compares
 * recent window statistics against full long-term history.
 */
export function analyzeHistoricalSequence(
  rawValues: number[],
  thresholds: number[],
  windowOption: SampleWindowOption = 'all',
  sqliteRows?: StoredRoundRow[]
): HistoricalAnalysisReport {
  const dataQuality = auditDataQuality(rawValues, sqliteRows);
  const allValid = rawValues.filter(
    (v) => typeof v === 'number' && Number.isFinite(v) && v >= 1.0 && v <= 1000000
  );

  const windowSlice =
    windowOption === 'all'
      ? allValid
      : allValid.slice(-Math.min(windowOption, allValid.length));

  const n = windowSlice.length;
  const sorted = [...windowSlice].sort((a, b) => a - b);

  let sum = 0;
  let logSum = 0;
  for (const v of windowSlice) {
    sum += v;
    logSum += Math.log(v);
  }
  const mean = n > 0 ? sum / n : 0;
  const meanLog = n > 0 ? logSum / n : 0;
  const geometricMean = n > 0 ? Math.exp(meanLog) : 0;
  let logVarSum = 0;
  for (const v of windowSlice) {
    const d = Math.log(v) - meanLog;
    logVarSum += d * d;
  }
  const stdDevLog = n > 1 ? Math.sqrt(logVarSum / (n - 1)) : 0;

  const avgLast = (k: number): number | null => {
    if (n < k) return null;
    let s = 0;
    for (let i = n - k; i < n; i++) s += windowSlice[i];
    return s / k;
  };

  const uniqueThresholds = Array.from(
    new Set(
      thresholds
        .filter((t) => Number.isFinite(t) && t >= 1.01)
        .map((t) => Number(t.toFixed(2)))
    )
  ).sort((a, b) => a - b);

  const thresholdStats: ThresholdFrequencyStats[] = uniqueThresholds.map((t) => {
    let countAbove = 0;
    let curBelow = 0;
    let maxBelow = 0;
    let curAbove = 0;
    let maxAbove = 0;

    let afterBelowTotal = 0;
    let afterBelowHit = 0;
    let afterAboveTotal = 0;
    let afterAboveHit = 0;

    for (let i = 0; i < n; i++) {
      const hit = windowSlice[i] >= t;
      if (hit) {
        countAbove += 1;
        curAbove += 1;
        if (curAbove > maxAbove) maxAbove = curAbove;
        curBelow = 0;
      } else {
        curBelow += 1;
        if (curBelow > maxBelow) maxBelow = curBelow;
        curAbove = 0;
      }

      if (i >= 1) {
        const prevHit = windowSlice[i - 1] >= t;
        if (prevHit) {
          afterAboveTotal += 1;
          if (hit) afterAboveHit += 1;
        } else {
          afterBelowTotal += 1;
          if (hit) afterBelowHit += 1;
        }
      }
    }

    const rate = n > 0 ? countAbove / n : 0;
    const allCountAbove = allValid.filter((v) => v >= t).length;
    const longTermRate = allValid.length > 0 ? allCountAbove / allValid.length : 0;

    // Compare recent window vs earlier (non-overlapping) long-term rounds when possible
    let zScore: number | null = null;
    const earlierCount = allValid.length - n;
    if (n >= 15 && earlierCount >= 15) {
      const earlierHits = allCountAbove - countAbove;
      const pEarlier = earlierHits / earlierCount;
      const pooled = allCountAbove / allValid.length;
      const se = Math.sqrt(
        pooled * (1 - pooled) * (1 / n + 1 / earlierCount)
      );
      if (se > 1e-9) {
        zScore = (rate - pEarlier) / se;
      }
    }

    return {
      threshold: t,
      countAbove,
      total: n,
      rate,
      longTermRate,
      recentVsLongTermDelta: rate - longTermRate,
      recentVsLongTermZ: zScore,
      currentStreakBelow: curBelow,
      maxStreakBelow: maxBelow,
      maxStreakAbove: maxAbove,
      condProbAfterBelow:
        afterBelowTotal > 0 ? afterBelowHit / afterBelowTotal : null,
      condCountAfterBelow: afterBelowTotal,
      condProbAfterAbove:
        afterAboveTotal > 0 ? afterAboveHit / afterAboveTotal : null,
      condCountAfterAbove: afterAboveTotal,
    };
  });

  const binDefs: Array<{ label: string; min: number; max: number | null }> = [
    { label: '1.00x – 1.49x', min: 1.0, max: 1.5 },
    { label: '1.50x – 1.99x', min: 1.5, max: 2.0 },
    { label: '2.00x – 2.99x', min: 2.0, max: 3.0 },
    { label: '3.00x – 4.99x', min: 3.0, max: 5.0 },
    { label: '5.00x – 9.99x', min: 5.0, max: 10.0 },
    { label: '10.00x+', min: 10.0, max: null },
  ];

  const histogram: HistogramBin[] = binDefs.map((b) => {
    const count = windowSlice.filter(
      (v) => v >= b.min && (b.max === null || v < b.max)
    ).length;
    return {
      ...b,
      count,
      pct: n > 0 ? (count / n) * 100 : 0,
    };
  });

  // Compact rolling trajectory for last 30 rounds
  const rollingTail: RollingWindowPoint[] = [];
  const startIdx = Math.max(0, n - 30);
  for (let i = startIdx; i < n; i++) {
    const slice5 = windowSlice.slice(Math.max(0, i - 4), i + 1);
    const slice20 = windowSlice.slice(Math.max(0, i - 19), i + 1);
    const sma5 = slice5.reduce((a, b) => a + b, 0) / slice5.length;
    const sma20 = slice20.reduce((a, b) => a + b, 0) / slice20.length;
    const above2 =
      (slice20.filter((v) => v >= 2.0).length / slice20.length) * 100;
    rollingTail.push({
      roundIndex: i + 1,
      sma5,
      sma20,
      rollingAbove2xPct: above2,
    });
  }

  return {
    windowRequested: windowOption,
    windowUsedCount: n,
    totalValidCount: allValid.length,
    mean,
    geometricMean,
    median: quantile(sorted, 0.5),
    min: sorted[0] ?? 0,
    max: sorted[sorted.length - 1] ?? 0,
    stdDevLog,
    sma5Latest: avgLast(5),
    sma20Latest: avgLast(20),
    thresholds: thresholdStats,
    histogram,
    rollingTail,
    dataQuality,
  };
}

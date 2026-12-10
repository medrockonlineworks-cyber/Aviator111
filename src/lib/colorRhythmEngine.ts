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
}

type BinaryColor = 'Blue' | 'High'; // Blue (<2x) vs Purple/Pink (>=2x)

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
      // Allow 1 minor slip in last 6–8 rounds if strong alternating rhythm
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
    // Check if tail matches a 2-2 paired pattern: x[i] === x[i-4] AND pairs are distinct (x[i] !== x[i-2])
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

    // Must actually contain at least one doubled pair (BB or PP) so pure B-P alternation doesn't trigger Period-4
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
    // Reject all-same constant sequences (handled by Series detector)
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

  // Prefer strongest accuracy & clearest rhythm (alternating/paired-wave get slight priority over higher periods)
  candidates.sort((a, b) => {
    const bonusA = a.kind === 'alternating' || a.kind === 'paired-wave' ? 0.08 : 0;
    const bonusB = b.kind === 'alternating' || b.kind === 'paired-wave' ? 0.08 : 0;
    const scoreA = a.accuracy + Math.min(0.25, a.matches * 0.04) + bonusA;
    const scoreB = b.accuracy + Math.min(0.25, b.matches * 0.04) + bonusB;
    return scoreB - scoreA;
  });

  return candidates[0];
}

/**
 * Variable-order exact color suffix matcher (5-gram down to 2-gram) across the
 * user's full historical archive. Returns exact empirical next-color counts and
 * the exact numeric multipliers that followed that color sequence.
 */
function findLongestColorNGram(
  allColors: AviatorColor[],
  allValues: number[],
  activeColors: AviatorColor[]
): {
  length: number;
  matches: number;
  counts: Record<AviatorColor, number>;
  nextValues: Record<AviatorColor, number[]>;
} {
  const emptyCounts = (): Record<AviatorColor, number> => ({
    Blue: 0,
    Purple: 0,
    Pink: 0,
  });
  const emptyVals = (): Record<AviatorColor, number[]> => ({
    Blue: [],
    Purple: [],
    Pink: [],
  });

  const maxOrder = Math.min(5, activeColors.length);
  for (let order = maxOrder; order >= 2; order--) {
    const pattern = activeColors.slice(-order);
    const counts = emptyCounts();
    const nextValues = emptyVals();
    let total = 0;

    // Exclude the very last index so we only look at completed transitions
    for (let i = 0; i < allColors.length - order; i++) {
      let ok = true;
      for (let j = 0; j < order; j++) {
        if (allColors[i + j] !== pattern[j]) {
          ok = false;
          break;
        }
      }
      if (ok) {
        const nextCol = allColors[i + order];
        const nextVal = allValues[i + order];
        counts[nextCol] += 1;
        nextValues[nextCol].push(nextVal);
        total += 1;
      }
    }

    // Require at least 2 matches for 4/5-gram, or 1+ for 2/3-gram
    if ((order >= 4 && total >= 2) || (order <= 3 && total >= 2)) {
      return { length: order, matches: total, counts, nextValues };
    }
  }

  return {
    length: 0,
    matches: 0,
    counts: emptyCounts(),
    nextValues: emptyVals(),
  };
}

/**
 * Expert Color-Rhythm & Pattern Recognition Engine.
 *
 * Reads live color structures (Alternating B/P, Paired Waves PP/BB, Blue Series,
 * Purple Series, Pink Cadence/Clusters, and Exact Variable-Order Color N-Grams)
 * to produce a responsive, non-predetermined Color Forecast + Dynamic Numeric
 * Center Estimate + Dynamic Closest/Tight/Wide Ranges.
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
  const sourceValues = cleanArchive.length >= cleanActive.length ? cleanArchive : cleanActive;
  const allColors = sourceValues.map(classifyAviatorColor);
  const activeColors = cleanActive.map(classifyAviatorColor);
  const n = activeColors.length;

  const paretoPrior = getParetoColorProbs(AVIATOR_RTP);
  const valuesByColor: Record<AviatorColor, number[]> = {
    Blue: [],
    Purple: [],
    Pink: [],
  };
  for (let i = 0; i < sourceValues.length; i++) {
    valuesByColor[allColors[i]].push(sourceValues[i]);
  }

  // Fallback for tiny sequences (< 2 rounds)
  if (n < 2) {
    return {
      patternType: 'balanced',
      patternTitle: 'Building Pattern History',
      patternDetail: 'Add more rounds to detect alternating, paired, streak, or Pink patterns.',
      colorProbs: {
        Blue: paretoPrior.Blue * 100,
        Purple: paretoPrior.Purple * 100,
        Pink: paretoPrior.Pink * 100,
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
    };
  }

  // 1. Track Current Color Streak (Blue series, Purple series, or Pink)
  const lastColor = activeColors[n - 1];
  let streakLength = 0;
  for (let i = n - 1; i >= 0; i--) {
    if (activeColors[i] === lastColor) streakLength += 1;
    else break;
  }

  // Also track Purple+Pink (>= 2x) hot series vs Blue (< 2x) cold series
  const lastBin = toBinary(lastColor);
  let binaryStreakLen = 0;
  for (let i = n - 1; i >= 0; i--) {
    if (toBinary(activeColors[i]) === lastBin) binaryStreakLen += 1;
    else break;
  }

  // 2. Track Pink Cadence, Average Spacing, and Cluster Rate
  let roundsSincePink = 0;
  for (let i = n - 1; i >= 0; i--) {
    if (activeColors[i] === 'Pink') break;
    roundsSincePink += 1;
  }
  const pinkIndices: number[] = [];
  for (let i = 0; i < allColors.length; i++) {
    if (allColors[i] === 'Pink') pinkIndices.push(i);
  }
  const pinkGaps: number[] = [];
  let pinkClusterHits = 0;
  let pinkClusterOpps = 0;
  for (let i = 1; i < pinkIndices.length; i++) {
    const gap = pinkIndices[i] - pinkIndices[i - 1];
    pinkGaps.push(gap);
  }
  for (let i = 0; i < allColors.length - 1; i++) {
    // Check if Pink occurred within last 3 rounds
    const nearPink =
      allColors[i] === 'Pink' ||
      (i >= 1 && allColors[i - 1] === 'Pink') ||
      (i >= 2 && allColors[i - 2] === 'Pink');
    if (nearPink) {
      pinkClusterOpps += 1;
      if (allColors[i + 1] === 'Pink') pinkClusterHits += 1;
    }
  }
  const avgPinkGap =
    pinkGaps.length > 0
      ? pinkGaps.reduce((s, g) => s + g, 0) / pinkGaps.length
      : null;
  const referencePinkGap = avgPinkGap ?? 10.3;
  const pinkClusterRate =
    pinkClusterOpps >= 4
      ? (pinkClusterHits + 0.4) / (pinkClusterOpps + 4)
      : paretoPrior.Pink;

  const isRecentPinkCluster =
    roundsSincePink >= 1 && roundsSincePink <= 3 && pinkClusterRate >= 0.16;
  const pinkWatchLevel: ColorRhythmForecast['pinkWatchLevel'] =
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

  // 3. Recent Local Regime Frequencies (last 16 rounds)
  const recent16 = activeColors.slice(-Math.min(16, n));
  const recentCounts: Record<AviatorColor, number> = {
    Blue: 0,
    Purple: 0,
    Pink: 0,
  };
  for (const c of recent16) recentCounts[c] += 1;
  const recentDist: Record<AviatorColor, number> = {
    Blue: (recentCounts.Blue + paretoPrior.Blue * 4) / (recent16.length + 4),
    Purple: (recentCounts.Purple + paretoPrior.Purple * 4) / (recent16.length + 4),
    Pink: (recentCounts.Pink + paretoPrior.Pink * 4) / (recent16.length + 4),
  };

  // 4. Historical Empirical Streak Continuation vs Flip Rate
  let sameStreakContinue = 0;
  let sameStreakTotal = 0;
  const streakNextColorCounts: Record<AviatorColor, number> = {
    Blue: 0,
    Purple: 0,
    Pink: 0,
  };
  let runBin: BinaryColor = toBinary(allColors[0]);
  let runLen = 1;
  for (let i = 1; i < allColors.length; i++) {
    const curBin = toBinary(allColors[i]);
    if (runBin === lastBin && runLen === Math.min(binaryStreakLen, 4)) {
      sameStreakTotal += 1;
      if (curBin === lastBin) sameStreakContinue += 1;
      streakNextColorCounts[allColors[i]] += 1;
    }
    if (curBin === runBin) runLen += 1;
    else {
      runBin = curBin;
      runLen = 1;
    }
  }

  // 5. Detect Repeating Visual Rhythm (Alternating B-P, Paired Wave PP-BB, Cycles)
  const periodicMatch = detectPeriodicRhythm(activeColors);

  // 6. Exact Variable-Order Color N-Gram Match (2-gram to 5-gram)
  const ngram = findLongestColorNGram(allColors, sourceValues, activeColors);

  // 7. Combine Signals Like an Experienced Pattern Reader (Responsive, Not Frozen!)
  // Start from recent regime blended with theoretical prior
  let pBlue = recentDist.Blue * 0.55 + paretoPrior.Blue * 0.45;
  let pPurple = recentDist.Purple * 0.55 + paretoPrior.Purple * 0.45;
  let pPink = recentDist.Pink * 0.55 + paretoPrior.Pink * 0.45;

  // Apply Exact Color N-Gram signal when observed in user's history
  if (ngram.matches >= 2) {
    const ngWeight = Math.min(0.45, 0.18 + ngram.matches * 0.05);
    const ngB = (ngram.counts.Blue + paretoPrior.Blue * 1.5) / (ngram.matches + 1.5);
    const ngP =
      (ngram.counts.Purple + paretoPrior.Purple * 1.5) / (ngram.matches + 1.5);
    const ngK = (ngram.counts.Pink + paretoPrior.Pink * 1.5) / (ngram.matches + 1.5);
    pBlue = pBlue * (1 - ngWeight) + ngB * ngWeight;
    pPurple = pPurple * (1 - ngWeight) + ngP * ngWeight;
    pPink = pPink * (1 - ngWeight) + ngK * ngWeight;
  }

  // Apply Historical Streak Continuation/Reversal Behavior when streak >= 2
  if (sameStreakTotal >= 3 && binaryStreakLen >= 2) {
    const stW = Math.min(0.32, 0.14 + sameStreakTotal * 0.025);
    const stB =
      (streakNextColorCounts.Blue + paretoPrior.Blue * 1.5) / (sameStreakTotal + 1.5);
    const stP =
      (streakNextColorCounts.Purple + paretoPrior.Purple * 1.5) /
      (sameStreakTotal + 1.5);
    const stK =
      (streakNextColorCounts.Pink + paretoPrior.Pink * 1.5) / (sameStreakTotal + 1.5);
    pBlue = pBlue * (1 - stW) + stB * stW;
    pPurple = pPurple * (1 - stW) + stP * stW;
    pPink = pPink * (1 - stW) + stK * stW;
  }

  // Apply Active Visual Rhythm Signal (Alternating B-P, Paired PP-BB, Periodic Cycles)
  if (periodicMatch) {
    // Stronger rhythm match => stronger directional shift toward the next color in the cycle
    const rhythmBoost = Math.min(
      0.32,
      0.16 + (periodicMatch.accuracy - 0.75) * 0.4 + Math.min(0.08, periodicMatch.matches * 0.015)
    );
    if (periodicMatch.expectedBinary === 'Blue') {
      pBlue += rhythmBoost;
      pPurple = Math.max(0.06, pPurple - rhythmBoost * 0.82);
      pPink = Math.max(0.03, pPink - rhythmBoost * 0.18);
    } else {
      // Expected Purple/Pink (>= 2x)
      pPurple += rhythmBoost * 0.82;
      pPink += rhythmBoost * 0.18;
      pBlue = Math.max(0.08, pBlue - rhythmBoost);
    }
  } else if (binaryStreakLen >= 3) {
    // Active Series of Blue or Series of Purple without an alternating/paired motif
    const histContinueRate =
      sameStreakTotal >= 3 ? sameStreakContinue / sameStreakTotal : 0.48;
    const seriesShift = Math.min(0.22, 0.08 + (binaryStreakLen - 2) * 0.04);

    if (lastBin === 'High') {
      // Series of Purple/Pink active
      if (histContinueRate >= 0.46) {
        // Momentum continuation in Purple series
        pPurple += seriesShift * 0.8;
        pPink += seriesShift * 0.2;
        pBlue = Math.max(0.14, pBlue - seriesShift);
      } else {
        // Historical series tends to snap back to Blue after this length
        pBlue += seriesShift;
        pPurple = Math.max(0.12, pPurple - seriesShift * 0.85);
      }
    } else {
      // Series of Blue active
      if (binaryStreakLen >= 4 && histContinueRate < 0.55) {
        // Extended Blue series -> elevated rebound watch toward Purple/Pink
        pPurple += seriesShift * 0.82;
        pPink += seriesShift * 0.18;
        pBlue = Math.max(0.16, pBlue - seriesShift);
      } else if (histContinueRate >= 0.55) {
        // Cold Blue wave persisting
        pBlue += seriesShift * 0.75;
        pPurple = Math.max(0.12, pPurple - seriesShift * 0.65);
      }
    }
  }

  // Apply Pink Cluster / Cadence Watch adjustment
  if (isRecentPinkCluster) {
    const pinkBoost = Math.min(0.16, Math.max(0.05, pinkClusterRate - paretoPrior.Pink + 0.05));
    pPink += pinkBoost;
    pBlue = Math.max(0.1, pBlue - pinkBoost * 0.55);
    pPurple = Math.max(0.1, pPurple - pinkBoost * 0.45);
  } else if (pinkWatchLevel === 'high') {
    const watchBoost = 0.06;
    pPink += watchBoost;
    pBlue = Math.max(0.12, pBlue - watchBoost * 0.6);
    pPurple = Math.max(0.12, pPurple - watchBoost * 0.4);
  }

  // Normalize probabilities cleanly to sum = 1
  const probSum = Math.max(1e-6, pBlue + pPurple + pPink);
  const normDist: Record<AviatorColor, number> = {
    Blue: pBlue / probSum,
    Purple: pPurple / probSum,
    Pink: pPink / probSum,
  };

  // Determine the predicted color fairly (compare Blue vs Purple+Pink so >=2x isn't unfairly split)
  let predictedColor: AviatorColor = 'Blue';
  const highProb = normDist.Purple + normDist.Pink;
  if (normDist.Pink >= 0.34 && normDist.Pink >= normDist.Purple * 0.75) {
    predictedColor = 'Pink';
  } else if (highProb > normDist.Blue) {
    predictedColor = 'Purple';
  } else {
    predictedColor = 'Blue';
  }

  // 8. Build Dynamic, Pattern-Conditioned Numeric Center & 3 Nested Ranges!
  // Select matching historical samples for each color (prioritize exact N-gram followers -> overall color samples)
  const samplesFor = (col: AviatorColor): number[] => {
    if (ngram.nextValues[col].length >= 2) return ngram.nextValues[col];
    return valuesByColor[col];
  };

  // Compute exact dynamic mixture quantile function weighted by LIVE normDist (NOT static Pareto!)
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

  // Primary point estimate tracks the predicted color's live conditional median blended with mixture median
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

  // Stronger directional color conviction -> center & range focus cleanly inside that color zone!
  const focusWeight = Math.max(0.35, Math.min(0.85, (dominantConfidence - 0.45) * 1.8 + 0.4));
  const rawCenter = Math.exp(
    Math.log(predictedColorMedian) * focusWeight +
      Math.log(mixtureMedian) * (1 - focusWeight)
  );
  const pointEstimate = Number(
    clampColorMultiplier(rawCenter, predictedColor).toFixed(2)
  );

  // Build dynamic, non-predetermined Tight Core / Closest / Wide Safe bands centered around the active color forecast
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

    rangeLow = Math.max(1.01, Math.min(tightCoreLow, getColorSamplesQuantile(blueSamples, 'Blue', 0.08)));
    // When Blue conviction is very strong (>62%), keep Closest Range focused tightly inside Blue/low-Purple!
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

    // When Purple conviction is strong (>58%), range starts near 1.70x–2.00x instead of 1.00x!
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
    // Pink (10x+) forecast
    const pinkSamples = samplesFor('Pink');
    const k20 = getColorSamplesQuantile(pinkSamples, 'Pink', 0.2);
    const k70 = getColorSamplesQuantile(pinkSamples, 'Pink', 0.7);
    tightCoreLow = Math.max(8.5, Math.min(pointEstimate - 1.2, k20));
    tightCoreHigh = Math.min(25.0, Math.max(pointEstimate + 2.5, k70));
    rangeLow = Math.max(5.5, Math.min(tightCoreLow, evalLiveMixtureQ(0.35)));
    rangeHigh = Math.min(35.0, Math.max(tightCoreHigh + 2.5, getColorSamplesQuantile(pinkSamples, 'Pink', 0.85)));
    wideSafeLow = Math.max(2.2, evalLiveMixtureQ(0.18));
    wideSafeHigh = Math.min(50.0, rangeHigh * 1.35);
  }

  // Enforce clean monotonic nesting and rounding
  const round2 = (x: number) => Number(x.toFixed(2));
  const fWideLow = round2(Math.max(1.0, wideSafeLow));
  const fCloseLow = round2(Math.max(fWideLow, Math.min(pointEstimate, rangeLow)));
  const fTightLow = round2(Math.max(fCloseLow, Math.min(pointEstimate, tightCoreLow)));
  const fTightHigh = round2(Math.max(pointEstimate, tightCoreHigh));
  const fCloseHigh = round2(Math.max(fTightHigh, rangeHigh));
  const fWideHigh = round2(Math.max(fCloseHigh, wideSafeHigh));

  // 9. Compose Clear, Plain-English Expert Pattern Explanation
  let patternType: DetectedPatternType = 'balanced';
  let patternTitle = 'Mixed Flow · Transition Watch';
  let patternDetail = `Recent 16 rounds: ${recentCounts.Blue} Blue, ${recentCounts.Purple} Purple, ${recentCounts.Pink} Pink.`;

  if (periodicMatch) {
    patternType = periodicMatch.kind;
    if (periodicMatch.kind === 'alternating') {
      patternTitle = `Alternating Rhythm (B ↔ P)`;
      patternDetail = `${periodicMatch.motifLabel} detected — cycle points to ${predictedColor} next.`;
    } else if (periodicMatch.kind === 'paired-wave') {
      patternTitle = `Paired Wave (PP ↔ BB)`;
      patternDetail = `${periodicMatch.motifLabel} detected — paired sequence favors ${predictedColor} next.`;
    } else {
      patternTitle = `${periodicMatch.period}-Step Color Cycle`;
      patternDetail = `${periodicMatch.motifLabel} (${(periodicMatch.accuracy * 100).toFixed(0)}% match) — next phase leans ${predictedColor}.`;
    }
  } else if (isRecentPinkCluster) {
    patternType = 'pink-cluster';
    patternTitle = `Pink Cluster Window`;
    patternDetail = `${pinkWatchNote} — leaning ${predictedColor} with elevated Pink tail.`;
  } else if (binaryStreakLen >= 3) {
    if (lastBin === 'High') {
      patternType = 'purple-series';
      patternTitle = `Purple/High Series (${binaryStreakLen}× in a row)`;
      patternDetail = `${binaryStreakLen} consecutive ≥2.00x rounds — history favors ${predictedColor} next.`;
    } else {
      patternType = 'blue-series';
      patternTitle = `Blue Series (${binaryStreakLen}× in a row)`;
      patternDetail = `${binaryStreakLen} consecutive <2.00x rounds — leaning ${predictedColor} (${
        predictedColor === 'Blue' ? 'cold wave continuing' : 'rebound watch'
      }).`;
    }
  } else if (ngram.matches >= 2) {
    patternType = 'ngram-match';
    const seqStr = activeColors
      .slice(-ngram.length)
      .map(colorShort)
      .join('→');
    patternTitle = `Matched ${ngram.length}-Color Pattern (${seqStr})`;
    patternDetail = `Seen ${ngram.matches}× in your history (Blue ${ngram.counts.Blue}, Purple ${ngram.counts.Purple}, Pink ${ngram.counts.Pink}) → leaning ${predictedColor}.`;
  } else if (pinkWatchLevel === 'high') {
    patternType = 'pink-watch';
    patternTitle = `Pink Watch (${roundsSincePink} rds without Pink)`;
    patternDetail = `${pinkWatchNote} — main call ${predictedColor} with Pink alert.`;
  }

  const maxProb = Math.max(normDist.Blue, normDist.Purple, normDist.Pink);
  const patternStrengthPct = Math.round(
    Math.min(84, Math.max(46, (predictedColor === 'Purple' ? highProb : maxProb) * 100))
  );

  // Sanity check that probabilities sum cleanly to 100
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
    patternType,
    patternTitle,
    patternDetail,
    colorProbs: probsPct,
    predictedColor,
    pointEstimate,
    rangeLow: fCloseLow,
    rangeHigh: fCloseHigh,
    tightCoreLow: fTightLow,
    tightCoreHigh: fTightHigh,
    wideSafeLow: fWideLow,
    wideSafeHigh: fWideHigh,
    roundsSincePink,
    avgPinkGap,
    pinkWatchLevel,
    pinkWatchNote,
    matchedNGramLength: ngram.length,
    matchedNGramCount: ngram.matches,
    streakColor: lastColor,
    streakLength,
    patternStrengthPct,
  };
}

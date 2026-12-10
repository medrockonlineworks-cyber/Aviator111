import {
  SAMPLE_FAIRNESS_VECTOR,
  verifyProvablyFairRound,
} from '../fairness';
import { StoredRoundRow } from '../sqliteDb';
import { runBayesianEngine } from './bayesianEngine';
import { runCombinedPredictionAndBacktest } from './combinedBacktest';
import {
  STANDARD_THRESHOLDS,
  computeFairnessMathSummary,
} from './fairnessMath';
import {
  analyzeHistoricalSequence,
  auditDataQuality,
} from './historicalAnalyzer';
import { runRandomnessTestSuite } from './randomnessTests';
import { generateSyntheticCrashDataset } from './syntheticGenerator';
import { computeClosestRangeForecast } from './closestRangeEngine';

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(`ASSERTION FAILED: ${message}`);
  }
}

function approxEqual(a: number, b: number, eps = 1e-6): boolean {
  return Math.abs(a - b) <= eps;
}

export async function runScientificVerificationSuite(): Promise<void> {
  const defaultThresholds = [...STANDARD_THRESHOLDS];

  // 1. MODULE 1: Fairness Mathematics Engine
  const summary3 = computeFairnessMathSummary({
    houseEdgePct: 3,
    distribution: 'pareto-house-edge',
    thresholds: [...STANDARD_THRESHOLDS, 2.5],
  });
  assert(
    approxEqual(summary3.rtpPct, 97),
    '3% house edge should yield 97% RTP'
  );
  assert(
    summary3.rows.length === STANDARD_THRESHOLDS.length + 1,
    'Should include standard thresholds plus custom threshold 2.5x'
  );
  const row2x = summary3.rows.find((r) => r.threshold === 2);
  assert(Boolean(row2x), '2x threshold row must exist');
  assert(
    approxEqual(row2x!.survivalProbability, 0.485),
    'Survival P(M >= 2) at 3% edge must equal 0.485'
  );
  assert(
    approxEqual(row2x!.expectedReturnPerUnit, -0.03),
    'Theoretical EV at 3% edge must equal -0.03'
  );

  // Configurable house edge (5%)
  const summary5 = computeFairnessMathSummary({
    houseEdgePct: 5,
    distribution: 'pareto-house-edge',
    thresholds: defaultThresholds,
  });
  const row2x5 = summary5.rows.find((r) => r.threshold === 2);
  assert(
    approxEqual(row2x5!.survivalProbability, 0.475),
    'Survival P(M >= 2) at 5% edge must equal 0.475'
  );
  assert(
    approxEqual(row2x5!.expectedReturnPerUnit, -0.05),
    'Theoretical EV at 5% edge must equal -0.05'
  );

  // Cryptographic SHA-512, HMAC-SHA256, SHA-256 verification + tampered commitment check
  const sha512Ok = await verifyProvablyFairRound(SAMPLE_FAIRNESS_VECTOR);
  assert(
    sha512Ok.computedMultiplier >= 1 && sha512Ok.commitmentMatches === true,
    'Valid SHA-512 test vector must verify and match SHA-256 commitment'
  );

  const sha512Tampered = await verifyProvablyFairRound({
    ...SAMPLE_FAIRNESS_VECTOR,
    expectedServerSeedHash:
      '0000000000000000000000000000000000000000000000000000000000000000',
  });
  assert(
    sha512Tampered.commitmentMatches === false,
    'Tampered SHA-256 commitment must be flagged as mismatch'
  );

  const hmacRes = await verifyProvablyFairRound({
    ...SAMPLE_FAIRNESS_VECTOR,
    scheme: 'hmac-sha256-crash',
    expectedServerSeedHash: '',
    nonce: '42',
  });
  assert(
    hmacRes.computedMultiplier >= 1 && hmacRes.resultHashHex.length === 64,
    'HMAC-SHA256 scheme must produce a 64-hex hash and valid multiplier'
  );

  const sha256Res = await verifyProvablyFairRound({
    ...SAMPLE_FAIRNESS_VECTOR,
    scheme: 'sha256-seed-nonce',
    expectedServerSeedHash: '',
    nonce: '42',
  });
  assert(
    sha256Res.computedMultiplier >= 1 && sha256Res.resultHashHex.length === 64,
    'SHA-256 seed:client:nonce scheme must produce a 64-hex hash and valid multiplier'
  );

  let emptySeedRejected = false;
  try {
    await verifyProvablyFairRound({
      ...SAMPLE_FAIRNESS_VECTOR,
      serverSeed: '   ',
    });
  } catch {
    emptySeedRejected = true;
  }
  assert(emptySeedRejected, 'Empty server seed must throw validation error');

  // 2. MODULE 2: Historical Sequence Analyzer & Data Quality Audit (invalid inputs, duplicates, missing rounds)
  const dirtyValues = [
    1.45, 2.3, 1.12, 3.8, 1.45, 2.3, 1.12, 3.8, // duplicated 4-round block
    2.5, 2.5, // consecutive duplicate
    0.5, -1, Number.NaN, 1.9, // invalid values + valid tail
  ];
  const fakeSqliteRows: StoredRoundRow[] = [
    { id: 1, sessionId: 'test-session', multiplier: 1.45, aviatorColor: 'Blue', stateCategory: 'Low', recordedAt: 1700000000000, source: 'manual', seqOrder: 1 },
    { id: 2, sessionId: 'test-session', multiplier: 2.3, aviatorColor: 'Purple', stateCategory: 'Medium', recordedAt: 1700000060000, source: 'manual', seqOrder: 2 },
    { id: 3, sessionId: 'test-session', multiplier: 1.12, aviatorColor: 'Blue', stateCategory: 'Low', recordedAt: 1700000300000, source: 'manual', seqOrder: 5 }, // 2 missing rounds (seqOrder 3 and 4)
  ];
  const quality = auditDataQuality(dirtyValues, fakeSqliteRows);
  assert(
    quality.invalidCount === 3,
    `Expected 3 invalid entries removed, got ${quality.invalidCount}`
  );
  assert(
    quality.repeatedBlockCount >= 1,
    'Expected duplicated 4-round block to be detected'
  );
  assert(
    quality.consecutiveDuplicateCount >= 1,
    'Expected consecutive duplicate value to be detected'
  );
  assert(
    quality.missingRoundGaps === 2,
    `Expected 2 missing rounds from seqOrder jump 2 -> 5, got ${quality.missingRoundGaps}`
  );

  // 3. MODULE 4: Bayesian Probability Engine exact formula + resistance to short low streaks
  const shortLowStreak = [1.05, 1.12, 1.24, 1.01, 1.35];
  const bayes = runBayesianEngine(
    shortLowStreak,
    defaultThresholds,
    3,
    'pareto-house-edge',
    50
  );
  const bayes2x = bayes.estimates.find((e) => e.threshold === 2)!;
  const expectedBayes2x = (0 + 50 * 0.485) / (5 + 50);
  assert(
    approxEqual(bayes2x.posteriorMean, expectedBayes2x, 1e-9),
    'Bayesian posterior mean must match exact (k + alpha * p0) / (n + alpha)'
  );
  assert(
    bayes2x.priorWeightPct > 90 &&
      bayes2x.credibleLow95 >= 0 &&
      bayes2x.credibleLow95 <= bayes2x.posteriorMean &&
      bayes2x.posteriorMean <= bayes2x.credibleHigh95 &&
      bayes2x.credibleHigh95 <= 1,
    'Bayesian estimator must anchor strongly to prior on short streaks and output ordered 95% credible intervals'
  );

  // 4. MODULE 9 + MODULES 3, 5, 6: Synthetic i.i.d. Random Sequences MUST NOT Manufacture Predictive Advantages
  const seeds = [101, 20261210, 99991];
  let zeroWeightCount = 0;
  for (const seed of seeds) {
    const synthetic = generateSyntheticCrashDataset({
      count: 1000,
      houseEdgePct: 3,
      distribution: 'pareto-house-edge',
      seed,
    });
    assert(
      synthetic.isSimulated === true && synthetic.values.length === 1000,
      'Synthetic dataset must be explicitly labeled simulated with exact count'
    );

    const hist = analyzeHistoricalSequence(
      synthetic.values,
      defaultThresholds,
      500
    );
    assert(
      hist.windowUsedCount === 500 && hist.totalValidCount === 1000,
      'Historical analyzer must respect 500-round window'
    );

    const randSuite = runRandomnessTestSuite(
      synthetic.values,
      3,
      'pareto-house-edge'
    );
    assert(
      randSuite.tests.length === 5,
      'Randomness suite must include all 5 statistical tests'
    );

    const combined = runCombinedPredictionAndBacktest(
      synthetic.values,
      defaultThresholds,
      3,
      'pareto-house-edge',
      50
    );
    assert(
      combined.trainCount === 500 &&
        combined.validationCount === 250 &&
        combined.testCount === 250,
      'Chronological 50/25/25 split must be exact with zero leakage'
    );
    assert(
      combined.rollingWindows.length > 0,
      'Rolling-window evaluation must be computed'
    );
    if (
      combined.selectedHistoricalWeightW === 0 &&
      !combined.historicalImprovesPredictions
    ) {
      zeroWeightCount += 1;
    }
  }
  assert(
    zeroWeightCount === seeds.length,
    `Expected all ${seeds.length} independent random seeds to default historical weight w=0, got ${zeroWeightCount}`
  );

  // 5. Sanity check: Strongly misconfigured dataset (e.g., 30% instant busts evaluated against 0% edge prior) SHOULD be caught by validation
  const baseSynthetic = generateSyntheticCrashDataset({
    count: 1000,
    houseEdgePct: 10,
    distribution: 'pareto-house-edge',
    seed: 777,
  });
  const biasedValues = baseSynthetic.values.map((v, idx) =>
    idx % 4 === 0 ? 1.0 : v
  );
  const misconfiguredCombined = runCombinedPredictionAndBacktest(
    biasedValues,
    defaultThresholds,
    0,
    'pareto-house-edge',
    25
  );
  assert(
    misconfiguredCombined.selectedHistoricalWeightW > 0 &&
      misconfiguredCombined.testMetrics !== null &&
      misconfiguredCombined.testMetrics.combinedBrier <
        misconfiguredCombined.testMetrics.baselineBrier,
    'When theoretical assumption is materially misconfigured relative to data, validation should assign w > 0 and improve out-of-sample test Brier score'
  );

  // 6. Closest-Range Conformal HDI benchmark: must be >= 35% tighter than equal-tailed bands at real calibrated ~64% hit rate
  const hdiSynthetic = generateSyntheticCrashDataset({
    count: 1000,
    houseEdgePct: 3,
    distribution: 'pareto-house-edge',
    seed: 20261210,
  });
  const closest = computeClosestRangeForecast({
    allArchiveValues: hdiSynthetic.values,
    activeValues: hdiSynthetic.values.slice(-50),
    anchorPoint: 1.94,
    verifications: [],
    houseEdgePct: 3,
    distribution: 'pareto-house-edge',
    priorAlpha: 50,
  });
  assert(
    closest.wideSafety.low <= closest.closestBand.low &&
      closest.closestBand.low <= closest.tightCore.low &&
      closest.tightCore.low <= closest.tightCore.high &&
      closest.tightCore.high <= closest.closestBand.high &&
      closest.closestBand.high <= closest.wideSafety.high,
    'Precision bands must be monotonically nested (wide >= closest >= tight core)'
  );
  assert(
    closest.widthReductionPct !== null && closest.widthReductionPct >= 35,
    `Expected Closest HDI range to be >= 35% tighter than equal-tailed bands, got ${closest.widthReductionPct}`
  );
  assert(
    closest.walkForwardHitRatePct !== null &&
      closest.walkForwardHitRatePct >= 52 &&
      closest.walkForwardHitRatePct <= 76,
    `Expected calibrated out-of-sample hit rate near ~64%, got ${closest.walkForwardHitRatePct}`
  );

  console.log(
    `ALL SCIENTIFIC ENGINE TESTS PASSED (Closest HDI Range: ${closest.closestBand.low}x–${closest.closestBand.high}x | ${closest.widthReductionPct!.toFixed(1)}% tighter than equal-tailed | ${closest.walkForwardHitRatePct!.toFixed(1)}% out-of-sample hit rate over ${closest.walkForwardSteps} rounds).`
  );
}

// Allow direct CLI execution via `npx tsx src/lib/scientific/verifyScientificEngine.ts`
const isDirectExecution =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1]?.includes('verifyScientificEngine');

if (isDirectExecution) {
  runScientificVerificationSuite().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

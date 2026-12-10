import {
  TheoreticalDistributionId,
  clampHouseEdgePct,
  sampleTheoreticalMultiplier,
} from './fairnessMath';

export interface SyntheticDatasetConfig {
  count: number;
  houseEdgePct: number;
  distribution: TheoreticalDistributionId;
  seed: number;
}

export interface SyntheticDatasetResult {
  isSimulated: true;
  label: string;
  config: SyntheticDatasetConfig;
  values: number[];
}

/** Deterministic Mulberry32 PRNG for reproducible scientific testing */
function createSeededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Module 9: Generates an independent synthetic crash-game dataset from the
 * configured theoretical distribution. Always explicitly labeled as simulated
 * and never replaces actual user data.
 */
export function generateSyntheticCrashDataset(
  config: SyntheticDatasetConfig
): SyntheticDatasetResult {
  const count = Math.max(10, Math.min(5000, Math.floor(config.count)));
  const houseEdgePct = clampHouseEdgePct(config.houseEdgePct);
  const rng = createSeededRng(config.seed);

  const values: number[] = [];
  for (let i = 0; i < count; i++) {
    const u = rng();
    values.push(
      sampleTheoreticalMultiplier(u, houseEdgePct, config.distribution)
    );
  }

  return {
    isSimulated: true,
    label: `SIMULATED (${count} i.i.d. rounds · ${(100 - houseEdgePct).toFixed(
      1
    )}% RTP · seed #${config.seed})`,
    config: { ...config, count, houseEdgePct },
    values,
  };
}

export type FairnessScheme = 'spribe-sha512' | 'hmac-sha256-crash';

export interface FairnessVerificationInput {
  scheme: FairnessScheme;
  serverSeed: string;
  clientSeed1: string;
  clientSeed2: string;
  clientSeed3: string;
  nonce: string;
  expectedServerSeedHash: string;
  rtpPercent: number; // default 97
}

export interface FairnessVerificationResult {
  scheme: FairnessScheme;
  combinedInput: string;
  resultHashHex: string;
  serverSeedSha256Hex: string;
  commitmentMatches: boolean | null; // null if no expected hash supplied
  hexSlice13: string;
  decimal52Bit: number;
  normalizedUnit: number; // h / 2^52
  computedMultiplier: number;
  steps: Array<{ label: string; value: string }>;
}

function bytesToHex(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

async function digestHex(
  algorithm: 'SHA-256' | 'SHA-512',
  text: string
): Promise<string> {
  const encoded = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest(algorithm, encoded);
  return bytesToHex(digest);
}

async function hmacSha256Hex(keyText: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(keyText),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return bytesToHex(sig);
}

/**
 * Verifies a Provably Fair crash round completely offline using Web Crypto API.
 * Supports:
 *   1. Spribe-style Aviator SHA-512 (Server Seed + 3 Player Client Seeds)
 *   2. Standard Crash HMAC-SHA256 (Server Seed + Client Seed + Nonce)
 */
export async function verifyProvablyFairRound(
  input: FairnessVerificationInput
): Promise<FairnessVerificationResult> {
  const serverSeed = input.serverSeed.trim();
  const c1 = input.clientSeed1.trim();
  const c2 = input.clientSeed2.trim();
  const c3 = input.clientSeed3.trim();
  const nonce = input.nonce.trim();
  const expectedHash = input.expectedServerSeedHash.trim().toLowerCase();
  const rtp = Math.max(0.8, Math.min(0.995, input.rtpPercent / 100));

  if (!serverSeed) {
    throw new Error('Enter a revealed server seed to verify the round.');
  }

  const serverSeedSha256Hex = await digestHex('SHA-256', serverSeed);
  const commitmentMatches =
    expectedHash.length > 0 ? serverSeedSha256Hex === expectedHash : null;

  const TWO_POW_52 = 4503599627370496; // 2^52

  if (input.scheme === 'spribe-sha512') {
    const combinedInput = `${serverSeed}${c1}${c2}${c3}`;
    const hashHex = await digestHex('SHA-512', combinedInput);
    const hexSlice13 = hashHex.slice(0, 13);
    const decimal52Bit = parseInt(hexSlice13, 16);
    const normalizedUnit = decimal52Bit / TWO_POW_52;

    // Documented 52-bit crash derivation with house-edge instant-bust floor
    const rawMultiplier = Math.max(
      1.0,
      Math.floor((rtp / Math.max(1e-12, 1 - normalizedUnit)) * 100) / 100
    );
    const computedMultiplier =
      decimal52Bit % 33 === 0 ? 1.0 : Math.min(1000000, rawMultiplier);

    return {
      scheme: input.scheme,
      combinedInput,
      resultHashHex: hashHex,
      serverSeedSha256Hex,
      commitmentMatches,
      hexSlice13,
      decimal52Bit,
      normalizedUnit,
      computedMultiplier,
      steps: [
        {
          label: '1. Combined Seed String',
          value: `${serverSeed.slice(0, 16)}… + 3 client seeds (${combinedInput.length} chars)`,
        },
        {
          label: '2. SHA-512 Digest (first 32 hex)',
          value: `${hashHex.slice(0, 32)}…`,
        },
        {
          label: '3. First 13 Hex Chars (52 bits)',
          value: `0x${hexSlice13} = ${decimal52Bit.toLocaleString()}`,
        },
        {
          label: '4. Normalized Uniform u = h / 2⁵²',
          value: normalizedUnit.toFixed(10),
        },
        {
          label: '5. Crash Multiplier Formula',
          value:
            decimal52Bit % 33 === 0
              ? 'h mod 33 === 0 → Instant bust at 1.00x (house edge rule)'
              : `floor((${rtp.toFixed(2)} / (1 - ${normalizedUnit.toFixed(
                  6
                )})) × 100) / 100 = ${computedMultiplier.toFixed(2)}x`,
        },
      ],
    };
  }

  // Standard HMAC-SHA256 Crash Verification
  const message = nonce ? `${c1}:${nonce}` : c1;
  const hashHex = await hmacSha256Hex(serverSeed, message);
  const hexSlice13 = hashHex.slice(0, 13);
  const decimal52Bit = parseInt(hexSlice13, 16);
  const normalizedUnit = decimal52Bit / TWO_POW_52;

  const houseDivisor = Math.max(10, Math.round(1 / Math.max(0.005, 1 - rtp)));
  let computedMultiplier = 1.0;
  if (decimal52Bit % houseDivisor !== 0) {
    const raw =
      Math.floor((100 * TWO_POW_52 - decimal52Bit) / (TWO_POW_52 - decimal52Bit)) /
      100;
    computedMultiplier = Math.max(1.0, Math.min(1000000, raw));
  }

  return {
    scheme: input.scheme,
    combinedInput: `HMAC-SHA256(key=serverSeed, msg="${message}")`,
    resultHashHex: hashHex,
    serverSeedSha256Hex,
    commitmentMatches,
    hexSlice13,
    decimal52Bit,
    normalizedUnit,
    computedMultiplier,
    steps: [
      {
        label: '1. HMAC Message',
        value: message || '(empty client seed)',
      },
      {
        label: '2. HMAC-SHA256 Digest',
        value: hashHex,
      },
      {
        label: '3. First 13 Hex Chars (52 bits)',
        value: `0x${hexSlice13} = ${decimal52Bit.toLocaleString()}`,
      },
      {
        label: '4. Instant-Bust Modulo Check',
        value: `h mod ${houseDivisor} = ${decimal52Bit % houseDivisor} ${
          decimal52Bit % houseDivisor === 0 ? '(Instant 1.00x bust)' : '(Passes)'
        }`,
      },
      {
        label: '5. Crash Multiplier Formula',
        value:
          decimal52Bit % houseDivisor === 0
            ? '1.00x'
            : `floor((100 × 2⁵² - h) / (2⁵² - h)) / 100 = ${computedMultiplier.toFixed(
                2
              )}x`,
      },
    ],
  };
}

export const SAMPLE_FAIRNESS_VECTOR: FairnessVerificationInput = {
  scheme: 'spribe-sha512',
  serverSeed: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
  clientSeed1: 'playerA_9f81c2a7',
  clientSeed2: 'playerB_31d4e9b2',
  clientSeed3: 'playerC_77a0f5c1',
  nonce: '1',
  expectedServerSeedHash:
    'cd372fb85148700fa88095e3492d3f9f5beb43e555e5ff26d95f5a6adc36f8e6',
  rtpPercent: 97,
};

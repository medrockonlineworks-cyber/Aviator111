import React, { useState } from 'react';
import { CheckCircle2, FileCode2, ShieldCheck, XCircle } from 'lucide-react';
import {
  AVIATOR_COLOR_THEMES,
  classifyAviatorColor,
  formatNumber,
} from '../lib/analysis';
import {
  FairnessScheme,
  FairnessVerificationInput,
  FairnessVerificationResult,
  SAMPLE_FAIRNESS_VECTOR,
  recordFairnessAuditResult,
  verifyProvablyFairRound,
} from '../lib/fairness';

interface FairnessCheckerViewProps {
  onVerified?: () => void;
}

export const FairnessCheckerView: React.FC<FairnessCheckerViewProps> = ({
  onVerified,
}) => {
  const [form, setForm] = useState<FairnessVerificationInput>(
    SAMPLE_FAIRNESS_VECTOR
  );
  const [result, setResult] = useState<FairnessVerificationResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);

  const handleVerify = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError(null);
    setVerifying(true);
    try {
      const res = await verifyProvablyFairRound(form);
      setResult(res);
      recordFairnessAuditResult(form, res);
      onVerified?.();
    } catch (err: unknown) {
      setResult(null);
      setError(
        err instanceof Error ? err.message : 'Verification failed.'
      );
    } finally {
      setVerifying(false);
    }
  };

  const handleLoadSample = () => {
    setForm(SAMPLE_FAIRNESS_VECTOR);
    setError(null);
    void verifyProvablyFairRound(SAMPLE_FAIRNESS_VECTOR).then(setResult);
  };

  const updateField = <K extends keyof FairnessVerificationInput>(
    key: K,
    val: FairnessVerificationInput[K]
  ) => {
    setForm((prev) => ({ ...prev, [key]: val }));
  };

  const resultColor = result
    ? AVIATOR_COLOR_THEMES[classifyAviatorColor(result.computedMultiplier)]
    : null;

  return (
    <div className="space-y-6">
      <section className="bg-black/75 backdrop-blur-md border border-white/[0.15] rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white">
              Offline Provably Fair Cryptographic Verifier
            </h2>
            <p className="text-xs text-neutral-300 mt-0.5">
              Independently recompute crash multipliers from revealed Server &amp; Client seeds using built-in browser/Android Web Crypto (SHA-512, HMAC-SHA256, and SHA-256) — 100% offline.
            </p>
          </div>
          <button
            type="button"
            onClick={handleLoadSample}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-neutral-200 bg-black/85 hover:bg-white/[0.08] border border-white/[0.15] rounded-lg transition-colors cursor-pointer"
          >
            <FileCode2 className="w-3.5 h-3.5 text-neutral-300" />
            Load Test Vector
          </button>
        </div>

        {/* Scheme Selector */}
        <div
          className="inline-flex flex-wrap items-center gap-0.5 p-0.5 bg-black/85 border border-white/[0.15] rounded-lg"
          role="group"
          aria-label="Fairness algorithm"
        >
          {(
            [
              {
                id: 'spribe-sha512' as FairnessScheme,
                label: 'SHA-512 · 3 Client Seeds (Reference)',
              },
              {
                id: 'hmac-sha256-crash' as FairnessScheme,
                label: 'HMAC-SHA256 · Nonce',
              },
              {
                id: 'sha256-seed-nonce' as FairnessScheme,
                label: 'SHA-256 · Seed : Client : Nonce',
              },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => updateField('scheme', opt.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                form.scheme === opt.id
                  ? 'bg-white/[0.12] text-white'
                  : 'text-neutral-300 hover:text-neutral-200'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <form onSubmit={handleVerify} className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <label className="space-y-1.5 block">
              <span className="text-xs font-medium text-neutral-300">
                Revealed Server Seed
              </span>
              <input
                type="text"
                value={form.serverSeed}
                onChange={(e) => updateField('serverSeed', e.target.value)}
                placeholder="Paste revealed server seed hex/string"
                spellCheck={false}
                className="w-full h-10 bg-black/85 border border-white/[0.2] rounded-lg px-3 font-mono text-xs text-white placeholder:text-neutral-300 focus:outline-none focus:border-neutral-400"
              />
            </label>

            <label className="space-y-1.5 block">
              <span className="text-xs font-medium text-neutral-300">
                Pre-Round Server Seed SHA-256 Commitment (Optional)
              </span>
              <input
                type="text"
                value={form.expectedServerSeedHash}
                onChange={(e) =>
                  updateField('expectedServerSeedHash', e.target.value)
                }
                placeholder="Paste pre-round SHA-256 hash to verify no tampering"
                spellCheck={false}
                className="w-full h-10 bg-black/85 border border-white/[0.2] rounded-lg px-3 font-mono text-xs text-white placeholder:text-neutral-300 focus:outline-none focus:border-neutral-400"
              />
            </label>
          </div>

          {form.scheme === 'spribe-sha512' ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <label className="space-y-1.5 block">
                <span className="text-xs font-medium text-neutral-300">
                  Player 1 Client Seed
                </span>
                <input
                  type="text"
                  value={form.clientSeed1}
                  onChange={(e) => updateField('clientSeed1', e.target.value)}
                  spellCheck={false}
                  className="w-full h-10 bg-black/85 border border-white/[0.2] rounded-lg px-3 font-mono text-xs text-white focus:outline-none focus:border-neutral-400"
                />
              </label>
              <label className="space-y-1.5 block">
                <span className="text-xs font-medium text-neutral-300">
                  Player 2 Client Seed
                </span>
                <input
                  type="text"
                  value={form.clientSeed2}
                  onChange={(e) => updateField('clientSeed2', e.target.value)}
                  spellCheck={false}
                  className="w-full h-10 bg-black/85 border border-white/[0.2] rounded-lg px-3 font-mono text-xs text-white focus:outline-none focus:border-neutral-400"
                />
              </label>
              <label className="space-y-1.5 block">
                <span className="text-xs font-medium text-neutral-300">
                  Player 3 Client Seed
                </span>
                <input
                  type="text"
                  value={form.clientSeed3}
                  onChange={(e) => updateField('clientSeed3', e.target.value)}
                  spellCheck={false}
                  className="w-full h-10 bg-black/85 border border-white/[0.2] rounded-lg px-3 font-mono text-xs text-white focus:outline-none focus:border-neutral-400"
                />
              </label>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <label className="space-y-1.5 block md:col-span-2">
                <span className="text-xs font-medium text-neutral-300">
                  Client Seed / Public Salt
                </span>
                <input
                  type="text"
                  value={form.clientSeed1}
                  onChange={(e) => updateField('clientSeed1', e.target.value)}
                  spellCheck={false}
                  className="w-full h-10 bg-black/85 border border-white/[0.2] rounded-lg px-3 font-mono text-xs text-white focus:outline-none focus:border-neutral-400"
                />
              </label>
              <label className="space-y-1.5 block">
                <span className="text-xs font-medium text-neutral-300">Nonce</span>
                <input
                  type="text"
                  value={form.nonce}
                  onChange={(e) => updateField('nonce', e.target.value)}
                  spellCheck={false}
                  className="w-full h-10 bg-black/85 border border-white/[0.2] rounded-lg px-3 font-mono text-xs text-white focus:outline-none focus:border-neutral-400"
                />
              </label>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="inline-flex items-center gap-2 text-xs text-neutral-300">
              <span>Configured RTP %</span>
              <input
                type="number"
                min={80}
                max={99.5}
                step={0.5}
                value={form.rtpPercent}
                onChange={(e) =>
                  updateField('rtpPercent', Number(e.target.value) || 97)
                }
                className="w-20 h-9 bg-black/85 border border-white/[0.2] rounded-lg px-2.5 font-mono text-xs text-white tabular-nums focus:outline-none"
              />
            </label>

            <button
              type="submit"
              disabled={verifying}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-black bg-white hover:bg-neutral-200 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4" />
              {verifying ? 'Verifying...' : 'Verify Round Offline'}
            </button>
          </div>
        </form>

        {error && (
          <div className="rounded-lg bg-red-500/10 border border-red-500/25 px-4 py-3 text-xs text-red-200">
            {error}
          </div>
        )}
      </section>

      {/* Cryptographic Result Card */}
      {result && resultColor && (
        <section className="bg-black/75 backdrop-blur-md border border-white/[0.15] rounded-xl overflow-hidden">
          <div className="px-6 py-5 border-b border-white/[0.15] flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-xs text-neutral-300">
                Verified Crash Multiplier
              </div>
              <div
                className={`font-mono text-3xl font-bold tabular-nums mt-0.5 ${resultColor.textClass}`}
              >
                {formatNumber(result.computedMultiplier)}x
              </div>
            </div>

            <div className="text-xs space-y-1">
              <div className="text-neutral-300">Server Seed Commitment Check</div>
              {result.commitmentMatches === null ? (
                <div className="font-mono text-neutral-300">
                  Not checked (no expected SHA-256 hash entered)
                </div>
              ) : result.commitmentMatches ? (
                <div className="inline-flex items-center gap-1.5 text-emerald-400 font-semibold">
                  <CheckCircle2 className="w-4 h-4" />
                  SHA-256 Commitment Matches Exactly
                </div>
              ) : (
                <div className="inline-flex items-center gap-1.5 text-red-400 font-semibold">
                  <XCircle className="w-4 h-4" />
                  SHA-256 Hash Mismatch — Seed Does Not Match Commitment
                </div>
              )}
            </div>
          </div>

          <div className="p-6 space-y-3">
            <div className="rounded-lg bg-sky-500/[0.08] border border-sky-500/25 px-3.5 py-2.5 text-[11px] text-sky-100/90 leading-relaxed">
              {result.documentationNote}
            </div>
            <h3 className="text-xs font-semibold text-neutral-300">
              Step-by-Step Cryptographic Derivation
            </h3>
            <div className="divide-y divide-white/[0.06] rounded-lg bg-black/85 border border-white/[0.15]">
              {result.steps.map((step) => (
                <div
                  key={step.label}
                  className="px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs"
                >
                  <span className="text-neutral-300 shrink-0">{step.label}</span>
                  <span className="font-mono text-neutral-200 break-all sm:text-right">
                    {step.value}
                  </span>
                </div>
              ))}
              <div className="px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs">
                <span className="text-neutral-300 shrink-0">
                  Computed Server Seed SHA-256
                </span>
                <span className="font-mono text-neutral-300 break-all sm:text-right">
                  {result.serverSeedSha256Hex}
                </span>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Documented Provably Fair Reference */}
      <section className="bg-black/75 backdrop-blur-md border border-white/[0.15] rounded-xl p-6 space-y-2.5 text-xs text-neutral-300 leading-relaxed">
        <h3 className="text-sm font-semibold text-neutral-200">
          How Provably Fair Verification Works
        </h3>
        <p>
          Before a round starts, the game operator commits to a secret{' '}
          <span className="font-mono text-neutral-200">Server Seed</span> by publishing its{' '}
          <span className="font-mono text-neutral-200">SHA-256</span> hash. Once the first three players place bets, their client seeds are concatenated with the server seed and hashed with{' '}
          <span className="font-mono text-neutral-200">SHA-512</span> (or{' '}
          <span className="font-mono text-neutral-200">HMAC-SHA256</span> on nonce-based crash games).
        </p>
        <p>
          Because cryptographic hash outputs are uniformly distributed and cannot be inverted before the server seed is revealed, past round multipliers cannot determine the next round&apos;s hash. This verifier runs purely inside your device&apos;s Web Crypto engine so you can audit completed rounds offline.
        </p>
      </section>
    </div>
  );
};

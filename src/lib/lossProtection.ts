import {
  AVIATOR_RTP,
  AviatorColor,
  classifyAviatorColor,
} from './analysis';

export type GuardianAction = 'STOP' | 'SKIP' | 'CAUTION' | 'LOW_RISK';

export interface SessionGuardState {
  startBankroll: number;
  currentBankroll: number;
  stopLossPct: number; // e.g. 15 => stop if down 15%
  takeProfitPct: number; // e.g. 25 => stop if up 25%
  stakePct: number; // e.g. 2 => flat 2% stake (never Martingale)
  maxSessionRounds: number; // e.g. 15 => cap volume to limit 3% house-edge bleed
  roundsPlayed: number;
  roundsSkipped: number;
  consecutiveLosses: number;
  totalWagered: number;
}

export interface SafeExitOption {
  target: number;
  label: string;
  survivalPct: number;
  crashRiskPct: number;
  profitOnStake: number;
}

export interface LossProtectionReport {
  action: GuardianAction;
  headline: string;
  subheadline: string;
  psychologyTrapTitle: string;
  psychologyAdvice: string;
  houseReality: string;
  recommendedFlatStake: number;
  safeExitOptions: SafeExitOption[];
  expectedHouseDrain: number;
  sessionPnl: number;
  sessionPnlPct: number;
  stopLossHit: boolean;
  takeProfitHit: boolean;
  tiltLockHit: boolean;
  volumeLimitHit: boolean;
  riskLevel: 'critical' | 'elevated' | 'moderate';
}

const GUARD_STORAGE_KEY = 'aviator_loss_guard_v1';

export function createDefaultSessionGuard(): SessionGuardState {
  return {
    startBankroll: 1000,
    currentBankroll: 1000,
    stopLossPct: 15,
    takeProfitPct: 25,
    stakePct: 2,
    maxSessionRounds: 15,
    roundsPlayed: 0,
    roundsSkipped: 0,
    consecutiveLosses: 0,
    totalWagered: 0,
  };
}

export function loadSessionGuard(): SessionGuardState {
  try {
    const raw = window.localStorage.getItem(GUARD_STORAGE_KEY);
    if (!raw) return createDefaultSessionGuard();
    const parsed = JSON.parse(raw) as Partial<SessionGuardState>;
    const def = createDefaultSessionGuard();
    return {
      startBankroll:
        typeof parsed.startBankroll === 'number' && parsed.startBankroll > 0
          ? parsed.startBankroll
          : def.startBankroll,
      currentBankroll:
        typeof parsed.currentBankroll === 'number' && parsed.currentBankroll >= 0
          ? parsed.currentBankroll
          : def.currentBankroll,
      stopLossPct:
        typeof parsed.stopLossPct === 'number' && parsed.stopLossPct >= 5 && parsed.stopLossPct <= 50
          ? parsed.stopLossPct
          : def.stopLossPct,
      takeProfitPct:
        typeof parsed.takeProfitPct === 'number' && parsed.takeProfitPct >= 5 && parsed.takeProfitPct <= 100
          ? parsed.takeProfitPct
          : def.takeProfitPct,
      stakePct:
        typeof parsed.stakePct === 'number' && parsed.stakePct >= 0.5 && parsed.stakePct <= 5
          ? parsed.stakePct
          : def.stakePct,
      maxSessionRounds:
        typeof parsed.maxSessionRounds === 'number' && parsed.maxSessionRounds >= 5 && parsed.maxSessionRounds <= 50
          ? parsed.maxSessionRounds
          : def.maxSessionRounds,
      roundsPlayed:
        typeof parsed.roundsPlayed === 'number' && parsed.roundsPlayed >= 0
          ? parsed.roundsPlayed
          : 0,
      roundsSkipped:
        typeof parsed.roundsSkipped === 'number' && parsed.roundsSkipped >= 0
          ? parsed.roundsSkipped
          : 0,
      consecutiveLosses:
        typeof parsed.consecutiveLosses === 'number' && parsed.consecutiveLosses >= 0
          ? parsed.consecutiveLosses
          : 0,
      totalWagered:
        typeof parsed.totalWagered === 'number' && parsed.totalWagered >= 0
          ? parsed.totalWagered
          : 0,
    };
  } catch {
    return createDefaultSessionGuard();
  }
}

export function saveSessionGuard(state: SessionGuardState): void {
  try {
    window.localStorage.setItem(GUARD_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Evaluates real 97% RTP math, recent round volatility, behavioral psychology traps,
 * and strict session bankroll rules to protect the user from catastrophic losses.
 */
export function evaluateLossProtection(
  chronologicalValues: number[],
  guard: SessionGuardState
): LossProtectionReport {
  const sessionPnl = guard.currentBankroll - guard.startBankroll;
  const sessionPnlPct =
    guard.startBankroll > 0 ? (sessionPnl / guard.startBankroll) * 100 : 0;

  const stopLossAmount = (guard.startBankroll * guard.stopLossPct) / 100;
  const takeProfitAmount = (guard.startBankroll * guard.takeProfitPct) / 100;

  const stopLossHit =
    guard.currentBankroll <= 0 || sessionPnl <= -stopLossAmount + 1e-6;
  const takeProfitHit = sessionPnl >= takeProfitAmount - 1e-6;
  const tiltLockHit = guard.consecutiveLosses >= 3;
  const volumeLimitHit = guard.roundsPlayed >= guard.maxSessionRounds;

  // Never Martingale: flat micro-stake capped at 5% of CURRENT bankroll
  const safeStakePct = Math.min(5, Math.max(0.5, guard.stakePct));
  const recommendedFlatStake = Number(
    Math.max(0, (guard.currentBankroll * safeStakePct) / 100).toFixed(2)
  );

  // Exact 97% RTP survival odds for disciplined low auto-cashout exits
  const exitTargets: Array<{ target: number; label: string }> = [
    { target: 1.25, label: 'Ultra-Safe' },
    { target: 1.4, label: 'Conservative' },
    { target: 1.75, label: 'Balanced' },
  ];
  const safeExitOptions: SafeExitOption[] = exitTargets.map((item) => {
    const survivalPct = Math.min(97, (AVIATOR_RTP / item.target) * 100);
    const crashRiskPct = 100 - survivalPct;
    return {
      target: item.target,
      label: item.label,
      survivalPct,
      crashRiskPct,
      profitOnStake: Number(
        (recommendedFlatStake * (item.target - 1)).toFixed(2)
      ),
    };
  });

  // Analyze recent round sequence for psychological & volatility traps
  const n = chronologicalValues.length;
  const lastVal = n > 0 ? chronologicalValues[n - 1] : null;
  const recent10 = chronologicalValues.slice(-10);
  const recentColors: AviatorColor[] = recent10.map(classifyAviatorColor);

  let blueStreak = 0;
  for (let i = n - 1; i >= 0; i--) {
    if (chronologicalValues[i] < 2.0) blueStreak += 1;
    else break;
  }

  const instantCrashesLast10 = recent10.filter((v) => v <= 1.05).length;
  const blueRateLast10 =
    recentColors.length > 0
      ? recentColors.filter((c) => c === 'Blue').length / recentColors.length
      : 0.5;
  const justHadInstantCrash = lastVal !== null && lastVal <= 1.05;
  const justHadPinkSpike = lastVal !== null && lastVal >= 10.0;

  // Expected 3% house edge drain across session turnover
  const expectedHouseDrain = Number((guard.totalWagered * 0.03).toFixed(2));

  // 1. HARD STOP CONDITIONS (Always override everything to save bankroll)
  if (stopLossHit) {
    return {
      action: 'STOP',
      headline: 'STOP — WALK AWAY (Stop-Loss Hit)',
      subheadline: `Session is down ${Math.abs(sessionPnlPct).toFixed(1)}% (limit: -${guard.stopLossPct}%). Close the game now to protect your remaining ${guard.currentBankroll.toFixed(0)}.`,
      psychologyTrapTitle: 'Sunk-Cost & Loss-Chasing Danger',
      psychologyAdvice:
        'Revenge-betting after hitting a stop-loss is how small losses turn into total account wipes. Lock in what you have left and end today’s session.',
      houseReality:
        'The house makes its biggest profits from players who refuse to stop after a drawdown and double their bets trying to break even.',
      recommendedFlatStake: 0,
      safeExitOptions,
      expectedHouseDrain,
      sessionPnl,
      sessionPnlPct,
      stopLossHit,
      takeProfitHit,
      tiltLockHit,
      volumeLimitHit,
      riskLevel: 'critical',
    };
  }

  if (takeProfitHit) {
    return {
      action: 'STOP',
      headline: 'LOCK PROFIT — WALK AWAY (Target Reached)',
      subheadline: `You are up +${sessionPnlPct.toFixed(1)}% (+${sessionPnl.toFixed(2)}). Withdraw or close the app before the 3% house edge takes it back.`,
      psychologyTrapTitle: 'House-Money Euphoria Trap',
      psychologyAdvice:
        'Continuing to play after winning triggers overconfidence ("playing with house money"). Every extra round gives the 3% house edge another chance to erase your gain.',
      houseReality:
        'Mathematically, short sessions can end ahead due to variance—long sessions almost always drift negative (-3% per total wagered).',
      recommendedFlatStake: 0,
      safeExitOptions,
      expectedHouseDrain,
      sessionPnl,
      sessionPnlPct,
      stopLossHit,
      takeProfitHit,
      tiltLockHit,
      volumeLimitHit,
      riskLevel: 'critical',
    };
  }

  if (tiltLockHit) {
    return {
      action: 'STOP',
      headline: 'STOP & COOL DOWN (3 Losses in a Row)',
      subheadline:
        'Three consecutive losses trigger emotional tilt. Do NOT double your bet (Martingale). Take a break or end the session.',
      psychologyTrapTitle: 'Martingale & Tilt Spiral',
      psychologyAdvice:
        'Doubling your stake after 3 losses feels logical, but a 6-to-8 loss streak happens naturally in Provably Fair RNG and wipes 100% of your bankroll.',
      houseReality:
        'The house does not care that you lost 3 times—the next round still has a ~51.5% chance of crashing below 2.00x and a ~3% chance of instant 1.00x.',
      recommendedFlatStake: 0,
      safeExitOptions,
      expectedHouseDrain,
      sessionPnl,
      sessionPnlPct,
      stopLossHit,
      takeProfitHit,
      tiltLockHit,
      volumeLimitHit,
      riskLevel: 'critical',
    };
  }

  if (volumeLimitHit) {
    return {
      action: 'STOP',
      headline: `SESSION CAP REACHED (${guard.roundsPlayed}/${guard.maxSessionRounds} Rounds)`,
      subheadline:
        'You reached your planned round cap. Stopping early is the single best defense against long-run house-edge drain.',
      psychologyTrapTitle: 'Fatigue & Volume Bleed',
      psychologyAdvice:
        'Decision quality drops and impulsive chasing rises after 15+ rounds. Reset and take a break.',
      houseReality:
        'Every round played transfers an average of 3% of your stake to the house. Less volume = less guaranteed long-term drain.',
      recommendedFlatStake: 0,
      safeExitOptions,
      expectedHouseDrain,
      sessionPnl,
      sessionPnlPct,
      stopLossHit,
      takeProfitHit,
      tiltLockHit,
      volumeLimitHit,
      riskLevel: 'critical',
    };
  }

  // 2. SEQUENCE-TRIGGERED PSYCHOLOGY & VOLATILITY SKIP SIGNALS
  if (blueStreak >= 3) {
    return {
      action: 'SKIP',
      headline: `SKIP NEXT ROUND (${blueStreak}× Blue Streak — Trap Alert)`,
      subheadline:
        'Best protection right now: bet 0 and observe. Skipping costs nothing and prevents Gambler’s Fallacy losses.',
      psychologyTrapTitle: 'Gambler’s Fallacy Trap',
      psychologyAdvice: `After ${blueStreak} low crashes in a row, your brain insists a Purple/Pink is "due next." In cryptographic SHA-512 RNG, the next round still has a 51.5% chance of crashing Blue (< 2.00x).`,
      houseReality:
        'The house does NOT "release" a high multiplier after a cold streak—each seed is independent. Players who size up during Blue streaks fund the house.',
      recommendedFlatStake,
      safeExitOptions,
      expectedHouseDrain,
      sessionPnl,
      sessionPnlPct,
      stopLossHit,
      takeProfitHit,
      tiltLockHit,
      volumeLimitHit,
      riskLevel: 'elevated',
    };
  }

  if (justHadInstantCrash || instantCrashesLast10 >= 2) {
    return {
      action: 'SKIP',
      headline: 'SKIP / COOL DOWN (Instant 1.00x Crash Shock)',
      subheadline:
        'An instant 1.00x crash just occurred. Sit out 1–2 rounds to avoid emotional revenge-betting.',
      psychologyTrapTitle: 'Shock & Revenge-Bet Trigger',
      psychologyAdvice:
        'Instant 1.00x crashes feel unfair and trigger immediate impulse bets to "get it back." Skipping 1–2 rounds breaks the emotional reflex.',
      houseReality:
        'Roughly 1 in every 33 rounds (~3%) crashes immediately at 1.00x—that built-in instant crash is the core engine of the house’s 3% mathematical edge.',
      recommendedFlatStake,
      safeExitOptions,
      expectedHouseDrain,
      sessionPnl,
      sessionPnlPct,
      stopLossHit,
      takeProfitHit,
      tiltLockHit,
      volumeLimitHit,
      riskLevel: 'elevated',
    };
  }

  if (justHadPinkSpike) {
    return {
      action: 'CAUTION',
      headline: `SKIP OR MICRO-STAKE (Post-Pink ${lastVal!.toFixed(2)}x Spike)`,
      subheadline:
        'A huge 10x+ Pink just landed. Do NOT chase another big multiplier right after a spike.',
      psychologyTrapTitle: 'Hot-Hand & FOMO Trap',
      psychologyAdvice:
        'Seeing a huge Pink makes players feel the game is "paying out" or regret cashing out early (FOMO). Betting big right after a Pink is a classic emotional leak.',
      houseReality:
        'The house doesn’t "take back" after a Pink—each round resets to the exact same 97% RTP odds (only a 9.7% chance of another 10x+, and 51.5% chance of Blue).',
      recommendedFlatStake,
      safeExitOptions,
      expectedHouseDrain,
      sessionPnl,
      sessionPnlPct,
      stopLossHit,
      takeProfitHit,
      tiltLockHit,
      volumeLimitHit,
      riskLevel: 'elevated',
    };
  }

  if (blueRateLast10 >= 0.7 && recent10.length >= 6) {
    return {
      action: 'SKIP',
      headline: 'SKIP / OBSERVE (Cold Choppy Table — 70%+ Blue)',
      subheadline:
        'Recent variance has been heavily skewed below 2.00x. Skipping protects your mood and bankroll.',
      psychologyTrapTitle: 'Frustration & Impatience Drain',
      psychologyAdvice:
        'Even though past rounds don’t alter future RNG, choppy cold stretches cause players to raise targets out of frustration. Sit out until calm.',
      houseReality:
        'Because EV is always -3% per round, skipping rounds you feel pressured to play is the ONLY action with 0% loss.',
      recommendedFlatStake,
      safeExitOptions,
      expectedHouseDrain,
      sessionPnl,
      sessionPnlPct,
      stopLossHit,
      takeProfitHit,
      tiltLockHit,
      volumeLimitHit,
      riskLevel: 'elevated',
    };
  }

  // 3. CALM REGIME — STRICT MICRO-STAKE & EARLY AUTO-CASHOUT DISCIPLINE
  return {
    action: 'LOW_RISK',
    headline: 'DISCIPLINED MODE — Flat Micro-Stake or Skip',
    subheadline: `If you choose to play, cap stake at ${recommendedFlatStake.toFixed(2)} (${safeStakePct}% flat) and use strict early auto-cashout (1.25x–1.40x). Never chase > 2x losses.`,
    psychologyTrapTitle: 'Discipline Check: Greed vs. Survival',
    psychologyAdvice:
      'Set Auto-Cashout BEFORE the round starts so you cannot hesitate and get greedy mid-flight. Skipping is always the safest move (0% risk).',
    houseReality:
      'Every round has a fixed -3% mathematical house edge regardless of strategy—strictly limiting stake size, cashing out early, and stopping at your limit is how you avoid big losses.',
    recommendedFlatStake,
    safeExitOptions,
    expectedHouseDrain,
    sessionPnl,
    sessionPnlPct,
    stopLossHit,
    takeProfitHit,
    tiltLockHit,
    volumeLimitHit,
    riskLevel: 'moderate',
  };
}

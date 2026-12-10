import { NextRoundPrediction, classifyAviatorColor, formatNumber } from './analysis';
import { VerificationEntry } from './learning';

export interface FloatingOverlayPayload {
  pointText: string;
  colorLabel: string;
  rangeText: string;
  subBandsText: string;
  coverageText: string;
  lastOddText: string;
  verdictText: string;
  roundCount: number;
}

interface CapacitorOverlayPlugin {
  checkPermission(): Promise<{ granted: boolean; supported: boolean }>;
  requestPermission(): Promise<{ opened: boolean }>;
  startOverlay(payload: FloatingOverlayPayload): Promise<{
    started: boolean;
    needsPermission?: boolean;
  }>;
  updateData(payload: FloatingOverlayPayload): Promise<{ updated: boolean }>;
  stopOverlay(): Promise<{ stopped: boolean }>;
  isRunning(): Promise<{ running: boolean }>;
  addListener?(
    eventName: 'overlayOddAdded' | 'overlayClosed',
    listener: (data: { value?: number }) => void
  ): Promise<{ remove: () => Promise<void> }> | { remove: () => void };
}

interface WindowWithCapacitor extends Window {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    getPlatform?: () => string;
    Plugins?: {
      FloatingOverlay?: CapacitorOverlayPlugin;
    };
  };
}

function getOverlayPlugin(): CapacitorOverlayPlugin | null {
  if (typeof window === 'undefined') return null;
  const cap = (window as WindowWithCapacitor).Capacitor;
  if (!cap?.Plugins?.FloatingOverlay) return null;
  return cap.Plugins.FloatingOverlay;
}

export function isNativeAndroidOverlaySupported(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as WindowWithCapacitor).Capacitor;
  const isAndroid =
    typeof cap?.getPlatform === 'function'
      ? cap.getPlatform() === 'android'
      : Boolean(cap?.isNativePlatform?.());
  return Boolean(isAndroid && cap?.Plugins?.FloatingOverlay);
}

export function buildOverlayPayload(
  prediction: NextRoundPrediction | null,
  latestVerification: VerificationEntry | null,
  roundCount: number
): FloatingOverlayPayload {
  if (!prediction) {
    return {
      pointText: '--',
      colorLabel: 'Waiting',
      rangeText: 'Add 2+ odds',
      subBandsText: 'Core --  |  Wide --',
      coverageText: 'Conformal HDI',
      lastOddText: 'Last: --',
      verdictText: 'Enter an odd below to forecast',
      roundCount,
    };
  }

  const predColor =
    prediction.predictedColor ?? classifyAviatorColor(prediction.pointEstimate);
  const lastColor = classifyAviatorColor(prediction.lastValue);
  const closest = prediction.closestRange;
  const rhythm = prediction.colorRhythm;

  const subBandsText = closest
    ? `Core ${formatNumber(closest.tightCore.low)}-${formatNumber(
        closest.tightCore.high
      )}x  |  Wide ${formatNumber(closest.wideSafety.low)}-${formatNumber(
        closest.wideSafety.high
      )}x`
    : `>=2x ${prediction.threeMethods ? (100 - prediction.threeMethods.colorSummary.colorProbs.Blue).toFixed(0) : '49'}%`;

  const coverageText = rhythm
    ? `${rhythm.patternTitle} · B ${rhythm.colorProbs.Blue.toFixed(0)}% P ${rhythm.colorProbs.Purple.toFixed(0)}% K ${rhythm.colorProbs.Pink.toFixed(0)}%`
    : closest
      ? `~${closest.primaryCoveragePct}% inside · >=2x ${closest.thresholdOdds.at2x.toFixed(0)}%`
      : 'Closest range estimate';

  let verdictText = 'RNG estimate · not guaranteed';
  if (latestVerification) {
    const label = latestVerification.rangeHit ? 'PREV: HIT' : 'PREV: MISS';
    verdictText = `${label} (Actual ${formatNumber(
      latestVerification.actualValue
    )}x vs ${formatNumber(latestVerification.rangeLow)}-${formatNumber(
      latestVerification.rangeHigh
    )}x)`;
  } else if (rhythm?.adaptiveLearning && rhythm.adaptiveLearning.roundsStudied > 0) {
    const lead = rhythm.adaptiveLearning.leadingExpertLabel;
    const hitRate = rhythm.adaptiveLearning.walkForwardRangeHitRatePct;
    verdictText = `Lead: ${lead}${
      hitRate !== null ? ` · ${hitRate.toFixed(0)}% in-range` : ''
    } · RNG estimate`;
  }

  return {
    pointText: `${formatNumber(prediction.pointEstimate)}x`,
    colorLabel: predColor,
    rangeText: `${formatNumber(prediction.rangeLow)}x – ${formatNumber(
      prediction.rangeHigh
    )}x`,
    subBandsText,
    coverageText,
    lastOddText: `Last: ${formatNumber(prediction.lastValue)}x (${lastColor})`,
    verdictText,
    roundCount,
  };
}

export async function checkOverlayPermission(): Promise<{
  granted: boolean;
  supported: boolean;
}> {
  const plugin = getOverlayPlugin();
  if (!plugin) return { granted: false, supported: false };
  try {
    return await plugin.checkPermission();
  } catch {
    return { granted: false, supported: false };
  }
}

export async function requestOverlayPermission(): Promise<boolean> {
  const plugin = getOverlayPlugin();
  if (!plugin) return false;
  try {
    const res = await plugin.requestPermission();
    return Boolean(res?.opened);
  } catch {
    return false;
  }
}

export async function startFloatingOverlay(
  payload: FloatingOverlayPayload
): Promise<{ started: boolean; needsPermission?: boolean }> {
  const plugin = getOverlayPlugin();
  if (!plugin) return { started: false, needsPermission: false };
  try {
    return await plugin.startOverlay(payload);
  } catch {
    return { started: false, needsPermission: false };
  }
}

export async function updateFloatingOverlay(
  payload: FloatingOverlayPayload
): Promise<boolean> {
  const plugin = getOverlayPlugin();
  if (!plugin) return false;
  try {
    const res = await plugin.updateData(payload);
    return Boolean(res?.updated);
  } catch {
    return false;
  }
}

export async function stopFloatingOverlay(): Promise<boolean> {
  const plugin = getOverlayPlugin();
  if (!plugin) return false;
  try {
    const res = await plugin.stopOverlay();
    return Boolean(res?.stopped);
  } catch {
    return false;
  }
}

export async function isFloatingOverlayRunning(): Promise<boolean> {
  const plugin = getOverlayPlugin();
  if (!plugin) return false;
  try {
    const res = await plugin.isRunning();
    return Boolean(res?.running);
  } catch {
    return false;
  }
}

export function subscribeFloatingOverlayEvents(handlers: {
  onOddAdded: (value: number) => void;
  onClosed: () => void;
}): () => void {
  const plugin = getOverlayPlugin();
  if (!plugin || typeof plugin.addListener !== 'function') {
    return () => {};
  }

  const removers: Array<() => void> = [];

  const attach = (
    eventName: 'overlayOddAdded' | 'overlayClosed',
    cb: (data: { value?: number }) => void
  ) => {
    try {
      const handle = plugin.addListener!(eventName, cb);
      if (handle && typeof (handle as Promise<{ remove: () => Promise<void> }>).then === 'function') {
        void (handle as Promise<{ remove: () => Promise<void> }>).then((h) => {
          removers.push(() => {
            void h.remove();
          });
        });
      } else if (handle && typeof (handle as { remove: () => void }).remove === 'function') {
        removers.push(() => (handle as { remove: () => void }).remove());
      }
    } catch {
      // Ignore listener errors gracefully
    }
  };

  attach('overlayOddAdded', (data) => {
    const val = Number(data?.value);
    if (Number.isFinite(val) && val >= 1.0 && val <= 1000000) {
      handlers.onOddAdded(val);
    }
  });

  attach('overlayClosed', () => {
    handlers.onClosed();
  });

  return () => {
    for (const remove of removers) {
      try {
        remove();
      } catch {
        // Ignore cleanup errors
      }
    }
  };
}

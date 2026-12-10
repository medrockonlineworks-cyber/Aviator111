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

interface OverlayEventPayload {
  value?: number;
  values?: unknown[];
  active?: boolean;
  status?: string;
}

type OverlayEventName =
  | 'overlayOddAdded'
  | 'overlayHistorySynced'
  | 'overlayAutoRecordState'
  | 'overlayClosed';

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
  startAutoRecord?(): Promise<{
    requested: boolean;
    needsOverlayPermission?: boolean;
  }>;
  stopAutoRecord?(): Promise<{ stopped: boolean }>;
  isAutoRecordRunning?(): Promise<{ active: boolean }>;
  addListener?(
    eventName: OverlayEventName,
    listener: (data: OverlayEventPayload) => void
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
  _latestVerification: VerificationEntry | null,
  roundCount: number
): FloatingOverlayPayload {
  if (!prediction) {
    return {
      pointText: '--',
      colorLabel: 'Waiting',
      rangeText: 'Add 2+ odds',
      subBandsText: '',
      coverageText: '',
      lastOddText: 'After --',
      verdictText: '',
      roundCount,
    };
  }

  const predColor =
    prediction.predictedColor ?? classifyAviatorColor(prediction.pointEstimate);
  const lastColor = classifyAviatorColor(prediction.lastValue);

  return {
    pointText: `${formatNumber(prediction.pointEstimate)}x`,
    colorLabel: predColor,
    rangeText: `${formatNumber(prediction.rangeLow)}x – ${formatNumber(
      prediction.rangeHigh
    )}x`,
    subBandsText: '',
    coverageText: '',
    lastOddText: `After ${formatNumber(prediction.lastValue)}x (${lastColor})`,
    verdictText: '',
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

export async function startAutoRecord(): Promise<{
  requested: boolean;
  needsOverlayPermission?: boolean;
}> {
  const plugin = getOverlayPlugin();
  if (!plugin || typeof plugin.startAutoRecord !== 'function') {
    return { requested: false };
  }
  try {
    return await plugin.startAutoRecord();
  } catch {
    return { requested: false };
  }
}

export async function stopAutoRecord(): Promise<boolean> {
  const plugin = getOverlayPlugin();
  if (!plugin || typeof plugin.stopAutoRecord !== 'function') {
    return false;
  }
  try {
    const res = await plugin.stopAutoRecord();
    return Boolean(res?.stopped);
  } catch {
    return false;
  }
}

export async function isAutoRecordRunning(): Promise<boolean> {
  const plugin = getOverlayPlugin();
  if (!plugin || typeof plugin.isAutoRecordRunning !== 'function') {
    return false;
  }
  try {
    const res = await plugin.isAutoRecordRunning();
    return Boolean(res?.active);
  } catch {
    return false;
  }
}

export function subscribeFloatingOverlayEvents(handlers: {
  onOddAdded: (value: number) => void;
  onHistorySynced?: (valuesNewestFirst: number[]) => void;
  onAutoRecordStateChanged?: (state: { active: boolean; status: string }) => void;
  onClosed: () => void;
}): () => void {
  const plugin = getOverlayPlugin();
  if (!plugin || typeof plugin.addListener !== 'function') {
    return () => {};
  }

  const removers: Array<() => void> = [];

  const attach = (
    eventName: OverlayEventName,
    cb: (data: OverlayEventPayload) => void
  ) => {
    try {
      const handle = plugin.addListener!(eventName, cb);
      if (
        handle &&
        typeof (handle as Promise<{ remove: () => Promise<void> }>).then ===
          'function'
      ) {
        void (handle as Promise<{ remove: () => Promise<void> }>).then((h) => {
          removers.push(() => {
            void h.remove();
          });
        });
      } else if (
        handle &&
        typeof (handle as { remove: () => void }).remove === 'function'
      ) {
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

  attach('overlayHistorySynced', (data) => {
    if (!handlers.onHistorySynced || !Array.isArray(data?.values)) return;
    const parsed = data.values
      .map((item) => Number(item))
      .filter((n) => Number.isFinite(n) && n >= 1.0 && n <= 1000000);
    if (parsed.length > 0) {
      handlers.onHistorySynced(parsed);
    }
  });

  attach('overlayAutoRecordState', (data) => {
    if (!handlers.onAutoRecordStateChanged) return;
    handlers.onAutoRecordStateChanged({
      active: Boolean(data?.active),
      status: typeof data?.status === 'string' ? data.status : '',
    });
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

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
  recentHistoryCsv?: string;
  recentTimestampsCsv?: string;
  trackedPinksCsv?: string;
}

export interface PendingOverlayOdd {
  id: number;
  value: number;
  timestamp: number;
}

export interface TrackedPinkEvent {
  odd: number;
  crashTimeMs: number;
  exactLive: boolean;
  fromPopup?: boolean;
}

interface OverlayEventPayload {
  id?: number;
  value?: number;
  timestamp?: number;
  values?: unknown[];
  odd?: number;
  crashTimeMs?: number;
  exactLive?: boolean;
  fromPopup?: boolean;
  active?: boolean;
  status?: string;
}

type OverlayEventName =
  | 'overlayOddAdded'
  | 'overlayHistorySynced'
  | 'overlayPinkTracked'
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
  drainPendingOdds?(): Promise<{
    odds?: PendingOverlayOdd[];
    syncedBar?: unknown[];
    trackedPinks?: TrackedPinkEvent[];
  }>;
  ackPendingOdds?(opts: { upToId: number }): Promise<{ ok: boolean }>;
  getDeviceTrialVault?(): Promise<{
    deviceId?: string;
    trialJson?: string;
    clockHwmMs?: number;
  }>;
  saveDeviceTrialVault?(opts: {
    trialJson?: string;
    clockHwmMs?: number;
  }): Promise<{
    saved: boolean;
    deviceId?: string;
    trialJson?: string;
    clockHwmMs?: number;
  }>;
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

export async function getNativeDeviceTrialVault(): Promise<{
  deviceId: string;
  trialJson: string | null;
  clockHwmMs: number;
} | null> {
  const plugin = getOverlayPlugin();
  if (!plugin?.getDeviceTrialVault) return null;
  try {
    const res = await plugin.getDeviceTrialVault();
    return {
      deviceId: typeof res?.deviceId === 'string' ? res.deviceId : '',
      trialJson:
        typeof res?.trialJson === 'string' && res.trialJson.trim().length > 0
          ? res.trialJson
          : null,
      clockHwmMs:
        typeof res?.clockHwmMs === 'number' && Number.isFinite(res.clockHwmMs)
          ? res.clockHwmMs
          : 0,
    };
  } catch {
    return null;
  }
}

export async function saveNativeDeviceTrialVault(
  trialJson: string | null,
  clockHwmMs: number
): Promise<{
  deviceId: string;
  trialJson: string | null;
  clockHwmMs: number;
} | null> {
  const plugin = getOverlayPlugin();
  if (!plugin?.saveDeviceTrialVault) return null;
  try {
    const res = await plugin.saveDeviceTrialVault({
      trialJson: trialJson ?? '',
      clockHwmMs,
    });
    return {
      deviceId: typeof res?.deviceId === 'string' ? res.deviceId : '',
      trialJson:
        typeof res?.trialJson === 'string' && res.trialJson.trim().length > 0
          ? res.trialJson
          : null,
      clockHwmMs:
        typeof res?.clockHwmMs === 'number' && Number.isFinite(res.clockHwmMs)
          ? res.clockHwmMs
          : 0,
    };
  } catch {
    return null;
  }
}

export function buildOverlayPayload(
  prediction: NextRoundPrediction | null,
  _latestVerification: VerificationEntry | null,
  roundCount: number,
  chronologicalValues?: number[],
  chronologicalTimestamps?: number[],
  trackedPinks?: TrackedPinkEvent[]
): FloatingOverlayPayload {
  const MAX_SYNC = 360;
  const slicedVals =
    chronologicalValues && chronologicalValues.length > 0
      ? chronologicalValues.slice(-MAX_SYNC)
      : [];
  const recentHistoryCsv =
    slicedVals.length > 0
      ? slicedVals.map((v) => v.toFixed(2)).join(',')
      : '';
  const slicedTs =
    chronologicalTimestamps &&
    chronologicalValues &&
    chronologicalTimestamps.length === chronologicalValues.length &&
    slicedVals.length > 0
      ? chronologicalTimestamps.slice(-MAX_SYNC)
      : [];
  const recentTimestampsCsv =
    slicedTs.length === slicedVals.length && slicedTs.length > 0
      ? slicedTs.map((t) => Math.round(t)).join(',')
      : '';
  const slicedPinks =
    trackedPinks && trackedPinks.length > 0
      ? trackedPinks.filter((p) => p.exactLive).slice(-150)
      : [];
  const trackedPinksCsv =
    slicedPinks.length > 0
      ? slicedPinks
          .map(
            (p) =>
              `${p.odd.toFixed(2)}@${Math.round(p.crashTimeMs)}@${
                p.exactLive ? 1 : 0
              }@${p.fromPopup ? 1 : 0}`
          )
          .join(',')
      : '';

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
      recentHistoryCsv,
      recentTimestampsCsv,
      trackedPinksCsv,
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
    recentHistoryCsv,
    recentTimestampsCsv,
    trackedPinksCsv,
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

export async function drainPendingOverlayOdds(): Promise<{
  odds: PendingOverlayOdd[];
  syncedBar: number[];
  trackedPinks: TrackedPinkEvent[];
}> {
  const plugin = getOverlayPlugin();
  if (!plugin || typeof plugin.drainPendingOdds !== 'function') {
    return { odds: [], syncedBar: [], trackedPinks: [] };
  }
  try {
    const res = await plugin.drainPendingOdds();
    const odds = Array.isArray(res?.odds)
      ? res.odds
          .map((item) => ({
            id: Number(item?.id) || 0,
            value: Number(item?.value),
            timestamp: Number(item?.timestamp) || Date.now(),
          }))
          .filter(
            (item) =>
              Number.isFinite(item.value) &&
              item.value >= 1.0 &&
              item.value <= 1000000
          )
      : [];
    const syncedBar = Array.isArray(res?.syncedBar)
      ? res.syncedBar
          .map((item) => Number(item))
          .filter((n) => Number.isFinite(n) && n >= 1.0 && n <= 1000000)
      : [];
    const trackedPinks = Array.isArray(res?.trackedPinks)
      ? res.trackedPinks
          .map((item) => ({
            odd: Number(item?.odd),
            crashTimeMs: Number(item?.crashTimeMs),
            exactLive: Boolean(item?.exactLive),
            fromPopup: Boolean(item?.fromPopup),
          }))
          .filter(
            (p) =>
              Number.isFinite(p.odd) &&
              p.odd >= 10.0 &&
              p.odd <= 1000000 &&
              Number.isFinite(p.crashTimeMs) &&
              p.crashTimeMs > 0
          )
      : [];
    return { odds, syncedBar, trackedPinks };
  } catch {
    return { odds: [], syncedBar: [], trackedPinks: [] };
  }
}

export async function ackPendingOverlayOdds(upToId: number): Promise<void> {
  if (!Number.isFinite(upToId) || upToId <= 0) return;
  const plugin = getOverlayPlugin();
  if (!plugin || typeof plugin.ackPendingOdds !== 'function') return;
  try {
    await plugin.ackPendingOdds({ upToId });
  } catch {
    // Ignore ack errors gracefully
  }
}

export function subscribeFloatingOverlayEvents(handlers: {
  onOddAdded: (
    value: number,
    meta?: { id?: number; timestamp?: number }
  ) => void;
  onHistorySynced?: (valuesNewestFirst: number[]) => void;
  onPinkTracked?: (pink: TrackedPinkEvent) => void;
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
      const id = Number(data?.id);
      const timestamp = Number(data?.timestamp);
      handlers.onOddAdded(val, {
        id: Number.isFinite(id) && id > 0 ? id : undefined,
        timestamp: Number.isFinite(timestamp) && timestamp > 0 ? timestamp : undefined,
      });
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

  attach('overlayPinkTracked', (data) => {
    if (!handlers.onPinkTracked) return;
    const odd = Number(data?.odd);
    const crashTimeMs = Number(data?.crashTimeMs);
    if (
      Number.isFinite(odd) &&
      odd >= 10.0 &&
      odd <= 1000000 &&
      Number.isFinite(crashTimeMs) &&
      crashTimeMs > 0
    ) {
      handlers.onPinkTracked({
        odd,
        crashTimeMs,
        exactLive: data?.exactLive !== false,
        fromPopup: Boolean(data?.fromPopup),
      });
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

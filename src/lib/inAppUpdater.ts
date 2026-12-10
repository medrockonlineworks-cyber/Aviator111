export interface InAppUpdateProgress {
  stage: 'idle' | 'permission' | 'downloading' | 'installing' | 'error';
  percent: number;
  bytesDownloaded?: number;
  totalBytes?: number;
  message: string;
}

interface CapacitorInAppUpdaterPlugin {
  checkInstallPermission(): Promise<{ granted: boolean; supported: boolean }>;
  requestInstallPermission(): Promise<{ opened: boolean }>;
  downloadAndInstall(options: {
    url: string;
    version?: string;
  }): Promise<{
    started: boolean;
    needsInstallPermission?: boolean;
    error?: string;
  }>;
  addListener?(
    eventName: 'updateProgress',
    listener: (data: {
      stage?: string;
      percent?: number;
      bytesDownloaded?: number;
      totalBytes?: number;
      message?: string;
    }) => void
  ): Promise<{ remove: () => Promise<void> }> | { remove: () => void };
}

interface WindowWithCapacitorUpdater extends Window {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    getPlatform?: () => string;
    Plugins?: {
      InAppUpdater?: CapacitorInAppUpdaterPlugin;
    };
  };
}

function getUpdaterPlugin(): CapacitorInAppUpdaterPlugin | null {
  if (typeof window === 'undefined') return null;
  const cap = (window as WindowWithCapacitorUpdater).Capacitor;
  if (!cap?.Plugins?.InAppUpdater) return null;
  return cap.Plugins.InAppUpdater;
}

export function isNativeInAppUpdaterSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const cap = (window as WindowWithCapacitorUpdater).Capacitor;
  const isAndroid =
    typeof cap?.getPlatform === 'function'
      ? cap.getPlatform() === 'android'
      : Boolean(cap?.isNativePlatform?.());
  return Boolean(isAndroid && cap?.Plugins?.InAppUpdater);
}

export function formatMegabytes(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function subscribeInAppUpdateProgress(
  onProgress: (progress: InAppUpdateProgress) => void
): () => void {
  const plugin = getUpdaterPlugin();
  if (!plugin || typeof plugin.addListener !== 'function') {
    return () => {};
  }

  let removeFn: (() => void) | null = null;
  try {
    const handle = plugin.addListener('updateProgress', (data) => {
      const stageRaw = data?.stage;
      const stage: InAppUpdateProgress['stage'] =
        stageRaw === 'downloading' ||
        stageRaw === 'installing' ||
        stageRaw === 'permission' ||
        stageRaw === 'error'
          ? stageRaw
          : 'downloading';
      const percent = Math.max(
        0,
        Math.min(100, Math.round(Number(data?.percent ?? 0)))
      );
      onProgress({
        stage,
        percent,
        bytesDownloaded:
          typeof data?.bytesDownloaded === 'number'
            ? data.bytesDownloaded
            : undefined,
        totalBytes:
          typeof data?.totalBytes === 'number' ? data.totalBytes : undefined,
        message:
          typeof data?.message === 'string' && data.message.trim().length > 0
            ? data.message
            : stage === 'installing'
              ? 'Opening Android installer...'
              : `Downloading update (${percent}%)...`,
      });
    });

    if (
      handle &&
      typeof (handle as Promise<{ remove: () => Promise<void> }>).then ===
        'function'
    ) {
      void (handle as Promise<{ remove: () => Promise<void> }>).then((h) => {
        removeFn = () => {
          void h.remove();
        };
      });
    } else if (
      handle &&
      typeof (handle as { remove: () => void }).remove === 'function'
    ) {
      removeFn = () => (handle as { remove: () => void }).remove();
    }
  } catch {
    // Ignore listener attach issues gracefully
  }

  return () => {
    try {
      removeFn?.();
    } catch {
      // Ignore cleanup issues
    }
  };
}

/**
 * Downloads and launches the APK update installer directly inside the Android APK
 * without redirecting the user to GitHub in an external browser.
 */
export async function downloadAndInstallApkInApp(
  downloadUrl: string,
  version: string,
  onProgress: (progress: InAppUpdateProgress) => void
): Promise<{
  started: boolean;
  needsInstallPermission?: boolean;
  fallbackWebDownload?: boolean;
  error?: string;
}> {
  const plugin = getUpdaterPlugin();

  // Native Android APK path: full in-app download + Android Package Installer launch
  if (plugin && isNativeInAppUpdaterSupported()) {
    onProgress({
      stage: 'downloading',
      percent: 0,
      message: `Starting in-app download for v${version}...`,
    });
    try {
      const res = await plugin.downloadAndInstall({
        url: downloadUrl,
        version,
      });
      if (res?.needsInstallPermission) {
        onProgress({
          stage: 'permission',
          percent: 0,
          message:
            'Allow "Install unknown apps" for Aviator Predict, then tap Install Update again.',
        });
        return { started: false, needsInstallPermission: true };
      }
      if (!res?.started) {
        const errMsg = res?.error || 'Could not start in-app update download.';
        onProgress({
          stage: 'error',
          percent: 0,
          message: errMsg,
        });
        return { started: false, error: errMsg };
      }
      return { started: true };
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : 'In-app update failed. Please try again.';
      onProgress({
        stage: 'error',
        percent: 0,
        message: msg,
      });
      return { started: false, error: msg };
    }
  }

  // Web preview fallback: trigger direct APK file download without navigating away
  try {
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = `Aviator-Predict-v${version}.apk`;
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    onProgress({
      stage: 'installing',
      percent: 100,
      message: `APK download started for v${version} (on Android APK this installs directly inside the app).`,
    });
    return { started: true, fallbackWebDownload: true };
  } catch {
    onProgress({
      stage: 'error',
      percent: 0,
      message: 'Could not start APK download.',
    });
    return { started: false, error: 'Could not start APK download.' };
  }
}

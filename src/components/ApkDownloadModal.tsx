import React, { useEffect } from 'react';
import {
  CheckCircle2,
  Download,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import {
  InAppUpdateProgress,
  formatMegabytes,
} from '../lib/inAppUpdater';
import {
  AppUpdateInfo,
  CURRENT_APP_VERSION,
  parseGithubRepoSlug,
} from '../lib/updates';

interface ApkDownloadModalProps {
  isOpen: boolean;
  onClose: () => void;
  repoInput: string;
  updateInfo: AppUpdateInfo | null;
  checkingUpdate: boolean;
  updateError: string | null;
  inAppUpdateProgress: InAppUpdateProgress | null;
  onCheckForUpdate: () => void;
  onInstallUpdate: (downloadUrl: string, version: string) => void;
}

export const ApkDownloadModal: React.FC<ApkDownloadModalProps> = ({
  isOpen,
  onClose,
  repoInput,
  updateInfo,
  checkingUpdate,
  updateError,
  inAppUpdateProgress,
  onCheckForUpdate,
  onInstallUpdate,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const repoSlug = parseGithubRepoSlug(repoInput);
  const latestApkUrl =
    updateInfo?.downloadUrl ??
    (repoSlug
      ? `https://github.com/${repoSlug}/releases/latest/download/Aviator-Predict.apk`
      : null);

  const isBusy =
    inAppUpdateProgress?.stage === 'downloading' ||
    inAppUpdateProgress?.stage === 'installing';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="apk-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md overflow-hidden rounded-2xl bg-black/90 backdrop-blur-md border border-white/[0.2] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-white/[0.15]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-red-500/15 border border-red-500/30 text-red-400">
              <Smartphone className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2
                id="apk-modal-title"
                className="text-base font-semibold text-white tracking-tight truncate"
              >
                App Updates
              </h2>
              <p className="text-xs text-neutral-300 font-mono tabular-nums">
                Version v{CURRENT_APP_VERSION}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center text-neutral-300 hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {/* Update Status Row */}
          <div
            className={`rounded-xl border px-4 py-3.5 text-xs ${
              updateInfo?.hasUpdate
                ? 'bg-sky-500/10 border-sky-500/35 text-sky-100'
                : 'bg-white/[0.03] border-white/[0.15] text-neutral-200'
            }`}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <CheckCircle2
                  className={`h-4 w-4 shrink-0 ${
                    updateInfo?.hasUpdate ? 'text-sky-400' : 'text-emerald-400'
                  }`}
                />
                <span className="font-medium leading-snug">
                  {updateInfo?.hasUpdate
                    ? `New update ready: v${updateInfo.latestVersion}`
                    : updateInfo
                      ? `Up to date (v${updateInfo.latestVersion})`
                      : `Current version v${CURRENT_APP_VERSION}`}
                </span>
              </div>

              {repoSlug && (
                <button
                  type="button"
                  onClick={onCheckForUpdate}
                  disabled={checkingUpdate || isBusy}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] disabled:opacity-50 px-2.5 py-1.5 text-[11px] font-semibold text-white transition-colors cursor-pointer shrink-0"
                >
                  <RefreshCw
                    className={`h-3 w-3 ${checkingUpdate ? 'animate-spin' : ''}`}
                  />
                  <span>{checkingUpdate ? 'Checking' : 'Check'}</span>
                </button>
              )}
            </div>
          </div>

          {updateError && (
            <div className="rounded-xl bg-red-500/10 border border-red-500/30 px-4 py-2.5 text-xs text-red-200 leading-relaxed">
              {updateError}
            </div>
          )}

          {/* Direct In-App Download & Self-Install Button */}
          {latestApkUrl ? (
            <button
              type="button"
              disabled={isBusy}
              onClick={() =>
                onInstallUpdate(
                  latestApkUrl,
                  updateInfo?.latestVersion ?? 'latest'
                )
              }
              className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-60 text-white font-semibold text-sm px-4 py-2.5 transition-colors cursor-pointer"
            >
              {isBusy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Download className="h-4 w-4" />
              )}
              <span>
                {inAppUpdateProgress?.stage === 'installing'
                  ? 'Opening Android Installer...'
                  : inAppUpdateProgress?.stage === 'downloading'
                    ? `Downloading Update (${inAppUpdateProgress.percent}%)`
                    : updateInfo?.hasUpdate
                      ? `Download & Install v${updateInfo.latestVersion}`
                      : 'Download & Install Latest APK'}
              </span>
            </button>
          ) : (
            <div className="rounded-xl bg-white/[0.03] border border-white/[0.15] px-4 py-3 text-xs text-neutral-300 text-center">
              Automatic updates are managed inside installed APK releases.
            </div>
          )}

          {/* Download / Install Progress */}
          {inAppUpdateProgress && inAppUpdateProgress.stage !== 'idle' && (
            <div
              className={`rounded-xl border px-3.5 py-3 space-y-2 ${
                inAppUpdateProgress.stage === 'error'
                  ? 'bg-red-500/10 border-red-500/30'
                  : inAppUpdateProgress.stage === 'permission'
                    ? 'bg-amber-500/10 border-amber-500/30'
                    : 'bg-sky-500/10 border-sky-500/30'
              }`}
            >
              {isBusy && (
                <div className="h-1.5 rounded-full bg-white/[0.1] overflow-hidden">
                  <div
                    className="h-full bg-sky-400 transition-all duration-150"
                    style={{
                      width: `${Math.max(4, Math.min(100, inAppUpdateProgress.percent))}%`,
                    }}
                  />
                </div>
              )}
              <div
                className={`font-mono text-[11px] tabular-nums leading-snug ${
                  inAppUpdateProgress.stage === 'error'
                    ? 'text-red-300'
                    : inAppUpdateProgress.stage === 'permission'
                      ? 'text-amber-200'
                      : 'text-sky-200'
                }`}
              >
                {inAppUpdateProgress.message}
                {inAppUpdateProgress.bytesDownloaded &&
                inAppUpdateProgress.totalBytes &&
                inAppUpdateProgress.totalBytes > 0
                  ? ` (${formatMegabytes(
                      inAppUpdateProgress.bytesDownloaded
                    )} / ${formatMegabytes(inAppUpdateProgress.totalBytes)})`
                  : ''}
              </div>
            </div>
          )}

          {/* Short reassurance */}
          <div className="flex items-center gap-2 pt-1 text-[11px] text-neutral-300">
            <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
            <span>
              Installs directly inside the app and keeps all saved history.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};

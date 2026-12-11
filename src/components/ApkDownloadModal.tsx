import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  HardDriveDownload,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Upload,
  X,
} from 'lucide-react';
import {
  InAppUpdateProgress,
  formatMegabytes,
} from '../lib/inAppUpdater';
import { AdaptiveMemoryStore } from '../lib/learning';
import {
  AppUpdateInfo,
  CURRENT_APP_VERSION,
  buildMemoryBackupJson,
  parseGithubRepoSlug,
  parseMemoryBackupJson,
} from '../lib/updates';
import { SequenceOrderMode } from './DataInputPanel';

interface ApkDownloadModalProps {
  isOpen: boolean;
  onClose: () => void;
  repoInput: string;
  onRepoInputChange: (value: string) => void;
  updateInfo: AppUpdateInfo | null;
  checkingUpdate: boolean;
  updateError: string | null;
  inAppUpdateProgress: InAppUpdateProgress | null;
  onCheckForUpdate: () => void;
  onInstallUpdate: (downloadUrl: string, version: string) => void;
  memoryStore: AdaptiveMemoryStore;
  rawInput: string;
  orderMode: SequenceOrderMode;
  savedRoundCount: number;
  onRestoreBackup: (payload: {
    memoryStore: AdaptiveMemoryStore;
    savedInput: { text: string; orderMode: SequenceOrderMode } | null;
  }) => void;
}

export const ApkDownloadModal: React.FC<ApkDownloadModalProps> = ({
  isOpen,
  onClose,
  repoInput,
  onRepoInputChange,
  updateInfo,
  checkingUpdate,
  updateError,
  inAppUpdateProgress,
  onCheckForUpdate,
  onInstallUpdate,
  memoryStore,
  rawInput,
  orderMode,
  savedRoundCount,
  onRestoreBackup,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [backupFeedback, setBackupFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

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
  const hasInput = repoInput.trim().length > 0;
  const latestApkUrl =
    updateInfo?.downloadUrl ??
    (repoSlug
      ? `https://github.com/${repoSlug}/releases/latest/download/Aviator-Predict.apk`
      : null);
  const actionsUrl = repoSlug
    ? `https://github.com/${repoSlug}/actions/workflows/build-android-apk.yml`
    : null;
  const releasesUrl = repoSlug
    ? `https://github.com/${repoSlug}/releases`
    : null;

  const handleExportBackup = () => {
    try {
      const json = buildMemoryBackupJson(memoryStore, rawInput, orderMode);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const dateStr = new Date().toISOString().slice(0, 10);
      const link = document.createElement('a');
      link.href = url;
      link.download = `aviator-predict-memory-${dateStr}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      setBackupFeedback({
        type: 'success',
        message: `Exported memory backup (${savedRoundCount} stored rounds & saved sequence).`,
      });
    } catch {
      setBackupFeedback({
        type: 'error',
        message: 'Could not export memory backup.',
      });
    }
  };

  const handleImportBackupFile = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const restored = parseMemoryBackupJson(text);
      onRestoreBackup(restored);
      const totalRounds = restored.memoryStore.segments.reduce(
        (sum, seg) => sum + seg.values.length,
        0
      );
      setBackupFeedback({
        type: 'success',
        message: `Restored ${totalRounds} stored rounds and saved sequence without losing history.`,
      });
    } catch (err: unknown) {
      setBackupFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Could not read backup file.',
      });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="apk-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-xl bg-black/85 backdrop-blur-md border border-white/[0.2] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-white/[0.15]">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/10 border border-white/[0.15] text-neutral-200">
              <Smartphone className="h-4 w-4" />
            </div>
            <div>
              <h2
                id="apk-modal-title"
                className="text-base font-semibold text-white tracking-tight"
              >
                Aviator Predict APK &amp; Updates
              </h2>
              <p className="text-xs text-neutral-300 mt-0.5 font-mono tabular-nums">
                Installed version v{CURRENT_APP_VERSION} · In-place updates keep your memory
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="rounded-lg p-1.5 text-neutral-300 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="px-5 py-5 space-y-5">
          {/* Repo input + Check for Updates */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="github-repo-input"
                className="block text-xs font-medium text-neutral-300"
              >
                GitHub Repository (owner/repo or URL)
              </label>
              {repoSlug && (
                <button
                  type="button"
                  onClick={onCheckForUpdate}
                  disabled={checkingUpdate}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-300 hover:text-white disabled:opacity-50 transition-colors cursor-pointer"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${
                      checkingUpdate ? 'animate-spin' : ''
                    }`}
                  />
                  <span>
                    {checkingUpdate ? 'Checking...' : 'Check for Updates'}
                  </span>
                </button>
              )}
            </div>
            <input
              id="github-repo-input"
              type="text"
              value={repoInput}
              onChange={(e) => onRepoInputChange(e.target.value)}
              placeholder="e.g. username/aviator-predict or https://github.com/username/aviator-predict"
              className="w-full rounded-lg bg-black/75 border border-white/[0.2] px-3.5 py-2.5 text-sm font-mono text-white placeholder:text-neutral-300 focus:outline-none focus:border-neutral-400 transition-colors"
              autoComplete="off"
              spellCheck={false}
            />
            {hasInput && !repoSlug && (
              <p className="text-xs text-red-400">
                Enter a valid GitHub repository like username/aviator-predict.
              </p>
            )}
          </div>

          {/* Live Update Status */}
          {updateInfo && (
            <div
              className={`rounded-lg border px-3.5 py-3 text-xs ${
                updateInfo.hasUpdate
                  ? 'bg-sky-500/10 border-sky-500/30 text-sky-200'
                  : 'bg-black/75 border-white/[0.15] text-neutral-300'
              }`}
            >
              <div className="flex items-start gap-2.5">
                <CheckCircle2
                  className={`h-4 w-4 shrink-0 mt-0.5 ${
                    updateInfo.hasUpdate
                      ? 'text-sky-400'
                      : 'text-neutral-300'
                  }`}
                />
                <div className="space-y-1">
                  {updateInfo.hasUpdate ? (
                    <>
                      <p className="font-semibold text-sky-100">
                        Update available: v{updateInfo.latestVersion}
                      </p>
                      <p className="text-sky-200/80 leading-relaxed">
                        Download and install the new APK directly over your current app — do not uninstall first so all previous history and learned weights remain untouched.
                      </p>
                    </>
                  ) : (
                    <p>
                      You are on the latest release (
                      <span className="font-mono text-white">
                        v{updateInfo.latestVersion}
                      </span>
                      ).
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}

          {updateError && (
            <div className="rounded-lg bg-red-500/10 border border-red-500/25 px-3.5 py-2.5 text-xs text-red-200 leading-relaxed">
              {updateError}
            </div>
          )}

          {/* In-App Download & Install Actions */}
          <div className="space-y-2.5">
            {latestApkUrl && actionsUrl && releasesUrl ? (
              <>
                <button
                  type="button"
                  disabled={inAppUpdateProgress?.stage === 'downloading'}
                  onClick={() =>
                    onInstallUpdate(
                      latestApkUrl,
                      updateInfo?.latestVersion ?? 'latest'
                    )
                  }
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-white hover:bg-neutral-200 disabled:opacity-60 text-black font-semibold text-sm px-4 py-2.5 transition-colors cursor-pointer"
                >
                  {inAppUpdateProgress?.stage === 'downloading' ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Download className="h-4 w-4" />
                  )}
                  <span>
                    {inAppUpdateProgress?.stage === 'downloading'
                      ? `Downloading Inside App (${inAppUpdateProgress.percent}%)`
                      : updateInfo?.hasUpdate
                        ? `Install v${updateInfo.latestVersion} Inside App (Keeps Memory)`
                        : 'Download & Install Latest APK Inside App'}
                  </span>
                </button>

                {inAppUpdateProgress && inAppUpdateProgress.stage !== 'idle' && (
                  <div className="rounded-lg bg-black/75 border border-white/[0.15] px-3.5 py-2.5 space-y-1.5">
                    {(inAppUpdateProgress.stage === 'downloading' ||
                      inAppUpdateProgress.stage === 'installing') && (
                      <div className="h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                        <div
                          className="h-full bg-sky-400 transition-all duration-150"
                          style={{ width: `${inAppUpdateProgress.percent}%` }}
                        />
                      </div>
                    )}
                    <div
                      className={`font-mono text-[11px] tabular-nums leading-snug ${
                        inAppUpdateProgress.stage === 'error'
                          ? 'text-red-300'
                          : inAppUpdateProgress.stage === 'permission'
                            ? 'text-amber-200'
                            : 'text-sky-300'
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

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <a
                    href={actionsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-white/10 hover:bg-[#1C1C1C] border border-white/[0.15] text-neutral-200 font-medium text-xs px-3 py-2 transition-colors"
                  >
                    <span>GitHub Actions Builds</span>
                    <ExternalLink className="h-3.5 w-3.5 text-neutral-300" />
                  </a>
                  <a
                    href={releasesUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-white/10 hover:bg-[#1C1C1C] border border-white/[0.15] text-neutral-200 font-medium text-xs px-3 py-2 transition-colors"
                  >
                    <span>All APK Releases</span>
                    <ExternalLink className="h-3.5 w-3.5 text-neutral-300" />
                  </a>
                </div>
              </>
            ) : (
              <div className="rounded-lg bg-black/75 border border-white/[0.15] px-4 py-3 text-xs text-neutral-300">
                Paste your GitHub repository above after exporting this project to enable update checks and direct APK downloads. Once built by GitHub Actions, future APK builds automatically remember your repository.
              </div>
            )}
          </div>

          {/* Memory Preservation & Backup Safety Net */}
          <div className="border-t border-white/[0.15] pt-4 space-y-3">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h3 className="text-xs font-semibold text-neutral-200">
                  Memory-Safe Updates &amp; Backup
                </h3>
                <p className="text-xs text-neutral-300 leading-relaxed">
                  Every GitHub build increments the Android version and reuses a consistent signing key so updates install right over your previous APK without erasing saved sequences or learned weights.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={handleExportBackup}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-white/10 hover:bg-[#1C1C1C] border border-white/[0.15] text-neutral-200 font-medium text-xs px-3 py-2 transition-colors cursor-pointer"
              >
                <HardDriveDownload className="h-3.5 w-3.5 text-neutral-300" />
                <span>Export Memory Backup</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-white/10 hover:bg-[#1C1C1C] border border-white/[0.15] text-neutral-200 font-medium text-xs px-3 py-2 transition-colors cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5 text-neutral-300" />
                <span>Restore Memory Backup</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={handleImportBackupFile}
              />
            </div>

            {backupFeedback && (
              <p
                className={`text-xs leading-relaxed ${
                  backupFeedback.type === 'success'
                    ? 'text-emerald-300'
                    : 'text-red-400'
                }`}
              >
                {backupFeedback.message}
              </p>
            )}
          </div>

          {/* Permanent Signing Note */}
          <div className="border-t border-white/[0.15] pt-4 space-y-1.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-300">
              How Updates Work
            </h3>
            <ol className="space-y-1.5 text-xs text-neutral-300 leading-relaxed list-decimal list-inside">
              <li>
                Push new changes to your GitHub <span className="font-mono text-neutral-200">main</span> branch to automatically publish a versioned <span className="font-mono text-neutral-200">Aviator-Predict.apk</span> release.
              </li>
              <li>
                Aviator Predict automatically checks GitHub for newer releases and prompts you inside the app.
              </li>
              <li>
                Tap <span className="font-medium text-white">Download &amp; Install</span> and choose <span className="font-medium text-white">Update</span> on Android (never uninstall first) to keep all existing memory.
              </li>
            </ol>
            <p className="text-[11px] text-neutral-300 pt-1 leading-relaxed">
              Tip: For permanent key stability across months of inactivity, you can optionally add your own base64 keystore as a GitHub Secret named <span className="font-mono text-neutral-300">ANDROID_KEYSTORE_BASE64</span>.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

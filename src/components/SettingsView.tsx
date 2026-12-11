import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  Database,
  Download,
  HardDriveDownload,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Trash2,
  Upload,
} from 'lucide-react';
import { InAppUpdateProgress, formatMegabytes } from '../lib/inAppUpdater';
import { AdaptiveMemoryStore } from '../lib/learning';
import { SqliteDbStats } from '../lib/sqliteDb';
import {
  AppUpdateInfo,
  CURRENT_APP_VERSION,
  buildMemoryBackupJson,
  parseGithubRepoSlug,
  parseMemoryBackupJson,
} from '../lib/updates';
import { SequenceOrderMode } from './DataInputPanel';

interface SettingsViewProps {
  dbStats: SqliteDbStats;
  memoryStore: AdaptiveMemoryStore;
  rawInput: string;
  orderMode: SequenceOrderMode;
  savedRoundCount: number;
  githubRepoInput: string;
  updateInfo: AppUpdateInfo | null;
  checkingUpdate: boolean;
  updateError: string | null;
  inAppUpdateProgress: InAppUpdateProgress | null;
  onCheckForUpdate: () => void;
  onInstallUpdate: (downloadUrl: string, version: string) => void;
  onToggleLearning: (enabled: boolean) => void;
  onExportSqlite: () => void;
  onImportSqlite: (bytes: Uint8Array) => Promise<boolean>;
  onExportCsv: () => void;
  onRestoreBackup: (payload: {
    memoryStore: AdaptiveMemoryStore;
    savedInput: { text: string; orderMode: SequenceOrderMode } | null;
  }) => void;
  onClearAllData: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  dbStats,
  memoryStore,
  rawInput,
  orderMode,
  savedRoundCount,
  githubRepoInput,
  updateInfo,
  checkingUpdate,
  updateError,
  inAppUpdateProgress,
  onCheckForUpdate,
  onInstallUpdate,
  onToggleLearning,
  onExportSqlite,
  onImportSqlite,
  onExportCsv,
  onRestoreBackup,
  onClearAllData,
}) => {
  const sqliteFileRef = useRef<HTMLInputElement | null>(null);
  const jsonFileRef = useRef<HTMLInputElement | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const repoSlug = parseGithubRepoSlug(githubRepoInput);
  const latestApkUrl =
    updateInfo?.downloadUrl ??
    (repoSlug
      ? `https://github.com/${repoSlug}/releases/latest/download/Aviator-Predict.apk`
      : null);

  const handleSqliteFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const ok = await onImportSqlite(new Uint8Array(buf));
      setFeedback(
        ok
          ? {
              type: 'success',
              message: `Imported backup database "${file.name}" and synced all views.`,
            }
          : {
              type: 'error',
              message: 'File is not a valid Aviator Predict backup database.',
            }
      );
    } catch {
      setFeedback({
        type: 'error',
        message: 'Could not read backup database file.',
      });
    }
  };

  const handleExportJson = () => {
    try {
      const json = buildMemoryBackupJson(memoryStore, rawInput, orderMode);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const dateStr = new Date().toISOString().slice(0, 10);
      const a = document.createElement('a');
      a.href = url;
      a.download = `aviator-predict-memory-${dateStr}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setFeedback({
        type: 'success',
        message: `Exported JSON memory backup (${savedRoundCount} stored rounds).`,
      });
    } catch {
      setFeedback({
        type: 'error',
        message: 'Could not export JSON backup.',
      });
    }
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const restored = parseMemoryBackupJson(text);
      onRestoreBackup(restored);
      setFeedback({
        type: 'success',
        message: 'Restored JSON backup and synchronized local storage.',
      });
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Could not import JSON backup.',
      });
    }
  };

  return (
    <div className="space-y-6">
      {/* Offline Storage Overview & Backups */}
      <section className="bg-black/75 backdrop-blur-md border border-white/[0.15] rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-black/85 border border-white/[0.15] flex items-center justify-center text-red-400 shrink-0">
              <Database className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-white">
                Storage &amp; Data Management
              </h2>
              <p className="text-xs text-neutral-300 mt-0.5 font-mono tabular-nums">
                On-device storage · {(dbStats.dbSizeBytes / 1024).toFixed(1)} KB saved
              </p>
            </div>
          </div>

          <div
            className="inline-flex items-center p-0.5 bg-black/85 border border-white/[0.15] rounded-lg"
            role="group"
            aria-label="Adaptive learning toggle"
          >
            <button
              type="button"
              onClick={() => onToggleLearning(true)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                memoryStore.enabled
                  ? 'bg-white/[0.12] text-white'
                  : 'text-neutral-300 hover:text-neutral-200'
              }`}
            >
              Learning On
            </button>
            <button
              type="button"
              onClick={() => onToggleLearning(false)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                !memoryStore.enabled
                  ? 'bg-white/[0.12] text-white'
                  : 'text-neutral-300 hover:text-neutral-200'
              }`}
            >
              Paused
            </button>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3 font-mono tabular-nums">
          <div className="rounded-lg bg-black/85 border border-white/[0.15] p-3.5">
            <div className="font-sans text-[11px] text-neutral-300">
              Saved Rounds
            </div>
            <div className="text-lg font-semibold text-white mt-0.5">
              {dbStats.roundCount.toLocaleString()}
            </div>
          </div>
          <div className="rounded-lg bg-black/85 border border-white/[0.15] p-3.5">
            <div className="font-sans text-[11px] text-neutral-300">
              Import Sessions
            </div>
            <div className="text-lg font-semibold text-white mt-0.5">
              {dbStats.sessionCount.toLocaleString()}
            </div>
          </div>
          <div className="rounded-lg bg-black/85 border border-white/[0.15] p-3.5">
            <div className="font-sans text-[11px] text-neutral-300">
              Verified Logs
            </div>
            <div className="text-lg font-semibold text-white mt-0.5">
              {dbStats.verificationCount.toLocaleString()}
            </div>
          </div>
        </div>

        {/* Backup / Export / Import Actions */}
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onExportSqlite}
            disabled={!dbStats.ready}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-white/[0.08] hover:bg-white/[0.14] disabled:opacity-40 rounded-lg cursor-pointer"
          >
            <HardDriveDownload className="w-3.5 h-3.5" />
            Export Backup DB
          </button>
          <button
            type="button"
            onClick={() => sqliteFileRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-neutral-200 bg-black/85 hover:bg-white/[0.08] border border-white/[0.15] rounded-lg cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            Import Backup DB
          </button>
          <input
            ref={sqliteFileRef}
            type="file"
            accept=".sqlite,.db,application/x-sqlite3,application/octet-stream"
            className="hidden"
            onChange={handleSqliteFileChange}
          />

          <button
            type="button"
            onClick={handleExportJson}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-neutral-200 bg-black/85 hover:bg-white/[0.08] border border-white/[0.15] rounded-lg cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export JSON Backup
          </button>
          <button
            type="button"
            onClick={() => jsonFileRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-neutral-200 bg-black/85 hover:bg-white/[0.08] border border-white/[0.15] rounded-lg cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            Restore JSON
          </button>
          <input
            ref={jsonFileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={handleImportJson}
          />

          <button
            type="button"
            onClick={onExportCsv}
            disabled={dbStats.roundCount === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-neutral-200 bg-black/85 hover:bg-white/[0.08] border border-white/[0.15] disabled:opacity-40 rounded-lg cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
        </div>

        {feedback && (
          <p
            className={`text-xs ${
              feedback.type === 'success' ? 'text-emerald-300' : 'text-red-400'
            }`}
          >
            {feedback.message}
          </p>
        )}

        {/* Inline Two-Step Clear Data */}
        <div className="pt-4 border-t border-white/[0.15] flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-neutral-300">
            Clear all stored rounds, adaptive memory segments, and verification logs.
          </div>
          {!confirmClear ? (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-300 hover:bg-red-500/10 border border-red-500/25 rounded-lg cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear All Local Data
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <span className="text-xs text-red-300 font-medium">
                Erase all rounds &amp; memory?
              </span>
              <button
                type="button"
                onClick={() => {
                  onClearAllData();
                  setConfirmClear(false);
                  setFeedback({
                    type: 'success',
                    message: 'Cleared local database and adaptive memory.',
                  });
                }}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-500 rounded-lg cursor-pointer"
              >
                Confirm Erase
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="px-3 py-1.5 text-xs text-neutral-300 hover:text-white rounded-lg cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </section>

      {/* App Updates */}
      <section className="bg-black/75 backdrop-blur-md border border-white/[0.15] rounded-xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-black/85 border border-white/[0.15] flex items-center justify-center text-red-400 shrink-0">
              <Smartphone className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-white">
                App Updates
              </h2>
              <p className="text-xs text-neutral-300 mt-0.5 font-mono tabular-nums">
                Installed version v{CURRENT_APP_VERSION}
              </p>
            </div>
          </div>

          {repoSlug && (
            <button
              type="button"
              onClick={onCheckForUpdate}
              disabled={checkingUpdate}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-xs font-medium text-white disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${checkingUpdate ? 'animate-spin' : ''}`}
              />
              {checkingUpdate ? 'Checking...' : 'Check for Updates'}
            </button>
          )}
        </div>

        {updateInfo && (
          <div
            className={`rounded-lg border px-4 py-3 text-xs flex items-start gap-2.5 ${
              updateInfo.hasUpdate
                ? 'bg-sky-500/10 border-sky-500/30 text-sky-200'
                : 'bg-black/85 border-white/[0.15] text-neutral-300'
            }`}
          >
            <CheckCircle2
              className={`w-4 h-4 shrink-0 mt-0.5 ${
                updateInfo.hasUpdate ? 'text-sky-400' : 'text-emerald-400'
              }`}
            />
            <div>
              {updateInfo.hasUpdate
                ? `Update available: v${updateInfo.latestVersion}. Install directly inside the app to preserve saved history.`
                : `You are on the latest version (v${updateInfo.latestVersion}).`}
            </div>
          </div>
        )}

        {updateError && (
          <div className="rounded-lg bg-red-500/10 border border-red-500/25 px-4 py-2.5 text-xs text-red-200">
            {updateError}
          </div>
        )}

        {latestApkUrl && (
          <div className="space-y-3">
            <button
              type="button"
              disabled={
                inAppUpdateProgress?.stage === 'downloading' ||
                inAppUpdateProgress?.stage === 'installing'
              }
              onClick={() =>
                onInstallUpdate(
                  latestApkUrl,
                  updateInfo?.latestVersion ?? 'latest'
                )
              }
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-500 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
            >
              {inAppUpdateProgress?.stage === 'downloading' ||
              inAppUpdateProgress?.stage === 'installing' ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  {inAppUpdateProgress.stage === 'installing'
                    ? 'Opening Android Installer...'
                    : `Downloading Inside App (${inAppUpdateProgress.percent}%)`}
                </>
              ) : (
                <>
                  <Download className="w-3.5 h-3.5" />
                  {updateInfo?.hasUpdate
                    ? `Download & Install v${updateInfo.latestVersion}`
                    : 'Download & Install Latest APK'}
                </>
              )}
            </button>

            {inAppUpdateProgress && inAppUpdateProgress.stage !== 'idle' && (
              <div
                className={`rounded-lg border px-3.5 py-2.5 space-y-2 ${
                  inAppUpdateProgress.stage === 'error'
                    ? 'bg-red-500/10 border-red-500/30 text-red-200'
                    : inAppUpdateProgress.stage === 'permission'
                      ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                      : 'bg-black/85 border-sky-500/25 text-sky-200'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span>{inAppUpdateProgress.message}</span>
                  {(inAppUpdateProgress.stage === 'downloading' ||
                    inAppUpdateProgress.stage === 'installing') &&
                    (inAppUpdateProgress.bytesDownloaded ?? 0) > 0 && (
                      <span className="font-mono tabular-nums shrink-0 text-sky-300">
                        {(inAppUpdateProgress.totalBytes ?? 0) > 0
                          ? `${formatMegabytes(inAppUpdateProgress.bytesDownloaded)} / ${formatMegabytes(inAppUpdateProgress.totalBytes)} (${inAppUpdateProgress.percent}%)`
                          : formatMegabytes(inAppUpdateProgress.bytesDownloaded)}
                      </span>
                    )}
                </div>
                {(inAppUpdateProgress.stage === 'downloading' ||
                  inAppUpdateProgress.stage === 'installing') && (
                  <div className="h-1.5 w-full rounded-full bg-white/[0.08] overflow-hidden">
                    <div
                      className="h-full bg-sky-400 transition-all duration-150"
                      style={{
                        width: `${Math.max(4, Math.min(100, inAppUpdateProgress.percent))}%`,
                      }}
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <div className="flex items-center gap-2 text-xs text-neutral-300 pt-1">
          <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>Updates install directly inside the app and keep your saved history.</span>
        </div>
      </section>
    </div>
  );
};

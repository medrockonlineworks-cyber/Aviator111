import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  Database,
  Download,
  ExternalLink,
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
  onGithubRepoChange: (val: string) => void;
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
  onGithubRepoChange,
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
  const actionsUrl = repoSlug
    ? `https://github.com/${repoSlug}/actions/workflows/build-android-apk.yml`
    : null;
  const releasesUrl = repoSlug
    ? `https://github.com/${repoSlug}/releases`
    : null;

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
              message: `Imported SQLite database "${file.name}" and synced all views.`,
            }
          : {
              type: 'error',
              message: 'File is not a valid Aviator Predict SQLite database.',
            }
      );
    } catch {
      setFeedback({
        type: 'error',
        message: 'Could not read SQLite file.',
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
        message: 'Restored JSON backup and synchronized SQLite storage.',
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
      {/* SQLite Storage Overview & Backups */}
      <section className="bg-[#121722] border border-white/[0.08] rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-lg bg-[#0B0E14] border border-white/[0.08] flex items-center justify-center text-sky-400 shrink-0">
              <Database className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-100">
                Offline SQLite Storage &amp; Data Management
              </h2>
              <p className="text-xs text-slate-400 mt-0.5 font-mono tabular-nums">
                Engine: {dbStats.engine} · {(dbStats.dbSizeBytes / 1024).toFixed(1)} KB on device
              </p>
            </div>
          </div>

          <div
            className="inline-flex items-center p-0.5 bg-[#0B0E14] border border-white/[0.08] rounded-lg"
            role="group"
            aria-label="Adaptive learning toggle"
          >
            <button
              type="button"
              onClick={() => onToggleLearning(true)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                memoryStore.enabled
                  ? 'bg-white/[0.12] text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Learning On
            </button>
            <button
              type="button"
              onClick={() => onToggleLearning(false)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                !memoryStore.enabled
                  ? 'bg-white/[0.12] text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Paused
            </button>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3 font-mono tabular-nums">
          <div className="rounded-lg bg-[#0B0E14] border border-white/[0.07] p-3.5">
            <div className="font-sans text-[11px] text-slate-500">
              SQLite Rounds
            </div>
            <div className="text-lg font-semibold text-slate-100 mt-0.5">
              {dbStats.roundCount.toLocaleString()}
            </div>
          </div>
          <div className="rounded-lg bg-[#0B0E14] border border-white/[0.07] p-3.5">
            <div className="font-sans text-[11px] text-slate-500">
              Import Sessions
            </div>
            <div className="text-lg font-semibold text-slate-100 mt-0.5">
              {dbStats.sessionCount.toLocaleString()}
            </div>
          </div>
          <div className="rounded-lg bg-[#0B0E14] border border-white/[0.07] p-3.5">
            <div className="font-sans text-[11px] text-slate-500">
              Verified Logs
            </div>
            <div className="text-lg font-semibold text-slate-100 mt-0.5">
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
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-100 bg-white/[0.08] hover:bg-white/[0.14] disabled:opacity-40 rounded-lg cursor-pointer"
          >
            <HardDriveDownload className="w-3.5 h-3.5" />
            Export .sqlite DB
          </button>
          <button
            type="button"
            onClick={() => sqliteFileRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-200 bg-[#0B0E14] hover:bg-white/[0.08] border border-white/[0.08] rounded-lg cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            Import .sqlite DB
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
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-200 bg-[#0B0E14] hover:bg-white/[0.08] border border-white/[0.08] rounded-lg cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export JSON Backup
          </button>
          <button
            type="button"
            onClick={() => jsonFileRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-200 bg-[#0B0E14] hover:bg-white/[0.08] border border-white/[0.08] rounded-lg cursor-pointer"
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
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-200 bg-[#0B0E14] hover:bg-white/[0.08] border border-white/[0.08] disabled:opacity-40 rounded-lg cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
        </div>

        {feedback && (
          <p
            className={`text-xs ${
              feedback.type === 'success' ? 'text-emerald-300' : 'text-rose-400'
            }`}
          >
            {feedback.message}
          </p>
        )}

        {/* Inline Two-Step Clear Data */}
        <div className="pt-4 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-400">
            Clear all stored SQLite rounds, adaptive memory segments, and verification logs.
          </div>
          {!confirmClear ? (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/10 border border-rose-500/25 rounded-lg cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear All Local Data
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <span className="text-xs text-rose-300 font-medium">
                Erase all rounds &amp; memory?
              </span>
              <button
                type="button"
                onClick={() => {
                  onClearAllData();
                  setConfirmClear(false);
                  setFeedback({
                    type: 'success',
                    message: 'Cleared local SQLite database and adaptive memory.',
                  });
                }}
                className="px-3 py-1.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-500 rounded-lg cursor-pointer"
              >
                Confirm Erase
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="px-3 py-1.5 text-xs text-slate-400 hover:text-slate-100 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </section>

      {/* GitHub APK Updates & Build Instructions */}
      <section className="bg-[#121722] border border-white/[0.08] rounded-xl p-6 space-y-5">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#0B0E14] border border-white/[0.08] flex items-center justify-center text-emerald-400 shrink-0">
            <Smartphone className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Aviator Predict Android APK &amp; In-Place Updates
            </h2>
            <p className="text-xs text-slate-400 mt-0.5 font-mono tabular-nums">
              Installed version v{CURRENT_APP_VERSION} · App ID: com.aviatorpredict.app
            </p>
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="settings-github-repo"
              className="text-xs font-medium text-slate-300"
            >
              GitHub Repository (owner/repo)
            </label>
            {repoSlug && (
              <button
                type="button"
                onClick={onCheckForUpdate}
                disabled={checkingUpdate}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-white disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${checkingUpdate ? 'animate-spin' : ''}`}
                />
                {checkingUpdate ? 'Checking...' : 'Check for Updates'}
              </button>
            )}
          </div>
          <input
            id="settings-github-repo"
            type="text"
            value={githubRepoInput}
            onChange={(e) => onGithubRepoChange(e.target.value)}
            placeholder="e.g. medrockonlineworks-cyber/Aviator111"
            spellCheck={false}
            className="w-full h-10 bg-[#0B0E14] border border-white/[0.1] rounded-lg px-3.5 font-mono text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-slate-400"
          />
        </div>

        {updateInfo && (
          <div
            className={`rounded-lg border px-4 py-3 text-xs flex items-start gap-2.5 ${
              updateInfo.hasUpdate
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                : 'bg-[#0B0E14] border-white/[0.08] text-slate-300'
            }`}
          >
            <CheckCircle2
              className={`w-4 h-4 shrink-0 mt-0.5 ${
                updateInfo.hasUpdate ? 'text-emerald-400' : 'text-slate-400'
              }`}
            />
            <div>
              {updateInfo.hasUpdate
                ? `Update available: Aviator Predict v${updateInfo.latestVersion}. Install directly over your existing APK (do not uninstall) to preserve SQLite history and learned weights.`
                : `You are on the latest release (v${updateInfo.latestVersion}).`}
            </div>
          </div>
        )}

        {updateError && (
          <div className="rounded-lg bg-rose-500/10 border border-rose-500/25 px-4 py-2.5 text-xs text-rose-200">
            {updateError}
          </div>
        )}

        {latestApkUrl && actionsUrl && releasesUrl && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2.5">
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
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-950 bg-slate-100 hover:bg-white disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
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
                      ? `Download & Install v${updateInfo.latestVersion} In-App`
                      : 'Download & Install Latest APK In-App'}
                  </>
                )}
              </button>
              <a
                href={actionsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-[#0B0E14] hover:bg-white/[0.08] border border-white/[0.08] rounded-lg"
              >
                GitHub Actions
                <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
              </a>
              <a
                href={releasesUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-[#0B0E14] hover:bg-white/[0.08] border border-white/[0.08] rounded-lg"
              >
                All Releases
                <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
              </a>
            </div>

            {inAppUpdateProgress && inAppUpdateProgress.stage !== 'idle' && (
              <div
                className={`rounded-lg border px-3.5 py-2.5 space-y-2 ${
                  inAppUpdateProgress.stage === 'error'
                    ? 'bg-rose-500/10 border-rose-500/30 text-rose-200'
                    : inAppUpdateProgress.stage === 'permission'
                    ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                    : 'bg-[#0B0E14] border-emerald-500/25 text-emerald-200'
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span>{inAppUpdateProgress.message}</span>
                  {(inAppUpdateProgress.stage === 'downloading' ||
                    inAppUpdateProgress.stage === 'installing') &&
                    (inAppUpdateProgress.bytesDownloaded ?? 0) > 0 && (
                      <span className="font-mono tabular-nums shrink-0 text-emerald-300">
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
                      className="h-full bg-emerald-400 transition-all duration-150"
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

        {/* APK Build Instructions */}
        <div className="pt-4 border-t border-white/[0.08] space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            Android APK Build Instructions (Offline SQLite Bundled)
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
            <div className="rounded-lg bg-[#0B0E14] border border-white/[0.07] p-4 space-y-2">
              <div className="font-semibold text-slate-200">
                Option 1: Automated GitHub Actions APK (Recommended)
              </div>
              <ol className="list-decimal list-inside space-y-1 text-slate-400 leading-relaxed">
                <li>
                  Push this upgraded codebase to your GitHub{' '}
                  <span className="font-mono text-slate-200">main</span> branch.
                </li>
                <li>
                  Workflow{' '}
                  <span className="font-mono text-slate-200">
                    .github/workflows/build-android-apk.yml
                  </span>{' '}
                  bundles <span className="font-mono text-slate-200">dist/sql-wasm.wasm</span>, compiles the signed APK with incremented versionCode, and publishes{' '}
                  <span className="font-mono text-slate-200">Aviator-Predict.apk</span> under Releases.
                </li>
                <li>
                  Install over your previous APK without uninstalling to retain SQLite &amp; memory.
                </li>
              </ol>
            </div>
            <div className="rounded-lg bg-[#0B0E14] border border-white/[0.07] p-4 space-y-2">
              <div className="font-semibold text-slate-200">
                Option 2: Local Capacitor Android Build
              </div>
              <pre className="font-mono text-[11px] text-slate-300 overflow-x-auto leading-relaxed whitespace-pre-wrap">
{`npm install --legacy-peer-deps
npm run build
npm install @capacitor/core@7 @capacitor/cli@7 @capacitor/android@7 --legacy-peer-deps
npx cap add android
npx cap sync android
cd android && ./gradlew assembleDebug`}
              </pre>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};

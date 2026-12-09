import React, { useEffect, useState } from 'react';
import { Download, ExternalLink, Smartphone, X } from 'lucide-react';

interface ApkDownloadModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const GITHUB_REPO_STORAGE_KEY = 'sequencelab_github_repo_v1';

/**
 * Extracts and validates an `owner/repo` slug from either a GitHub URL
 * or a direct `owner/repo` string. Returns null if invalid.
 */
function parseGithubRepoSlug(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let candidate = trimmed
    .replace(/^https?:\/\/(www\.)?github\.com\//i, '')
    .replace(/^github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/^\/+|\/+$/g, '');

  const parts = candidate.split('/').filter(Boolean);
  if (parts.length < 2) return null;
  candidate = `${parts[0]}/${parts[1]}`;

  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(candidate)) {
    return null;
  }
  return candidate;
}

export const ApkDownloadModal: React.FC<ApkDownloadModalProps> = ({
  isOpen,
  onClose,
}) => {
  const [repoInput, setRepoInput] = useState<string>(() => {
    try {
      return window.localStorage.getItem(GITHUB_REPO_STORAGE_KEY) ?? '';
    } catch {
      return '';
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(GITHUB_REPO_STORAGE_KEY, repoInput);
    } catch {
      // Ignore storage quota / private mode errors
    }
  }, [repoInput]);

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
  const latestApkUrl = repoSlug
    ? `https://github.com/${repoSlug}/releases/latest/download/Aviator-Predict.apk`
    : null;
  const actionsUrl = repoSlug
    ? `https://github.com/${repoSlug}/actions/workflows/build-android-apk.yml`
    : null;
  const releasesUrl = repoSlug
    ? `https://github.com/${repoSlug}/releases`
    : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="apk-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-xl bg-[#121722] border border-white/[0.1] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-white/[0.08]">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#1A202E] border border-white/[0.08] text-slate-200">
              <Smartphone className="h-4 w-4" />
            </div>
            <div>
              <h2
                id="apk-modal-title"
                className="text-base font-semibold text-white tracking-tight"
              >
                Download Aviator Predict APK (GitHub)
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Automated GitHub Actions build publishes Aviator-Predict.apk to Releases
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="rounded-lg p-1.5 text-slate-400 hover:text-white hover:bg-white/[0.06] transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="px-5 py-5 space-y-5">
          {/* Repo input */}
          <div className="space-y-2">
            <label
              htmlFor="github-repo-input"
              className="block text-xs font-medium text-slate-300"
            >
              Your GitHub Repository URL or owner/repo
            </label>
            <input
              id="github-repo-input"
              type="text"
              value={repoInput}
              onChange={(e) => setRepoInput(e.target.value)}
              placeholder="e.g. username/sequencelab or https://github.com/username/sequencelab"
              className="w-full rounded-lg bg-[#0B0E14] border border-white/[0.1] px-3.5 py-2.5 text-sm font-mono text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-slate-400 transition-colors"
              autoComplete="off"
              spellCheck={false}
            />
            {hasInput && !repoSlug && (
              <p className="text-xs text-rose-400">
                Enter a valid GitHub repository like username/sequencelab.
              </p>
            )}
          </div>

          {/* Direct Download Actions */}
          <div className="space-y-2.5">
            {latestApkUrl && actionsUrl && releasesUrl ? (
              <>
                <a
                  href={latestApkUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-slate-100 hover:bg-white text-slate-950 font-semibold text-sm px-4 py-2.5 transition-colors"
                >
                  <Download className="h-4 w-4" />
                  Download Latest Aviator-Predict.apk
                </a>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <a
                    href={actionsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1A202E] hover:bg-[#222A3C] border border-white/[0.08] text-slate-200 font-medium text-xs px-3 py-2 transition-colors"
                  >
                    <span>GitHub Actions Builds</span>
                    <ExternalLink className="h-3.5 w-3.5 text-slate-400" />
                  </a>
                  <a
                    href={releasesUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1A202E] hover:bg-[#222A3C] border border-white/[0.08] text-slate-200 font-medium text-xs px-3 py-2 transition-colors"
                  >
                    <span>All APK Releases</span>
                    <ExternalLink className="h-3.5 w-3.5 text-slate-400" />
                  </a>
                </div>
              </>
            ) : (
              <div className="rounded-lg bg-[#0B0E14] border border-white/[0.06] px-4 py-3 text-xs text-slate-400">
                Paste your GitHub repository above after exporting this project to generate direct APK download and Actions build links.
              </div>
            )}
          </div>

          {/* 3-Step Setup Guide */}
          <div className="border-t border-white/[0.08] pt-4 space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              How to Build &amp; Install
            </h3>
            <ol className="space-y-2 text-xs text-slate-300 leading-relaxed list-decimal list-inside">
              <li>
                Save or push this project to your GitHub repository.
              </li>
              <li>
                GitHub automatically runs the <span className="font-mono text-slate-200">Build Android APK</span> workflow on every push to <span className="font-mono text-slate-200">main</span> (or trigger it manually in the Actions tab).
              </li>
              <li>
                Download <span className="font-mono text-slate-200">Aviator-Predict.apk</span> using the button above or from your repo&apos;s Releases tab, then open it on your Android device to install <span className="font-medium text-slate-200">Aviator Predict</span>.
              </li>
            </ol>
            <p className="text-[11px] text-slate-500 pt-1 leading-relaxed">
              Sequence analysis, adaptive learning, saved history, and Split-Screen Live Mode work fully offline inside the APK. For screenshot OCR inside the APK, optionally set a GitHub repository variable named <span className="font-mono text-slate-400">API_BASE_URL</span> to your hosted SequenceLab URL before building.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

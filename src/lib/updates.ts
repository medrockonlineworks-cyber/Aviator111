import { AdaptiveMemoryStore, createEmptyMemoryStore } from './learning';
import { SequenceOrderMode } from '../components/DataInputPanel';

export const GITHUB_REPO_STORAGE_KEY = 'sequencelab_github_repo_v1';
export const CURRENT_APP_VERSION =
  (import.meta.env.VITE_APP_VERSION ?? '').trim() || '1.0.0';
export const DEFAULT_GITHUB_REPO =
  (import.meta.env.VITE_GITHUB_REPO ?? '').trim();

export interface AppUpdateInfo {
  repoSlug: string;
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  downloadUrl: string;
  releasePageUrl: string;
  publishedAt: string | null;
}

export interface MemoryBackupPayload {
  format: 'aviator-predict-memory-v1';
  exportedAt: string;
  appVersion: string;
  memoryStore: AdaptiveMemoryStore;
  savedInput: {
    text: string;
    orderMode: SequenceOrderMode;
  };
}

/**
 * Extracts and validates an `owner/repo` slug from either a GitHub URL
 * or a direct `owner/repo` string. Returns null if invalid.
 */
export function parseGithubRepoSlug(raw: string): string | null {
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

export function loadSavedGithubRepo(): string {
  try {
    const saved = window.localStorage.getItem(GITHUB_REPO_STORAGE_KEY);
    if (saved && saved.trim()) {
      return saved.trim();
    }
  } catch {
    // Ignore storage errors
  }
  return DEFAULT_GITHUB_REPO;
}

export function saveGithubRepo(value: string): void {
  try {
    window.localStorage.setItem(GITHUB_REPO_STORAGE_KEY, value);
  } catch {
    // Ignore storage errors
  }
}

/**
 * Compares two version strings (e.g., "v1.0.12" vs "1.0.5").
 * Returns > 0 if `latest` is newer than `current`.
 */
export function compareVersions(latest: string, current: string): number {
  const clean = (v: string) =>
    v
      .trim()
      .replace(/^v/i, '')
      .split('.')
      .map((part) => {
        const num = parseInt(part.replace(/[^0-9].*$/, ''), 10);
        return Number.isFinite(num) ? num : 0;
      });

  const a = clean(latest);
  const b = clean(current);
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const av = a[i] ?? 0;
    const bv = b[i] ?? 0;
    if (av !== bv) return av - bv;
  }
  return 0;
}

interface GithubReleaseAsset {
  name?: string;
  browser_download_url?: string;
}

interface GithubLatestReleaseResponse {
  tag_name?: string;
  html_url?: string;
  published_at?: string;
  assets?: GithubReleaseAsset[];
}

export async function checkForGithubUpdate(
  repoSlug: string
): Promise<AppUpdateInfo> {
  const fallbackApkUrl = `https://github.com/${repoSlug}/releases/latest/download/Aviator-Predict.apk`;
  const fallbackReleasesUrl = `https://github.com/${repoSlug}/releases`;

  const response = await fetch(
    `https://api.github.com/repos/${repoSlug}/releases/latest`,
    {
      headers: {
        Accept: 'application/vnd.github+json',
      },
      cache: 'no-store',
    }
  );

  if (response.status === 404) {
    throw new Error(
      'No APK release found yet on this repository. Push to main or run the Build Android APK workflow in GitHub Actions first.'
    );
  }
  if (!response.ok) {
    throw new Error(
      `Could not check GitHub releases right now (HTTP ${response.status}).`
    );
  }

  const data = (await response.json()) as GithubLatestReleaseResponse;
  const rawTag = typeof data.tag_name === 'string' ? data.tag_name.trim() : '';
  const latestVersion = rawTag.replace(/^v/i, '') || CURRENT_APP_VERSION;

  const apkAsset = Array.isArray(data.assets)
    ? data.assets.find(
        (asset) =>
          typeof asset.name === 'string' &&
          asset.name.toLowerCase().endsWith('.apk') &&
          typeof asset.browser_download_url === 'string' &&
          asset.browser_download_url.startsWith(`https://github.com/${repoSlug}/`)
      )
    : undefined;

  const downloadUrl = apkAsset?.browser_download_url ?? fallbackApkUrl;
  const releasePageUrl =
    typeof data.html_url === 'string' &&
    data.html_url.startsWith(`https://github.com/${repoSlug}/`)
      ? data.html_url
      : fallbackReleasesUrl;

  const hasUpdate =
    rawTag.length > 0 &&
    rawTag !== 'latest-apk' &&
    compareVersions(latestVersion, CURRENT_APP_VERSION) > 0;

  return {
    repoSlug,
    currentVersion: CURRENT_APP_VERSION,
    latestVersion,
    hasUpdate,
    downloadUrl,
    releasePageUrl,
    publishedAt: typeof data.published_at === 'string' ? data.published_at : null,
  };
}

export function buildMemoryBackupJson(
  memoryStore: AdaptiveMemoryStore,
  rawInput: string,
  orderMode: SequenceOrderMode
): string {
  const payload: MemoryBackupPayload = {
    format: 'aviator-predict-memory-v1',
    exportedAt: new Date().toISOString(),
    appVersion: CURRENT_APP_VERSION,
    memoryStore,
    savedInput: {
      text: rawInput,
      orderMode,
    },
  };
  return JSON.stringify(payload, null, 2);
}

export function parseMemoryBackupJson(rawJson: string): {
  memoryStore: AdaptiveMemoryStore;
  savedInput: { text: string; orderMode: SequenceOrderMode } | null;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Selected file is not valid JSON.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Backup file format is not recognized.');
  }

  const record = parsed as Partial<MemoryBackupPayload>;
  if (
    record.format !== 'aviator-predict-memory-v1' ||
    !record.memoryStore ||
    typeof record.memoryStore !== 'object'
  ) {
    throw new Error(
      'This file is not a valid Aviator Predict memory backup.'
    );
  }

  const base = createEmptyMemoryStore();
  const rawStore = record.memoryStore as Partial<AdaptiveMemoryStore>;

  const safeSegments = Array.isArray(rawStore.segments)
    ? rawStore.segments
        .filter(
          (seg) =>
            seg &&
            typeof seg === 'object' &&
            Array.isArray(seg.values) &&
            seg.values.every((n) => typeof n === 'number' && Number.isFinite(n))
        )
        .map((seg, idx) => ({
          id: typeof seg.id === 'string' ? seg.id : `restored-${idx}`,
          values: seg.values,
          source:
            seg.source === 'screenshot' || seg.source === 'sample'
              ? seg.source
              : ('manual' as const),
          createdAt:
            typeof seg.createdAt === 'number' ? seg.createdAt : Date.now(),
          updatedAt:
            typeof seg.updatedAt === 'number' ? seg.updatedAt : Date.now(),
        }))
    : [];

  const safeVerifications = Array.isArray(rawStore.verifications)
    ? rawStore.verifications.filter(
        (v) =>
          v &&
          typeof v === 'object' &&
          typeof v.predictedValue === 'number' &&
          typeof v.actualValue === 'number'
      )
    : [];

  const memoryStore: AdaptiveMemoryStore = {
    ...base,
    enabled: typeof rawStore.enabled === 'boolean' ? rawStore.enabled : true,
    segments: safeSegments,
    verifications: safeVerifications,
    lastPendingPrediction: rawStore.lastPendingPrediction ?? null,
  };

  let savedInput: { text: string; orderMode: SequenceOrderMode } | null = null;
  if (
    record.savedInput &&
    typeof record.savedInput === 'object' &&
    typeof record.savedInput.text === 'string'
  ) {
    savedInput = {
      text: record.savedInput.text,
      orderMode:
        record.savedInput.orderMode === 'oldest-first'
          ? 'oldest-first'
          : 'newest-first',
    };
  }

  return { memoryStore, savedInput };
}

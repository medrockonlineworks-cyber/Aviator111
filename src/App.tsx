import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUpCircle,
  BookOpen,
  BrainCircuit,
  Calculator,
  Camera,
  ChevronDown,
  ChevronUp,
  Clock,
  Database,
  Download,
  FlaskConical,
  ImageUp,
  KeyRound,
  Layers,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  PlusCircle,
  Radio,
  RefreshCw,
  RotateCcw,
  Settings as SettingsIcon,
  ShieldCheck,
  TrendingUp,
  X,
} from 'lucide-react';
import { AddResultsView } from './components/AddResultsView';
import { AdminAccessView } from './components/AdminAccessView';
import { AiAnalysisView } from './components/AiAnalysisView';
import { ApkDownloadModal } from './components/ApkDownloadModal';
import {
  ImportMode,
  ScreenshotStatus,
  SequenceOrderMode,
} from './components/DataInputPanel';
import { FairnessCheckerView } from './components/FairnessCheckerView';
import { FloatingOverlayControl } from './components/FloatingOverlayControl';
import { HistoryView } from './components/HistoryView';
import { HowToUseGuideView } from './components/HowToUseGuideView';
import { LiveAdaptiveLearningCard } from './components/LiveAdaptiveLearningCard';
import { LoginGateView } from './components/LoginGateView';
import { LossProtectionCard } from './components/LossProtectionCard';
import { MarkovMatrix } from './components/MarkovMatrix';
import { NGramMatcher } from './components/NGramMatcher';
import { NextRoundSuggestion } from './components/NextRoundSuggestion';
import { ProbabilityCalculatorView } from './components/ProbabilityCalculatorView';
import { ScientificLabView } from './components/ScientificLabView';
import { ScreenshotScannerView } from './components/ScreenshotScannerView';
import { SequenceChart } from './components/SequenceChart';
import { SettingsView } from './components/SettingsView';
import { SimplePredictionBox } from './components/SimplePredictionBox';
import { SplitScreenLiveMode } from './components/SplitScreenLiveMode';
import { StrategySimulatorView } from './components/StrategySimulatorView';
import { SummaryDashboard } from './components/SummaryDashboard';
import {
  AVIATOR_COLOR_THEMES,
  DEFAULT_THRESHOLDS,
  SAMPLE_NUMBERS,
  StateCategory,
  Thresholds,
  analyzeSequence,
  classifyAviatorColor,
  deduplicateRepeatedBlocks,
  matchThreeGram,
  mergeSequencesDeduplicated,
  parseNumberInput,
} from './lib/analysis';
import {
  buildRoundsCsv,
  triggerBinaryDownload,
  triggerTextDownload,
} from './lib/csvTools';
import {
  StoredFairnessAuditRecord,
  loadFairnessAuditLog,
} from './lib/fairness';
import {
  ackPendingOverlayOdds,
  buildOverlayPayload,
  checkOverlayPermission,
  drainPendingOverlayOdds,
  isAutoRecordRunning,
  isFloatingOverlayRunning,
  isNativeAndroidOverlaySupported,
  requestOverlayPermission,
  startAutoRecord,
  startFloatingOverlay,
  stopAutoRecord,
  stopFloatingOverlay,
  subscribeFloatingOverlayEvents,
  updateFloatingOverlay,
} from './lib/floatingOverlay';
import {
  AdaptiveMemoryStore,
  VerificationEntry,
  clearMemoryStore,
  computeAdaptivePrediction,
  ingestSequenceToMemory,
  loadMemoryStore,
  recordManualVerification,
  saveMemoryStore,
} from './lib/learning';
import {
  SessionGuardState,
  loadSessionGuard,
  saveSessionGuard,
} from './lib/lossProtection';
import { extractNumbersFromScreenshot } from './lib/screenshotOcr';
import { RoundSource, sqliteDb } from './lib/sqliteDb';
import {
  InAppUpdateProgress,
  downloadAndInstallApkInApp,
  formatMegabytes,
  subscribeInAppUpdateProgress,
} from './lib/inAppUpdater';
import {
  AppUpdateInfo,
  CURRENT_APP_VERSION,
  checkForGithubUpdate,
  loadSavedGithubRepo,
  parseGithubRepoSlug,
  saveGithubRepo,
} from './lib/updates';

import {
  AccessSession,
  clearActiveSession,
  formatRemainingDuration,
  getSessionRemainingMs,
  isSessionExpired,
  isVerifiedAdminSession,
  restoreSavedSession,
  syncAccessVaultFromIndexedDb,
} from './lib/accessControl';

type SectionId =
  | 'dashboard'
  | 'live'
  | 'guide'
  | 'add'
  | 'scanner'
  | 'history'
  | 'scientific'
  | 'ai'
  | 'probability'
  | 'simulator'
  | 'fairness'
  | 'admin'
  | 'settings';

interface NavSectionItem {
  id: SectionId;
  label: string;
  group: 'Overview' | 'Data Capture' | 'Analysis & Math' | 'Risk & Audit' | 'System';
  icon: typeof LayoutDashboard;
  description: string;
}

const NAV_SECTIONS: NavSectionItem[] = [
  {
    id: 'dashboard',
    label: 'Dashboard',
    group: 'Overview',
    icon: LayoutDashboard,
    description:
      '3-method statistical estimate, distribution KPIs, Markov transitions, 3-gram matches, and sequence timeline.',
  },
  {
    id: 'live',
    label: 'Live Tracker',
    group: 'Overview',
    icon: Radio,
    description:
      'Compact split-screen round logger synchronized to local history with instant next-round statistical updates.',
  },
  {
    id: 'guide',
    label: 'How to Use',
    group: 'Overview',
    icon: BookOpen,
    description:
      '8-step visual guide for free trial login, Allow Overlay, Float, Auto, selecting a single app/browser, and Pink Time cues.',
  },
  {
    id: 'add',
    label: 'Add Results',
    group: 'Data Capture',
    icon: PlusCircle,
    description:
      'Quick single-multiplier entry, bulk paste with automatic duplicate removal, and CSV import/export.',
  },
  {
    id: 'scanner',
    label: 'Screenshot Scanner',
    group: 'Data Capture',
    icon: Camera,
    description:
      'Extract round history multipliers from screenshots with editable user confirmation before saving to history.',
  },
  {
    id: 'history',
    label: 'History',
    group: 'Data Capture',
    icon: Database,
    description:
      'Searchable, filterable offline ledger of all recorded multipliers with inline editing and CSV export.',
  },
  {
    id: 'scientific',
    label: 'Scientific Lab',
    group: 'Analysis & Math',
    icon: FlaskConical,
    description:
      'Configurable fairness mathematics, Bayesian smoothing, randomness tests, validation-weighted probabilities, and chronological backtesting.',
  },
  {
    id: 'ai',
    label: 'AI Analysis',
    group: 'Analysis & Math',
    icon: BrainCircuit,
    description:
      'Out-of-sample model evaluation against the 97% RTP Pareto baseline, statistical anomaly checks, and adaptive weights.',
  },
  {
    id: 'probability',
    label: 'Probability Calculator',
    group: 'Analysis & Math',
    icon: Calculator,
    description:
      'Exact 97% RTP Pareto survival odds, streak risk probabilities, expected value, and empirical history comparisons.',
  },
  {
    id: 'simulator',
    label: 'Strategy Simulator',
    group: 'Risk & Audit',
    icon: TrendingUp,
    description:
      'Historical backtesting, Monte Carlo percentile fan curves, and bankroll stop-loss / take-profit stress tests.',
  },
  {
    id: 'fairness',
    label: 'Fairness Checker',
    group: 'Risk & Audit',
    icon: ShieldCheck,
    description:
      'Offline cryptographic SHA-512 and HMAC-SHA256 verifier for documented Provably Fair crash rounds.',
  },
  {
    id: 'admin',
    label: 'Admin Access',
    group: 'System',
    icon: KeyRound,
    description:
      'Generate phone-locked 1-month, 3-month, 6-month, or 1-year customer passwords and manage the Admin Telegram link.',
  },
  {
    id: 'settings',
    label: 'Settings',
    group: 'System',
    icon: SettingsIcon,
    description:
      'Local storage diagnostics, binary/JSON/CSV backup & restore, GitHub APK updates, and Android build instructions.',
  },
];

const NAV_GROUPS: Array<NavSectionItem['group']> = [
  'Overview',
  'Data Capture',
  'Analysis & Math',
  'Risk & Audit',
  'System',
];

function formatSequenceRows(values: number[], perRow = 10): string {
  const rows: string[] = [];
  for (let i = 0; i < values.length; i += perRow) {
    rows.push(values.slice(i, i + perRow).join(', '));
  }
  return rows.join('\n');
}

function toChronological(
  values: number[],
  orderMode: SequenceOrderMode
): number[] {
  return orderMode === 'newest-first' ? [...values].reverse() : [...values];
}

function fromChronological(
  chronological: number[],
  orderMode: SequenceOrderMode
): number[] {
  return orderMode === 'newest-first'
    ? [...chronological].reverse()
    : [...chronological];
}

const DEFAULT_ORDER_MODE: SequenceOrderMode = 'newest-first';
const SAVED_INPUT_KEY = 'sequencelab_saved_input_v1';
const REFRESHED_MODE_KEY = 'aviator_predict_refreshed_mode_v1';
const REFRESHED_NOTICE_TEXT =
  'Refreshing mode active — upload an odd image or add/track odds to start predicting.';
const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');

interface SavedInputDraft {
  text: string;
  orderMode: SequenceOrderMode;
}

function loadSavedInput(): SavedInputDraft | null {
  try {
    const raw = window.localStorage.getItem(SAVED_INPUT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedInputDraft>;
    if (typeof parsed.text !== 'string') return null;
    const mode: SequenceOrderMode =
      parsed.orderMode === 'oldest-first' ? 'oldest-first' : 'newest-first';
    return { text: parsed.text, orderMode: mode };
  } catch {
    return null;
  }
}

function saveInputDraft(text: string, orderMode: SequenceOrderMode): void {
  try {
    window.localStorage.setItem(
      SAVED_INPUT_KEY,
      JSON.stringify({ text, orderMode })
    );
  } catch {
    // Ignore storage quota errors gracefully
  }
}

function clearSavedInput(): void {
  try {
    window.localStorage.removeItem(SAVED_INPUT_KEY);
  } catch {
    // Ignore storage errors gracefully
  }
}

function isRefreshedModeActive(): boolean {
  try {
    return window.localStorage.getItem(REFRESHED_MODE_KEY) === 'true';
  } catch {
    return false;
  }
}

function setRefreshedModeActive(active: boolean): void {
  try {
    if (active) {
      window.localStorage.setItem(REFRESHED_MODE_KEY, 'true');
    } else {
      window.localStorage.removeItem(REFRESHED_MODE_KEY);
    }
  } catch {
    // Ignore storage errors gracefully
  }
}

function getInitialState() {
  const store = loadMemoryStore();
  const savedDraft = loadSavedInput();

  if (savedDraft && parseNumberInput(savedDraft.text).values.length > 0) {
    const rawVals = parseNumberInput(savedDraft.text).values;
    const chrono = toChronological(rawVals, savedDraft.orderMode);
    const initialAnalysis = analyzeSequence(chrono, DEFAULT_THRESHOLDS);
    const initialPattern: [StateCategory, StateCategory, StateCategory] =
      initialAnalysis.lastThreeStates ?? ['Low', 'Low', 'Medium'];
    return {
      store,
      initialText: savedDraft.text,
      initialOrderMode: savedDraft.orderMode,
      isSample: false,
      isRefreshedMode: false,
      initialAnalysis,
      initialPattern,
    };
  }

  const latestSaved = store.segments[store.segments.length - 1];
  const hasSavedSegment = Boolean(latestSaved && latestSaved.values.length > 0);
  if (!hasSavedSegment && isRefreshedModeActive()) {
    return {
      store,
      initialText: '',
      initialOrderMode: DEFAULT_ORDER_MODE,
      isSample: false,
      isRefreshedMode: true,
      initialAnalysis: analyzeSequence([], DEFAULT_THRESHOLDS),
      initialPattern: [
        'Low',
        'Low',
        'Medium',
      ] as [StateCategory, StateCategory, StateCategory],
    };
  }

  const chronologicalValues = hasSavedSegment
    ? latestSaved.values
    : [...SAMPLE_NUMBERS];
  const displayValues = fromChronological(
    chronologicalValues,
    DEFAULT_ORDER_MODE
  );
  const initialText = formatSequenceRows(displayValues);
  const initialAnalysis = analyzeSequence(
    chronologicalValues,
    DEFAULT_THRESHOLDS
  );
  const initialPattern: [StateCategory, StateCategory, StateCategory] =
    initialAnalysis.lastThreeStates ?? ['Low', 'Low', 'Medium'];

  return {
    store,
    initialText,
    initialOrderMode: DEFAULT_ORDER_MODE,
    isSample: !hasSavedSegment,
    isRefreshedMode: false,
    initialAnalysis,
    initialPattern,
  };
}

export default function App() {
  const initial = useMemo(() => getInitialState(), []);

  // Offline APK authentication, one-time login persistence & 3-hour free trial watchdog
  const [accessSession, setAccessSession] = useState<AccessSession | null>(() =>
    restoreSavedSession()
  );
  const [expiredNotice, setExpiredNotice] = useState<string | null>(null);
  const [sessionTick, setSessionTick] = useState<number>(() => Date.now());

  // Active section & mobile sidebar drawer
  const [activeSection, setActiveSection] = useState<SectionId>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);
  const [showFullDashboard, setShowFullDashboard] = useState<boolean>(false);
  const [refreshNotice, setRefreshNotice] = useState<string | null>(() =>
    initial.isRefreshedMode ? REFRESHED_NOTICE_TEXT : null
  );
  const refreshBackupRef = useRef<{
    rawInput: string;
    orderMode: SequenceOrderMode;
    memoryStore: AdaptiveMemoryStore;
    latestVerification: VerificationEntry | null;
  } | null>(null);
  const [sessionGuard, setSessionGuard] = useState<SessionGuardState>(() =>
    loadSessionGuard()
  );

  const handleUpdateSessionGuard = (next: SessionGuardState) => {
    setSessionGuard(next);
    saveSessionGuard(next);
  };

  // Offline SQLite reactivity counter & local fairness audit log
  const [dbVersion, setDbVersion] = useState<number>(0);
  const [fairnessAuditLog, setFairnessAuditLog] = useState<
    StoredFairnessAuditRecord[]
  >(() => loadFairnessAuditLog());

  // Native Android Floating Overlay state (SYSTEM_ALERT_WINDOW)
  const [overlaySupported, setOverlaySupported] = useState<boolean>(() =>
    isNativeAndroidOverlaySupported()
  );
  const [overlayPermissionGranted, setOverlayPermissionGranted] =
    useState<boolean>(false);
  const [overlayRunning, setOverlayRunning] = useState<boolean>(false);
  const [overlayAutoRecordActive, setOverlayAutoRecordActive] =
    useState<boolean>(false);
  const [overlayStatusMsg, setOverlayStatusMsg] = useState<string | null>(null);

  // Persistent background memory & self-correction store
  const [memoryStore, setMemoryStore] = useState<AdaptiveMemoryStore>(
    initial.store
  );
  const [latestVerification, setLatestVerification] =
    useState<VerificationEntry | null>(initial.store.verifications[0] ?? null);

  const [showApkModal, setShowApkModal] = useState<boolean>(false);

  // GitHub APK update state
  const [githubRepoInput, setGithubRepoInput] = useState<string>(() =>
    loadSavedGithubRepo()
  );
  const [updateInfo, setUpdateInfo] = useState<AppUpdateInfo | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState<boolean>(false);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [inAppUpdateProgress, setInAppUpdateProgress] =
    useState<InAppUpdateProgress | null>(null);
  const [dismissedUpdateBanner, setDismissedUpdateBanner] =
    useState<boolean>(false);

  // Sequence form inputs & committed analysis
  const [rawInput, setRawInput] = useState<string>(initial.initialText);
  const [orderMode, setOrderMode] = useState<SequenceOrderMode>(
    initial.initialOrderMode
  );
  const [isSampleData, setIsSampleData] = useState<boolean>(initial.isSample);
  const [dedupeNotice, setDedupeNotice] = useState<string | null>(null);

  const [committedRaw, setCommittedRaw] = useState<string>(initial.initialText);
  const [committedOrderMode, setCommittedOrderMode] =
    useState<SequenceOrderMode>(initial.initialOrderMode);
  const [analysis, setAnalysis] = useState(initial.initialAnalysis);

  const [selectedPattern, setSelectedPattern] = useState<
    [StateCategory, StateCategory, StateCategory]
  >(initial.initialPattern);
  const [highlightedRounds, setHighlightedRounds] = useState<number[] | null>(
    null
  );

  // Quick screenshot & typed-odd state (used on Dashboard, Live Tracker & Add Results)
  const [screenshotStatus, setScreenshotStatus] =
    useState<ScreenshotStatus | null>(null);
  const [ocrProgressText, setOcrProgressText] = useState<string>(
    'Reading screenshot & running all methods...'
  );
  const [dashboardQuickOdd, setDashboardQuickOdd] = useState<string>('');
  const dashboardFileRef = useRef<HTMLInputElement | null>(null);
  const previewUrlRef = useRef<string | null>(null);
  const lastUploadRef = useRef<{ file: File; mode: ImportMode } | null>(null);

  const revokePreviewUrl = () => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      revokePreviewUrl();
    };
  }, []);

  // Initialize offline SQLite engine & migrate legacy data losslessly
  useEffect(() => {
    let active = true;
    void sqliteDb.init(initial.store).then((ready) => {
      if (!active || !ready) return;
      const storedRows = sqliteDb.getAllRoundsChronological();
      if (isRefreshedModeActive() && initial.isRefreshedMode) {
        if (storedRows.length > 0) {
          sqliteDb.clearAllRounds();
        }
      } else if (storedRows.length === 0 && !initial.isSample) {
        const draftVals = parseNumberInput(initial.initialText).values;
        const chrono = toChronological(draftVals, initial.initialOrderMode);
        if (chrono.length > 0) {
          sqliteDb.appendRounds(chrono, 'migrated', 'Initial saved sequence');
        }
      } else if (storedRows.length > 0 && initial.isSample) {
        const chrono = storedRows.map((r) => r.multiplier);
        const display = fromChronological(chrono, DEFAULT_ORDER_MODE);
        const text = formatSequenceRows(display);
        const nextAnalysis = analyzeSequence(chrono, DEFAULT_THRESHOLDS);
        setRawInput(text);
        setCommittedRaw(text);
        setIsSampleData(false);
        setAnalysis(nextAnalysis);
        if (nextAnalysis.lastThreeStates) {
          setSelectedPattern([...nextAnalysis.lastThreeStates]);
        }
      }
      setDbVersion((v) => v + 1);
      // After SQLite is ready, pull any expanded history or tracked Pinks saved in the native APK vault
      void refreshOverlayStatusRef.current();
    });
    return () => {
      active = false;
    };
    // Run once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const dbStats = useMemo(() => {
    void dbVersion;
    return sqliteDb.getStats();
  }, [dbVersion]);

  const allSqliteRows = useMemo(() => {
    void dbVersion;
    return sqliteDb.getAllRoundsChronological();
  }, [dbVersion]);

  const savedPinkEvents = useMemo(() => {
    void dbVersion;
    return sqliteDb.getAllPinkEventsChronological();
  }, [dbVersion]);

  const handleGithubRepoChange = (value: string) => {
    setGithubRepoInput(value);
    saveGithubRepo(value);
    setUpdateError(null);
  };

  const runUpdateCheck = useCallback(
    async (silent: boolean) => {
      const slug = parseGithubRepoSlug(githubRepoInput);
      if (!slug) {
        if (!silent) {
          setUpdateError(
            'Enter a valid GitHub repository (e.g. username/aviator-predict) first.'
          );
        }
        return;
      }

      setCheckingUpdate(true);
      if (!silent) setUpdateError(null);
      try {
        const info = await checkForGithubUpdate(slug);
        setUpdateInfo(info);
        setUpdateError(null);
        if (info.hasUpdate) setDismissedUpdateBanner(false);
      } catch (err: unknown) {
        if (!silent) {
          setUpdateError(
            err instanceof Error
              ? err.message
              : 'Could not check GitHub releases.'
          );
        }
      } finally {
        setCheckingUpdate(false);
      }
    },
    [githubRepoInput]
  );

  useEffect(() => {
    if (parseGithubRepoSlug(githubRepoInput)) {
      void runUpdateCheck(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    return subscribeInAppUpdateProgress((progress) => {
      setInAppUpdateProgress(progress);
    });
  }, []);

  const handleInstallUpdateInApp = useCallback(
    async (customUrl?: string, customVersion?: string) => {
      const targetUrl = customUrl ?? updateInfo?.downloadUrl;
      const targetVersion =
        customVersion ?? updateInfo?.latestVersion ?? 'latest';
      if (!targetUrl) return;
      setUpdateError(null);
      await downloadAndInstallApkInApp(targetUrl, targetVersion, (progress) => {
        setInAppUpdateProgress(progress);
      });
    },
    [updateInfo]
  );

  const draftPreview = useMemo(() => parseNumberInput(rawInput), [rawInput]);

  const hasUnappliedChanges = useMemo(() => {
    return rawInput !== committedRaw || orderMode !== committedOrderMode;
  }, [rawInput, committedRaw, orderMode, committedOrderMode]);

  const matchResult = useMemo(
    () => matchThreeGram(analysis.states, analysis.values, selectedPattern),
    [analysis.states, analysis.values, selectedPattern]
  );

  const adaptiveResult = useMemo(() => {
    const activeTimestamps =
      !isSampleData && allSqliteRows.length === analysis.values.length
        ? allSqliteRows.map((r) => r.recordedAt)
        : undefined;
    const pinkTimestamps =
      !isSampleData && savedPinkEvents.length > 0
        ? savedPinkEvents.map((p) => p.crashTimeMs)
        : undefined;
    return computeAdaptivePrediction(
      analysis.values,
      analysis.thresholds,
      memoryStore,
      { activeTimestamps, pinkTimestamps }
    );
  }, [
    analysis.values,
    analysis.thresholds,
    memoryStore,
    isSampleData,
    allSqliteRows,
    savedPinkEvents,
  ]);

  const persistStore = (nextStore: AdaptiveMemoryStore) => {
    setMemoryStore(nextStore);
    saveMemoryStore(nextStore);
    if (sqliteDb.isReady() && nextStore.verifications.length > 0) {
      sqliteDb.syncVerifications(nextStore.verifications);
      setDbVersion((v) => v + 1);
    }
  };

  const syncSequenceToSqlite = (
    chronologicalValues: number[],
    source: RoundSource,
    explicitTailTimestamps?: number[]
  ) => {
    if (!sqliteDb.isReady()) return;
    sqliteDb.replaceAllRounds(chronologicalValues, source, explicitTailTimestamps);
    setDbVersion((v) => v + 1);
  };

  const runAnalysis = (
    inputText: string,
    thresholds: Thresholds,
    options?: {
      source?: 'manual' | 'screenshot' | 'sample';
      sqliteSource?: RoundSource;
      syncSqlite?: boolean;
      recordInBackground?: boolean;
      baseStore?: AdaptiveMemoryStore;
      overrideOrderMode?: SequenceOrderMode;
      explicitTailTimestamps?: number[];
    }
  ) => {
    const activeOrder = options?.overrideOrderMode ?? orderMode;
    const { values: rawValues } = parseNumberInput(inputText);
    const chronologicalValues = toChronological(rawValues, activeOrder);
    const nextAnalysis = analyzeSequence(chronologicalValues, thresholds);
    setCommittedRaw(inputText);
    setCommittedOrderMode(activeOrder);
    setAnalysis(nextAnalysis);
    setHighlightedRounds(null);
    if (nextAnalysis.lastThreeStates) {
      setSelectedPattern([...nextAnalysis.lastThreeStates]);
    }

    const source = options?.source ?? 'manual';
    if (options?.syncSqlite !== false && source !== 'sample') {
      const sqlSrc: RoundSource =
        options?.sqliteSource ??
        (source === 'screenshot' ? 'screenshot' : 'manual');
      syncSequenceToSqlite(
        chronologicalValues,
        sqlSrc,
        options?.explicitTailTimestamps
      );
    }

    const activeStore = options?.baseStore ?? memoryStore;
    const shouldSave = options?.recordInBackground ?? true;

    if (shouldSave && activeStore.enabled && chronologicalValues.length > 0) {
      const ingested = ingestSequenceToMemory(
        activeStore,
        chronologicalValues,
        thresholds,
        source
      );

      if (ingested.autoVerified) {
        setLatestVerification(ingested.autoVerified);
      }

      const freshRows = sqliteDb.isReady()
        ? sqliteDb.getAllRoundsChronological()
        : [];
      const freshPinks = sqliteDb.isReady()
        ? sqliteDb.getAllPinkEventsChronological()
        : [];
      const freshAdaptive = computeAdaptivePrediction(
        chronologicalValues,
        thresholds,
        ingested.store,
        {
          activeTimestamps:
            freshRows.length === chronologicalValues.length
              ? freshRows.map((r) => r.recordedAt)
              : undefined,
          pinkTimestamps:
            freshPinks.length > 0
              ? freshPinks.map((p) => p.crashTimeMs)
              : undefined,
        }
      );

      const updatedStore: AdaptiveMemoryStore = {
        ...ingested.store,
        lastPendingPrediction:
          freshAdaptive.prediction && chronologicalValues.length >= 2
            ? {
                tailSignature: chronologicalValues.slice(
                  -Math.min(5, chronologicalValues.length)
                ),
                predictedValue: freshAdaptive.prediction.pointEstimate,
                rangeLow: freshAdaptive.prediction.rangeLow,
                rangeHigh: freshAdaptive.prediction.rangeHigh,
                predictedState: freshAdaptive.prediction.predictedState,
                thresholds,
              }
            : ingested.store.lastPendingPrediction,
      };

      persistStore(updatedStore);
    } else if (options?.baseStore) {
      persistStore(options.baseStore);
    }
  };

  const updateUserInput = (
    nextText: string,
    nextOrder: SequenceOrderMode = orderMode
  ) => {
    const hasOdds = parseNumberInput(nextText).values.length > 0;
    setRawInput(nextText);
    setIsSampleData(false);
    saveInputDraft(nextText, nextOrder);
    if (hasOdds) {
      setRefreshedModeActive(false);
      setRefreshNotice(null);
    } else {
      setRefreshedModeActive(true);
      setRefreshNotice(REFRESHED_NOTICE_TEXT);
    }
  };

  const handleRawInputChange = (nextText: string) => {
    setDedupeNotice(null);
    updateUserInput(nextText, orderMode);
  };

  const handlePasteNumbers = (
    pastedText: string,
    replaceSelectionAll: boolean
  ) => {
    const pastedValues = parseNumberInput(pastedText).values;
    if (pastedValues.length === 0) return;

    const existingValues =
      replaceSelectionAll || isSampleData
        ? []
        : parseNumberInput(rawInput).values;

    const result = mergeSequencesDeduplicated(
      existingValues,
      pastedValues,
      orderMode
    );
    const formatted = formatSequenceRows(result.merged);
    updateUserInput(formatted, orderMode);

    if (result.removedDuplicates > 0) {
      setDedupeNotice(
        `Saved in input · ${result.addedCount} new ${
          result.addedCount === 1 ? 'odd' : 'odds'
        } added · ${result.removedDuplicates} replicated ${
          result.removedDuplicates === 1 ? 'odd' : 'odds'
        } removed`
      );
    } else {
      setDedupeNotice(
        `Saved ${result.addedCount} pasted ${
          result.addedCount === 1 ? 'odd' : 'odds'
        } in input`
      );
    }

    runAnalysis(formatted, DEFAULT_THRESHOLDS, {
      source: 'manual',
      sqliteSource: 'manual',
      recordInBackground: true,
    });
  };

  const handleAnalyze = () => {
    if (draftPreview.values.length === 0) return;
    const deduped = deduplicateRepeatedBlocks(draftPreview.values, 3);
    let finalText = rawInput;
    if (deduped.removedCount > 0) {
      finalText = formatSequenceRows(deduped.values);
      setDedupeNotice(
        `Removed ${deduped.removedCount} replicated ${
          deduped.removedCount === 1 ? 'odd' : 'odds'
        } before analyzing`
      );
    } else {
      setDedupeNotice(null);
    }
    updateUserInput(finalText, orderMode);
    runAnalysis(finalText, DEFAULT_THRESHOLDS, {
      source: 'manual',
      sqliteSource: 'manual',
      recordInBackground: true,
    });
  };

  const handleOrderModeChange = (nextMode: SequenceOrderMode) => {
    setOrderMode(nextMode);
    if (!isSampleData) {
      saveInputDraft(rawInput, nextMode);
    }
    if (draftPreview.values.length > 0) {
      runAnalysis(rawInput, DEFAULT_THRESHOLDS, {
        source: 'manual',
        syncSqlite: !isSampleData,
        recordInBackground: false,
        overrideOrderMode: nextMode,
      });
    }
  };

  const handleLoadSample = () => {
    const sampleDisplay = formatSequenceRows(
      fromChronological([...SAMPLE_NUMBERS], orderMode)
    );
    revokePreviewUrl();
    lastUploadRef.current = null;
    setScreenshotStatus(null);
    setDedupeNotice(null);
    setRefreshedModeActive(false);
    setRefreshNotice(null);
    setRawInput(sampleDisplay);
    setIsSampleData(true);
    clearSavedInput();
    runAnalysis(sampleDisplay, DEFAULT_THRESHOLDS, {
      source: 'sample',
      syncSqlite: false,
      recordInBackground: false,
    });
  };

  const handleClear = () => {
    revokePreviewUrl();
    lastUploadRef.current = null;
    setScreenshotStatus(null);
    setDedupeNotice(null);
    setRawInput('');
    setIsSampleData(false);
    clearSavedInput();
    setRefreshedModeActive(true);
    setRefreshNotice(REFRESHED_NOTICE_TEXT);
    runAnalysis('', DEFAULT_THRESHOLDS, {
      syncSqlite: true,
      recordInBackground: false,
    });
  };

  const handleReverseSequence = () => {
    const { values } = parseNumberInput(rawInput);
    if (values.length < 2) return;
    const reversedText = formatSequenceRows([...values].reverse());
    setDedupeNotice(null);
    updateUserInput(reversedText, orderMode);
    runAnalysis(reversedText, DEFAULT_THRESHOLDS, {
      source: 'manual',
      sqliteSource: 'manual',
      recordInBackground: true,
    });
  };

  const handleRecordActual = (
    actualValue: number,
    sqliteSource: RoundSource = 'live',
    recordedAtMs?: number
  ) => {
    if (!adaptiveResult.prediction) return;
    const { store: verifiedStore, entry } = recordManualVerification(
      memoryStore,
      adaptiveResult.prediction,
      actualValue,
      DEFAULT_THRESHOLDS
    );
    setLatestVerification(entry);

    const existing = isSampleData ? [] : parseNumberInput(rawInput).values;
    const extended =
      orderMode === 'newest-first'
        ? [actualValue, ...existing]
        : [...existing, actualValue];
    const nextText = formatSequenceRows(extended);
    setDedupeNotice(null);
    updateUserInput(nextText, orderMode);

    runAnalysis(nextText, DEFAULT_THRESHOLDS, {
      source: 'manual',
      sqliteSource,
      recordInBackground: true,
      baseStore: verifiedStore,
      explicitTailTimestamps:
        recordedAtMs && recordedAtMs > 0 ? [recordedAtMs] : undefined,
    });
  };

  const handleAddSingleOdd = (
    value: number,
    sqliteSource: RoundSource = 'manual',
    recordedAtMs?: number
  ) => {
    setRefreshNotice(null);
    if (adaptiveResult.prediction && memoryStore.enabled && !isSampleData) {
      handleRecordActual(value, sqliteSource, recordedAtMs);
      return;
    }
    const existing = isSampleData ? [] : parseNumberInput(rawInput).values;
    const extended =
      orderMode === 'newest-first' ? [value, ...existing] : [...existing, value];
    const nextText = formatSequenceRows(extended);
    setDedupeNotice(null);
    updateUserInput(nextText, orderMode);
    runAnalysis(nextText, DEFAULT_THRESHOLDS, {
      source: 'manual',
      sqliteSource,
      recordInBackground: true,
      explicitTailTimestamps:
        recordedAtMs && recordedAtMs > 0 ? [recordedAtMs] : undefined,
    });
  };

  const handleUndoLastOdd = () => {
    const existing = parseNumberInput(rawInput).values;
    if (existing.length === 0) return;
    const trimmed =
      orderMode === 'newest-first' ? existing.slice(1) : existing.slice(0, -1);
    const nextText = formatSequenceRows(trimmed);
    setDedupeNotice(null);
    updateUserInput(nextText, orderMode);
    runAnalysis(nextText, DEFAULT_THRESHOLDS, {
      source: 'manual',
      sqliteSource: 'live',
      recordInBackground: false,
    });
  };

  const handleConfirmBatchValues = (
    incomingValues: number[],
    mode: ImportMode,
    sqliteSource: RoundSource
  ) => {
    if (incomingValues.length === 0) return;
    const existingValues =
      mode === 'merge' && !isSampleData
        ? parseNumberInput(rawInput).values
        : [];
    const mergedResult = mergeSequencesDeduplicated(
      existingValues,
      incomingValues,
      orderMode
    );
    const formatted = formatSequenceRows(mergedResult.merged);
    updateUserInput(formatted, orderMode);
    if (mergedResult.removedDuplicates > 0) {
      setDedupeNotice(
        `Saved ${mergedResult.addedCount} new odds · ${mergedResult.removedDuplicates} replicated removed`
      );
    } else {
      setDedupeNotice(null);
    }
    runAnalysis(formatted, DEFAULT_THRESHOLDS, {
      source: sqliteSource === 'screenshot' ? 'screenshot' : 'manual',
      sqliteSource,
      recordInBackground: true,
    });
  };

  const handleUpdateSqliteRound = (id: number, newMultiplier: number) => {
    if (!sqliteDb.updateRoundMultiplier(id, newMultiplier)) return;
    const rows = sqliteDb.getAllRoundsChronological();
    const chrono = rows.map((r) => r.multiplier);
    const display = fromChronological(chrono, orderMode);
    const nextText = formatSequenceRows(display);
    updateUserInput(nextText, orderMode);
    runAnalysis(nextText, DEFAULT_THRESHOLDS, {
      source: 'manual',
      syncSqlite: false,
      recordInBackground: false,
    });
    setDbVersion((v) => v + 1);
  };

  const handleDeleteSqliteRound = (id: number) => {
    if (!sqliteDb.deleteRound(id)) return;
    const rows = sqliteDb.getAllRoundsChronological();
    const chrono = rows.map((r) => r.multiplier);
    const display = fromChronological(chrono, orderMode);
    const nextText = formatSequenceRows(display);
    updateUserInput(nextText, orderMode);
    runAnalysis(nextText, DEFAULT_THRESHOLDS, {
      source: 'manual',
      syncSqlite: false,
      recordInBackground: false,
    });
    setDbVersion((v) => v + 1);
  };

  const handleExportCsv = () => {
    const rows = sqliteDb.getAllRoundsChronological();
    const csv = buildRoundsCsv(rows);
    const dateStr = new Date().toISOString().slice(0, 10);
    triggerTextDownload(
      csv,
      `aviator-predict-rounds-${dateStr}.csv`,
      'text/csv;charset=utf-8'
    );
  };

  const handleExportSqlite = () => {
    const bytes = sqliteDb.exportBinary();
    if (!bytes) return;
    const dateStr = new Date().toISOString().slice(0, 10);
    triggerBinaryDownload(bytes, `aviator-predict-${dateStr}.db`);
  };

  const handleImportSqlite = async (bytes: Uint8Array): Promise<boolean> => {
    const ok = await sqliteDb.importBinary(bytes);
    if (!ok) return false;
    const rows = sqliteDb.getAllRoundsChronological();
    const chrono = rows.map((r) => r.multiplier);
    if (chrono.length > 0) {
      const display = fromChronological(chrono, orderMode);
      const nextText = formatSequenceRows(display);
      updateUserInput(nextText, orderMode);
      runAnalysis(nextText, DEFAULT_THRESHOLDS, {
        source: 'manual',
        syncSqlite: false,
        recordInBackground: true,
      });
    }
    setDbVersion((v) => v + 1);
    return true;
  };

  const handleToggleLearning = (enabled: boolean) => {
    persistStore({ ...memoryStore, enabled });
  };

  const handleClearMemory = () => {
    const cleared = clearMemoryStore();
    setMemoryStore(cleared);
    setLatestVerification(null);
  };

  const handleClearAllData = () => {
    sqliteDb.clearAllRounds();
    const cleared = clearMemoryStore();
    setMemoryStore(cleared);
    setLatestVerification(null);
    clearSavedInput();
    setRefreshedModeActive(true);
    setRawInput('');
    setIsSampleData(false);
    runAnalysis('', DEFAULT_THRESHOLDS, {
      syncSqlite: false,
      recordInBackground: false,
    });
    setDbVersion((v) => v + 1);
  };

  const handleRefreshSession = () => {
    if (rawInput.trim().length > 0 && !isSampleData) {
      refreshBackupRef.current = {
        rawInput,
        orderMode,
        memoryStore,
        latestVerification,
      };
    } else if (!isRefreshedModeActive()) {
      refreshBackupRef.current = null;
    }
    revokePreviewUrl();
    lastUploadRef.current = null;
    setScreenshotStatus(null);
    setDedupeNotice(null);
    setDashboardQuickOdd('');
    handleClearAllData();
    if (overlaySupported) {
      void drainPendingOverlayOdds();
      void updateFloatingOverlay(buildOverlayPayload(null, null, 0, [], [], []));
    }
    setRefreshNotice(REFRESHED_NOTICE_TEXT);
  };

  const handleUndoRefreshSession = () => {
    const backup = refreshBackupRef.current;
    if (!backup) {
      setRefreshNotice(null);
      return;
    }
    refreshBackupRef.current = null;
    setRefreshNotice(null);
    handleRestoreBackup({
      memoryStore: backup.memoryStore,
      savedInput: { text: backup.rawInput, orderMode: backup.orderMode },
    });
    setLatestVerification(backup.latestVerification);
  };

  const handleRestoreBackup = (payload: {
    memoryStore: AdaptiveMemoryStore;
    savedInput: { text: string; orderMode: SequenceOrderMode } | null;
  }) => {
    persistStore(payload.memoryStore);
    setLatestVerification(payload.memoryStore.verifications[0] ?? null);

    if (payload.savedInput && payload.savedInput.text.trim().length > 0) {
      setOrderMode(payload.savedInput.orderMode);
      updateUserInput(payload.savedInput.text, payload.savedInput.orderMode);
      runAnalysis(payload.savedInput.text, DEFAULT_THRESHOLDS, {
        source: 'manual',
        sqliteSource: 'migrated',
        syncSqlite: true,
        recordInBackground: false,
        baseStore: payload.memoryStore,
        overrideOrderMode: payload.savedInput.orderMode,
      });
    } else {
      const latestSeg =
        payload.memoryStore.segments[payload.memoryStore.segments.length - 1];
      if (latestSeg && latestSeg.values.length > 0) {
        const displayVals = fromChronological(latestSeg.values, orderMode);
        const restoredText = formatSequenceRows(displayVals);
        updateUserInput(restoredText, orderMode);
        runAnalysis(restoredText, DEFAULT_THRESHOLDS, {
          source: 'manual',
          sqliteSource: 'migrated',
          syncSqlite: true,
          recordInBackground: false,
          baseStore: payload.memoryStore,
        });
      }
    }
  };

  const handleDismissScreenshot = () => {
    revokePreviewUrl();
    lastUploadRef.current = null;
    setScreenshotStatus(null);
  };

  const handleRetryScreenshot = () => {
    if (lastUploadRef.current) {
      void handleUploadScreenshot(
        lastUploadRef.current.file,
        lastUploadRef.current.mode
      );
    }
  };

  const handleUploadScreenshot = async (file: File, mode: ImportMode) => {
    lastUploadRef.current = { file, mode };
    if (!file.type.startsWith('image/')) {
      revokePreviewUrl();
      setScreenshotStatus({
        previewUrl: '',
        fileName: file.name,
        state: 'error',
        errorMessage:
          'Please select a valid image file (PNG, JPG, WebP, or GIF).',
      });
      return;
    }

    revokePreviewUrl();
    const previewUrl = URL.createObjectURL(file);
    previewUrlRef.current = previewUrl;

    setScreenshotStatus({
      previewUrl,
      fileName: file.name || 'clipboard-screenshot.png',
      state: 'extracting',
    });
    setOcrProgressText('Reading screenshot & running all methods...');

    try {
      const ocr = await extractNumbersFromScreenshot(
        file,
        API_BASE,
        (stage) => setOcrProgressText(stage)
      );
      const extracted = ocr.numbers;

      const existingValues =
        mode === 'merge' && !isSampleData
          ? parseNumberInput(rawInput).values
          : [];
      const mergedResult = mergeSequencesDeduplicated(
        existingValues,
        extracted,
        orderMode
      );
      const formattedText = formatSequenceRows(mergedResult.merged);

      updateUserInput(formattedText, orderMode);
      if (mergedResult.removedDuplicates > 0) {
        setDedupeNotice(
          `Saved in input · ${mergedResult.addedCount} new ${
            mergedResult.addedCount === 1 ? 'odd' : 'odds'
          } merged · ${mergedResult.removedDuplicates} replicated ${
            mergedResult.removedDuplicates === 1 ? 'odd' : 'odds'
          } removed`
        );
      } else {
        setDedupeNotice(null);
      }

      runAnalysis(formattedText, DEFAULT_THRESHOLDS, {
        source: 'screenshot',
        sqliteSource: 'screenshot',
        recordInBackground: true,
      });

      const detailParts: string[] = [];
      if (mode === 'merge' && existingValues.length > 0) {
        detailParts.push(`${mergedResult.addedCount} new added`);
      }
      if (mergedResult.removedDuplicates > 0) {
        detailParts.push(
          `${mergedResult.removedDuplicates} replicated removed`
        );
      }
      detailParts.push(
        `${(ocr.elapsedMs / 1000).toFixed(1)}s · ${
          ocr.engine === 'cloud-vision' ? 'Vision OCR' : 'On-Device APK OCR'
        }`
      );
      if (ocr.orderNote) {
        detailParts.push(ocr.orderNote);
      }

      setScreenshotStatus({
        previewUrl,
        fileName: file.name || 'clipboard-screenshot.png',
        state: 'success',
        extractedCount: extracted.length,
        orderNote: detailParts.join(' · '),
      });
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : 'Failed to process screenshot. Please try again.';
      setScreenshotStatus({
        previewUrl,
        fileName: file.name || 'clipboard-screenshot.png',
        state: 'error',
        errorMessage: message,
      });
    }
  };

  const savedBackgroundRounds = useMemo(
    () =>
      Math.max(
        dbStats.roundCount,
        memoryStore.segments.reduce((sum, seg) => sum + seg.values.length, 0)
      ),
    [dbStats.roundCount, memoryStore.segments]
  );

  const isAdminSession = useMemo(
    () => isVerifiedAdminSession(accessSession),
    [accessSession]
  );

  const currentNav = useMemo(() => {
    const safeSection =
      activeSection === 'admin' && !isAdminSession ? 'dashboard' : activeSection;
    return NAV_SECTIONS.find((s) => s.id === safeSection) ?? NAV_SECTIONS[0];
  }, [activeSection, isAdminSession]);

  const getOverlayHistorySnapshot = useCallback(() => {
    const pinks = savedPinkEvents.map((p) => ({
      odd: p.multiplier,
      crashTimeMs: p.crashTimeMs,
      exactLive: p.exactLive,
    }));
    if (isSampleData || analysis.values.length === 0) {
      return {
        values: [] as number[],
        timestamps: [] as number[],
        trackedPinks: pinks,
      };
    }
    const vals = analysis.values;
    const ts =
      allSqliteRows.length === vals.length
        ? allSqliteRows.map((r) => r.recordedAt)
        : [];
    return { values: vals, timestamps: ts, trackedPinks: pinks };
  }, [isSampleData, analysis.values, allSqliteRows, savedPinkEvents]);

  // Keep fresh refs so native overlay events always use latest React state
  const overlayAddOddRef = useRef<
    (v: number, meta?: { id?: number; timestamp?: number }) => void
  >(() => {});
  overlayAddOddRef.current = (
    v: number,
    meta?: { id?: number; timestamp?: number }
  ) => {
    const ts = meta?.timestamp && meta.timestamp > 0 ? meta.timestamp : Date.now();
    if (v >= 10.0 && sqliteDb.isReady()) {
      sqliteDb.recordPinkEvents([
        { odd: v, crashTimeMs: ts, exactLive: true, source: 'live' },
      ]);
      setDbVersion((ver) => ver + 1);
    }
    handleAddSingleOdd(v, 'live', ts);
    if (meta?.id && meta.id > 0) {
      void ackPendingOverlayOdds(meta.id);
    }
  };

  const overlayPinkTrackedRef = useRef<
    (pink: { odd: number; crashTimeMs: number; exactLive: boolean }) => void
  >(() => {});
  overlayPinkTrackedRef.current = (pink) => {
    if (!sqliteDb.isReady()) return;
    const changed = sqliteDb.recordPinkEvents([
      {
        odd: pink.odd,
        crashTimeMs: pink.crashTimeMs,
        exactLive: pink.exactLive,
        source: 'live',
      },
    ]);
    if (changed > 0) {
      setDbVersion((ver) => ver + 1);
    }
  };

  const overlayPendingBatchRef = useRef<
    (pending: Array<{ id: number; value: number; timestamp: number }>) => void
  >(() => {});
  overlayPendingBatchRef.current = (pending) => {
    if (pending.length === 0) return;
    setRefreshNotice(null);
    if (sqliteDb.isReady()) {
      const batchPinks = pending
        .filter((p) => p.value >= 10.0)
        .map((p) => ({
          odd: p.value,
          crashTimeMs: p.timestamp,
          exactLive: true,
          source: 'live',
        }));
      if (batchPinks.length > 0) {
        sqliteDb.recordPinkEvents(batchPinks);
        setDbVersion((ver) => ver + 1);
      }
    }
    if (pending.length === 1) {
      handleAddSingleOdd(pending[0].value, 'live', pending[0].timestamp);
      return;
    }
    const existing = isSampleData ? [] : parseNumberInput(rawInput).values;
    const chronoAdded = pending.map((p) => p.value);
    const chronoAddedTs = pending.map((p) => p.timestamp);
    const orderedAdded =
      orderMode === 'newest-first' ? [...chronoAdded].reverse() : chronoAdded;
    const extended =
      orderMode === 'newest-first'
        ? [...orderedAdded, ...existing]
        : [...existing, ...orderedAdded];
    const nextText = formatSequenceRows(extended);
    setDedupeNotice(null);
    updateUserInput(nextText, orderMode);
    runAnalysis(nextText, DEFAULT_THRESHOLDS, {
      source: 'manual',
      sqliteSource: 'live',
      recordInBackground: true,
      explicitTailTimestamps: chronoAddedTs,
    });
  };

  const overlayHistorySyncRef = useRef<(valuesNewestFirst: number[]) => void>(
    () => {}
  );
  overlayHistorySyncRef.current = (valuesNewestFirst: number[]) => {
    if (valuesNewestFirst.length === 0) return;
    setRefreshNotice(null);
    const incomingOrdered =
      orderMode === 'newest-first'
        ? valuesNewestFirst
        : [...valuesNewestFirst].reverse();
    const existingValues = isSampleData
      ? []
      : parseNumberInput(rawInput).values;
    const mergedResult = mergeSequencesDeduplicated(
      existingValues,
      incomingOrdered,
      orderMode
    );
    if (!isSampleData && mergedResult.addedCount === 0) {
      const snap = getOverlayHistorySnapshot();
      const payload = buildOverlayPayload(
        adaptiveResult.prediction,
        latestVerification,
        analysis.values.length,
        snap.values,
        snap.timestamps,
        snap.trackedPinks
      );
      void updateFloatingOverlay(payload);
      return;
    }
    if (
      !isSampleData &&
      existingValues.length > 0 &&
      mergedResult.addedCount === 1 &&
      adaptiveResult.prediction &&
      memoryStore.enabled
    ) {
      handleRecordActual(valuesNewestFirst[0], 'live', Date.now());
      return;
    }
    const formatted = formatSequenceRows(mergedResult.merged);
    updateUserInput(formatted, orderMode);
    setDedupeNotice(null);
    runAnalysis(formatted, DEFAULT_THRESHOLDS, {
      source: 'manual',
      sqliteSource: 'live',
      recordInBackground: true,
    });
  };

  const refreshOverlayStatus = useCallback(async () => {
    const perm = await checkOverlayPermission();
    setOverlaySupported(perm.supported || isNativeAndroidOverlaySupported());
    setOverlayPermissionGranted(perm.granted);
    if (perm.supported) {
      const [running, autoActive, pendingBundle] = await Promise.all([
        isFloatingOverlayRunning(),
        isAutoRecordRunning(),
        drainPendingOverlayOdds(),
      ]);
      setOverlayRunning(running);
      setOverlayAutoRecordActive(running && autoActive);
      if (pendingBundle.trackedPinks.length > 0 && sqliteDb.isReady()) {
        const changed = sqliteDb.recordPinkEvents(
          pendingBundle.trackedPinks.map((p) => ({
            odd: p.odd,
            crashTimeMs: p.crashTimeMs,
            exactLive: p.exactLive,
            source: 'live',
          }))
        );
        if (changed > 0) {
          setDbVersion((ver) => ver + 1);
        }
      }
      if (pendingBundle.syncedBar.length > 0) {
        overlayHistorySyncRef.current(pendingBundle.syncedBar);
      }
      if (pendingBundle.odds.length > 0) {
        overlayPendingBatchRef.current(pendingBundle.odds);
      }
    }
  }, []);

  const refreshOverlayStatusRef = useRef<() => Promise<void>>(refreshOverlayStatus);
  refreshOverlayStatusRef.current = refreshOverlayStatus;

  useEffect(() => {
    void refreshOverlayStatus();
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        void refreshOverlayStatus();
      }
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    const unsubscribe = subscribeFloatingOverlayEvents({
      onOddAdded: (val, meta) => {
        overlayAddOddRef.current(val, meta);
      },
      onHistorySynced: (valuesNewestFirst) => {
        overlayHistorySyncRef.current(valuesNewestFirst);
      },
      onPinkTracked: (pink) => {
        overlayPinkTrackedRef.current(pink);
      },
      onAutoRecordStateChanged: ({ active, status }) => {
        setOverlayAutoRecordActive(active);
        if (status) {
          setOverlayStatusMsg(status);
        }
      },
      onClosed: () => {
        setOverlayRunning(false);
        setOverlayAutoRecordActive(false);
        setOverlayStatusMsg('Floating overlay closed.');
      },
    });
    return () => {
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
      unsubscribe();
    };
  }, [refreshOverlayStatus]);

  // Hydrate persistent login / trial vault from IndexedDB mirror on launch
  useEffect(() => {
    let active = true;
    void syncAccessVaultFromIndexedDb().then(
      ({ restoredSession, trialExpiredNow }) => {
        if (!active) return;
        if (trialExpiredNow) {
          void stopFloatingOverlay();
          setOverlayRunning(false);
          setOverlayAutoRecordActive(false);
          clearActiveSession();
          setAccessSession(null);
          setActiveSection('dashboard');
          setExpiredNotice(
            'Your 3-hour free trial has ended. Contact Admin on Telegram to unlock full access.'
          );
          return;
        }
        if (restoredSession && !isSessionExpired(restoredSession)) {
          setAccessSession((prev) => prev ?? restoredSession);
        }
      }
    );
    return () => {
      active = false;
    };
  }, []);

  // Auto-logout watchdog: enforces 3-hour trial & subscription expiry every second and on resume
  useEffect(() => {
    if (!accessSession || accessSession.expiresAtMs === null) return;

    const checkExpiry = () => {
      setSessionTick(Date.now());
      if (isSessionExpired(accessSession)) {
        const wasTrial = accessSession.role === 'trial';
        void stopFloatingOverlay();
        setOverlayRunning(false);
        setOverlayAutoRecordActive(false);
        clearActiveSession();
        setActiveSection('dashboard');
        setExpiredNotice(
          wasTrial
            ? 'Your 3-hour free trial has ended. Contact Admin on Telegram to get your access password.'
            : 'Your access password has expired. Message Admin on Telegram to renew your access.'
        );
        setAccessSession(null);
      }
    };

    checkExpiry();
    const intervalId = window.setInterval(checkExpiry, 1000);
    const onWake = () => {
      if (document.visibilityState === 'visible') {
        checkExpiry();
      }
    };
    window.addEventListener('focus', onWake);
    document.addEventListener('visibilitychange', onWake);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', onWake);
      document.removeEventListener('visibilitychange', onWake);
    };
  }, [accessSession]);

  // Push live Closest-Range prediction updates + history snapshot + tracked Pinks straight into the active Android Floating Overlay
  useEffect(() => {
    if (!accessSession || !overlayRunning || !overlaySupported) return;
    const snap = getOverlayHistorySnapshot();
    const payload = buildOverlayPayload(
      adaptiveResult.prediction,
      latestVerification,
      isSampleData ? 0 : analysis.values.length,
      snap.values,
      snap.timestamps,
      snap.trackedPinks
    );
    void updateFloatingOverlay(payload);
  }, [
    accessSession,
    overlayRunning,
    overlaySupported,
    adaptiveResult.prediction,
    latestVerification,
    analysis.values.length,
    isSampleData,
    getOverlayHistorySnapshot,
  ]);

  const handleRequestOverlayPermission = async () => {
    setOverlayStatusMsg(
      'Opening Android "Display over other apps" settings — enable Aviator Predict and return here.'
    );
    await requestOverlayPermission();
  };

  const handleStartFloatingOverlay = async () => {
    const snap = getOverlayHistorySnapshot();
    const payload = buildOverlayPayload(
      adaptiveResult.prediction,
      latestVerification,
      isSampleData ? 0 : analysis.values.length,
      snap.values,
      snap.timestamps,
      snap.trackedPinks
    );
    const res = await startFloatingOverlay(payload);
    if (res.needsPermission) {
      setOverlayPermissionGranted(false);
      await handleRequestOverlayPermission();
      return;
    }
    if (res.started) {
      setOverlayRunning(true);
      setOverlayStatusMsg(
        'Floating overlay is active — open your game and tap Auto on the overlay to read crashed odds automatically.'
      );
    }
  };

  const handleStopFloatingOverlay = async () => {
    await stopFloatingOverlay();
    setOverlayRunning(false);
    setOverlayAutoRecordActive(false);
    setOverlayStatusMsg('Floating overlay stopped.');
  };

  const handleStartAutoRecord = async () => {
    if (!overlayRunning) {
      const snap = getOverlayHistorySnapshot();
      const payload = buildOverlayPayload(
        adaptiveResult.prediction,
        latestVerification,
        isSampleData ? 0 : analysis.values.length,
        snap.values,
        snap.timestamps,
        snap.trackedPinks
      );
      const startedRes = await startFloatingOverlay(payload);
      if (startedRes.needsPermission) {
        setOverlayPermissionGranted(false);
        await handleRequestOverlayPermission();
        return;
      }
      if (startedRes.started) {
        setOverlayRunning(true);
      }
    }
    setOverlayStatusMsg(
      'Choose "A single app", tap Start, then select your Aviator game app or browser (e.g. Chrome).'
    );
    const res = await startAutoRecord();
    if (res.needsOverlayPermission) {
      setOverlayPermissionGranted(false);
      await handleRequestOverlayPermission();
    }
  };

  const handleStopAutoRecord = async () => {
    await stopAutoRecord();
    setOverlayAutoRecordActive(false);
    setOverlayStatusMsg('Auto-Record stopped.');
  };

  const handleAuthenticated = (session: AccessSession) => {
    setExpiredNotice(null);
    setAccessSession(session);
    setActiveSection('dashboard');
  };

  const handleSignOut = () => {
    if (overlayRunning || overlayAutoRecordActive) {
      void stopFloatingOverlay();
      setOverlayRunning(false);
      setOverlayAutoRecordActive(false);
    }
    clearActiveSession();
    setMobileMenuOpen(false);
    setExpiredNotice(null);
    setActiveSection('dashboard');
    setAccessSession(null);
  };

  if (!accessSession) {
    return (
      <LoginGateView
        onAuthenticated={handleAuthenticated}
        expiredNotice={expiredNotice}
      />
    );
  }

  const remainingAccessMs =
    sessionTick >= 0 ? getSessionRemainingMs(accessSession) : null;
  const remainingAccessText =
    remainingAccessMs !== null
      ? formatRemainingDuration(remainingAccessMs)
      : 'Unlimited';

  const selectSection = (id: SectionId) => {
    if (id === 'admin' && !isAdminSession) return;
    setActiveSection(id);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const renderSidebarNav = () => (
    <div className="flex flex-col h-full bg-black/85 backdrop-blur-md border-r border-white/[0.15] safe-top safe-bottom">
      {/* Brand Header */}
      <div className="h-14 px-5 border-b border-white/[0.15] flex items-center justify-between shrink-0">
        <button
          type="button"
          onClick={() => selectSection('dashboard')}
          className="flex items-center gap-2.5 text-left cursor-pointer focus-visible:outline-none"
        >
          <div className="w-8 h-8 rounded-lg bg-black border border-white/[0.2] overflow-hidden flex items-center justify-center shrink-0">
            <img
              src="/assets/aistudio/images_8742885d.jpeg"
              alt="Aviator Predict logo"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
          <div>
            <div className="text-sm font-bold tracking-tight text-white leading-none">
              Aviator Predict
            </div>
            <div className="text-[10px] font-mono text-neutral-300 mt-0.5 tabular-nums">
              v{CURRENT_APP_VERSION}
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close navigation menu"
          className="lg:hidden p-2 text-neutral-300 hover:text-white rounded-lg cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Grouped Navigation */}
      <nav
        aria-label="Application sections"
        className="flex-1 overflow-y-auto px-3 py-4 space-y-5"
      >
        {NAV_GROUPS.map((group) => {
          const groupItems = NAV_SECTIONS.filter(
            (item) =>
              item.group === group &&
              (item.id !== 'admin' || isAdminSession)
          );
          if (groupItems.length === 0) return null;
          return (
            <div key={group} className="space-y-1">
              <div className="px-2.5 text-[10px] font-semibold uppercase tracking-wider text-neutral-300">
                {group}
              </div>
              {groupItems.map((item) => {
                const Icon = item.icon;
                const isActive = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => selectSection(item.id)}
                    className={`w-full min-h-[40px] px-2.5 py-2 rounded-lg flex items-center justify-between gap-2 text-xs font-medium transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-white/[0.1] text-white'
                        : 'text-neutral-300 hover:text-neutral-200 hover:bg-white/[0.04]'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          isActive
                            ? item.id === 'admin'
                              ? 'text-red-400'
                              : 'text-red-400'
                            : 'text-neutral-300'
                        }`}
                      />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.id === 'history' && dbStats.roundCount > 0 && (
                      <span className="font-mono text-[10px] text-neutral-300 tabular-nums shrink-0">
                        {dbStats.roundCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          );
        })}
      </nav>

      {/* Bottom Access, APK & Offline Status Footer */}
      <div className="p-3 border-t border-white/[0.15] space-y-2.5 shrink-0">
        <div className="px-2.5 py-2 rounded-lg bg-white/[0.03] border border-white/[0.15] space-y-1">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="font-semibold text-neutral-200 truncate">
              {isAdminSession
                ? 'Admin Access'
                : accessSession.role === 'trial'
                  ? '3-Hour Free Trial'
                  : accessSession.phone}
            </span>
            <span
              className={`font-mono text-[10px] tabular-nums shrink-0 ${
                isAdminSession
                  ? 'text-red-400'
                  : accessSession.role === 'trial'
                    ? 'text-amber-300'
                    : 'text-emerald-400'
              }`}
            >
              {remainingAccessText}
            </span>
          </div>
          <div className="flex items-center justify-between text-[10px] font-mono text-neutral-300 tabular-nums">
            <span>{dbStats.ready ? 'Offline Ready' : 'Local Store'}</span>
            <span>{analysis.values.length} active</span>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => setShowApkModal(true)}
            className={`min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 text-[11px] font-medium transition-colors cursor-pointer ${
              updateInfo?.hasUpdate
                ? 'bg-sky-500/15 hover:bg-sky-500/25 border-sky-500/40 text-sky-200'
                : 'bg-black/75 backdrop-blur-md hover:bg-white/10 border-white/[0.15] text-neutral-200'
            }`}
          >
            {updateInfo?.hasUpdate ? (
              <>
                <ArrowUpCircle className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                <span className="truncate">v{updateInfo.latestVersion}</span>
              </>
            ) : (
              <>
                <Download className="w-3.5 h-3.5 text-neutral-300 shrink-0" />
                <span className="truncate">Updates</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleSignOut}
            className="min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.15] bg-black/75 backdrop-blur-md hover:bg-red-500/15 hover:border-red-500/35 hover:text-red-200 px-2.5 py-2 text-[11px] font-medium text-neutral-300 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="relative min-h-[100dvh] bg-black text-white flex safe-x overflow-x-hidden">
      {/* Shared Aviator Background Image — visible behind translucent panels inside the APK */}
      <div
        aria-hidden="true"
        className="fixed inset-0 pointer-events-none select-none overflow-hidden"
      >
        <img
          src="/assets/aistudio/322ceaa69a98cbb3fccddfbb4012052b_08b8d908.jpg"
          alt=""
          className="absolute inset-0 w-full h-full object-cover object-center opacity-95"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-black/70 via-black/40 to-black/80" />
      </div>

      {/* Desktop 240px Sticky Left Sidebar */}
      <aside className="relative z-10 hidden lg:block w-60 shrink-0 sticky top-0 h-[100dvh]">
        {renderSidebarNav()}
      </aside>

      {/* Mobile Slide-Over Navigation Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex bg-black/70 backdrop-blur-xs"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div
            className="w-64 max-w-[82vw] h-full"
            onClick={(e) => e.stopPropagation()}
          >
            {renderSidebarNav()}
          </div>
        </div>
      )}

      {/* Main Workspace Column */}
      <div className="relative z-10 flex-1 min-w-0 flex flex-col">
        {/* Top Bar (safe-area aware so status bar never overlaps header) */}
        <header className="sticky top-0 z-30 bg-black/85 backdrop-blur-md border-b border-white/[0.15] safe-top">
          <div className="h-14 px-4 sm:px-6 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Open navigation menu"
                className="lg:hidden min-w-[40px] min-h-[40px] -ml-1.5 flex items-center justify-center rounded-lg text-neutral-300 hover:bg-white/[0.06] cursor-pointer"
              >
                <Menu className="w-5 h-5" />
              </button>

              <div className="flex items-center gap-2 text-xs sm:text-sm min-w-0">
                <img
                  src="/assets/aistudio/images_8742885d.jpeg"
                  alt="Aviator Predict logo"
                  referrerPolicy="no-referrer"
                  className="lg:hidden w-7 h-7 rounded-md bg-black border border-white/[0.2] object-cover shrink-0"
                />
                <span className="text-neutral-300 hidden sm:inline">
                  Aviator Predict
                </span>
                <span className="text-neutral-300 hidden sm:inline">/</span>
                <span className="font-semibold text-white truncate">
                  {currentNav.label}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {accessSession.role === 'trial' && (
                <div className="hidden sm:inline-flex items-center gap-1.5 text-xs font-mono text-amber-300 tabular-nums pr-1">
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  <span>Trial · {remainingAccessText}</span>
                </div>
              )}
              {isAdminSession && activeSection !== 'admin' && (
                <button
                  type="button"
                  onClick={() => selectSection('admin')}
                  className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-200 bg-red-500/15 hover:bg-red-500/25 border border-red-500/35 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Admin Panel</span>
                </button>
              )}
              {activeSection !== 'guide' && (
                <button
                  type="button"
                  onClick={() => selectSection('guide')}
                  className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-200 bg-black/75 backdrop-blur-md hover:bg-white/10 border border-red-400/25 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  <BookOpen className="w-3.5 h-3.5 text-red-400" />
                  <span>How to Use</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (!overlaySupported) {
                    setShowApkModal(true);
                    return;
                  }
                  if (!overlayPermissionGranted) {
                    void handleRequestOverlayPermission();
                  } else if (overlayRunning) {
                    void handleStopFloatingOverlay();
                  } else {
                    void handleStartFloatingOverlay();
                  }
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                  overlaySupported && overlayRunning
                    ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                    : overlaySupported && !overlayPermissionGranted
                      ? 'bg-amber-400/15 border-amber-400/35 text-amber-200'
                      : 'bg-black/75 backdrop-blur-md hover:bg-white/10 border-white/[0.2] text-red-300'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>
                  {overlaySupported
                    ? overlayRunning
                      ? 'Overlay On'
                      : !overlayPermissionGranted
                        ? 'Allow Overlay'
                        : 'Float'
                    : 'Float'}
                </span>
              </button>
              {activeSection !== 'scientific' && (
                <button
                  type="button"
                  onClick={() => selectSection('scientific')}
                  className="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-neutral-200 bg-black/75 backdrop-blur-md hover:bg-white/10 border border-white/[0.15] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  <FlaskConical className="w-3.5 h-3.5 text-sky-400" />
                  Scientific Lab
                </button>
              )}
              {activeSection !== 'add' && (
                <button
                  type="button"
                  onClick={() => selectSection('add')}
                  className="px-3 py-1.5 text-xs font-medium text-neutral-200 bg-black/75 backdrop-blur-md hover:bg-white/10 border border-white/[0.15] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  + Add Results
                </button>
              )}
              {activeSection !== 'scanner' && (
                <button
                  type="button"
                  onClick={() => selectSection('scanner')}
                  className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-black bg-white hover:bg-neutral-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5" />
                  Scan Screenshot
                </button>
              )}
            </div>
          </div>
        </header>

        {/* Active Section Body (safe-bottom clearance above device navigation bar) */}
        <main className="flex-1 w-full max-w-[1200px] mx-auto px-4 sm:px-6 pt-5 pb-[calc(2rem+env(safe-area-inset-bottom,0px))] space-y-5">
          {/* In-App APK Update Banner (Downloads & Installs Directly Inside APK) */}
          {updateInfo?.hasUpdate && !dismissedUpdateBanner && (
            <div className="rounded-xl bg-sky-500/10 border border-sky-500/30 px-4 py-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 text-xs sm:text-sm text-sky-100">
                  <ArrowUpCircle className="h-4 w-4 text-sky-400 shrink-0" />
                  <span>
                    <span className="font-semibold">
                      Aviator Predict v{updateInfo.latestVersion}
                    </span>{' '}
                    is available — updates directly inside this app without erasing saved history &amp; memory.
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={inAppUpdateProgress?.stage === 'downloading'}
                    onClick={() => {
                      void handleInstallUpdateInApp(
                        updateInfo.downloadUrl,
                        updateInfo.latestVersion
                      );
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white font-semibold text-xs px-3 py-1.5 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {inAppUpdateProgress?.stage === 'downloading' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Download className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {inAppUpdateProgress?.stage === 'downloading'
                        ? `Downloading ${inAppUpdateProgress.percent}%`
                        : 'Install Inside App'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDismissedUpdateBanner(true)}
                    aria-label="Dismiss update notification"
                    className="rounded-lg p-1 text-sky-200/70 hover:text-sky-100 hover:bg-white/[0.06] cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {inAppUpdateProgress && inAppUpdateProgress.stage !== 'idle' && (
                <div className="space-y-1.5">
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
                    className={`font-mono text-[11px] tabular-nums ${
                      inAppUpdateProgress.stage === 'error'
                        ? 'text-red-300'
                        : inAppUpdateProgress.stage === 'permission'
                          ? 'text-amber-200'
                          : 'text-sky-200/90'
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
            </div>
          )}

          {/* Section Title Header (hidden on simple Dashboard & compact on Live Tracker) */}
          {activeSection !== 'dashboard' && (
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="space-y-1">
                <h1
                  className={`font-semibold tracking-tight text-white [text-wrap:balance] ${
                    activeSection === 'live'
                      ? 'text-lg sm:text-xl'
                      : 'text-xl sm:text-2xl'
                  }`}
                >
                  {currentNav.label}
                </h1>
                {activeSection !== 'live' && (
                  <p className="text-xs sm:text-sm text-neutral-300 max-w-3xl">
                    {currentNav.description}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* 1. Dashboard (Professional Fast Workspace: Upload / Add Odd -> Immediate Closest Range Below) */}
          {activeSection === 'dashboard' && (() => {
            const recent20 = analysis.values.slice(-20);
            const recentAbove2xPct =
              recent20.length > 0
                ? (recent20.filter((v) => v >= 2.0).length / recent20.length) *
                  100
                : null;
            const liveRangeHits = memoryStore.verifications.filter(
              (v) => v.rangeHit
            ).length;
            const liveTotalVerif = memoryStore.verifications.length;
            const closestInfo = adaptiveResult.prediction?.closestRange;
            const rhythmInfo = adaptiveResult.prediction?.colorRhythm;

            return (
              <div className="space-y-4 sm:space-y-5">
                {/* Executive Overview KPI Strip (Zero Wrapping / Zero Truncated Buttons) */}
                <section className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
                  <div className="bg-black/75 backdrop-blur-md border border-white/[0.15] rounded-xl px-3.5 py-3">
                    <div className="text-[11px] text-neutral-300 truncate">
                      Saved Rounds
                    </div>
                    <div className="mt-1 flex items-baseline justify-between gap-2">
                      <span className="font-mono text-lg font-bold text-white tabular-nums">
                        {analysis.values.length.toLocaleString()}
                      </span>
                      <span className="font-mono text-[11px] text-neutral-300 whitespace-nowrap shrink-0">
                        {analysis.values.length === 0
                          ? 'Empty'
                          : isSampleData
                            ? 'Sample'
                            : 'Saved'}
                      </span>
                    </div>
                  </div>

                  <div className="bg-black/75 backdrop-blur-md border border-white/[0.15] rounded-xl px-3.5 py-3">
                    <div className="text-[11px] text-neutral-300 truncate">
                      Range Hit Rate
                    </div>
                    <div className="mt-1 flex items-baseline justify-between gap-2">
                      <span className="font-mono text-lg font-bold text-emerald-400 tabular-nums">
                        {liveTotalVerif > 0
                          ? `${((liveRangeHits / liveTotalVerif) * 100).toFixed(0)}%`
                          : closestInfo?.walkForwardHitRatePct !== null &&
                              closestInfo?.walkForwardHitRatePct !== undefined
                            ? `${closestInfo.walkForwardHitRatePct.toFixed(0)}%`
                            : '—'}
                      </span>
                      <span className="font-mono text-[11px] text-neutral-300 tabular-nums whitespace-nowrap shrink-0">
                        {liveTotalVerif > 0
                          ? `${liveRangeHits}/${liveTotalVerif} live`
                          : closestInfo && closestInfo.walkForwardSteps > 0
                            ? `${closestInfo.walkForwardSteps} rds`
                            : 'Ready'}
                      </span>
                    </div>
                  </div>

                  <div className="bg-black/75 backdrop-blur-md border border-white/[0.15] rounded-xl px-3.5 py-3">
                    <div className="text-[11px] text-neutral-300 truncate">
                      Last {recent20.length || 20} ≥ 2.00x
                    </div>
                    <div className="mt-1 flex items-baseline justify-between gap-2">
                      <span className="font-mono text-lg font-bold text-white tabular-nums">
                        {recentAbove2xPct !== null
                          ? `${recentAbove2xPct.toFixed(0)}%`
                          : '—'}
                      </span>
                      <span className="font-mono text-[11px] text-neutral-300 tabular-nums whitespace-nowrap shrink-0">
                        Ref 48.5%
                      </span>
                    </div>
                  </div>

                  <div className="bg-black/75 backdrop-blur-md border border-white/[0.15] rounded-xl px-3.5 py-3">
                    <div className="text-[11px] text-neutral-300 truncate">
                      Since Pink (10x+)
                    </div>
                    <div className="mt-1 flex items-baseline justify-between gap-2">
                      <span
                        className={`font-mono text-lg font-bold tabular-nums ${
                          rhythmInfo?.pinkWatchLevel === 'high'
                            ? 'text-pink-400'
                            : 'text-white'
                        }`}
                      >
                        {rhythmInfo ? `${rhythmInfo.roundsSincePink}` : '—'}
                      </span>
                      <span className="font-mono text-[11px] text-neutral-300 tabular-nums whitespace-nowrap shrink-0">
                        {rhythmInfo?.avgPinkGap != null
                          ? `Avg ${rhythmInfo.avgPinkGap.toFixed(1)}`
                          : 'Avg ~10'}
                      </span>
                    </div>
                  </div>
                </section>

                {/* Primary Pro 12-Col Workspace (Single-Col Fast Stack on Mobile) */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                  {/* Left 7 Cols: Upload / Refresh / Add Odd + Immediate Prediction */}
                  <section className="lg:col-span-7 bg-black/75 backdrop-blur-md border border-white/[0.2] rounded-xl overflow-hidden">
                    {/* Clean Input Header + Primary Upload / Refresh Row */}
                    <div className="px-4 sm:px-5 py-3.5 border-b border-white/[0.15] space-y-3">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-9 h-9 rounded-lg bg-black/85 border border-white/[0.15] flex items-center justify-center text-red-400 shrink-0">
                            {screenshotStatus?.state === 'extracting' ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <ImageUp className="w-4 h-4" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <h1 className="text-sm sm:text-base font-semibold text-white leading-tight tracking-tight">
                              Quick Entry &amp; Forecast
                            </h1>
                            <p className="text-xs text-neutral-300">
                              {screenshotStatus?.state === 'extracting'
                                ? ocrProgressText
                                : 'Upload screenshot or type odd'}
                            </p>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <input
                          ref={dashboardFileRef}
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            e.target.value = '';
                            if (file) {
                              void handleUploadScreenshot(file, 'merge');
                            }
                          }}
                        />
                        <button
                          type="button"
                          disabled={screenshotStatus?.state === 'extracting'}
                          onClick={() => dashboardFileRef.current?.click()}
                          className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-black bg-white hover:bg-neutral-200 disabled:opacity-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <Camera className="w-4 h-4 shrink-0" />
                          <span>
                            {screenshotStatus?.state === 'extracting'
                              ? 'Analyzing...'
                              : 'Upload Screenshot'}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={handleRefreshSession}
                          title="Clear saved sequence and start fresh from new upload"
                          aria-label="Refresh and clear saved sequence"
                          className="min-h-[44px] px-3.5 py-2 inline-flex items-center justify-center gap-1.5 text-xs font-medium text-neutral-200 bg-black/85 hover:bg-white/[0.08] border border-white/[0.2] rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                          <span>Refresh</span>
                        </button>
                      </div>
                    </div>

                    <div className="p-4 sm:p-5 space-y-3.5">
                      {/* Compact Single-Row Odd Entry (Fits Cleanly on Mobile & Desktop) */}
                      {(() => {
                        const parsed = parseNumberInput(
                          dashboardQuickOdd
                        ).values.filter((v) => v >= 1.0 && v <= 1000000);
                        const singlePreviewColor =
                          parsed.length === 1
                            ? classifyAviatorColor(parsed[0])
                            : null;
                        return (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              if (parsed.length === 0) return;
                              setRefreshNotice(null);
                              if (parsed.length === 1) {
                                handleAddSingleOdd(parsed[0], 'manual');
                              } else {
                                handleConfirmBatchValues(
                                  parsed,
                                  'merge',
                                  'manual'
                                );
                              }
                              setDashboardQuickOdd('');
                            }}
                            className="flex items-center gap-2"
                          >
                            <div className="relative flex-1 min-w-0">
                              <input
                                type="text"
                                inputMode="decimal"
                                value={dashboardQuickOdd}
                                onChange={(e) => {
                                  setDashboardQuickOdd(e.target.value);
                                }}
                                placeholder="Type odd (e.g. 1.74)"
                                aria-label="Type one or more Aviator odds"
                                className="w-full h-11 bg-black/85 border border-white/[0.2] focus:border-red-400/70 rounded-lg px-3.5 pr-16 font-mono text-sm text-white placeholder:text-neutral-300 tabular-nums focus:outline-none transition-colors"
                              />
                              {singlePreviewColor ? (
                                <span
                                  className={`absolute right-3 top-1/2 -translate-y-1/2 font-mono text-xs font-semibold ${AVIATOR_COLOR_THEMES[singlePreviewColor].textClass}`}
                                >
                                  {singlePreviewColor}
                                </span>
                              ) : parsed.length > 1 ? (
                                <span className="absolute right-3 top-1/2 -translate-y-1/2 font-mono text-[11px] text-neutral-300 tabular-nums">
                                  {parsed.length} odds
                                </span>
                              ) : null}
                            </div>
                            <button
                              type="submit"
                              disabled={parsed.length === 0}
                              className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-500 disabled:opacity-40 disabled:bg-white/[0.1] disabled:text-neutral-300 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                            >
                              <PlusCircle className="w-4 h-4 shrink-0" />
                              <span>
                                {parsed.length > 1
                                  ? `Add ${parsed.length}`
                                  : 'Add'}
                              </span>
                            </button>
                          </form>
                        );
                      })()}

                      {/* Refresh Confirmation Banner (with 1-Tap Undo Restore) */}
                      {refreshNotice && (
                        <div className="rounded-lg bg-amber-500/10 border border-amber-500/25 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-amber-200">
                          <span className="leading-snug">{refreshNotice}</span>
                          {refreshBackupRef.current && (
                            <button
                              type="button"
                              onClick={handleUndoRefreshSession}
                              className="px-2.5 py-1 rounded bg-white/[0.1] hover:bg-white/[0.16] text-white font-medium whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              Undo
                            </button>
                          )}
                        </div>
                      )}

                      {/* Compact Upload Error Notice */}
                      {screenshotStatus?.state === 'error' && (
                        <div className="rounded-lg bg-red-500/10 border border-red-500/25 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-red-200">
                          <div className="flex items-center gap-2">
                            <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
                            <span>{screenshotStatus.errorMessage}</span>
                          </div>
                          {lastUploadRef.current && (
                            <button
                              type="button"
                              onClick={handleRetryScreenshot}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white/[0.08] hover:bg-white/[0.14] text-white cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" />
                              Retry
                            </button>
                          )}
                        </div>
                      )}

                      {/* Step 3: IMMEDIATE Prediction Directly Below Add Button */}
                      <SimplePredictionBox
                        prediction={adaptiveResult.prediction}
                        latestVerification={latestVerification}
                        verifications={memoryStore.verifications}
                        recentValues={analysis.values}
                        isSampleData={isSampleData}
                        roundCount={analysis.values.length}
                      />

                      {screenshotStatus?.state === 'success' && (
                        <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-emerald-300 px-1">
                          <span className="truncate">
                            Read {screenshotStatus.extractedCount} odds ·{' '}
                            {screenshotStatus.orderNote}
                          </span>
                          <button
                            type="button"
                            onClick={handleDismissScreenshot}
                            aria-label="Dismiss scan summary"
                            className="text-emerald-300/70 hover:text-emerald-200 cursor-pointer shrink-0"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}

                      {/* Clean Footer Actions */}
                      <div className="pt-2 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.15]">
                        <button
                          type="button"
                          onClick={() => setShowFullDashboard((prev) => !prev)}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-300 hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                        >
                          {showFullDashboard ? (
                            <>
                              <ChevronUp className="w-4 h-4 text-red-400" />
                              Hide Full Charts
                            </>
                          ) : (
                            <>
                              <ChevronDown className="w-4 h-4 text-red-400" />
                              Full Analysis &amp; Charts
                            </>
                          )}
                        </button>

                        <div className="flex items-center gap-3 text-xs">
                          {!isSampleData && draftPreview.values.length > 0 && (
                            <button
                              type="button"
                              onClick={handleUndoLastOdd}
                              className="inline-flex items-center gap-1 text-neutral-300 hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                            >
                              <RotateCcw className="w-3 h-3" />
                              Undo Last
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => selectSection('scanner')}
                            className="text-neutral-300 hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                          >
                            Edit Scanned
                          </button>
                        </div>
                      </div>
                    </div>
                  </section>

                  {/* Right 5 Cols: Loss-Protection Shield + Android Floating Overlay Control */}
                  <div className="lg:col-span-5 space-y-4">
                    <LossProtectionCard
                      chronologicalValues={analysis.values}
                      guard={sessionGuard}
                      onUpdateGuard={handleUpdateSessionGuard}
                    />
                    <FloatingOverlayControl
                      supported={overlaySupported}
                      permissionGranted={overlayPermissionGranted}
                      running={overlayRunning}
                      autoRecordActive={overlayAutoRecordActive}
                      statusMessage={overlayStatusMsg}
                      onRequestPermission={() => {
                        void handleRequestOverlayPermission();
                      }}
                      onStartOverlay={() => {
                        void handleStartFloatingOverlay();
                      }}
                      onStopOverlay={() => {
                        void handleStopFloatingOverlay();
                      }}
                      onStartAutoRecord={() => {
                        void handleStartAutoRecord();
                      }}
                      onStopAutoRecord={() => {
                        void handleStopAutoRecord();
                      }}
                    />
                  </div>
                </div>

                {/* Live Round-by-Round Self-Adaptation & Real Results Ledger */}
                <LiveAdaptiveLearningCard
                  prediction={adaptiveResult.prediction}
                  verifications={memoryStore.verifications}
                  isSampleData={isSampleData}
                />

              {/* Full Detailed Analysis & Charts (Collapsed by Default for Simplicity) */}
              {showFullDashboard && (
                <div className="space-y-6">
                  <NextRoundSuggestion
                    prediction={adaptiveResult.prediction}
                    learningEnabled={memoryStore.enabled}
                    onRecordActual={(v) => handleRecordActual(v, 'manual')}
                    latestVerification={latestVerification}
                    verifications={memoryStore.verifications}
                  />

                  <SummaryDashboard analysis={analysis} />

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
                    <MarkovMatrix analysis={analysis} />
                    <NGramMatcher
                      analysis={analysis}
                      selectedPattern={selectedPattern}
                      onPatternChange={setSelectedPattern}
                      matchResult={matchResult}
                      onHighlightRounds={setHighlightedRounds}
                    />
                  </div>

                  <SequenceChart
                    analysis={analysis}
                    highlightedRounds={highlightedRounds}
                  />
                </div>
              )}
              </div>
            );
          })()}

          {/* 2. Live Tracker */}
          {activeSection === 'live' && (
            <div className="space-y-4">
              <FloatingOverlayControl
                supported={overlaySupported}
                permissionGranted={overlayPermissionGranted}
                running={overlayRunning}
                autoRecordActive={overlayAutoRecordActive}
                statusMessage={overlayStatusMsg}
                onRequestPermission={() => {
                  void handleRequestOverlayPermission();
                }}
                onStartOverlay={() => {
                  void handleStartFloatingOverlay();
                }}
                onStopOverlay={() => {
                  void handleStopFloatingOverlay();
                }}
                onStartAutoRecord={() => {
                  void handleStartAutoRecord();
                }}
                onStopAutoRecord={() => {
                  void handleStopAutoRecord();
                }}
                onOpenGuide={() => selectSection('guide')}
              />
              <SplitScreenLiveMode
                analysis={analysis}
                prediction={adaptiveResult.prediction}
                latestVerification={latestVerification}
                backgroundRoundCount={savedBackgroundRounds}
                learningEnabled={memoryStore.enabled}
                onAddOdd={(v) => handleAddSingleOdd(v, 'live')}
                onUndoLast={handleUndoLastOdd}
                canUndo={draftPreview.values.length > 0}
                onUploadScreenshot={handleUploadScreenshot}
                screenshotStatus={screenshotStatus}
                onDismissScreenshot={handleDismissScreenshot}
                onSwitchToFull={() => selectSection('dashboard')}
              />
            </div>
          )}

          {/* 2b. How to Use Visual Guide */}
          {activeSection === 'guide' && (
            <HowToUseGuideView
              overlaySupported={overlaySupported}
              overlayRunning={overlayRunning}
              overlayPermissionGranted={overlayPermissionGranted}
              onLaunchFloat={() => {
                if (!overlayPermissionGranted) {
                  void handleRequestOverlayPermission();
                } else if (!overlayRunning) {
                  void handleStartFloatingOverlay();
                }
              }}
              onGoToDashboard={() => selectSection('dashboard')}
            />
          )}

          {/* 3. Add Results */}
          {activeSection === 'add' && (
            <AddResultsView
              rawInput={rawInput}
              onRawInputChange={handleRawInputChange}
              onLoadSample={handleLoadSample}
              onClear={handleClear}
              onAnalyze={handleAnalyze}
              onReverseSequence={handleReverseSequence}
              orderMode={orderMode}
              onOrderModeChange={handleOrderModeChange}
              onUploadScreenshot={handleUploadScreenshot}
              onRetryScreenshot={
                lastUploadRef.current ? handleRetryScreenshot : undefined
              }
              onPasteNumbers={handlePasteNumbers}
              dedupeNotice={dedupeNotice}
              screenshotStatus={screenshotStatus}
              onDismissScreenshot={handleDismissScreenshot}
              hasUnappliedChanges={hasUnappliedChanges}
              onAddSingleOdd={(v) => handleAddSingleOdd(v, 'manual')}
              onImportCsvValues={(vals, mode) =>
                handleConfirmBatchValues(vals, mode, 'csv')
              }
              onExportCsv={handleExportCsv}
              totalSqliteRounds={dbStats.roundCount}
              prediction={adaptiveResult.prediction}
              latestVerification={latestVerification}
              verifications={memoryStore.verifications}
              recentValues={analysis.values}
            />
          )}

          {/* 4. Screenshot Scanner */}
          {activeSection === 'scanner' && (
            <ScreenshotScannerView
              apiBaseUrl={API_BASE}
              orderMode={orderMode}
              prediction={adaptiveResult.prediction}
              learningEnabled={memoryStore.enabled}
              latestVerification={latestVerification}
              verifications={memoryStore.verifications}
              onRecordActual={(v) => handleRecordActual(v, 'manual')}
              onConfirmNumbers={(vals, mode) =>
                handleConfirmBatchValues(vals, mode, 'screenshot')
              }
              onGoToDashboard={() => selectSection('dashboard')}
            />
          )}

          {/* 5. History */}
          {activeSection === 'history' && (
            <HistoryView
              dbVersion={dbVersion}
              onUpdateRound={handleUpdateSqliteRound}
              onDeleteRound={handleDeleteSqliteRound}
              onExportCsv={handleExportCsv}
              onGoToAddResults={() => selectSection('add')}
            />
          )}

          {/* 5b. Scientific Lab (Combined Fairness Math & Historical Probability Engine) */}
          {activeSection === 'scientific' && (
            <ScientificLabView
              actualValues={analysis.values}
              isSampleData={isSampleData}
              sqliteRows={allSqliteRows}
              fairnessAuditLog={fairnessAuditLog}
              onOpenFairnessChecker={() => selectSection('fairness')}
              onExportCsv={handleExportCsv}
            />
          )}

          {/* 6. AI Analysis */}
          {activeSection === 'ai' && (
            <AiAnalysisView
              chronologicalValues={analysis.values}
              memoryStore={memoryStore}
              calibration={adaptiveResult.calibration}
              backgroundRoundCount={savedBackgroundRounds}
              onToggleLearning={handleToggleLearning}
              onClearMemory={handleClearMemory}
            />
          )}

          {/* 7. Probability Calculator */}
          {activeSection === 'probability' && (
            <ProbabilityCalculatorView chronologicalValues={analysis.values} />
          )}

          {/* 8. Strategy Simulator */}
          {activeSection === 'simulator' && (
            <StrategySimulatorView chronologicalValues={analysis.values} />
          )}

          {/* 9. Fairness Checker */}
          {activeSection === 'fairness' && (
            <FairnessCheckerView
              onVerified={() => setFairnessAuditLog(loadFairnessAuditLog())}
            />
          )}

          {/* 9b. Admin Access Panel (Verified Admin Only) */}
          {activeSection === 'admin' && isAdminSession && (
            <AdminAccessView session={accessSession} />
          )}

          {/* 10. Settings */}
          {activeSection === 'settings' && (
            <div className="space-y-6">
              <FloatingOverlayControl
                supported={overlaySupported}
                permissionGranted={overlayPermissionGranted}
                running={overlayRunning}
                autoRecordActive={overlayAutoRecordActive}
                statusMessage={overlayStatusMsg}
                onRequestPermission={() => {
                  void handleRequestOverlayPermission();
                }}
                onStartOverlay={() => {
                  void handleStartFloatingOverlay();
                }}
                onStopOverlay={() => {
                  void handleStopFloatingOverlay();
                }}
                onStartAutoRecord={() => {
                  void handleStartAutoRecord();
                }}
                onStopAutoRecord={() => {
                  void handleStopAutoRecord();
                }}
                onOpenGuide={() => selectSection('guide')}
              />
              <SettingsView
                dbStats={dbStats}
                memoryStore={memoryStore}
                rawInput={rawInput}
                orderMode={orderMode}
                savedRoundCount={savedBackgroundRounds}
                githubRepoInput={githubRepoInput}
                onGithubRepoChange={handleGithubRepoChange}
                updateInfo={updateInfo}
                checkingUpdate={checkingUpdate}
                updateError={updateError}
                inAppUpdateProgress={inAppUpdateProgress}
                onCheckForUpdate={() => {
                  void runUpdateCheck(false);
                }}
                onInstallUpdate={(url, version) => {
                  void handleInstallUpdateInApp(url, version);
                }}
                onToggleLearning={handleToggleLearning}
                onExportSqlite={handleExportSqlite}
                onImportSqlite={handleImportSqlite}
                onExportCsv={handleExportCsv}
                onRestoreBackup={handleRestoreBackup}
                onClearAllData={handleClearAllData}
              />
            </div>
          )}
        </main>
      </div>

      {/* Preserved APK Download & Backup Modal */}
      <ApkDownloadModal
        isOpen={showApkModal}
        onClose={() => setShowApkModal(false)}
        repoInput={githubRepoInput}
        onRepoInputChange={handleGithubRepoChange}
        updateInfo={updateInfo}
        checkingUpdate={checkingUpdate}
        updateError={updateError}
        inAppUpdateProgress={inAppUpdateProgress}
        onCheckForUpdate={() => {
          void runUpdateCheck(false);
        }}
        onInstallUpdate={(url, version) => {
          void handleInstallUpdateInApp(url, version);
        }}
        memoryStore={memoryStore}
        rawInput={rawInput}
        orderMode={orderMode}
        savedRoundCount={savedBackgroundRounds}
        onRestoreBackup={handleRestoreBackup}
      />
    </div>
  );
}

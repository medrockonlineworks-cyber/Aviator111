import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowUpCircle,
  BrainCircuit,
  Calculator,
  Camera,
  ChevronDown,
  ChevronUp,
  Database,
  Download,
  FlaskConical,
  ImageUp,
  LayoutDashboard,
  Loader2,
  Menu,
  PlusCircle,
  Radio,
  RotateCcw,
  Settings as SettingsIcon,
  ShieldCheck,
  TrendingUp,
  X,
} from 'lucide-react';
import { AddResultsView } from './components/AddResultsView';
import { AiAnalysisView } from './components/AiAnalysisView';
import { ApkDownloadModal } from './components/ApkDownloadModal';
import {
  ImportMode,
  ScreenshotStatus,
  SequenceOrderMode,
} from './components/DataInputPanel';
import { FairnessCheckerView } from './components/FairnessCheckerView';
import { HistoryView } from './components/HistoryView';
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
  AppUpdateInfo,
  CURRENT_APP_VERSION,
  checkForGithubUpdate,
  loadSavedGithubRepo,
  parseGithubRepoSlug,
  saveGithubRepo,
} from './lib/updates';

type SectionId =
  | 'dashboard'
  | 'live'
  | 'add'
  | 'scanner'
  | 'history'
  | 'scientific'
  | 'ai'
  | 'probability'
  | 'simulator'
  | 'fairness'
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
      'Compact split-screen round logger synchronized to SQLite with instant next-round statistical updates.',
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
      'Extract round history multipliers from screenshots with editable user confirmation before saving to SQLite.',
  },
  {
    id: 'history',
    label: 'History',
    group: 'Data Capture',
    icon: Database,
    description:
      'Searchable, filterable offline SQLite ledger of all recorded multipliers with inline editing and CSV export.',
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
    id: 'settings',
    label: 'Settings',
    group: 'System',
    icon: SettingsIcon,
    description:
      'Offline SQLite diagnostics, binary/JSON/CSV backup & restore, GitHub APK updates, and Android build instructions.',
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
      initialAnalysis,
      initialPattern,
    };
  }

  const latestSaved = store.segments[store.segments.length - 1];
  const hasSavedSegment = Boolean(latestSaved && latestSaved.values.length > 0);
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
    initialAnalysis,
    initialPattern,
  };
}

export default function App() {
  const initial = useMemo(() => getInitialState(), []);

  // Active section & mobile sidebar drawer
  const [activeSection, setActiveSection] = useState<SectionId>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);
  const [showFullDashboard, setShowFullDashboard] = useState<boolean>(false);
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
      if (storedRows.length === 0 && !initial.isSample) {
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

  const draftPreview = useMemo(() => parseNumberInput(rawInput), [rawInput]);

  const hasUnappliedChanges = useMemo(() => {
    return rawInput !== committedRaw || orderMode !== committedOrderMode;
  }, [rawInput, committedRaw, orderMode, committedOrderMode]);

  const matchResult = useMemo(
    () => matchThreeGram(analysis.states, analysis.values, selectedPattern),
    [analysis.states, analysis.values, selectedPattern]
  );

  const adaptiveResult = useMemo(
    () =>
      computeAdaptivePrediction(
        analysis.values,
        analysis.thresholds,
        memoryStore
      ),
    [analysis.values, analysis.thresholds, memoryStore]
  );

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
    source: RoundSource
  ) => {
    if (!sqliteDb.isReady()) return;
    sqliteDb.replaceAllRounds(chronologicalValues, source);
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
      syncSequenceToSqlite(chronologicalValues, sqlSrc);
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

      const freshAdaptive = computeAdaptivePrediction(
        chronologicalValues,
        thresholds,
        ingested.store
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
    setRawInput(nextText);
    setIsSampleData(false);
    saveInputDraft(nextText, nextOrder);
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
    sqliteSource: RoundSource = 'live'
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
    });
  };

  const handleAddSingleOdd = (
    value: number,
    sqliteSource: RoundSource = 'manual'
  ) => {
    if (adaptiveResult.prediction && memoryStore.enabled && !isSampleData) {
      handleRecordActual(value, sqliteSource);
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
    triggerBinaryDownload(bytes, `aviator-predict-${dateStr}.sqlite`);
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
    setRawInput('');
    setIsSampleData(false);
    runAnalysis('', DEFAULT_THRESHOLDS, {
      syncSqlite: false,
      recordInBackground: false,
    });
    setDbVersion((v) => v + 1);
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

  const currentNav = useMemo(
    () => NAV_SECTIONS.find((s) => s.id === activeSection) ?? NAV_SECTIONS[0],
    [activeSection]
  );

  const selectSection = (id: SectionId) => {
    setActiveSection(id);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const renderSidebarNav = () => (
    <div className="flex flex-col h-full bg-[#0E131D] border-r border-white/[0.08]">
      {/* Brand Header */}
      <div className="h-14 px-5 border-b border-white/[0.08] flex items-center justify-between">
        <button
          type="button"
          onClick={() => selectSection('dashboard')}
          className="flex items-center gap-2.5 text-left cursor-pointer focus-visible:outline-none"
        >
          <div className="w-7 h-7 rounded-lg bg-white/[0.08] border border-white/[0.1] flex items-center justify-center text-sky-400">
            <Activity className="w-4 h-4" />
          </div>
          <div>
            <div className="text-sm font-bold tracking-tight text-slate-50 leading-none">
              Aviator Predict
            </div>
            <div className="text-[10px] font-mono text-slate-500 mt-0.5 tabular-nums">
              SQLite · v{CURRENT_APP_VERSION}
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close navigation menu"
          className="lg:hidden p-2 text-slate-400 hover:text-slate-100 rounded-lg cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Grouped 10-Section Navigation */}
      <nav
        aria-label="Application sections"
        className="flex-1 overflow-y-auto px-3 py-4 space-y-5"
      >
        {NAV_GROUPS.map((group) => (
          <div key={group} className="space-y-1">
            <div className="px-2.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              {group}
            </div>
            {NAV_SECTIONS.filter((item) => item.group === group).map((item) => {
              const Icon = item.icon;
              const isActive = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => selectSection(item.id)}
                  className={`w-full min-h-[40px] px-2.5 py-2 rounded-lg flex items-center justify-between gap-2 text-xs font-medium transition-colors cursor-pointer ${
                    isActive
                      ? 'bg-white/[0.1] text-slate-50'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]'
                  }`}
                >
                  <span className="flex items-center gap-2.5 truncate">
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        isActive ? 'text-sky-400' : 'text-slate-500'
                      }`}
                    />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.id === 'history' && dbStats.roundCount > 0 && (
                    <span className="font-mono text-[10px] text-slate-400 tabular-nums shrink-0">
                      {dbStats.roundCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Bottom APK & Offline Status Footer */}
      <div className="p-3 border-t border-white/[0.08] space-y-2">
        <div className="px-2.5 flex items-center justify-between text-[11px] font-mono text-slate-500 tabular-nums">
          <span>{dbStats.ready ? 'SQLite Offline' : 'Local Store'}</span>
          <span>{analysis.values.length} active</span>
        </div>
        <button
          type="button"
          onClick={() => setShowApkModal(true)}
          className={`w-full inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
            updateInfo?.hasUpdate
              ? 'bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-500/40 text-emerald-200'
              : 'bg-[#121722] hover:bg-[#1A202E] border-white/[0.08] text-slate-200'
          }`}
        >
          {updateInfo?.hasUpdate ? (
            <>
              <ArrowUpCircle className="w-3.5 h-3.5 text-emerald-400" />
              <span>Update v{updateInfo.latestVersion}</span>
            </>
          ) : (
            <>
              <Download className="w-3.5 h-3.5 text-slate-400" />
              <span>APK &amp; Updates</span>
            </>
          )}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#0B0E14] text-slate-100 flex">
      {/* Desktop 240px Sticky Left Sidebar */}
      <aside className="hidden lg:block w-60 shrink-0 sticky top-0 h-screen">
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
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar (h-14) */}
        <header className="sticky top-0 z-30 h-14 bg-[#0B0E14]/90 backdrop-blur-md border-b border-white/[0.08] px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden min-w-[40px] min-h-[40px] -ml-1.5 flex items-center justify-center rounded-lg text-slate-300 hover:bg-white/[0.06] cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-2 text-xs sm:text-sm min-w-0">
              <span className="text-slate-500 hidden sm:inline">
                Aviator Predict
              </span>
              <span className="text-slate-600 hidden sm:inline">/</span>
              <span className="font-semibold text-slate-100 truncate">
                {currentNav.label}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {activeSection !== 'add' && (
              <button
                type="button"
                onClick={() => selectSection('add')}
                className="px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#121722] hover:bg-[#1A202E] border border-white/[0.08] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                + Add Results
              </button>
            )}
            {activeSection !== 'scanner' && (
              <button
                type="button"
                onClick={() => selectSection('scanner')}
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-950 bg-slate-100 hover:bg-white rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5" />
                Scan Screenshot
              </button>
            )}
          </div>
        </header>

        {/* Active Section Body */}
        <main className="flex-1 w-full max-w-[1200px] mx-auto px-4 sm:px-6 py-6 space-y-6">
          {/* In-App APK Update Banner */}
          {updateInfo?.hasUpdate && !dismissedUpdateBanner && (
            <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-xs sm:text-sm text-emerald-100">
                <ArrowUpCircle className="h-4 w-4 text-emerald-400 shrink-0" />
                <span>
                  <span className="font-semibold">
                    Aviator Predict v{updateInfo.latestVersion}
                  </span>{' '}
                  is available — install directly over your APK to keep SQLite &amp; memory.
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={updateInfo.downloadUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-400 hover:bg-emerald-300 text-slate-950 font-semibold text-xs px-3 py-1.5 transition-colors"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Install Update</span>
                </a>
                <button
                  type="button"
                  onClick={() => setDismissedUpdateBanner(true)}
                  aria-label="Dismiss update notification"
                  className="rounded-lg p-1 text-emerald-200/70 hover:text-emerald-100 hover:bg-white/[0.06] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* Section Title Header (hidden on simple Dashboard & compact on Live Tracker) */}
          {activeSection !== 'dashboard' && (
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="space-y-1">
                <h1
                  className={`font-semibold tracking-tight text-slate-50 [text-wrap:balance] ${
                    activeSection === 'live'
                      ? 'text-lg sm:text-xl'
                      : 'text-xl sm:text-2xl'
                  }`}
                >
                  {currentNav.label}
                </h1>
                {activeSection !== 'live' && (
                  <p className="text-xs sm:text-sm text-slate-400 max-w-3xl">
                    {currentNav.description}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* 1. Dashboard (Simple & Fast: Upload / Add Odd -> Immediate Prediction Right Below) */}
          {activeSection === 'dashboard' && (
            <div className="space-y-5">
              <section className="max-w-3xl mx-auto bg-[#121722] border border-white/[0.1] rounded-xl p-4 sm:p-5 space-y-4">
                {/* Step 1: Upload Screenshot */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-lg bg-[#0B0E14] border border-white/[0.08] flex items-center justify-center text-sky-400 shrink-0">
                      {screenshotStatus?.state === 'extracting' ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <ImageUp className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <h1 className="text-sm sm:text-base font-semibold text-slate-100 leading-tight">
                        Aviator Predict
                      </h1>
                      <p className="text-xs text-slate-400 truncate">
                        {screenshotStatus?.state === 'extracting'
                          ? ocrProgressText
                          : 'Upload screenshot or type odd'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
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
                      className="flex-1 sm:flex-none min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-slate-950 bg-slate-100 hover:bg-white disabled:opacity-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Camera className="w-4 h-4" />
                      {screenshotStatus?.state === 'extracting'
                        ? 'Analyzing...'
                        : 'Upload Screenshot'}
                    </button>
                  </div>
                </div>

                {/* Step 2: Type Odd(s) + Add Odd Button */}
                {(() => {
                  const parsed = parseNumberInput(dashboardQuickOdd).values.filter(
                    (v) => v >= 1.0 && v <= 1000000
                  );
                  const singlePreviewColor =
                    parsed.length === 1 ? classifyAviatorColor(parsed[0]) : null;
                  return (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (parsed.length === 0) return;
                        if (parsed.length === 1) {
                          handleAddSingleOdd(parsed[0], 'manual');
                        } else {
                          handleConfirmBatchValues(parsed, 'merge', 'manual');
                        }
                        setDashboardQuickOdd('');
                      }}
                      className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
                    >
                      <div className="relative flex-1">
                        <input
                          type="text"
                          inputMode="decimal"
                          value={dashboardQuickOdd}
                          onChange={(e) => {
                            setDashboardQuickOdd(e.target.value);
                          }}
                          placeholder="Type odd (e.g. 1.74 or 1.54, 1.30)"
                          aria-label="Type one or more Aviator odds"
                          className="w-full h-11 bg-[#0B0E14] border border-white/[0.12] focus:border-slate-400 rounded-lg px-3.5 pr-20 font-mono text-sm text-slate-100 placeholder:text-slate-600 tabular-nums focus:outline-none"
                        />
                        {singlePreviewColor ? (
                          <span
                            className={`absolute right-3 top-1/2 -translate-y-1/2 font-mono text-xs font-semibold ${AVIATOR_COLOR_THEMES[singlePreviewColor].textClass}`}
                          >
                            {singlePreviewColor}
                          </span>
                        ) : parsed.length > 1 ? (
                          <span className="absolute right-3 top-1/2 -translate-y-1/2 font-mono text-[11px] text-slate-400 tabular-nums">
                            {parsed.length} odds
                          </span>
                        ) : null}
                      </div>
                      <button
                        type="submit"
                        disabled={parsed.length === 0}
                        className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-5 py-2 text-xs font-semibold text-slate-950 bg-emerald-400 hover:bg-emerald-300 disabled:opacity-40 disabled:bg-white/[0.1] disabled:text-slate-300 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <PlusCircle className="w-4 h-4" />
                        {parsed.length > 1
                          ? `Add ${parsed.length} Odds`
                          : 'Add Odd'}
                      </button>
                    </form>
                  );
                })()}

                {/* Compact Upload / Error Notice */}
                {screenshotStatus?.state === 'error' && (
                  <div className="rounded-lg bg-rose-500/10 border border-rose-500/25 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-200">
                    <div className="flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                      <span>{screenshotStatus.errorMessage}</span>
                    </div>
                    {lastUploadRef.current && (
                      <button
                        type="button"
                        onClick={handleRetryScreenshot}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-white/[0.08] hover:bg-white/[0.14] text-slate-100 cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Retry
                      </button>
                    )}
                  </div>
                )}

                {screenshotStatus?.state === 'success' && (
                  <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-emerald-300 px-1">
                    <span className="truncate">
                      Read {screenshotStatus.extractedCount} odds · {screenshotStatus.orderNote}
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

                {/* Step 3: IMMEDIATE Prediction Directly Below Add Odd Button */}
                <SimplePredictionBox
                  prediction={adaptiveResult.prediction}
                  latestVerification={latestVerification}
                  verifications={memoryStore.verifications}
                  recentValues={analysis.values}
                  isSampleData={isSampleData}
                  roundCount={analysis.values.length}
                />

                {/* Step 4: Loss-Protection Shield (Psychology, House Reality & Bankroll Stop-Loss) */}
                <LossProtectionCard
                  chronologicalValues={analysis.values}
                  guard={sessionGuard}
                  onUpdateGuard={handleUpdateSessionGuard}
                />

                {/* Clean Toggle to Expand Full Details if Wanted */}
                <div className="pt-1 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setShowFullDashboard((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-slate-100 transition-colors cursor-pointer"
                  >
                    {showFullDashboard ? (
                      <>
                        <ChevronUp className="w-4 h-4" />
                        Hide Full Analysis &amp; Charts
                      </>
                    ) : (
                      <>
                        <ChevronDown className="w-4 h-4" />
                        Show Full Analysis &amp; Charts
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => selectSection('scanner')}
                    className="text-xs text-slate-500 hover:text-slate-200 transition-colors cursor-pointer"
                  >
                    Edit Scanned Numbers
                  </button>
                </div>
              </section>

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
          )}

          {/* 2. Live Tracker */}
          {activeSection === 'live' && (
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

          {/* 10. Settings */}
          {activeSection === 'settings' && (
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
              onCheckForUpdate={() => {
                void runUpdateCheck(false);
              }}
              onToggleLearning={handleToggleLearning}
              onExportSqlite={handleExportSqlite}
              onImportSqlite={handleImportSqlite}
              onExportCsv={handleExportCsv}
              onRestoreBackup={handleRestoreBackup}
              onClearAllData={handleClearAllData}
            />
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
        onCheckForUpdate={() => {
          void runUpdateCheck(false);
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

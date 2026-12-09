import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpCircle, Download, X } from 'lucide-react';
import { AdaptiveMemoryPanel } from './components/AdaptiveMemoryPanel';
import { ApkDownloadModal } from './components/ApkDownloadModal';
import {
  DataInputPanel,
  ImportMode,
  ScreenshotStatus,
  SequenceOrderMode,
} from './components/DataInputPanel';
import { MarkovMatrix } from './components/MarkovMatrix';
import { NGramMatcher } from './components/NGramMatcher';
import { NextRoundSuggestion } from './components/NextRoundSuggestion';
import { SequenceChart } from './components/SequenceChart';
import { SplitScreenLiveMode } from './components/SplitScreenLiveMode';
import { SummaryDashboard } from './components/SummaryDashboard';
import {
  DEFAULT_THRESHOLDS,
  SAMPLE_NUMBERS,
  StateCategory,
  Thresholds,
  analyzeSequence,
  deduplicateRepeatedBlocks,
  matchThreeGram,
  mergeSequencesDeduplicated,
  parseNumberInput,
} from './lib/analysis';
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
  AppUpdateInfo,
  CURRENT_APP_VERSION,
  checkForGithubUpdate,
  loadSavedGithubRepo,
  parseGithubRepoSlug,
  saveGithubRepo,
} from './lib/updates';

function formatSequenceRows(values: number[], perRow = 10): string {
  const rows: string[] = [];
  for (let i = 0; i < values.length; i += perRow) {
    rows.push(values.slice(i, i + perRow).join(', '));
  }
  return rows.join('\n');
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      if (commaIdx === -1) {
        reject(new Error('Could not read image file.'));
        return;
      }
      resolve(result.slice(commaIdx + 1));
    };
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.readAsDataURL(file);
  });
}

function toChronological(values: number[], orderMode: SequenceOrderMode): number[] {
  return orderMode === 'newest-first' ? [...values].reverse() : [...values];
}

function fromChronological(chronological: number[], orderMode: SequenceOrderMode): number[] {
  return orderMode === 'newest-first' ? [...chronological].reverse() : [...chronological];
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
  // Canonical chronological order (oldest -> newest) for math engine
  const chronologicalValues = hasSavedSegment
    ? latestSaved.values
    : [...SAMPLE_NUMBERS];
  // Display newest-first at top in the input box by default
  const displayValues = fromChronological(chronologicalValues, DEFAULT_ORDER_MODE);
  const initialText = formatSequenceRows(displayValues);
  const initialAnalysis = analyzeSequence(chronologicalValues, DEFAULT_THRESHOLDS);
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

  // Persistent background memory & self-correction store
  const [memoryStore, setMemoryStore] = useState<AdaptiveMemoryStore>(initial.store);
  const [latestVerification, setLatestVerification] =
    useState<VerificationEntry | null>(initial.store.verifications[0] ?? null);

  // Workspace view mode: Full Analysis vs Compact Split-Screen Live
  const [viewMode, setViewMode] = useState<'full' | 'live'>('full');
  const [showApkModal, setShowApkModal] = useState<boolean>(false);

  // GitHub APK update state (auto-detects updates without wiping memory)
  const [githubRepoInput, setGithubRepoInput] = useState<string>(() =>
    loadSavedGithubRepo()
  );
  const [updateInfo, setUpdateInfo] = useState<AppUpdateInfo | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState<boolean>(false);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [dismissedUpdateBanner, setDismissedUpdateBanner] =
    useState<boolean>(false);

  // Draft form inputs (persisted to localStorage once user pastes/uploads/edits)
  const [rawInput, setRawInput] = useState<string>(initial.initialText);
  const [orderMode, setOrderMode] = useState<SequenceOrderMode>(
    initial.initialOrderMode
  );
  const [isSampleData, setIsSampleData] = useState<boolean>(initial.isSample);
  const [dedupeNotice, setDedupeNotice] = useState<string | null>(null);

  // Committed analyzed state (updates when clicking "Analyze Sequence")
  const [committedRaw, setCommittedRaw] = useState<string>(initial.initialText);
  const [committedOrderMode, setCommittedOrderMode] =
    useState<SequenceOrderMode>(initial.initialOrderMode);
  const [analysis, setAnalysis] = useState(initial.initialAnalysis);

  // Active 3-gram pattern (auto-synced on Analyze, manually editable anytime)
  const [selectedPattern, setSelectedPattern] =
    useState<[StateCategory, StateCategory, StateCategory]>(initial.initialPattern);

  // Hover sync between 3-gram match list and sequence timeline chart
  const [highlightedRounds, setHighlightedRounds] = useState<number[] | null>(null);

  // Screenshot extraction state
  const [screenshotStatus, setScreenshotStatus] = useState<ScreenshotStatus | null>(
    null
  );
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
      if (!silent) {
        setUpdateError(null);
      }
      try {
        const info = await checkForGithubUpdate(slug);
        setUpdateInfo(info);
        setUpdateError(null);
        if (info.hasUpdate) {
          setDismissedUpdateBanner(false);
        }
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

  // Silently check for newer GitHub APK releases once on startup if a repo is configured
  useEffect(() => {
    if (parseGithubRepoSlug(githubRepoInput)) {
      void runUpdateCheck(true);
    }
    // Only run automatic check once on initial mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const draftPreview = useMemo(() => parseNumberInput(rawInput), [rawInput]);

  const hasUnappliedChanges = useMemo(() => {
    const rawChanged = rawInput !== committedRaw;
    const orderChanged = orderMode !== committedOrderMode;
    return rawChanged || orderChanged;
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
  };

  const runAnalysis = (
    inputText: string,
    thresholds: Thresholds,
    options?: {
      source?: 'manual' | 'screenshot' | 'sample';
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

    const activeStore = options?.baseStore ?? memoryStore;
    const shouldSave = options?.recordInBackground ?? true;
    const source = options?.source ?? 'manual';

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

      // Compute fresh prediction so we can track it for auto-verification on the next upload
      const freshAdaptive = computeAdaptivePrediction(
        chronologicalValues,
        thresholds,
        ingested.store
      );

      const updatedStore: AdaptiveMemoryStore = {
        ...ingested.store,
        lastPendingPrediction:
          freshAdaptive.prediction && chronologicalValues.length >= 3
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
    // Do not pollute saved background history with sample data
    runAnalysis(sampleDisplay, DEFAULT_THRESHOLDS, {
      source: 'sample',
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
    runAnalysis('', DEFAULT_THRESHOLDS, { recordInBackground: false });
  };

  const handleReverseSequence = () => {
    const { values } = parseNumberInput(rawInput);
    if (values.length < 2) return;
    const reversedText = formatSequenceRows([...values].reverse());
    setDedupeNotice(null);
    updateUserInput(reversedText, orderMode);
    runAnalysis(reversedText, DEFAULT_THRESHOLDS, {
      source: 'manual',
      recordInBackground: true,
    });
  };

  const handleRecordActual = (actualValue: number) => {
    if (!adaptiveResult.prediction) return;
    const { store: verifiedStore, entry } = recordManualVerification(
      memoryStore,
      adaptiveResult.prediction,
      actualValue,
      DEFAULT_THRESHOLDS
    );
    setLatestVerification(entry);

    const existing = isSampleData ? [] : parseNumberInput(rawInput).values;
    // Place newest recorded odd at the top in newest-first mode, or bottom in oldest-first mode
    const extended =
      orderMode === 'newest-first'
        ? [actualValue, ...existing]
        : [...existing, actualValue];
    const nextText = formatSequenceRows(extended);
    setDedupeNotice(null);
    updateUserInput(nextText, orderMode);

    runAnalysis(nextText, DEFAULT_THRESHOLDS, {
      source: 'manual',
      recordInBackground: true,
      baseStore: verifiedStore,
    });
  };

  const handleAddLiveOdd = (value: number) => {
    if (adaptiveResult.prediction && memoryStore.enabled && !isSampleData) {
      handleRecordActual(value);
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
      recordInBackground: false,
    });
  };

  const handleToggleLearning = (enabled: boolean) => {
    persistStore({ ...memoryStore, enabled });
  };

  const handleClearMemory = () => {
    const cleared = clearMemoryStore();
    setMemoryStore(cleared);
    setLatestVerification(null);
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
        errorMessage: 'Please select a valid image file (PNG, JPG, WebP, or GIF).',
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

    try {
      const imageBase64 = await readFileAsBase64(file);
      const response = await fetch(`${API_BASE}/api/extract-numbers`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64,
          mimeType: file.type || 'image/png',
        }),
      });

      const payload = (await response.json()) as {
        numbers?: number[];
        orderNote?: string;
        error?: string;
      };

      if (!response.ok) {
        throw new Error(
          payload.error || 'Could not extract numbers from the screenshot.'
        );
      }

      const extracted = Array.isArray(payload.numbers) ? payload.numbers : [];
      if (extracted.length === 0) {
        setScreenshotStatus({
          previewUrl,
          fileName: file.name || 'clipboard-screenshot.png',
          state: 'error',
          errorMessage:
            'No sequence numbers were detected in this screenshot. Try cropping closer to the history values.',
        });
        return;
      }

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
        recordInBackground: true,
      });

      const detailParts: string[] = [];
      if (mode === 'merge' && existingValues.length > 0) {
        detailParts.push(`${mergedResult.addedCount} new added`);
      }
      if (mergedResult.removedDuplicates > 0) {
        detailParts.push(`${mergedResult.removedDuplicates} replicated removed`);
      }
      if (payload.orderNote) {
        detailParts.push(payload.orderNote);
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

  const canAnalyze =
    draftPreview.values.length > 0 &&
    screenshotStatus?.state !== 'extracting';

  const savedBackgroundRounds = useMemo(
    () => memoryStore.segments.reduce((sum, seg) => sum + seg.values.length, 0),
    [memoryStore.segments]
  );

  return (
    <div className="min-h-screen bg-[#0B0E14] text-slate-100 flex flex-col">
      {/* Top Bar — 3-Zone Contract */}
      <header className="sticky top-0 z-30 bg-[#0B0E14]/90 backdrop-blur-md border-b border-white/[0.08]">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 h-14 flex items-center justify-between gap-8">
          <a
            href="#input"
            className="text-base font-bold tracking-tight text-slate-50 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 rounded"
          >
            SequenceLab
          </a>

          <nav
            aria-label="Primary sections"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-400"
          >
            <a
              href="#input"
              onClick={() => setViewMode('full')}
              className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              Data Input
            </a>
            <a
              href="#suggestion"
              onClick={() => setViewMode('full')}
              className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              Estimate
            </a>
            <a
              href="#markov"
              onClick={() => setViewMode('full')}
              className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              Markov Matrix
            </a>
            <a
              href="#ngram"
              onClick={() => setViewMode('full')}
              className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              3-Gram Matcher
            </a>
            <a
              href="#memory"
              onClick={() => setViewMode('full')}
              className="hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              Memory
            </a>
          </nav>

          <button
            type="button"
            onClick={handleAnalyze}
            disabled={!canAnalyze}
            className="px-4 py-1.5 text-xs font-semibold text-slate-950 bg-slate-100 hover:bg-white disabled:opacity-40 disabled:pointer-events-none rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-300"
          >
            Analyze Sequence
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main
        className={`flex-1 max-w-[1280px] w-full mx-auto px-4 sm:px-6 lg:px-8 ${
          viewMode === 'live' ? 'py-4 space-y-4' : 'py-8 space-y-6'
        }`}
      >
        {/* In-App APK Update Banner (only shown when a newer GitHub release exists) */}
        {updateInfo?.hasUpdate && !dismissedUpdateBanner && (
          <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs sm:text-sm text-emerald-100">
              <ArrowUpCircle className="h-4 w-4 text-emerald-400 shrink-0" />
              <span>
                <span className="font-semibold">
                  Aviator Predict v{updateInfo.latestVersion}
                </span>{' '}
                is available — install directly over your app to keep all saved memory.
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
                onClick={() => setShowApkModal(true)}
                className="rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-emerald-100 text-xs font-medium px-2.5 py-1.5 transition-colors cursor-pointer"
              >
                Details
              </button>
              <button
                type="button"
                onClick={() => setDismissedUpdateBanner(true)}
                aria-label="Dismiss update notification"
                className="rounded-lg p-1 text-emerald-200/70 hover:text-emerald-100 hover:bg-white/[0.06] transition-colors cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {/* Page Heading + Workspace Mode Switch */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1">
            <h1
              className={`font-semibold tracking-tight text-slate-50 [text-wrap:balance] ${
                viewMode === 'live' ? 'text-lg sm:text-xl' : 'text-2xl sm:text-3xl'
              }`}
            >
              {viewMode === 'live'
                ? 'Split-Screen Live Tracker'
                : 'Historical Sequence & Pattern Analysis'}
            </h1>
            {viewMode === 'full' && (
              <p className="text-sm text-slate-400 max-w-2xl">
                Inspect outcome distributions, consecutive streaks, first-order Markov state
                transitions, 3-step N-gram continuations, and self-calibrating next-round estimates.
              </p>
            )}
          </div>

          <div
            className="inline-flex items-center p-1 bg-[#121722] border border-white/[0.08] rounded-lg shrink-0"
            role="group"
            aria-label="Workspace layout mode"
          >
            <button
              type="button"
              onClick={() => setViewMode('full')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 ${
                viewMode === 'full'
                  ? 'bg-white/[0.12] text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Full Analysis
            </button>
            <button
              type="button"
              onClick={() => setViewMode('live')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 ${
                viewMode === 'live'
                  ? 'bg-white/[0.12] text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Split-Screen Live
            </button>
          </div>
        </div>

        {viewMode === 'live' ? (
          <SplitScreenLiveMode
            analysis={analysis}
            prediction={adaptiveResult.prediction}
            latestVerification={latestVerification}
            backgroundRoundCount={savedBackgroundRounds}
            learningEnabled={memoryStore.enabled}
            onAddOdd={handleAddLiveOdd}
            onUndoLast={handleUndoLastOdd}
            canUndo={draftPreview.values.length > 0}
            onUploadScreenshot={handleUploadScreenshot}
            screenshotStatus={screenshotStatus}
            onDismissScreenshot={handleDismissScreenshot}
            onSwitchToFull={() => setViewMode('full')}
          />
        ) : (
          <>
            {/* Data Input */}
            <DataInputPanel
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
            />

            {/* Next-Round Suggested Number & Range + Self-Correction Feedback */}
            <NextRoundSuggestion
              prediction={adaptiveResult.prediction}
              learningEnabled={memoryStore.enabled}
              onRecordActual={handleRecordActual}
              latestVerification={latestVerification}
            />

            {/* Summary & Streak Dashboard (Top Cards) */}
            <SummaryDashboard analysis={analysis} />

            {/* Two-Column Analytical Core: Markov Matrix + 3-Gram Matcher */}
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

            {/* Interactive Sequence Timeline Chart */}
            <SequenceChart
              analysis={analysis}
              highlightedRounds={highlightedRounds}
            />

            {/* Background Memory & Online Self-Correction Panel */}
            <AdaptiveMemoryPanel
              store={memoryStore}
              calibration={adaptiveResult.calibration}
              backgroundRoundCount={savedBackgroundRounds}
              onToggleEnabled={handleToggleLearning}
              onClearMemory={handleClearMemory}
            />
          </>
        )}
      </main>

      {/* Quiet Minimal Footer */}
      <footer className="border-t border-white/[0.06] mt-8">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-5 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
          <span>
            Aviator Predict · v{CURRENT_APP_VERSION} · Background memory &amp; self-correction weights are stored locally
          </span>
          <button
            type="button"
            onClick={() => setShowApkModal(true)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 ${
              updateInfo?.hasUpdate
                ? 'bg-emerald-500/15 hover:bg-emerald-500/25 border-emerald-500/40 text-emerald-200'
                : 'bg-[#121722] hover:bg-[#1A202E] border-white/[0.08] text-slate-200'
            }`}
          >
            {updateInfo?.hasUpdate ? (
              <>
                <ArrowUpCircle className="h-3.5 w-3.5 text-emerald-400" />
                <span>Update Available (v{updateInfo.latestVersion})</span>
              </>
            ) : (
              <>
                <Download className="h-3.5 w-3.5 text-slate-400" />
                <span>Aviator Predict APK &amp; Updates</span>
              </>
            )}
          </button>
        </div>
      </footer>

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

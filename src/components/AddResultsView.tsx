import React, { useRef, useState } from 'react';
import { Download, FileSpreadsheet, Plus, Upload } from 'lucide-react';
import {
  AVIATOR_COLOR_THEMES,
  NextRoundPrediction,
  classifyAviatorColor,
} from '../lib/analysis';
import { parseMultipliersFromCsv } from '../lib/csvTools';
import { VerificationEntry } from '../lib/learning';
import {
  DataInputPanel,
  ImportMode,
  ScreenshotStatus,
  SequenceOrderMode,
} from './DataInputPanel';
import { SimplePredictionBox } from './SimplePredictionBox';

interface AddResultsViewProps {
  rawInput: string;
  onRawInputChange: (val: string) => void;
  onLoadSample: () => void;
  onClear: () => void;
  onAnalyze: () => void;
  onReverseSequence: () => void;
  orderMode: SequenceOrderMode;
  onOrderModeChange: (mode: SequenceOrderMode) => void;
  onUploadScreenshot: (file: File, mode: ImportMode) => void;
  onRetryScreenshot?: () => void;
  onPasteNumbers: (pastedText: string, replaceSelectionAll: boolean) => void;
  dedupeNotice: string | null;
  screenshotStatus: ScreenshotStatus | null;
  onDismissScreenshot: () => void;
  hasUnappliedChanges: boolean;
  onAddSingleOdd: (value: number) => void;
  onImportCsvValues: (values: number[], mode: ImportMode) => void;
  onExportCsv: () => void;
  totalSqliteRounds: number;
  prediction?: NextRoundPrediction | null;
  latestVerification?: VerificationEntry | null;
  verifications?: VerificationEntry[];
  recentValues?: number[];
}

export const AddResultsView: React.FC<AddResultsViewProps> = ({
  onAddSingleOdd,
  onImportCsvValues,
  onExportCsv,
  totalSqliteRounds,
  prediction = null,
  latestVerification = null,
  verifications = [],
  recentValues = [],
  ...panelProps
}) => {
  const [singleValue, setSingleValue] = useState('');
  const [csvMode, setCsvMode] = useState<ImportMode>('merge');
  const [csvStatus, setCsvStatus] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const csvFileRef = useRef<HTMLInputElement | null>(null);

  const parsedSingle = Number(singleValue.trim().replace(/[xX]$/, ''));
  const singleValid =
    singleValue.trim().length > 0 &&
    Number.isFinite(parsedSingle) &&
    parsedSingle >= 1.0 &&
    parsedSingle <= 1000000;
  const singleColor = singleValid ? classifyAviatorColor(parsedSingle) : null;

  const handleSingleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!singleValid) return;
    onAddSingleOdd(parsedSingle);
    setSingleValue('');
  };

  const handleCsvFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseMultipliersFromCsv(text);
      if (parsed.values.length === 0) {
        setCsvStatus({
          type: 'error',
          message:
            'No valid multipliers (≥ 1.00) found in this CSV file.',
        });
        return;
      }
      onImportCsvValues(parsed.values, csvMode);
      setCsvStatus({
        type: 'success',
        message: `Imported ${parsed.values.length} multipliers from "${file.name}" (${parsed.detectedColumn})${
          parsed.skippedRows > 0 ? ` · ${parsed.skippedRows} non-numeric rows skipped` : ''
        }.`,
      });
    } catch {
      setCsvStatus({
        type: 'error',
        message: 'Could not read CSV file.',
      });
    }
  };

  return (
    <div className="space-y-6">
      {/* Quick Single-Multiplier Entry + CSV Import/Export */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-black/75 backdrop-blur-md border border-white/[0.15] rounded-xl p-6 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-white">
              Quick Manual Round Entry
            </h2>
            <p className="text-xs text-neutral-300 mt-0.5">
              Log one completed crash multiplier immediately into history and re-run all 3 analysis methods.
            </p>
          </div>

          <form onSubmit={handleSingleSubmit} className="flex items-center gap-2.5">
            <div className="relative flex-1">
              <input
                type="text"
                inputMode="decimal"
                value={singleValue}
                onChange={(e) => setSingleValue(e.target.value)}
                placeholder="Enter multiplier (e.g. 1.74 or 4.26)"
                className="w-full h-11 bg-black/85 border border-white/[0.2] focus:border-neutral-400 rounded-lg px-3.5 pr-20 font-mono text-sm text-white placeholder:text-neutral-300 tabular-nums focus:outline-none"
              />
              {singleColor && (
                <span
                  className={`absolute right-3 top-1/2 -translate-y-1/2 font-mono text-xs font-semibold ${AVIATOR_COLOR_THEMES[singleColor].textClass}`}
                >
                  {singleColor}
                </span>
              )}
            </div>
            <button
              type="submit"
              disabled={!singleValid}
              className="h-11 px-4 inline-flex items-center gap-1.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-500 disabled:opacity-40 disabled:bg-white/[0.1] disabled:text-neutral-300 rounded-lg transition-colors cursor-pointer shrink-0"
            >
              <Plus className="w-4 h-4" />
              Add Odd
            </button>
          </form>

          {/* Immediate Prediction right below Add Odd button */}
          <SimplePredictionBox
            prediction={prediction}
            latestVerification={latestVerification}
            verifications={verifications}
            recentValues={recentValues}
            roundCount={recentValues.length}
          />
        </section>

        <section className="bg-black/75 backdrop-blur-md border border-white/[0.15] rounded-xl p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-white">
                CSV Dataset Import &amp; Export
              </h2>
              <p className="text-xs text-neutral-300 mt-0.5">
                Import spreadsheets with a multiplier column or export all{' '}
                <span className="font-mono text-neutral-200 tabular-nums">
                  {totalSqliteRounds.toLocaleString()}
                </span>{' '}
                saved rounds as CSV.
              </p>
            </div>
            <FileSpreadsheet className="w-4 h-4 text-neutral-300 shrink-0 mt-1" />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex items-center p-0.5 bg-black/85 border border-white/[0.15] rounded-lg">
              <button
                type="button"
                onClick={() => setCsvMode('merge')}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                  csvMode === 'merge'
                    ? 'bg-white/[0.12] text-white'
                    : 'text-neutral-300 hover:text-neutral-200'
                }`}
              >
                Merge
              </button>
              <button
                type="button"
                onClick={() => setCsvMode('replace')}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                  csvMode === 'replace'
                    ? 'bg-white/[0.12] text-white'
                    : 'text-neutral-300 hover:text-neutral-200'
                }`}
              >
                Replace
              </button>
            </div>

            <input
              ref={csvFileRef}
              type="file"
              accept=".csv,text/csv,text/plain"
              className="hidden"
              onChange={handleCsvFile}
            />
            <button
              type="button"
              onClick={() => csvFileRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-white/[0.08] hover:bg-white/[0.14] rounded-lg transition-colors cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              Import CSV
            </button>
            <button
              type="button"
              onClick={onExportCsv}
              disabled={totalSqliteRounds === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-neutral-200 bg-black/85 hover:bg-white/[0.08] border border-white/[0.15] disabled:opacity-40 rounded-lg transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          </div>

          {csvStatus && (
            <p
              className={`text-xs ${
                csvStatus.type === 'success'
                  ? 'text-emerald-300'
                  : 'text-red-400'
              }`}
            >
              {csvStatus.message}
            </p>
          )}
        </section>
      </div>

      {/* Preserved Full Bulk Sequence Editor & Paste Auto-Dedupe Panel */}
      <DataInputPanel {...panelProps} />
    </div>
  );
};

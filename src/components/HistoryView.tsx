import React, { useMemo, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Pencil,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  AVIATOR_COLOR_ORDER,
  AVIATOR_COLOR_THEMES,
  AviatorColor,
  formatNumber,
} from '../lib/analysis';
import { RoundSource, StoredRoundRow, sqliteDb } from '../lib/sqliteDb';

interface HistoryViewProps {
  dbVersion: number;
  onUpdateRound: (id: number, multiplier: number) => void;
  onDeleteRound: (id: number) => void;
  onExportCsv: () => void;
  onGoToAddResults: () => void;
}

const PAGE_SIZE = 50;

export const HistoryView: React.FC<HistoryViewProps> = ({
  dbVersion,
  onUpdateRound,
  onDeleteRound,
  onExportCsv,
  onGoToAddResults,
}) => {
  const [colorFilter, setColorFilter] = useState<AviatorColor | 'All'>('All');
  const [sourceFilter, setSourceFilter] = useState<RoundSource | 'All'>('All');
  const [search, setSearch] = useState('');
  const [minMult, setMinMult] = useState('');
  const [maxMult, setMaxMult] = useState('');
  const [page, setPage] = useState(0);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingVal, setEditingVal] = useState('');

  const { rows, totalMatched } = useMemo(() => {
    void dbVersion;
    const minParsed =
      minMult.trim() !== '' && Number.isFinite(Number(minMult))
        ? Number(minMult)
        : null;
    const maxParsed =
      maxMult.trim() !== '' && Number.isFinite(Number(maxMult))
        ? Number(maxMult)
        : null;

    return sqliteDb.queryRoundsNewestFirst({
      color: colorFilter,
      source: sourceFilter,
      minMultiplier: minParsed,
      maxMultiplier: maxParsed,
      search,
      limit: PAGE_SIZE,
      offset: page * PAGE_SIZE,
    });
  }, [dbVersion, colorFilter, sourceFilter, minMult, maxMult, search, page]);

  const totalPages = Math.max(1, Math.ceil(totalMatched / PAGE_SIZE));

  const startEdit = (row: StoredRoundRow) => {
    setEditingId(row.id);
    setEditingVal(row.multiplier.toFixed(2));
  };

  const commitEdit = (id: number) => {
    const parsed = Number(editingVal.trim().replace(/[xX]$/, ''));
    if (Number.isFinite(parsed) && parsed >= 1.0) {
      onUpdateRound(id, parsed);
    }
    setEditingId(null);
  };

  return (
    <section className="bg-[#121722] border border-white/[0.08] rounded-xl overflow-hidden">
      {/* Header & Actions */}
      <div className="px-6 py-4 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-100">
            SQLite Round History Ledger
          </h2>
          <p className="text-xs text-slate-400 mt-0.5 font-mono tabular-nums">
            {totalMatched.toLocaleString()} matching rounds · newest at top · offline SQLite
          </p>
        </div>
        <button
          type="button"
          onClick={onExportCsv}
          disabled={totalMatched === 0}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-slate-200 bg-[#0B0E14] hover:bg-white/[0.08] border border-white/[0.08] disabled:opacity-40 rounded-lg transition-colors cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          Export CSV
        </button>
      </div>

      {/* Filter Bar */}
      <div className="px-6 py-3.5 bg-[#0E131D] border-b border-white/[0.08] flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[180px]">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(0);
            }}
            placeholder="Search odd or source..."
            className="w-full bg-[#0B0E14] border border-white/[0.08] rounded-lg pl-8 pr-3 py-1.5 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-slate-400"
          />
        </div>

        {/* Color Filter */}
        <div className="inline-flex items-center p-0.5 bg-[#0B0E14] border border-white/[0.08] rounded-lg">
          {(['All', ...AVIATOR_COLOR_ORDER] as const).map((col) => (
            <button
              key={col}
              type="button"
              onClick={() => {
                setColorFilter(col);
                setPage(0);
              }}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                colorFilter === col
                  ? 'bg-white/[0.12] text-slate-100'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {col}
            </button>
          ))}
        </div>

        {/* Source Select */}
        <select
          aria-label="Filter by source"
          value={sourceFilter}
          onChange={(e) => {
            setSourceFilter(e.target.value as RoundSource | 'All');
            setPage(0);
          }}
          className="bg-[#0B0E14] border border-white/[0.08] rounded-lg px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-slate-400"
        >
          <option value="All">All Sources</option>
          <option value="manual">Manual</option>
          <option value="screenshot">Screenshot OCR</option>
          <option value="csv">CSV Import</option>
          <option value="live">Live Tracker</option>
          <option value="migrated">Migrated</option>
        </select>

        {/* Min / Max Multiplier */}
        <div className="flex items-center gap-1.5 font-mono text-xs">
          <input
            type="text"
            inputMode="decimal"
            value={minMult}
            onChange={(e) => {
              setMinMult(e.target.value);
              setPage(0);
            }}
            placeholder="Min x"
            className="w-18 bg-[#0B0E14] border border-white/[0.08] rounded-lg px-2 py-1.5 text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none"
          />
          <span className="text-slate-600">–</span>
          <input
            type="text"
            inputMode="decimal"
            value={maxMult}
            onChange={(e) => {
              setMaxMult(e.target.value);
              setPage(0);
            }}
            placeholder="Max x"
            className="w-18 bg-[#0B0E14] border border-white/[0.08] rounded-lg px-2 py-1.5 text-xs text-slate-100 placeholder:text-slate-600 focus:outline-none"
          />
        </div>
      </div>

      {/* Table */}
      {rows.length === 0 ? (
        <div className="p-10 text-center space-y-3">
          <p className="text-sm text-slate-300">
            No stored rounds match your current filters.
          </p>
          <button
            type="button"
            onClick={onGoToAddResults}
            className="px-4 py-2 text-xs font-semibold text-slate-950 bg-slate-100 hover:bg-white rounded-lg cursor-pointer"
          >
            Add Results
          </button>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-white/[0.08] text-[11px] font-medium text-slate-400 bg-[#0F1420]">
                <th className="py-2.5 px-4">Order #</th>
                <th className="py-2.5 px-4">Multiplier</th>
                <th className="py-2.5 px-4">Color Band</th>
                <th className="py-2.5 px-4">Source</th>
                <th className="py-2.5 px-4">Recorded</th>
                <th className="py-2.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05] text-xs font-mono tabular-nums">
              {rows.map((row) => {
                const colTheme = AVIATOR_COLOR_THEMES[row.aviatorColor];
                const isEditing = editingId === row.id;
                return (
                  <tr
                    key={row.id}
                    className="hover:bg-white/[0.02] transition-colors"
                  >
                    <td className="py-2.5 px-4 text-slate-500">
                      #{row.seqOrder}
                    </td>
                    <td className="py-2.5 px-4">
                      {isEditing ? (
                        <input
                          type="text"
                          inputMode="decimal"
                          value={editingVal}
                          onChange={(e) => setEditingVal(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitEdit(row.id);
                            if (e.key === 'Escape') setEditingId(null);
                          }}
                          autoFocus
                          className="w-24 bg-[#0B0E14] border border-sky-400/50 rounded px-2 py-0.5 text-xs text-slate-100 focus:outline-none"
                        />
                      ) : (
                        <span className={`font-semibold ${colTheme.textClass}`}>
                          {formatNumber(row.multiplier)}x
                        </span>
                      )}
                    </td>
                    <td className={`py-2.5 px-4 font-sans ${colTheme.textClass}`}>
                      {row.aviatorColor}
                    </td>
                    <td className="py-2.5 px-4 font-sans text-slate-400 capitalize">
                      {row.source}
                    </td>
                    <td className="py-2.5 px-4 text-slate-500">
                      {new Date(row.recordedAt).toLocaleString(undefined, {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <div className="inline-flex items-center gap-1">
                        {isEditing ? (
                          <>
                            <button
                              type="button"
                              onClick={() => commitEdit(row.id)}
                              aria-label="Save edit"
                              className="p-1.5 text-emerald-400 hover:bg-white/[0.06] rounded cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              aria-label="Cancel edit"
                              className="p-1.5 text-slate-400 hover:bg-white/[0.06] rounded cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => startEdit(row)}
                              aria-label={`Edit round ${row.seqOrder}`}
                              className="p-1.5 text-slate-400 hover:text-slate-100 hover:bg-white/[0.06] rounded cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteRound(row.id)}
                              aria-label={`Delete round ${row.seqOrder}`}
                              className="p-1.5 text-slate-400 hover:text-rose-400 hover:bg-white/[0.06] rounded cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Pagination */}
      {totalMatched > PAGE_SIZE && (
        <div className="px-6 py-3 border-t border-white/[0.08] flex items-center justify-between text-xs font-mono text-slate-400 tabular-nums">
          <span>
            Page {page + 1} of {totalPages}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page === 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#0B0E14] border border-white/[0.08] disabled:opacity-40 hover:text-slate-100 cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              Prev
            </button>
            <button
              type="button"
              disabled={page + 1 >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#0B0E14] border border-white/[0.08] disabled:opacity-40 hover:text-slate-100 cursor-pointer"
            >
              Next
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </section>
  );
};

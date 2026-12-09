import { StoredRoundRow } from './sqliteDb';

export interface CsvParseResult {
  values: number[];
  skippedRows: number;
  detectedColumn: string;
}

/**
 * Exports stored SQLite rounds to a clean RFC-4180 CSV string.
 */
export function buildRoundsCsv(rows: StoredRoundRow[]): string {
  const header = [
    'round_id',
    'seq_order',
    'multiplier',
    'aviator_color',
    'category',
    'source',
    'recorded_at_iso',
  ].join(',');

  const lines = rows.map((r) =>
    [
      r.id,
      r.seqOrder,
      r.multiplier.toFixed(2),
      r.aviatorColor,
      r.stateCategory,
      r.source,
      new Date(r.recordedAt).toISOString(),
    ].join(',')
  );

  return [header, ...lines].join('\n');
}

export function triggerTextDownload(
  content: string,
  filename: string,
  mimeType = 'text/csv;charset=utf-8'
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function triggerBinaryDownload(
  bytes: Uint8Array,
  filename: string,
  mimeType = 'application/x-sqlite3'
): void {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function parseNumericCell(cell: string): number | null {
  const cleaned = cell.trim().replace(/^["']|["']$/g, '').replace(/[xX]$/, '');
  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 1.0 || num > 1000000) return null;
  return num;
}

/**
 * Parses crash multipliers from a CSV file (with or without headers).
 * Automatically locates a `multiplier` / `odd` / `crash` / `value` column when headers exist.
 */
export function parseMultipliersFromCsv(csvText: string): CsvParseResult {
  const rawLines = csvText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (rawLines.length === 0) {
    return { values: [], skippedRows: 0, detectedColumn: 'none' };
  }

  const firstCells = rawLines[0].split(/[,;\t]/).map((c) => c.trim().replace(/^["']|["']$/g, ''));
  const hasHeader = firstCells.some((c) => /[a-zA-Z]/.test(c) && parseNumericCell(c) === null);

  let targetColIdx = 0;
  let detectedColumn = 'Column 1';
  let startRow = 0;

  if (hasHeader) {
    startRow = 1;
    const preferredIdx = firstCells.findIndex((c) =>
      /^(multiplier|odd|odds|crash|value|result|coeff)/i.test(c)
    );
    if (preferredIdx >= 0) {
      targetColIdx = preferredIdx;
      detectedColumn = firstCells[preferredIdx];
    } else if (rawLines.length > 1) {
      const sampleCells = rawLines[1].split(/[,;\t]/);
      const numericIdx = sampleCells.findIndex((c) => parseNumericCell(c) !== null);
      targetColIdx = numericIdx >= 0 ? numericIdx : 0;
      detectedColumn = firstCells[targetColIdx] || `Column ${targetColIdx + 1}`;
    }
  }

  const values: number[] = [];
  let skippedRows = 0;

  for (let i = startRow; i < rawLines.length; i++) {
    const cells = rawLines[i].split(/[,;\t]/);
    // If single-row comma list (no header, many columns), extract every valid number in that row
    if (!hasHeader && cells.length > 3) {
      let foundAny = false;
      for (const cell of cells) {
        const parsed = parseNumericCell(cell);
        if (parsed !== null) {
          values.push(parsed);
          foundAny = true;
        }
      }
      if (!foundAny) skippedRows += 1;
      continue;
    }

    const cell = cells[targetColIdx] ?? '';
    const parsed = parseNumericCell(cell);
    if (parsed !== null) {
      values.push(parsed);
    } else {
      skippedRows += 1;
    }
  }

  return { values, skippedRows, detectedColumn };
}

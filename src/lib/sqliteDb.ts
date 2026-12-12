import initSqlJs, { Database, SqlJsStatic } from 'sql.js';
import {
  AviatorColor,
  DEFAULT_THRESHOLDS,
  StateCategory,
  classifyAviatorColor,
  classifyValue,
} from './analysis';
import {
  buildBackfilledTimestamps,
  estimateAviatorRoundDurationMs,
} from './colorRhythmEngine';
import { AdaptiveMemoryStore, VerificationEntry } from './learning';

export type RoundSource = 'manual' | 'screenshot' | 'csv' | 'live' | 'migrated';

export interface StoredRoundRow {
  id: number;
  sessionId: string;
  seqOrder: number;
  multiplier: number;
  aviatorColor: AviatorColor;
  stateCategory: StateCategory;
  source: RoundSource;
  recordedAt: number;
}

export interface StoredPinkEvent {
  id: number;
  multiplier: number;
  crashTimeMs: number;
  exactLive: boolean;
  source: string;
}

export interface SqliteDbStats {
  ready: boolean;
  engine: 'SQLite (sql.js WASM + IndexedDB)' | 'Fallback (localStorage)';
  roundCount: number;
  sessionCount: number;
  verificationCount: number;
  pinkEventCount: number;
  dbSizeBytes: number;
}

export interface RoundQueryFilter {
  color?: AviatorColor | 'All';
  source?: RoundSource | 'All';
  minMultiplier?: number | null;
  maxMultiplier?: number | null;
  search?: string;
  limit?: number;
  offset?: number;
}

const IDB_NAME = 'aviator_predict_sqlite_idb';
const IDB_STORE = 'snapshots';
const IDB_KEY = 'main_db_v1';

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  source TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS rounds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  seq_order INTEGER NOT NULL,
  multiplier REAL NOT NULL,
  aviator_color TEXT NOT NULL,
  state_category TEXT NOT NULL,
  source TEXT NOT NULL,
  recorded_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rounds_seq_order ON rounds(seq_order);
CREATE INDEX IF NOT EXISTS idx_rounds_color ON rounds(aviator_color);
CREATE INDEX IF NOT EXISTS idx_rounds_source ON rounds(source);

CREATE TABLE IF NOT EXISTS verifications (
  id TEXT PRIMARY KEY,
  timestamp INTEGER NOT NULL,
  predicted_value REAL NOT NULL,
  range_low REAL NOT NULL,
  range_high REAL NOT NULL,
  predicted_state TEXT NOT NULL,
  actual_value REAL NOT NULL,
  actual_state TEXT NOT NULL,
  state_hit INTEGER NOT NULL,
  range_hit INTEGER NOT NULL,
  source TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS pink_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  multiplier REAL NOT NULL,
  crash_time_ms INTEGER NOT NULL,
  exact_live INTEGER NOT NULL DEFAULT 1,
  source TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_pink_events_time ON pink_events(crash_time_ms);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

function openIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function loadSnapshotFromIdb(): Promise<Uint8Array | null> {
  const idb = await openIdb();
  if (!idb) return null;
  return new Promise((resolve) => {
    try {
      const tx = idb.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(IDB_KEY);
      req.onsuccess = () => {
        const res = req.result;
        if (res instanceof Uint8Array) resolve(res);
        else if (res instanceof ArrayBuffer) resolve(new Uint8Array(res));
        else resolve(null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function saveSnapshotToIdb(bytes: Uint8Array): Promise<void> {
  const idb = await openIdb();
  if (!idb) return;
  return new Promise((resolve) => {
    try {
      const tx = idb.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.put(bytes, IDB_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

class OfflineSqliteService {
  private SQL: SqlJsStatic | null = null;
  private db: Database | null = null;
  private initPromise: Promise<boolean> | null = null;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;

  async init(legacyMemory?: AdaptiveMemoryStore): Promise<boolean> {
    if (this.db) return true;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      try {
        this.SQL = await initSqlJs({
          locateFile: () => '/sql-wasm.wasm',
        });
        const existingBytes = await loadSnapshotFromIdb();
        this.db = existingBytes
          ? new this.SQL.Database(existingBytes)
          : new this.SQL.Database();
        this.db.run(SCHEMA_SQL);

        // One-time lossless migration from existing localStorage memory if SQLite is empty
        const count = this.getScalarNumber('SELECT COUNT(*) FROM rounds');
        if (count === 0 && legacyMemory && legacyMemory.segments.length > 0) {
          this.migrateFromLegacyStore(legacyMemory);
        }

        await this.persistNow();
        return true;
      } catch (err) {
        console.error('SQLite initialization fallback:', err);
        this.db = null;
        return false;
      }
    })();

    return this.initPromise;
  }

  isReady(): boolean {
    return this.db !== null;
  }

  private getScalarNumber(sql: string, params?: (string | number)[]): number {
    if (!this.db) return 0;
    const stmt = this.db.prepare(sql);
    try {
      if (params) stmt.bind(params);
      if (stmt.step()) {
        const val = stmt.get()[0];
        return typeof val === 'number' ? val : Number(val) || 0;
      }
      return 0;
    } finally {
      stmt.free();
    }
  }

  private schedulePersist(): void {
    if (!this.db) return;
    if (this.persistTimer) clearTimeout(this.persistTimer);
    this.persistTimer = setTimeout(() => {
      void this.persistNow();
    }, 150);
  }

  async persistNow(): Promise<void> {
    if (!this.db) return;
    const bytes = this.db.export();
    await saveSnapshotToIdb(bytes);
  }

  private migrateFromLegacyStore(store: AdaptiveMemoryStore): void {
    if (!this.db) return;
    this.db.run('BEGIN TRANSACTION');
    try {
      let seq = 1;
      for (const seg of store.segments) {
        const sid = seg.id || `migrated-${seq}`;
        this.db.run(
          'INSERT OR IGNORE INTO sessions (id, label, source, created_at) VALUES (?, ?, ?, ?)',
          [sid, `Migrated Session (${seg.source})`, 'migrated', seg.createdAt || Date.now()]
        );
        const stmt = this.db.prepare(
          'INSERT INTO rounds (session_id, seq_order, multiplier, aviator_color, state_category, source, recorded_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
        );
        try {
          for (const val of seg.values) {
            if (!Number.isFinite(val) || val < 1.0) continue;
            stmt.run([
              sid,
              seq++,
              val,
              classifyAviatorColor(val),
              classifyValue(val, DEFAULT_THRESHOLDS),
              seg.source === 'screenshot' ? 'screenshot' : 'migrated',
              seg.updatedAt || Date.now(),
            ]);
          }
        } finally {
          stmt.free();
        }
      }
      this.db.run('COMMIT');
    } catch {
      this.db.run('ROLLBACK');
    }

    if (store.verifications.length > 0) {
      this.syncVerifications(store.verifications);
    }
  }

  appendRounds(
    chronologicalValues: number[],
    source: RoundSource,
    sessionLabel?: string,
    providedTimestamps?: number[]
  ): number {
    if (!this.db || chronologicalValues.length === 0) return 0;
    const valid: number[] = [];
    const validTs: number[] = [];
    const hasProvided =
      Array.isArray(providedTimestamps) &&
      providedTimestamps.length === chronologicalValues.length;
    for (let i = 0; i < chronologicalValues.length; i++) {
      const v = chronologicalValues[i];
      if (Number.isFinite(v) && v >= 1.0) {
        valid.push(v);
        if (hasProvided) validTs.push(providedTimestamps![i]);
      }
    }
    if (valid.length === 0) return 0;

    const now = Date.now();
    const resolvedTs =
      hasProvided && validTs.length === valid.length
        ? validTs
        : buildBackfilledTimestamps(valid, now);
    const sessionId = `sess-${now}-${Math.random().toString(36).slice(2, 6)}`;
    let nextSeq = this.getScalarNumber('SELECT COALESCE(MAX(seq_order), 0) FROM rounds') + 1;

    this.db.run('BEGIN TRANSACTION');
    try {
      this.db.run(
        'INSERT INTO sessions (id, label, source, created_at) VALUES (?, ?, ?, ?)',
        [sessionId, sessionLabel || `${source} import`, source, now]
      );
      const stmt = this.db.prepare(
        'INSERT INTO rounds (session_id, seq_order, multiplier, aviator_color, state_category, source, recorded_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
      );
      try {
        for (let i = 0; i < valid.length; i++) {
          const val = valid[i];
          stmt.run([
            sessionId,
            nextSeq++,
            val,
            classifyAviatorColor(val),
            classifyValue(val, DEFAULT_THRESHOLDS),
            source,
            resolvedTs[i],
          ]);
        }
      } finally {
        stmt.free();
      }
      this.db.run('COMMIT');
      // Only auto-track genuinely new live Pink crashes (never historical bar syncs, screenshots, or bulk imports)
      if (source === 'live' && hasProvided) {
        const pinksToSave: Array<{
          odd: number;
          crashTimeMs: number;
          exactLive: boolean;
          source: string;
        }> = [];
        for (let i = 0; i < valid.length; i++) {
          if (valid[i] >= 10.0) {
            pinksToSave.push({
              odd: valid[i],
              crashTimeMs: resolvedTs[i],
              exactLive: true,
              source: 'live',
            });
          }
        }
        if (pinksToSave.length > 0) {
          this.recordPinkEvents(pinksToSave);
        }
      }
      this.schedulePersist();
      return valid.length;
    } catch {
      this.db.run('ROLLBACK');
      return 0;
    }
  }

  private findSubsequenceStart(haystack: number[], needle: number[]): number {
    if (needle.length === 0 || needle.length > haystack.length) return -1;
    const limit = haystack.length - needle.length;
    for (let start = limit; start >= 0; start--) {
      let ok = true;
      for (let j = 0; j < needle.length; j++) {
        if (Math.abs(haystack[start + j] - needle[j]) >= 1e-4) {
          ok = false;
          break;
        }
      }
      if (ok) return start;
    }
    return -1;
  }

  replaceAllRounds(
    chronologicalValues: number[],
    source: RoundSource,
    explicitTailTimestamps?: number[]
  ): number {
    if (!this.db) return 0;
    const now = Date.now();
    const prevRows = this.getAllRoundsChronological();
    const prevVals = prevRows.map((r) => r.multiplier);
    const prevTs = prevRows.map((r) => r.recordedAt);

    // Preserve real per-round timestamps across live appends, undo, AND expanded-history backfills
    let nextTimestamps: number[] | undefined;
    if (prevRows.length > 0 && chronologicalValues.length > 0) {
      const isPrefixExtension =
        chronologicalValues.length >= prevRows.length &&
        prevRows.every(
          (row, idx) => Math.abs(row.multiplier - chronologicalValues[idx]) < 1e-4
        );
      if (isPrefixExtension) {
        const addedCount = chronologicalValues.length - prevRows.length;
        if (addedCount === 0) {
          nextTimestamps = prevTs;
        } else if (
          Array.isArray(explicitTailTimestamps) &&
          explicitTailTimestamps.length === addedCount &&
          explicitTailTimestamps.every((t) => Number.isFinite(t) && t > 0)
        ) {
          nextTimestamps = [...prevTs, ...explicitTailTimestamps];
        } else if (addedCount === 1) {
          const lastPrev = prevTs[prevTs.length - 1] ?? now - 15000;
          const nextVal = chronologicalValues[chronologicalValues.length - 1];
          const minStep = Math.max(
            lastPrev + 4000,
            lastPrev + Math.min(12000, estimateAviatorRoundDurationMs(nextVal) * 0.4)
          );
          nextTimestamps = [...prevTs, Math.max(now, minStep)];
        } else {
          const newSlice = chronologicalValues.slice(prevRows.length);
          const tailTs = buildBackfilledTimestamps(newSlice, now);
          const lastPrev = prevTs[prevTs.length - 1] ?? 0;
          const shift = tailTs[0] <= lastPrev ? lastPrev + 8000 - tailTs[0] : 0;
          nextTimestamps = [...prevTs, ...tailTs.map((t) => t + shift)];
        }
      } else if (
        chronologicalValues.length < prevRows.length &&
        chronologicalValues.every(
          (v, idx) => Math.abs(prevRows[idx].multiplier - v) < 1e-4
        )
      ) {
        // Undo last odd: keep remaining prefix timestamps intact
        nextTimestamps = prevTs.slice(0, chronologicalValues.length);
      } else {
        // Expanded history backfill: existing sequence sits inside the expanded chronological sequence
        const pos =
          prevVals.length >= 2
            ? this.findSubsequenceStart(chronologicalValues, prevVals)
            : -1;
        if (pos >= 0) {
          const olderCount = pos;
          const olderTs: number[] = new Array(olderCount);
          let cursor = prevTs[0];
          for (let i = olderCount - 1; i >= 0; i--) {
            cursor -= estimateAviatorRoundDurationMs(chronologicalValues[i]);
            olderTs[i] = cursor;
          }
          const newerStart = pos + prevVals.length;
          const newerCount = chronologicalValues.length - newerStart;
          let newerTs: number[] = [];
          if (newerCount > 0) {
            if (
              Array.isArray(explicitTailTimestamps) &&
              explicitTailTimestamps.length === newerCount &&
              explicitTailTimestamps.every((t) => Number.isFinite(t) && t > 0)
            ) {
              newerTs = explicitTailTimestamps;
            } else {
              const newSlice = chronologicalValues.slice(newerStart);
              const rawTail = buildBackfilledTimestamps(newSlice, now);
              const lastPrev = prevTs[prevTs.length - 1] ?? 0;
              const shift = rawTail[0] <= lastPrev ? lastPrev + 8000 - rawTail[0] : 0;
              newerTs = rawTail.map((t) => t + shift);
            }
          }
          nextTimestamps = [...olderTs, ...prevTs, ...newerTs];
        }
      }
    } else if (
      prevRows.length === 0 &&
      Array.isArray(explicitTailTimestamps) &&
      explicitTailTimestamps.length === chronologicalValues.length &&
      explicitTailTimestamps.every((t) => Number.isFinite(t) && t > 0)
    ) {
      nextTimestamps = explicitTailTimestamps;
    }

    this.db.run('DELETE FROM rounds');
    this.db.run('DELETE FROM sessions');
    const inserted = this.appendRounds(
      chronologicalValues,
      source,
      `Synced ${source} sequence`,
      nextTimestamps
    );
    this.schedulePersist();
    return inserted;
  }

  recordPinkEvents(
    events: Array<{
      odd: number;
      crashTimeMs: number;
      exactLive: boolean;
      fromPopup?: boolean;
      source?: string;
    }>
  ): number {
    if (!this.db || events.length === 0) return 0;
    const existing = this.getAllPinkEventsChronological();
    let changed = 0;

    this.db.run('BEGIN TRANSACTION');
    try {
      for (const ev of events) {
        if (!Number.isFinite(ev.odd) || ev.odd < 10.0 || ev.odd > 1000000) continue;
        if (!Number.isFinite(ev.crashTimeMs) || ev.crashTimeMs <= 0) continue;
        if (!ev.exactLive) continue;
        const crashMs = Math.round(ev.crashTimeMs);
        const src = ev.fromPopup ? 'popup' : ev.source || 'live';

        let match = existing.find((ex) => {
          const dt = Math.abs(ex.crashTimeMs - crashMs);
          if (ev.fromPopup) {
            return (
              dt <= 15000 ||
              (Math.abs(ex.multiplier - ev.odd) < 0.006 && dt <= 10 * 60 * 1000)
            );
          }
          return dt <= 15000 || (Math.abs(ex.multiplier - ev.odd) < 0.006 && dt <= 90000);
        });

        if (!match && ev.fromPopup) {
          let bestDt = 25 * 60 * 1000;
          for (const ex of existing) {
            if (!ex.exactLive && Math.abs(ex.multiplier - ev.odd) < 0.006) {
              const dt = Math.abs(ex.crashTimeMs - crashMs);
              if (dt <= bestDt) {
                bestDt = dt;
                match = ex;
              }
            }
          }
        }

        if (match) {
          const sameSec = Math.floor(match.crashTimeMs / 1000) === Math.floor(crashMs / 1000);
          const shouldOverwriteFromPopup =
            Boolean(ev.fromPopup) && (!sameSec || !match.exactLive || match.source !== 'popup');
          const shouldUpgradeEst = !match.exactLive && ev.exactLive;
          if (shouldOverwriteFromPopup || shouldUpgradeEst) {
            this.db.run(
              'UPDATE pink_events SET multiplier = ?, crash_time_ms = ?, exact_live = 1, source = ? WHERE id = ?',
              [ev.odd, crashMs, src, match.id]
            );
            match.multiplier = ev.odd;
            match.crashTimeMs = crashMs;
            match.exactLive = true;
            match.source = src;
            changed += 1;
          }
          continue;
        }

        this.db.run(
          'INSERT INTO pink_events (multiplier, crash_time_ms, exact_live, source) VALUES (?, ?, ?, ?)',
          [ev.odd, crashMs, ev.exactLive ? 1 : 0, src]
        );
        existing.push({
          id: -1,
          multiplier: ev.odd,
          crashTimeMs: crashMs,
          exactLive: ev.exactLive,
          source: src,
        });
        changed += 1;
      }

      // Cap permanent Pink vault at the 500 most recent Pink crashes
      this.db.run(
        'DELETE FROM pink_events WHERE id NOT IN (SELECT id FROM pink_events ORDER BY crash_time_ms DESC LIMIT 500)'
      );
      this.db.run('COMMIT');
      if (changed > 0) {
        this.schedulePersist();
      }
      return changed;
    } catch {
      this.db.run('ROLLBACK');
      return 0;
    }
  }

  getAllPinkEventsChronological(): StoredPinkEvent[] {
    if (!this.db) return [];
    const stmt = this.db.prepare(
      'SELECT id, multiplier, crash_time_ms, exact_live, source FROM pink_events ORDER BY crash_time_ms ASC, id ASC'
    );
    const rows: StoredPinkEvent[] = [];
    try {
      while (stmt.step()) {
        const r = stmt.get();
        rows.push({
          id: Number(r[0]),
          multiplier: Number(r[1]),
          crashTimeMs: Number(r[2]),
          exactLive: Number(r[3]) === 1,
          source: String(r[4]),
        });
      }
    } finally {
      stmt.free();
    }
    return rows;
  }

  updateRoundMultiplier(id: number, newMultiplier: number): boolean {
    if (!this.db || !Number.isFinite(newMultiplier) || newMultiplier < 1.0) {
      return false;
    }
    this.db.run(
      'UPDATE rounds SET multiplier = ?, aviator_color = ?, state_category = ? WHERE id = ?',
      [
        newMultiplier,
        classifyAviatorColor(newMultiplier),
        classifyValue(newMultiplier, DEFAULT_THRESHOLDS),
        id,
      ]
    );
    this.schedulePersist();
    return true;
  }

  deleteRound(id: number): boolean {
    if (!this.db) return false;
    this.db.run('DELETE FROM rounds WHERE id = ?', [id]);
    this.schedulePersist();
    return true;
  }

  clearAllRounds(): void {
    if (!this.db) return;
    this.db.run('DELETE FROM rounds');
    this.db.run('DELETE FROM sessions');
    this.db.run('DELETE FROM verifications');
    this.db.run('DELETE FROM pink_events');
    this.schedulePersist();
  }

  getAllRoundsChronological(): StoredRoundRow[] {
    if (!this.db) return [];
    const stmt = this.db.prepare(
      'SELECT id, session_id, seq_order, multiplier, aviator_color, state_category, source, recorded_at FROM rounds ORDER BY seq_order ASC, id ASC'
    );
    const rows: StoredRoundRow[] = [];
    try {
      while (stmt.step()) {
        const r = stmt.get();
        rows.push({
          id: Number(r[0]),
          sessionId: String(r[1]),
          seqOrder: Number(r[2]),
          multiplier: Number(r[3]),
          aviatorColor: String(r[4]) as AviatorColor,
          stateCategory: String(r[5]) as StateCategory,
          source: String(r[6]) as RoundSource,
          recordedAt: Number(r[7]),
        });
      }
    } finally {
      stmt.free();
    }
    return rows;
  }

  queryRoundsNewestFirst(filter: RoundQueryFilter): {
    rows: StoredRoundRow[];
    totalMatched: number;
  } {
    if (!this.db) return { rows: [], totalMatched: 0 };

    const where: string[] = [];
    const params: (string | number)[] = [];

    if (filter.color && filter.color !== 'All') {
      where.push('aviator_color = ?');
      params.push(filter.color);
    }
    if (filter.source && filter.source !== 'All') {
      where.push('source = ?');
      params.push(filter.source);
    }
    if (
      typeof filter.minMultiplier === 'number' &&
      Number.isFinite(filter.minMultiplier)
    ) {
      where.push('multiplier >= ?');
      params.push(filter.minMultiplier);
    }
    if (
      typeof filter.maxMultiplier === 'number' &&
      Number.isFinite(filter.maxMultiplier)
    ) {
      where.push('multiplier <= ?');
      params.push(filter.maxMultiplier);
    }
    if (filter.search && filter.search.trim().length > 0) {
      const cleaned = filter.search.trim().replace(/[xX]$/, '');
      where.push('(CAST(multiplier AS TEXT) LIKE ? OR source LIKE ?)');
      params.push(`%${cleaned}%`, `%${cleaned}%`);
    }

    const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const totalMatched = this.getScalarNumber(
      `SELECT COUNT(*) FROM rounds ${whereClause}`,
      params
    );

    const limit = Math.max(1, Math.min(200, filter.limit ?? 50));
    const offset = Math.max(0, filter.offset ?? 0);

    const stmt = this.db.prepare(
      `SELECT id, session_id, seq_order, multiplier, aviator_color, state_category, source, recorded_at
       FROM rounds ${whereClause}
       ORDER BY seq_order DESC, id DESC
       LIMIT ? OFFSET ?`
    );
    const rows: StoredRoundRow[] = [];
    try {
      stmt.bind([...params, limit, offset]);
      while (stmt.step()) {
        const r = stmt.get();
        rows.push({
          id: Number(r[0]),
          sessionId: String(r[1]),
          seqOrder: Number(r[2]),
          multiplier: Number(r[3]),
          aviatorColor: String(r[4]) as AviatorColor,
          stateCategory: String(r[5]) as StateCategory,
          source: String(r[6]) as RoundSource,
          recordedAt: Number(r[7]),
        });
      }
    } finally {
      stmt.free();
    }

    return { rows, totalMatched };
  }

  syncVerifications(entries: VerificationEntry[]): void {
    if (!this.db) return;
    this.db.run('BEGIN TRANSACTION');
    try {
      const stmt = this.db.prepare(
        `INSERT OR REPLACE INTO verifications
         (id, timestamp, predicted_value, range_low, range_high, predicted_state, actual_value, actual_state, state_hit, range_hit, source)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      try {
        for (const e of entries) {
          stmt.run([
            e.id,
            e.timestamp,
            e.predictedValue,
            e.rangeLow,
            e.rangeHigh,
            e.predictedState,
            e.actualValue,
            e.actualState,
            e.stateHit ? 1 : 0,
            e.rangeHit ? 1 : 0,
            e.source,
          ]);
        }
      } finally {
        stmt.free();
      }
      this.db.run('COMMIT');
      this.schedulePersist();
    } catch {
      this.db.run('ROLLBACK');
    }
  }

  getStats(): SqliteDbStats {
    if (!this.db) {
      return {
        ready: false,
        engine: 'Fallback (localStorage)',
        roundCount: 0,
        sessionCount: 0,
        verificationCount: 0,
        pinkEventCount: 0,
        dbSizeBytes: 0,
      };
    }
    const bytes = this.db.export();
    return {
      ready: true,
      engine: 'SQLite (sql.js WASM + IndexedDB)',
      roundCount: this.getScalarNumber('SELECT COUNT(*) FROM rounds'),
      sessionCount: this.getScalarNumber('SELECT COUNT(*) FROM sessions'),
      verificationCount: this.getScalarNumber(
        'SELECT COUNT(*) FROM verifications'
      ),
      pinkEventCount: this.getScalarNumber('SELECT COUNT(*) FROM pink_events'),
      dbSizeBytes: bytes.byteLength,
    };
  }

  exportBinary(): Uint8Array | null {
    if (!this.db) return null;
    return this.db.export();
  }

  async importBinary(bytes: Uint8Array): Promise<boolean> {
    if (!this.SQL) {
      await this.init();
    }
    if (!this.SQL) return false;
    try {
      const nextDb = new this.SQL.Database(bytes);
      nextDb.run(SCHEMA_SQL);
      // Verify table readability
      nextDb.exec('SELECT COUNT(*) FROM rounds');
      if (this.db) this.db.close();
      this.db = nextDb;
      await this.persistNow();
      return true;
    } catch {
      return false;
    }
  }
}

export const sqliteDb = new OfflineSqliteService();

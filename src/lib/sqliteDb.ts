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

export interface SqliteDbStats {
  ready: boolean;
  engine: 'SQLite (sql.js WASM + IndexedDB)' | 'Fallback (localStorage)';
  roundCount: number;
  sessionCount: number;
  verificationCount: number;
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
      this.schedulePersist();
      return valid.length;
    } catch {
      this.db.run('ROLLBACK');
      return 0;
    }
  }

  replaceAllRounds(chronologicalValues: number[], source: RoundSource): number {
    if (!this.db) return 0;
    const now = Date.now();
    const prevRows = this.getAllRoundsChronological();

    // Preserve real per-round timestamps when extending an existing sequence
    let nextTimestamps: number[] | undefined;
    if (prevRows.length > 0 && chronologicalValues.length > 0) {
      const isPrefixExtension =
        chronologicalValues.length >= prevRows.length &&
        prevRows.every(
          (row, idx) => Math.abs(row.multiplier - chronologicalValues[idx]) < 1e-4
        );
      if (isPrefixExtension) {
        const preserved = prevRows.map((r) => r.recordedAt);
        const addedCount = chronologicalValues.length - prevRows.length;
        if (addedCount === 0) {
          nextTimestamps = preserved;
        } else if (addedCount === 1) {
          const lastPrev = preserved[preserved.length - 1] ?? now - 15000;
          const nextVal = chronologicalValues[chronologicalValues.length - 1];
          const minStep = Math.max(
            lastPrev + 4000,
            lastPrev + Math.min(12000, estimateAviatorRoundDurationMs(nextVal) * 0.4)
          );
          nextTimestamps = [...preserved, Math.max(now, minStep)];
        } else {
          const newSlice = chronologicalValues.slice(prevRows.length);
          const tailTs = buildBackfilledTimestamps(newSlice, now);
          const lastPrev = preserved[preserved.length - 1] ?? 0;
          const shift = tailTs[0] <= lastPrev ? lastPrev + 8000 - tailTs[0] : 0;
          nextTimestamps = [...preserved, ...tailTs.map((t) => t + shift)];
        }
      } else if (
        chronologicalValues.length < prevRows.length &&
        chronologicalValues.every(
          (v, idx) => Math.abs(prevRows[idx].multiplier - v) < 1e-4
        )
      ) {
        // Undo last odd: keep remaining prefix timestamps intact
        nextTimestamps = prevRows
          .slice(0, chronologicalValues.length)
          .map((r) => r.recordedAt);
      }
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

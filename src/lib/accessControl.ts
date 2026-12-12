// Offline cryptographic access control, phone-bound time-limited passwords, and 3-hour free trial vault.

export type PresetLicensePlanId = '1M' | '3M' | '6M' | '1Y';
export type LicensePlanId = PresetLicensePlanId | string;
export type CustomDurationUnit = 'MIN' | 'H' | 'D' | 'W' | 'M' | 'Y';
export type AccessRole = 'admin' | 'customer' | 'trial';

export interface LicensePlanOption {
  id: PresetLicensePlanId;
  label: string;
  shortLabel: string;
  days: number;
}

export interface CustomDurationSpec {
  amount: number;
  unit: CustomDurationUnit;
  planId: string;
  planLabel: string;
  durationMs: number;
}

export const LICENSE_PLANS: LicensePlanOption[] = [
  { id: '1M', label: '1 Month', shortLabel: '1 Mo (30d)', days: 30 },
  { id: '3M', label: '3 Months', shortLabel: '3 Mo (90d)', days: 90 },
  { id: '6M', label: '6 Months', shortLabel: '6 Mo (180d)', days: 180 },
  { id: '1Y', label: '1 Year', shortLabel: '1 Yr (365d)', days: 365 },
];

export const CUSTOM_DURATION_UNITS: Array<{
  unit: CustomDurationUnit;
  label: string;
  singular: string;
  plural: string;
  msPerUnit: number;
}> = [
  { unit: 'MIN', label: 'Min', singular: 'Minute', plural: 'Minutes', msPerUnit: 60 * 1000 },
  { unit: 'H', label: 'Hours', singular: 'Hour', plural: 'Hours', msPerUnit: 60 * 60 * 1000 },
  { unit: 'D', label: 'Days', singular: 'Day', plural: 'Days', msPerUnit: 24 * 60 * 60 * 1000 },
  { unit: 'W', label: 'Weeks', singular: 'Week', plural: 'Weeks', msPerUnit: 7 * 24 * 60 * 60 * 1000 },
  { unit: 'M', label: 'Months', singular: 'Month', plural: 'Months', msPerUnit: 30 * 24 * 60 * 60 * 1000 },
  { unit: 'Y', label: 'Years', singular: 'Year', plural: 'Years', msPerUnit: 365 * 24 * 60 * 60 * 1000 },
];

export const TRIAL_DURATION_MS = 12 * 60 * 60 * 1000; // 12 hours
export const DEFAULT_ADMIN_TELEGRAM_URL = 'https://t.me/AviatorProSupport24';
export const DEFAULT_ADMIN_TELEGRAM_LABEL = '@AviatorProSupport24';

// Salted SHA-256 digests of admin phone & credentials (no plaintext admin password stored)
const ADMIN_CRED_SHA256 =
  '5018366f0d3fcc9e8a5f2bc29501d08879858f6a463069eb3a066d606f28b3de';
const ADMIN_SALT_PREFIX = 'avp_admin_v1|';
const ADMIN_PHONE_SHA256 =
  '14a62c1665d2d0a75c6f967484951d47a19a8f36b59689bbc64e2f3a063c2c59';
const ADMIN_PHONE_SALT_PREFIX = 'avp_admin_phone_v1|';

// License epoch: 2026-01-01T00:00:00Z (hour-indexed in 4-char Base36 -> 191-year span)
const LICENSE_EPOCH_MS = Date.UTC(2026, 0, 1, 0, 0, 0);
const MS_PER_HOUR = 60 * 60 * 1000;

// Derived offline signing material for deterministic cross-device APK phone-bound codes
const SIGNING_SEED_PARTS = ['AVP', 'ET', 'LIC', '2026', 'PRED', 'MAC', 'V1'];

import {
  getNativeDeviceTrialVault,
  saveNativeDeviceTrialVault,
} from './floatingOverlay';

const LS_SESSION_KEY = 'aviator_access_session_v1';
const LS_TRIAL_KEY = 'aviator_access_trial_v1';
const LS_DEVICE_ID_KEY = 'aviator_device_id_v1';
const LS_CLOCK_HWM_KEY = 'aviator_access_hwm_v1';
const LS_TELEGRAM_KEY = 'aviator_admin_telegram_v2';
const LS_ISSUED_KEY = 'aviator_admin_issued_licenses_v1';

const IDB_NAME = 'aviator_access_vault_db';
const IDB_STORE = 'kv';
const CACHE_VAULT_NAME = 'aviator-device-vault-v1';
const COOKIE_TRIAL_NAME = 'avp_trial_v1';
const COOKIE_DEVICE_NAME = 'avp_dev_v1';

const API_BASE = ((import.meta as { env?: { VITE_API_BASE_URL?: string } }).env?.VITE_API_BASE_URL ?? '').replace(/\/$/, '');

export interface AccessSession {
  role: AccessRole;
  phone: string;
  planId: LicensePlanId | 'ADMIN' | 'TRIAL';
  planLabel: string;
  issuedAtMs: number;
  /** null for admin (never expires); epoch ms for customer passwords and 3-hour trial */
  expiresAtMs: number | null;
  codePreview?: string;
  mac: string;
}

export interface TrialRecord {
  startedAtMs: number;
  expiresAtMs: number;
  deviceId?: string;
  mac: string;
}

export interface IssuedLicenseRecord {
  id: string;
  phone: string;
  planId: LicensePlanId;
  planLabel: string;
  password: string;
  issuedAtMs: number;
  expiresAtMs: number;
}

export interface LoginVerificationResult {
  ok: boolean;
  session?: AccessSession;
  error?: string;
}

// ============================================================================
// Pure-TypeScript SHA-256 & HMAC-SHA256 (works synchronously on all Android WebViews)
// ============================================================================

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
  0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
  0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function utf8ToBytes(str: string): Uint8Array {
  return new TextEncoder().encode(str);
}

function sha256Bytes(message: Uint8Array): Uint8Array {
  const bitLen = message.length * 8;
  const padLen = ((message.length + 9 + 63) >> 6) << 6;
  const padded = new Uint8Array(padLen);
  padded.set(message);
  padded[message.length] = 0x80;
  const view = new DataView(padded.buffer);
  const hiBits = Math.floor(bitLen / 0x100000000);
  const loBits = bitLen >>> 0;
  view.setUint32(padLen - 8, hiBits, false);
  view.setUint32(padLen - 4, loBits, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let offset = 0; offset < padLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 =
        ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^
        ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^
        (w[i - 15] >>> 3);
      const s1 =
        ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^
        ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^
        (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, h0, false);
  outView.setUint32(4, h1, false);
  outView.setUint32(8, h2, false);
  outView.setUint32(12, h3, false);
  outView.setUint32(16, h4, false);
  outView.setUint32(20, h5, false);
  outView.setUint32(24, h6, false);
  outView.setUint32(28, h7, false);
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export function sha256Hex(input: string): string {
  return bytesToHex(sha256Bytes(utf8ToBytes(input)));
}

function hmacSha256Hex(keyStr: string, dataStr: string): string {
  const blockSize = 64;
  let keyBytes = utf8ToBytes(keyStr);
  if (keyBytes.length > blockSize) {
    keyBytes = sha256Bytes(keyBytes);
  }
  const keyPadded = new Uint8Array(blockSize);
  keyPadded.set(keyBytes);

  const oKeyPad = new Uint8Array(blockSize);
  const iKeyPad = new Uint8Array(blockSize);
  for (let i = 0; i < blockSize; i++) {
    oKeyPad[i] = keyPadded[i] ^ 0x5c;
    iKeyPad[i] = keyPadded[i] ^ 0x36;
  }

  const dataBytes = utf8ToBytes(dataStr);
  const innerInput = new Uint8Array(blockSize + dataBytes.length);
  innerInput.set(iKeyPad, 0);
  innerInput.set(dataBytes, blockSize);
  const innerHash = sha256Bytes(innerInput);

  const outerInput = new Uint8Array(blockSize + 32);
  outerInput.set(oKeyPad, 0);
  outerInput.set(innerHash, blockSize);
  return bytesToHex(sha256Bytes(outerInput));
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function getSigningKey(): string {
  return sha256Hex(SIGNING_SEED_PARTS.join(':') + '|' + ADMIN_CRED_SHA256.slice(0, 16));
}

// ============================================================================
// Phone Normalization & Telegram URL Sanitization
// ============================================================================

export function normalizePhoneNumber(raw: string): string {
  const digits = raw.replace(/\D+/g, '');
  if (!digits) return '';
  // Normalize Ethiopian numbers (+2519XXXXXXXX / 2519XXXXXXXX / 9XXXXXXXX -> 09XXXXXXXX; same for 07)
  if (digits.length === 12 && digits.startsWith('251') && (digits[3] === '9' || digits[3] === '7')) {
    return '0' + digits.slice(3);
  }
  if (digits.length === 9 && (digits.startsWith('9') || digits.startsWith('7'))) {
    return '0' + digits;
  }
  return digits;
}

export function isValidPhoneNumber(raw: string): boolean {
  const norm = normalizePhoneNumber(raw);
  return norm.length >= 9 && norm.length <= 15;
}

export function sanitizeTelegramUrl(raw: string): { url: string; label: string } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let candidate = trimmed;
  if (candidate.startsWith('@')) {
    const handle = candidate.slice(1).replace(/[^a-zA-Z0-9_]/g, '');
    if (handle.length < 3) return null;
    candidate = `https://t.me/${handle}`;
  } else if (/^\+?[0-9]{9,15}$/.test(candidate.replace(/[\s-]/g, ''))) {
    const cleaned = candidate.replace(/[\s-]/g, '');
    const withPlus = cleaned.startsWith('+')
      ? cleaned
      : cleaned.startsWith('0') && cleaned.length === 10
        ? `+251${cleaned.slice(1)}`
        : `+${cleaned}`;
    candidate = `https://t.me/${withPlus}`;
  } else if (!/^https?:\/\//i.test(candidate) && /^(t\.me|telegram\.me)\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (host !== 't.me' && host !== 'telegram.me') return null;
    const pathClean = parsed.pathname.replace(/\/+$/, '');
    if (pathClean.length < 2) return null;
    const rawSegment = pathClean.slice(1);
    const displayLabel = /^[a-zA-Z][a-zA-Z0-9_]{2,}$/.test(rawSegment)
      ? `@${rawSegment}`
      : `${host}${pathClean}`;
    return {
      url: `https://${host}${pathClean}`,
      label: displayLabel,
    };
  } catch {
    return null;
  }
}

export function loadAdminTelegramLink(): { url: string; label: string } {
  try {
    const raw = localStorage.getItem(LS_TELEGRAM_KEY);
    if (raw) {
      const valid = sanitizeTelegramUrl(raw);
      if (valid) return valid;
    }
  } catch {
    // ignore
  }
  return {
    url: DEFAULT_ADMIN_TELEGRAM_URL,
    label: DEFAULT_ADMIN_TELEGRAM_LABEL,
  };
}

export function saveAdminTelegramLink(raw: string): { url: string; label: string } | null {
  const valid = sanitizeTelegramUrl(raw);
  if (!valid) return null;
  try {
    localStorage.setItem(LS_TELEGRAM_KEY, valid.url);
  } catch {
    // ignore
  }
  return valid;
}

// ============================================================================
// Monotonic Clock High-Water Mark & IndexedDB Vault Mirror
// ============================================================================

function getEffectiveNowMs(): number {
  const now = Date.now();
  let hwm = now;
  try {
    const stored = Number(localStorage.getItem(LS_CLOCK_HWM_KEY) || '0');
    if (Number.isFinite(stored) && stored > now) {
      hwm = stored;
    } else {
      localStorage.setItem(LS_CLOCK_HWM_KEY, String(now));
    }
  } catch {
    // ignore
  }
  return hwm;
}

function updateClockHighWaterMark(tsMs: number): void {
  try {
    const prev = Number(localStorage.getItem(LS_CLOCK_HWM_KEY) || '0');
    if (tsMs > prev) {
      localStorage.setItem(LS_CLOCK_HWM_KEY, String(tsMs));
    }
  } catch {
    // ignore
  }
}

function openAccessIdb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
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

async function idbGet(key: string): Promise<string | null> {
  const db = await openAccessIdb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve(typeof req.result === 'string' ? req.result : null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbSet(key: string, value: string): Promise<void> {
  const db = await openAccessIdb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function idbDelete(key: string): Promise<void> {
  const db = await openAccessIdb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function cacheVaultGet(key: string): Promise<string | null> {
  if (typeof caches === 'undefined') return null;
  try {
    const cache = await caches.open(CACHE_VAULT_NAME);
    const res = await cache.match(`https://aviator.local/${key}`);
    if (!res) return null;
    const text = await res.text();
    return text || null;
  } catch {
    return null;
  }
}

async function cacheVaultSet(key: string, value: string): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    const cache = await caches.open(CACHE_VAULT_NAME);
    await cache.put(
      `https://aviator.local/${key}`,
      new Response(value, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
    );
  } catch {
    // ignore
  }
}

function cookieGet(name: string): string | null {
  if (typeof document === 'undefined') return null;
  try {
    const prefix = `${encodeURIComponent(name)}=`;
    const parts = document.cookie ? document.cookie.split('; ') : [];
    for (const part of parts) {
      if (part.startsWith(prefix)) {
        return decodeURIComponent(part.slice(prefix.length));
      }
    }
    return null;
  } catch {
    return null;
  }
}

function cookieSet(name: string, value: string): void {
  if (typeof document === 'undefined') return;
  try {
    document.cookie = `${encodeURIComponent(name)}=${encodeURIComponent(value)}; max-age=315360000; path=/; SameSite=Lax`;
  } catch {
    // ignore
  }
}

function computeBrowserDeviceFingerprint(): string {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return 'AVP_WEB_SERVER';
  }
  const parts = [
    navigator.userAgent || '',
    navigator.platform || '',
    navigator.language || '',
    String(navigator.hardwareConcurrency || ''),
    String((navigator as { deviceMemory?: number }).deviceMemory || ''),
    String(navigator.maxTouchPoints || ''),
    typeof screen !== 'undefined' ? `${screen.width}x${screen.height}x${screen.colorDepth}` : '',
    Intl.DateTimeFormat().resolvedOptions().timeZone || '',
  ];
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
    if (gl && 'getParameter' in gl) {
      const ext = (gl as WebGLRenderingContext).getExtension('WEBGL_debug_renderer_info');
      if (ext) {
        parts.push(
          String((gl as WebGLRenderingContext).getParameter(ext.UNMASKED_VENDOR_WEBGL) || ''),
          String((gl as WebGLRenderingContext).getParameter(ext.UNMASKED_RENDERER_WEBGL) || '')
        );
      }
    }
  } catch {
    // ignore
  }
  return `AVP_WEB_${sha256Hex(parts.join('|')).slice(0, 32)}`;
}

async function resolveDeviceIdentity(): Promise<{
  deviceId: string;
  nativeVault: { deviceId: string; trialJson: string | null; clockHwmMs: number } | null;
}> {
  const nativeVault = await getNativeDeviceTrialVault();
  if (nativeVault?.deviceId) {
    try {
      localStorage.setItem(LS_DEVICE_ID_KEY, nativeVault.deviceId);
    } catch {
      // ignore
    }
    cookieSet(COOKIE_DEVICE_NAME, nativeVault.deviceId);
    void idbSet(LS_DEVICE_ID_KEY, nativeVault.deviceId);
    void cacheVaultSet(LS_DEVICE_ID_KEY, nativeVault.deviceId);
    return { deviceId: nativeVault.deviceId, nativeVault };
  }

  let storedId: string | null = null;
  try {
    storedId = localStorage.getItem(LS_DEVICE_ID_KEY);
  } catch {
    storedId = null;
  }
  if (!storedId) {
    storedId = cookieGet(COOKIE_DEVICE_NAME);
  }
  if (!storedId) {
    const [idbId, cacheId] = await Promise.all([
      idbGet(LS_DEVICE_ID_KEY),
      cacheVaultGet(LS_DEVICE_ID_KEY),
    ]);
    storedId = idbId || cacheId;
  }

  const deviceId = storedId || computeBrowserDeviceFingerprint();
  try {
    localStorage.setItem(LS_DEVICE_ID_KEY, deviceId);
  } catch {
    // ignore
  }
  cookieSet(COOKIE_DEVICE_NAME, deviceId);
  void idbSet(LS_DEVICE_ID_KEY, deviceId);
  void cacheVaultSet(LS_DEVICE_ID_KEY, deviceId);
  return { deviceId, nativeVault: null };
}

function getApiUrl(endpoint: string): string | null {
  if (API_BASE) return `${API_BASE}${endpoint}`;
  if (typeof window !== 'undefined' && /^https?:/i.test(window.location.origin)) {
    const host = window.location.hostname;
    if (host !== 'localhost' || window.location.port !== '') {
      return endpoint;
    }
  }
  return null;
}

async function fetchServerTrialApi(
  endpoint: '/api/trial/status' | '/api/trial/claim',
  deviceId: string
): Promise<{
  claimed: boolean;
  alreadyClaimed?: boolean;
  startedAtMs?: number;
  expiresAtMs?: number;
  serverNowMs?: number;
} | null> {
  const url = getApiUrl(endpoint);
  if (!url) return null;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? window.setTimeout(() => controller.abort(), 2200) : null;
  try {
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceId }),
      signal: controller?.signal,
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      claimed?: unknown;
      alreadyClaimed?: unknown;
      startedAtMs?: unknown;
      expiresAtMs?: unknown;
      serverNowMs?: unknown;
    };
    return {
      claimed: Boolean(data?.claimed),
      alreadyClaimed: Boolean(data?.alreadyClaimed),
      startedAtMs: typeof data?.startedAtMs === 'number' ? data.startedAtMs : undefined,
      expiresAtMs: typeof data?.expiresAtMs === 'number' ? data.expiresAtMs : undefined,
      serverNowMs: typeof data?.serverNowMs === 'number' ? data.serverNowMs : undefined,
    };
  } catch {
    return null;
  } finally {
    if (timer !== null) window.clearTimeout(timer);
  }
}

// ============================================================================
// Customer Phone-Bound, Time-Limited Password Generator & Verifier
// Format: AVP-<PLAN>-<EXP4><N2>-<SIG8>  (e.g. AVP-1M-06M8K2-9F4A2C8E)
// ============================================================================

const MS_PER_MINUTE = 60 * 1000;
const MAX_CUSTOM_DURATION_MS = 50 * 365 * 24 * 60 * 60 * 1000;

export function formatPlanLabelFromId(planId: string): string {
  const preset = LICENSE_PLANS.find((p) => p.id === planId);
  if (preset) return preset.label;
  const match = /^([1-9][0-9]{0,3})(MIN|H|D|W|M|Y)$/.exec(planId.toUpperCase());
  if (!match) return planId;
  const amount = parseInt(match[1], 10);
  const unitMeta = CUSTOM_DURATION_UNITS.find((u) => u.unit === match[2]);
  if (!unitMeta) return planId;
  return `${amount} ${amount === 1 ? unitMeta.singular : unitMeta.plural}`;
}

export function parseCustomDurationInput(
  rawInput: string,
  fallbackUnit: CustomDurationUnit = 'D'
): CustomDurationSpec | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  const match = /^([0-9]+)\s*([a-zA-Z]*)$/.exec(trimmed);
  if (!match) return null;

  const amount = parseInt(match[1], 10);
  if (!Number.isFinite(amount) || amount < 1 || amount > 9999) {
    return null;
  }

  const rawUnit = match[2].toLowerCase();
  let unit: CustomDurationUnit | null = null;

  if (!rawUnit) {
    unit = fallbackUnit;
  } else if (/^(mn|min|mins|minute|minutes)$/.test(rawUnit)) {
    unit = 'MIN';
  } else if (/^(h|hr|hrs|hour|hours)$/.test(rawUnit)) {
    unit = 'H';
  } else if (/^(d|dy|dys|day|days)$/.test(rawUnit)) {
    unit = 'D';
  } else if (/^(w|wk|wks|week|weeks)$/.test(rawUnit)) {
    unit = 'W';
  } else if (/^(mo|mos|mon|month|months)$/.test(rawUnit)) {
    unit = 'M';
  } else if (/^(y|yr|yrs|year|years)$/.test(rawUnit)) {
    unit = 'Y';
  } else if (rawUnit === 'm') {
    unit = fallbackUnit === 'MIN' ? 'MIN' : 'M';
  } else {
    return null;
  }

  const unitMeta = CUSTOM_DURATION_UNITS.find((u) => u.unit === unit);
  if (!unitMeta) return null;

  const durationMs = amount * unitMeta.msPerUnit;
  if (!Number.isFinite(durationMs) || durationMs <= 0 || durationMs > MAX_CUSTOM_DURATION_MS) {
    return null;
  }

  const planId = `${amount}${unit}`;
  const planLabel = `${amount} ${amount === 1 ? unitMeta.singular : unitMeta.plural}`;

  return {
    amount,
    unit,
    planId,
    planLabel,
    durationMs,
  };
}

function computeLicenseSig(
  normalizedPhone: string,
  planId: LicensePlanId,
  expCode: string,
  nonce2: string
): string {
  const payload = `AVP_LIC_V1|${normalizedPhone}|${planId}|${expCode}|${nonce2}`;
  return hmacSha256Hex(getSigningKey(), payload).slice(0, 8).toUpperCase();
}

function randomBase36(len: number): string {
  const chars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const buf = new Uint8Array(len);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(buf);
  } else {
    for (let i = 0; i < len; i++) {
      buf[i] = Math.floor(Math.random() * 256);
    }
  }
  let out = '';
  for (let i = 0; i < len; i++) {
    out += chars[buf[i] % chars.length];
  }
  return out;
}

export function generateCustomerPassword(
  rawPhone: string,
  planOrSpec: LicensePlanId | CustomDurationSpec,
  nowMs: number = Date.now()
): IssuedLicenseRecord {
  const phone = normalizePhoneNumber(rawPhone);
  if (!isValidPhoneNumber(phone)) {
    throw new Error('Please enter a valid customer phone number (9–15 digits).');
  }

  const presetPlan =
    typeof planOrSpec === 'string'
      ? LICENSE_PLANS.find((p) => p.id === planOrSpec)
      : undefined;

  if (presetPlan) {
    const expiresAtMs = nowMs + presetPlan.days * 24 * MS_PER_HOUR;
    const expHourOffset = Math.max(
      1,
      Math.ceil((expiresAtMs - LICENSE_EPOCH_MS) / MS_PER_HOUR)
    );
    const exactExpiresAtMs = LICENSE_EPOCH_MS + expHourOffset * MS_PER_HOUR;
    const exp4 = expHourOffset.toString(36).toUpperCase().padStart(4, '0');
    const nonce2 = randomBase36(2);
    const sig8 = computeLicenseSig(phone, presetPlan.id, exp4, nonce2);
    const password = `AVP-${presetPlan.id}-${exp4}${nonce2}-${sig8}`;

    return {
      id: `${nowMs}-${nonce2}`,
      phone,
      planId: presetPlan.id,
      planLabel: presetPlan.label,
      password,
      issuedAtMs: nowMs,
      expiresAtMs: exactExpiresAtMs,
    };
  }

  const customSpec =
    typeof planOrSpec === 'string'
      ? parseCustomDurationInput(planOrSpec)
      : planOrSpec;

  if (!customSpec) {
    throw new Error('Enter a valid access duration (e.g. 7 days, 12 hours, 30 min, 2 weeks).');
  }

  const expiresAtMs = nowMs + customSpec.durationMs;
  const expMinOffset = Math.max(
    1,
    Math.ceil((expiresAtMs - LICENSE_EPOCH_MS) / MS_PER_MINUTE)
  );
  const exactExpiresAtMs = LICENSE_EPOCH_MS + expMinOffset * MS_PER_MINUTE;
  const exp5 = expMinOffset.toString(36).toUpperCase().padStart(5, '0');
  const nonce2 = randomBase36(2);
  const sig8 = computeLicenseSig(phone, customSpec.planId, exp5, nonce2);
  const password = `AVP-${customSpec.planId}-${exp5}${nonce2}-${sig8}`;

  return {
    id: `${nowMs}-${nonce2}`,
    phone,
    planId: customSpec.planId,
    planLabel: customSpec.planLabel,
    password,
    issuedAtMs: nowMs,
    expiresAtMs: exactExpiresAtMs,
  };
}

export function inspectCustomerPassword(
  rawPhone: string,
  rawPassword: string
): {
  valid: boolean;
  expired?: boolean;
  phone?: string;
  planId?: LicensePlanId;
  planLabel?: string;
  expiresAtMs?: number;
  error?: string;
} {
  const phone = normalizePhoneNumber(rawPhone);
  if (!isValidPhoneNumber(phone)) {
    return { valid: false, error: 'Enter a valid phone number.' };
  }

  const cleaned = rawPassword.trim().toUpperCase().replace(/\s+/g, '');
  const match =
    /^AVP-([1-9][0-9]{0,3}(?:MIN|H|D|W|M|Y))-([0-9A-Z]{4,5})([0-9A-Z]{2})-([0-9A-F]{8})$/.exec(
      cleaned
    );
  if (!match) {
    return {
      valid: false,
      error: 'Invalid password format. Request your access code from Admin on Telegram.',
    };
  }

  const planId = match[1] as LicensePlanId;
  const expCode = match[2];
  const nonce2 = match[3];
  const providedSig = match[4];

  const expectedSig = computeLicenseSig(phone, planId, expCode, nonce2);
  if (!constantTimeEqual(providedSig, expectedSig)) {
    return {
      valid: false,
      error: 'This password is invalid or locked to a different phone number.',
    };
  }

  const expOffset = parseInt(expCode, 36);
  if (!Number.isFinite(expOffset) || expOffset <= 0) {
    return { valid: false, error: 'Corrupted access password.' };
  }

  const unitMs = expCode.length === 5 ? MS_PER_MINUTE : MS_PER_HOUR;
  const expiresAtMs = LICENSE_EPOCH_MS + expOffset * unitMs;
  const planLabel = formatPlanLabelFromId(planId);
  const effectiveNow = getEffectiveNowMs();

  if (effectiveNow >= expiresAtMs) {
    return {
      valid: false,
      expired: true,
      phone,
      planId,
      planLabel,
      expiresAtMs,
      error: 'This access password has expired. Message Admin on Telegram to renew.',
    };
  }

  return {
    valid: true,
    phone,
    planId,
    planLabel,
    expiresAtMs,
  };
}

// ============================================================================
// Signed Session & 3-Hour Free Trial Management
// ============================================================================

function signSessionFields(
  role: AccessRole,
  phone: string,
  planId: string,
  issuedAtMs: number,
  expiresAtMs: number | null
): string {
  return hmacSha256Hex(
    getSigningKey(),
    `AVP_SESS_V1|${role}|${phone}|${planId}|${issuedAtMs}|${expiresAtMs ?? 'INF'}`
  ).slice(0, 16);
}

function signTrialRecord(
  startedAtMs: number,
  expiresAtMs: number,
  deviceId?: string
): string {
  const payload = deviceId
    ? `AVP_TRIAL_V2|${startedAtMs}|${expiresAtMs}|${deviceId}`
    : `AVP_TRIAL_V1|${startedAtMs}|${expiresAtMs}`;
  return hmacSha256Hex(getSigningKey(), payload).slice(0, 16);
}

export function isVerifiedAdminSession(session: AccessSession | null): boolean {
  if (!session) return false;
  if (
    session.role !== 'admin' ||
    session.planId !== 'ADMIN' ||
    session.expiresAtMs !== null
  ) {
    return false;
  }
  const normalizedPhone = normalizePhoneNumber(String(session.phone || ''));
  const phoneDigest = sha256Hex(`${ADMIN_PHONE_SALT_PREFIX}${normalizedPhone}`);
  if (!constantTimeEqual(phoneDigest, ADMIN_PHONE_SHA256)) {
    return false;
  }
  const expectedMac = signSessionFields(
    'admin',
    normalizedPhone,
    'ADMIN',
    Number(session.issuedAtMs || 0),
    null
  );
  return constantTimeEqual(String(session.mac || ''), expectedMac);
}

function parseAndVerifySession(raw: string | null): AccessSession | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as AccessSession;
    if (!parsed || typeof parsed !== 'object') return null;
    if (
      parsed.role !== 'admin' &&
      parsed.role !== 'customer' &&
      parsed.role !== 'trial'
    ) {
      return null;
    }
    if (parsed.role === 'admin') {
      return isVerifiedAdminSession(parsed) ? parsed : null;
    }
    const expectedMac = signSessionFields(
      parsed.role,
      String(parsed.phone || ''),
      String(parsed.planId || ''),
      Number(parsed.issuedAtMs || 0),
      parsed.expiresAtMs === null ? null : Number(parsed.expiresAtMs)
    );
    if (!constantTimeEqual(String(parsed.mac || ''), expectedMac)) {
      return null;
    }
    if (parsed.expiresAtMs !== null && getEffectiveNowMs() >= parsed.expiresAtMs) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function parseAndVerifyTrial(raw: string | null): TrialRecord | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as TrialRecord;
    if (
      !parsed ||
      !Number.isFinite(parsed.startedAtMs) ||
      !Number.isFinite(parsed.expiresAtMs)
    ) {
      return null;
    }
    const expectedV2 = parsed.deviceId
      ? signTrialRecord(parsed.startedAtMs, parsed.expiresAtMs, parsed.deviceId)
      : null;
    const expectedV1 = signTrialRecord(parsed.startedAtMs, parsed.expiresAtMs);
    const mac = String(parsed.mac || '');
    if (
      (expectedV2 && constantTimeEqual(mac, expectedV2)) ||
      constantTimeEqual(mac, expectedV1)
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function pickCanonicalTrial(candidates: Array<TrialRecord | null>): TrialRecord | null {
  let earliest: TrialRecord | null = null;
  for (const item of candidates) {
    if (!item) continue;
    if (!earliest || item.startedAtMs < earliest.startedAtMs) {
      earliest = item;
    }
  }
  return earliest;
}

async function persistTrialToAllVaults(rec: TrialRecord): Promise<void> {
  const serialized = JSON.stringify(rec);
  const hwm = Math.max(getEffectiveNowMs(), rec.startedAtMs);
  try {
    localStorage.setItem(LS_TRIAL_KEY, serialized);
  } catch {
    // ignore
  }
  cookieSet(COOKIE_TRIAL_NAME, serialized);
  await Promise.all([
    idbSet(LS_TRIAL_KEY, serialized),
    cacheVaultSet(LS_TRIAL_KEY, serialized),
    idbSet(LS_CLOCK_HWM_KEY, String(hwm)),
    cacheVaultSet(LS_CLOCK_HWM_KEY, String(hwm)),
    saveNativeDeviceTrialVault(serialized, hwm),
  ]);
}

export function saveActiveSession(session: AccessSession): void {
  const serialized = JSON.stringify(session);
  try {
    localStorage.setItem(LS_SESSION_KEY, serialized);
  } catch {
    // ignore
  }
  void idbSet(LS_SESSION_KEY, serialized);
}

export function clearActiveSession(): void {
  try {
    localStorage.removeItem(LS_SESSION_KEY);
  } catch {
    // ignore
  }
  void idbDelete(LS_SESSION_KEY);
}

export function restoreSavedSession(): AccessSession | null {
  try {
    const raw = localStorage.getItem(LS_SESSION_KEY);
    return parseAndVerifySession(raw);
  } catch {
    return null;
  }
}

export function getTrialStatus(): {
  state: 'unused' | 'active' | 'expired';
  remainingMs: number;
  record: TrialRecord | null;
} {
  let lsTrial: TrialRecord | null = null;
  try {
    lsTrial = parseAndVerifyTrial(localStorage.getItem(LS_TRIAL_KEY));
  } catch {
    lsTrial = null;
  }
  const cookieTrial = parseAndVerifyTrial(cookieGet(COOKIE_TRIAL_NAME));
  const rec = pickCanonicalTrial([lsTrial, cookieTrial]);
  if (!rec) {
    return { state: 'unused', remainingMs: TRIAL_DURATION_MS, record: null };
  }
  if (!lsTrial || rec.startedAtMs < lsTrial.startedAtMs) {
    try {
      localStorage.setItem(LS_TRIAL_KEY, JSON.stringify(rec));
    } catch {
      // ignore
    }
  }
  const now = getEffectiveNowMs();
  const remaining = rec.expiresAtMs - now;
  if (remaining <= 0) {
    return { state: 'expired', remainingMs: 0, record: rec };
  }
  return { state: 'active', remainingMs: remaining, record: rec };
}

async function hydrateCanonicalTrialAcrossAllSources(): Promise<{
  deviceId: string;
  canonicalTrial: TrialRecord | null;
}> {
  const [{ deviceId, nativeVault }, idbTrialRaw, cacheTrialRaw, idbHwmRaw, cacheHwmRaw] =
    await Promise.all([
      resolveDeviceIdentity(),
      idbGet(LS_TRIAL_KEY),
      cacheVaultGet(LS_TRIAL_KEY),
      idbGet(LS_CLOCK_HWM_KEY),
      cacheVaultGet(LS_CLOCK_HWM_KEY),
    ]);

  // Sync monotonic clock high-water mark from all local/native vaults
  for (const hwmVal of [Number(idbHwmRaw || '0'), Number(cacheHwmRaw || '0'), nativeVault?.clockHwmMs || 0]) {
    if (Number.isFinite(hwmVal) && hwmVal > 0) {
      updateClockHighWaterMark(hwmVal);
    }
  }

  let lsTrial: TrialRecord | null = null;
  try {
    lsTrial = parseAndVerifyTrial(localStorage.getItem(LS_TRIAL_KEY));
  } catch {
    lsTrial = null;
  }
  const cookieTrial = parseAndVerifyTrial(cookieGet(COOKIE_TRIAL_NAME));
  const idbTrial = parseAndVerifyTrial(idbTrialRaw);
  const cacheTrial = parseAndVerifyTrial(cacheTrialRaw);
  const nativeTrial = parseAndVerifyTrial(nativeVault?.trialJson ?? null);

  let serverTrial: TrialRecord | null = null;
  const serverStatus = await fetchServerTrialApi('/api/trial/status', deviceId);
  if (serverStatus?.serverNowMs && Number.isFinite(serverStatus.serverNowMs)) {
    updateClockHighWaterMark(serverStatus.serverNowMs);
  }
  if (
    serverStatus?.claimed &&
    typeof serverStatus.startedAtMs === 'number' &&
    typeof serverStatus.expiresAtMs === 'number'
  ) {
    serverTrial = {
      startedAtMs: serverStatus.startedAtMs,
      expiresAtMs: serverStatus.expiresAtMs,
      deviceId,
      mac: signTrialRecord(serverStatus.startedAtMs, serverStatus.expiresAtMs, deviceId),
    };
  }

  const canonical = pickCanonicalTrial([
    lsTrial,
    cookieTrial,
    idbTrial,
    cacheTrial,
    nativeTrial,
    serverTrial,
  ]);

  if (canonical) {
    await persistTrialToAllVaults(canonical);
  } else {
    const hwm = getEffectiveNowMs();
    void idbSet(LS_CLOCK_HWM_KEY, String(hwm));
    void cacheVaultSet(LS_CLOCK_HWM_KEY, String(hwm));
    void saveNativeDeviceTrialVault(null, hwm);
  }

  return { deviceId, canonicalTrial: canonical };
}

export async function startOrResumeFreeTrialAsync(): Promise<LoginVerificationResult> {
  const { deviceId, canonicalTrial } = await hydrateCanonicalTrialAcrossAllSources();
  let rec = canonicalTrial;

  if (rec) {
    const effectiveNow = getEffectiveNowMs();
    if (effectiveNow >= rec.expiresAtMs) {
      return {
        ok: false,
        error:
          'Free trial can only be used once per device. Message Admin on Telegram to unlock full access.',
      };
    }
  } else {
    const claimRes = await fetchServerTrialApi('/api/trial/claim', deviceId);
    if (claimRes?.serverNowMs && Number.isFinite(claimRes.serverNowMs)) {
      updateClockHighWaterMark(claimRes.serverNowMs);
    }

    if (
      claimRes?.claimed &&
      typeof claimRes.startedAtMs === 'number' &&
      typeof claimRes.expiresAtMs === 'number'
    ) {
      rec = {
        startedAtMs: claimRes.startedAtMs,
        expiresAtMs: claimRes.expiresAtMs,
        deviceId,
        mac: signTrialRecord(claimRes.startedAtMs, claimRes.expiresAtMs, deviceId),
      };
      await persistTrialToAllVaults(rec);

      if (getEffectiveNowMs() >= rec.expiresAtMs) {
        return {
          ok: false,
          error:
            'Free trial can only be used once per device. Message Admin on Telegram to unlock full access.',
        };
      }
    } else {
      const now = getEffectiveNowMs();
      const expiresAtMs = now + TRIAL_DURATION_MS;
      rec = {
        startedAtMs: now,
        expiresAtMs,
        deviceId,
        mac: signTrialRecord(now, expiresAtMs, deviceId),
      };
      await persistTrialToAllVaults(rec);
    }
  }

  const session: AccessSession = {
    role: 'trial',
    phone: 'Free Trial',
    planId: 'TRIAL',
    planLabel: '12-Hour Free Trial',
    issuedAtMs: rec.startedAtMs,
    expiresAtMs: rec.expiresAtMs,
    mac: signSessionFields('trial', 'Free Trial', 'TRIAL', rec.startedAtMs, rec.expiresAtMs),
  };
  saveActiveSession(session);
  return { ok: true, session };
}

export async function syncAccessVaultFromIndexedDb(): Promise<{
  restoredSession: AccessSession | null;
  trialExpiredNow: boolean;
}> {
  const [{ canonicalTrial }, idbSessRaw] = await Promise.all([
    hydrateCanonicalTrialAcrossAllSources(),
    idbGet(LS_SESSION_KEY),
  ]);

  const trialExpiredNow = Boolean(
    canonicalTrial && getEffectiveNowMs() >= canonicalTrial.expiresAtMs
  );

  // Restore saved one-time login session from IndexedDB if localStorage was cleared
  const currentLocal = restoreSavedSession();
  if (currentLocal) {
    if (currentLocal.role === 'trial' && trialExpiredNow) {
      clearActiveSession();
      return { restoredSession: null, trialExpiredNow: true };
    }
    return { restoredSession: currentLocal, trialExpiredNow: false };
  }

  const idbSess = parseAndVerifySession(idbSessRaw);
  if (idbSess) {
    if (idbSess.role === 'trial' && trialExpiredNow) {
      clearActiveSession();
      return { restoredSession: null, trialExpiredNow: true };
    }
    try {
      localStorage.setItem(LS_SESSION_KEY, JSON.stringify(idbSess));
    } catch {
      // ignore
    }
    return { restoredSession: idbSess, trialExpiredNow: false };
  }

  return { restoredSession: null, trialExpiredNow };
}

export function verifyLoginCredentials(
  rawPhone: string,
  rawPassword: string
): LoginVerificationResult {
  const phone = normalizePhoneNumber(rawPhone);
  const trimmedPass = rawPassword.trim();

  if (!isValidPhoneNumber(phone)) {
    return {
      ok: false,
      error: 'Please enter a valid phone number (e.g. 09XXXXXXXX).',
    };
  }
  if (!trimmedPass) {
    return {
      ok: false,
      error: 'Please enter your access password.',
    };
  }

  // 1. Check Admin unique credentials via salted SHA-256 digest
  const adminDigest = sha256Hex(`${ADMIN_SALT_PREFIX}${phone}|${trimmedPass}`);
  if (constantTimeEqual(adminDigest, ADMIN_CRED_SHA256)) {
    const now = getEffectiveNowMs();
    const session: AccessSession = {
      role: 'admin',
      phone,
      planId: 'ADMIN',
      planLabel: 'Admin Access',
      issuedAtMs: now,
      expiresAtMs: null,
      mac: signSessionFields('admin', phone, 'ADMIN', now, null),
    };
    saveActiveSession(session);
    return { ok: true, session };
  }

  // 2. Verify customer phone-bound, time-limited license password
  const check = inspectCustomerPassword(phone, trimmedPass);
  if (!check.valid || !check.planId || !check.planLabel || !check.expiresAtMs) {
    return {
      ok: false,
      error:
        check.error ||
        'Incorrect phone number or password. Contact Admin on Telegram for your code.',
    };
  }

  const now = getEffectiveNowMs();
  const session: AccessSession = {
    role: 'customer',
    phone: check.phone || phone,
    planId: check.planId,
    planLabel: check.planLabel,
    issuedAtMs: now,
    expiresAtMs: check.expiresAtMs,
    codePreview: trimmedPass.toUpperCase().slice(0, 14) + '…',
    mac: signSessionFields(
      'customer',
      check.phone || phone,
      check.planId,
      now,
      check.expiresAtMs
    ),
  };
  saveActiveSession(session);
  return { ok: true, session };
}

export function isSessionExpired(session: AccessSession | null): boolean {
  if (!session) return true;
  if (session.role === 'admin' || session.expiresAtMs === null) return false;
  return getEffectiveNowMs() >= session.expiresAtMs;
}

export function getSessionRemainingMs(session: AccessSession | null): number | null {
  if (!session || session.expiresAtMs === null) return null;
  return Math.max(0, session.expiresAtMs - getEffectiveNowMs());
}

export function formatRemainingDuration(ms: number): string {
  const clamped = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(clamped / 86400);
  const hours = Math.floor((clamped % 86400) / 3600);
  const minutes = Math.floor((clamped % 3600) / 60);
  const seconds = clamped % 60;

  if (days >= 1) {
    return `${days}d ${hours}h left`;
  }
  if (hours >= 1) {
    return `${hours}h ${String(minutes).padStart(2, '0')}m left`;
  }
  return `${minutes}m ${String(seconds).padStart(2, '0')}s left`;
}

// ============================================================================
// Admin Issued Passwords Local History
// ============================================================================

export function loadIssuedLicenses(): IssuedLicenseRecord[] {
  try {
    const raw = localStorage.getItem(LS_ISSUED_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is IssuedLicenseRecord =>
        item &&
        typeof item.id === 'string' &&
        typeof item.phone === 'string' &&
        typeof item.password === 'string' &&
        typeof item.expiresAtMs === 'number'
    );
  } catch {
    return [];
  }
}

export function saveIssuedLicense(record: IssuedLicenseRecord): IssuedLicenseRecord[] {
  const current = loadIssuedLicenses();
  const next = [record, ...current].slice(0, 100);
  try {
    localStorage.setItem(LS_ISSUED_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function deleteIssuedLicense(id: string): IssuedLicenseRecord[] {
  const next = loadIssuedLicenses().filter((r) => r.id !== id);
  try {
    localStorage.setItem(LS_ISSUED_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

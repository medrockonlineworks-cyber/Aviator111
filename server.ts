import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
]);

const MAX_BASE64_LENGTH = 14 * 1024 * 1024; // ~10MB decoded image

function createGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please check your API key in Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const EXTRACTION_PROMPT =
  'Extract every historical sequence number or multiplier value visible in this screenshot (for example: 1.12x, 2.45, 14.80x, 1.03). ' +
  'Ignore unrelated UI text such as clock times, battery percentages, balance/currency totals, bet amounts, button labels, and headers. ' +
  'Strip any trailing "x" suffix and return pure decimal numbers strictly in visual top-to-bottom, left-to-right order (so the newest value at the top-left is first in the array).';

const EXTRACTION_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    numbers: {
      type: Type.ARRAY,
      items: { type: Type.NUMBER },
      description: 'Ordered array of extracted historical numeric values.',
    },
    orderNote: {
      type: Type.STRING,
      description:
        'Short plain-English note describing the reading direction or layout detected (max 12 words).',
    },
  },
  required: ['numbers', 'orderNote'],
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isTransientError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const status =
    typeof err === 'object' && err !== null && 'status' in err
      ? Number((err as { status?: unknown }).status)
      : NaN;
  return (
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    /503|502|504|UNAVAILABLE|overloaded|high demand|temporarily unavailable|ECONNRESET|ETIMEDOUT/i.test(
      msg
    )
  );
}

function formatFriendlyApiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);

  if (raw.includes('GEMINI_API_KEY')) {
    return {
      status: 500,
      message:
        'API key is not configured. Please check your key in Settings > Secrets.',
    };
  }
  if (/403|PERMISSION_DENIED|API_KEY_INVALID/i.test(raw)) {
    return {
      status: 403,
      message:
        'API key was rejected. Please verify your key in Settings > Secrets.',
    };
  }
  if (/429|RESOURCE_EXHAUSTED/i.test(raw)) {
    return {
      status: 429,
      message:
        'Rate limit reached. Please wait a few seconds and try uploading again.',
    };
  }
  if (isTransientError(err)) {
    return {
      status: 503,
      message:
        'The image reading service is temporarily busy (503). Please click Retry in a moment.',
    };
  }
  return {
    status: 500,
    message: 'Could not read numbers from this screenshot. Please try again.',
  };
}

async function extractNumbersWithRetry(
  ai: GoogleGenAI,
  validMime: string,
  imageBase64: string
) {
  const attempts: Array<{
    model: string;
    useLowThinking: boolean;
    delayBeforeMs: number;
  }> = [
    { model: 'gemini-3.1-flash-lite', useLowThinking: false, delayBeforeMs: 0 },
    { model: 'gemini-3.1-flash-lite', useLowThinking: false, delayBeforeMs: 800 },
    { model: 'gemini-4-hydrogen', useLowThinking: true, delayBeforeMs: 1200 },
  ];

  let lastError: unknown = null;

  for (const attempt of attempts) {
    if (attempt.delayBeforeMs > 0) {
      await sleep(attempt.delayBeforeMs);
    }
    try {
      const config = attempt.useLowThinking
        ? {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            maxOutputTokens: 320,
            responseMimeType: 'application/json',
            responseSchema: EXTRACTION_SCHEMA,
          }
        : {
            maxOutputTokens: 320,
            responseMimeType: 'application/json',
            responseSchema: EXTRACTION_SCHEMA,
          };

      return await ai.models.generateContent({
        model: attempt.model,
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: validMime,
                data: imageBase64,
              },
            },
            { text: EXTRACTION_PROMPT },
          ],
        },
        config,
      });
    } catch (err: unknown) {
      lastError = err;
      if (!isTransientError(err)) {
        throw err;
      }
    }
  }

  throw lastError ?? new Error('503 UNAVAILABLE');
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '16mb' }));

  // Allow Capacitor Android APK origins to call /api/* when hosted remotely
  app.use('/api', (req, res, next) => {
    const origin = req.headers.origin;
    if (
      origin === 'https://localhost' ||
      origin === 'http://localhost' ||
      origin === 'capacitor://localhost'
    ) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    }
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });

  // Persistent One-Trial-Per-Device Registry
  const TRIAL_DURATION_MS = 12 * 60 * 60 * 1000;
  const trialLocksPath = path.resolve(__dirname, '.aviator-trial-locks.json');
  const trialLocks = new Map<string, { startedAtMs: number; expiresAtMs: number }>();

  try {
    if (fs.existsSync(trialLocksPath)) {
      const raw = JSON.parse(fs.readFileSync(trialLocksPath, 'utf8')) as Record<
        string,
        { startedAtMs?: unknown; expiresAtMs?: unknown }
      >;
      if (raw && typeof raw === 'object') {
        for (const [k, v] of Object.entries(raw)) {
          if (
            typeof v?.startedAtMs === 'number' &&
            typeof v?.expiresAtMs === 'number' &&
            Number.isFinite(v.startedAtMs) &&
            Number.isFinite(v.expiresAtMs)
          ) {
            trialLocks.set(k, {
              startedAtMs: v.startedAtMs,
              expiresAtMs: v.expiresAtMs,
            });
          }
        }
      }
    }
  } catch {
    // Non-fatal if lock file is unreadable
  }

  const flushTrialLocks = () => {
    try {
      const serialized = JSON.stringify(Object.fromEntries(trialLocks.entries()));
      fs.writeFileSync(trialLocksPath, serialized, 'utf8');
    } catch {
      // Non-fatal in read-only containers
    }
  };

  const normalizeValidatedDeviceId = (raw: unknown): string | null => {
    if (typeof raw !== 'string') return null;
    const trimmed = raw.trim();
    if (!/^[a-zA-Z0-9_-]{8,128}$/.test(trimmed)) return null;
    return trimmed;
  };

  app.post('/api/trial/status', (req, res) => {
    const deviceId = normalizeValidatedDeviceId((req.body as { deviceId?: unknown })?.deviceId);
    const serverNowMs = Date.now();
    if (!deviceId) {
      res.status(400).json({ error: 'Invalid device identifier.' });
      return;
    }
    const existing = trialLocks.get(deviceId);
    if (!existing) {
      res.json({ claimed: false, serverNowMs });
      return;
    }
    res.json({
      claimed: true,
      startedAtMs: existing.startedAtMs,
      expiresAtMs: existing.expiresAtMs,
      serverNowMs,
    });
  });

  app.post('/api/trial/claim', (req, res) => {
    const deviceId = normalizeValidatedDeviceId((req.body as { deviceId?: unknown })?.deviceId);
    const serverNowMs = Date.now();
    if (!deviceId) {
      res.status(400).json({ error: 'Invalid device identifier.' });
      return;
    }
    const existing = trialLocks.get(deviceId);
    if (existing) {
      res.json({
        claimed: true,
        alreadyClaimed: true,
        startedAtMs: existing.startedAtMs,
        expiresAtMs: existing.expiresAtMs,
        serverNowMs,
      });
      return;
    }
    const record = {
      startedAtMs: serverNowMs,
      expiresAtMs: serverNowMs + TRIAL_DURATION_MS,
    };
    trialLocks.set(deviceId, record);
    flushTrialLocks();
    res.json({
      claimed: true,
      alreadyClaimed: false,
      startedAtMs: record.startedAtMs,
      expiresAtMs: record.expiresAtMs,
      serverNowMs,
    });
  });

  app.post('/api/extract-numbers', async (req, res) => {
    try {
      const { imageBase64, mimeType } = req.body as {
        imageBase64?: unknown;
        mimeType?: unknown;
      };

      if (typeof imageBase64 !== 'string' || imageBase64.trim().length === 0) {
        res.status(400).json({ error: 'No image data provided.' });
        return;
      }

      if (imageBase64.length > MAX_BASE64_LENGTH) {
        res.status(413).json({
          error: 'Screenshot is too large. Please upload an image under 10 MB.',
        });
        return;
      }

      const normalizedMime =
        typeof mimeType === 'string' ? mimeType.toLowerCase().trim() : '';
      const validMime =
        normalizedMime === 'image/jpg' ? 'image/jpeg' : normalizedMime;

      if (!ALLOWED_MIME_TYPES.has(validMime)) {
        res.status(400).json({
          error:
            'Unsupported image format. Please upload a PNG, JPG, WebP, or GIF screenshot.',
        });
        return;
      }

      const ai = createGeminiClient();
      const response = await extractNumbersWithRetry(ai, validMime, imageBase64);

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        res.status(502).json({
          error:
            'Could not read any content from the screenshot. Please try a clearer image.',
        });
        return;
      }

      const parsed = JSON.parse(rawText) as {
        numbers?: unknown;
        orderNote?: unknown;
      };

      const numbers = Array.isArray(parsed.numbers)
        ? parsed.numbers.filter(
            (n): n is number => typeof n === 'number' && Number.isFinite(n)
          )
        : [];

      const orderNote =
        typeof parsed.orderNote === 'string' && parsed.orderNote.trim()
          ? parsed.orderNote.trim()
          : 'Extracted in visual reading order';

      res.json({ numbers, orderNote });
    } catch (err: unknown) {
      console.error('Screenshot extraction error:', err);
      const friendly = formatFriendlyApiError(err);
      res.status(friendly.status).json({ error: friendly.message });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`SequenceLab server running on http://0.0.0.0:${port}`);
  });
}

startServer();

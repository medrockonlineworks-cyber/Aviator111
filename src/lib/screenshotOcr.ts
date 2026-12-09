export interface ScreenshotOcrResult {
  numbers: number[];
  orderNote: string;
  engine: 'cloud-vision' | 'on-device-ocr';
  elapsedMs: number;
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Failed to decode screenshot image.'));
    };
    img.src = url;
  });
}

/**
 * Compresses & downscales large mobile screenshots (e.g., 3MB PNG -> ~80KB JPEG)
 * before sending to Vision OCR, cutting upload + inference latency by 3-5x.
 */
async function compressImageForFastUpload(
  file: File
): Promise<{ base64: string; mimeType: string }> {
  const img = await loadImageElement(file);
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  const maxDim = 1080;
  const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
  const w = Math.max(1, Math.round(srcW * scale));
  const h = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not prepare image for upload.');
  }
  ctx.drawImage(img, 0, 0, w, h);
  const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
  const commaIdx = dataUrl.indexOf(',');
  return {
    base64: dataUrl.slice(commaIdx + 1),
    mimeType: 'image/jpeg',
  };
}

/**
 * Preprocesses an Aviator dark-mode screenshot into a compact, high-contrast
 * black-on-white canvas for fast on-device Tesseract OCR.
 * When `topHalfOnly` is true on tall portrait phone screenshots, crops to the
 * upper 52% where Aviator Round History always appears (~3-4x faster OCR).
 */
function preprocessImageCanvas(
  img: HTMLImageElement,
  topHalfOnly: boolean
): HTMLCanvasElement {
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  const isPortraitPhone = srcH > srcW * 1.35;
  const cropH =
    topHalfOnly && isPortraitPhone ? Math.round(srcH * 0.52) : srcH;

  // Compact width (max 1100px) keeps OCR crisp while cutting CPU time dramatically
  const targetW = Math.min(1100, Math.max(640, srcW));
  const scale = targetW / Math.max(1, srcW);
  const targetH = Math.max(1, Math.round(cropH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return canvas;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'medium';
  ctx.drawImage(img, 0, 0, srcW, cropH, 0, 0, targetW, targetH);

  const imgData = ctx.getImageData(0, 0, targetW, targetH);
  const data = imgData.data;

  let lumSum = 0;
  let sampleCount = 0;
  for (let i = 0; i < data.length; i += 64) {
    lumSum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    sampleCount += 1;
  }
  const isDarkTheme = sampleCount > 0 && lumSum / sampleCount < 125;

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];

    if (isDarkTheme) {
      const maxCh = r > g ? (r > b ? r : b) : g > b ? g : b;
      const minCh = r < g ? (r < b ? r : b) : g < b ? g : b;
      const sat = maxCh > 0 ? (maxCh - minCh) / maxCh : 0;
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;

      const isColoredOdd = sat > 0.28 && (b > 95 || r > 120) && maxCh > 95;
      const isGreenBetButton = g > 120 && g > r * 1.35 && g > b * 1.45;

      let out = 255;
      if (!isGreenBetButton && (isColoredOdd || lum > 135)) {
        const strength = isColoredOdd ? Math.max(maxCh, lum * 1.4) : lum;
        out = Math.max(0, Math.min(255, Math.round(255 - strength * 1.35)));
      }
      data[i] = out;
      data[i + 1] = out;
      data[i + 2] = out;
      data[i + 3] = 255;
    } else {
      const gray = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
      const stretched = gray < 150 ? Math.max(0, gray - 40) : 255;
      data[i] = stretched;
      data[i + 1] = stretched;
      data[i + 2] = stretched;
      data[i + 3] = 255;
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return canvas;
}

/**
 * Extracts ordered Aviator multipliers from raw OCR text.
 * Strongly prefers explicit "1.54x" / "420.04x" tokens so UI numbers
 * (clocks, balance, bet amounts, player counts) are ignored automatically.
 */
export function parseAviatorMultipliersFromOcrText(rawText: string): number[] {
  const normalized = rawText
    .replace(/,/g, '.')
    .replace(/[×✕✗]/g, 'x')
    .replace(/\s+/g, ' ');

  const explicitMatches: number[] = [];
  const explicitRegex = /(?:^|[^\d.])(\d{1,4}\.\d{1,2})\s*[xX](?=$|[^\w])/g;
  let match: RegExpExecArray | null;
  while ((match = explicitRegex.exec(normalized)) !== null) {
    const val = Number(match[1]);
    if (Number.isFinite(val) && val >= 1.0 && val <= 100000) {
      explicitMatches.push(val);
    }
  }

  if (explicitMatches.length >= 2) {
    return explicitMatches;
  }

  const fallbackMatches: number[] = [];
  const decimalRegex = /(?:^|[^\d.:])(\d{1,4}\.\d{2})(?=$|[^\d.:])/g;
  while ((match = decimalRegex.exec(normalized)) !== null) {
    const val = Number(match[1]);
    if (Number.isFinite(val) && val >= 1.0 && val <= 100000) {
      fallbackMatches.push(val);
    }
  }

  return explicitMatches.length > 0 ? explicitMatches : fallbackMatches;
}

// Reuse a single warm Tesseract worker across uploads so repeat scans are fast
let cachedWorkerPromise: Promise<import('tesseract.js').Worker> | null = null;

async function getWarmOcrWorker(): Promise<import('tesseract.js').Worker> {
  if (!cachedWorkerPromise) {
    cachedWorkerPromise = (async () => {
      const { createWorker } = await import('tesseract.js');
      const worker = await createWorker('eng');
      await worker.setParameters({
        tessedit_char_whitelist: '0123456789.xX \n',
      });
      return worker;
    })().catch((err) => {
      cachedWorkerPromise = null;
      throw err;
    });
  }
  return cachedWorkerPromise;
}

async function runOnDeviceOcr(
  file: File,
  startedAt: number,
  onProgress?: (stage: string) => void
): Promise<ScreenshotOcrResult> {
  onProgress?.('Scanning round history on device...');
  const img = await loadImageElement(file);
  const worker = await getWarmOcrWorker();

  // Fast pass: top 52% of portrait phone screenshots (where Aviator Round History lives)
  const fastCanvas = preprocessImageCanvas(img, true);
  const fastRes = await worker.recognize(fastCanvas);
  let numbers = parseAviatorMultipliersFromOcrText(fastRes.data.text);

  // Fallback full-frame pass only if fast top crop found < 2 multipliers
  if (numbers.length < 2) {
    const fullCanvas = preprocessImageCanvas(img, false);
    const fullRes = await worker.recognize(fullCanvas);
    const fullNums = parseAviatorMultipliersFromOcrText(fullRes.data.text);
    if (fullNums.length > numbers.length) {
      numbers = fullNums;
    }
  }

  return {
    numbers,
    orderNote: 'On-device APK OCR · top-left (newest) to bottom-right',
    engine: 'on-device-ocr',
    elapsedMs: Math.round(performance.now() - startedAt),
  };
}

/**
 * Extracts Aviator round history multipliers from a screenshot as fast as possible.
 * Compresses images before calling Vision OCR, and seamlessly falls back to a warm
 * on-device Tesseract worker inside standalone Android APKs without a backend.
 */
export async function extractNumbersFromScreenshot(
  file: File,
  apiBaseUrl: string,
  onProgress?: (stage: string) => void
): Promise<ScreenshotOcrResult> {
  const startedAt = performance.now();

  if (!file.type.startsWith('image/')) {
    throw new Error(
      'Please select a valid image file (PNG, JPG, WebP, or GIF).'
    );
  }

  const normalizedBase = apiBaseUrl.trim().replace(/\/$/, '');
  const isCapacitorNative =
    typeof window !== 'undefined' &&
    (window.location.protocol === 'capacitor:' ||
      (window.location.hostname === 'localhost' &&
        window.location.protocol === 'https:' &&
        !normalizedBase));

  if (!isCapacitorNative) {
    try {
      onProgress?.('Fast Vision OCR scanning...');
      const { base64, mimeType } = await compressImageForFastUpload(file);
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 9000);
      try {
        const response = await fetch(`${normalizedBase}/api/extract-numbers`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageBase64: base64,
            mimeType,
          }),
          signal: controller.signal,
        });

        const contentType = response.headers.get('content-type') || '';
        if (response.ok && contentType.includes('application/json')) {
          const payload = (await response.json()) as {
            numbers?: number[];
            orderNote?: string;
          };
          const nums = Array.isArray(payload.numbers)
            ? payload.numbers.filter((n) => Number.isFinite(n) && n >= 1.0)
            : [];
          if (nums.length > 0) {
            return {
              numbers: nums,
              orderNote:
                payload.orderNote || 'Top-left (newest) to bottom-right',
              engine: 'cloud-vision',
              elapsedMs: Math.round(performance.now() - startedAt),
            };
          }
        }
      } finally {
        clearTimeout(timeout);
      }
    } catch {
      // Backend unavailable or timed out -> fall through to warm on-device OCR
    }
  }

  const localResult = await runOnDeviceOcr(file, startedAt, onProgress);
  if (localResult.numbers.length === 0) {
    throw new Error(
      'No multipliers were detected in this screenshot. Try cropping closer to the Round History numbers (e.g. 1.54x, 3.49x).'
    );
  }
  return localResult;
}

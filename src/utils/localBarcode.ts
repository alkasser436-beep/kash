import { BrowserMultiFormatReader } from '@zxing/browser';
import type { CatalogProductSummary } from '../types';

interface NativeBarcodeResult {
  rawValue?: string;
}

interface NativeBarcodeDetector {
  detect(source: ImageBitmapSource): Promise<NativeBarcodeResult[]>;
}

declare global {
  interface Window {
    BarcodeDetector?: new (opts?: { formats?: string[] }) => NativeBarcodeDetector;
  }
}

let cachedDetector: NativeBarcodeDetector | null | undefined;
let cachedZxingReader: BrowserMultiFormatReader | null = null;

function getNativeDetector(): NativeBarcodeDetector | null {
  if (cachedDetector !== undefined) return cachedDetector;
  if (typeof window !== 'undefined' && typeof window.BarcodeDetector === 'function') {
    try {
      cachedDetector = new window.BarcodeDetector({
        formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf'],
      });
      return cachedDetector;
    } catch {
      cachedDetector = null;
      return null;
    }
  }
  cachedDetector = null;
  return null;
}

function getZxingReader(): BrowserMultiFormatReader {
  if (!cachedZxingReader) {
    cachedZxingReader = new BrowserMultiFormatReader();
  }
  return cachedZxingReader;
}

/**
 * Fast local barcode decoding from an existing canvas/video frame.
 * Used by the mobile camera auto-capture loop.
 */
export async function detectBarcodeFromCanvas(
  canvas: HTMLCanvasElement,
  useZxingFallback: boolean = true
): Promise<string> {
  try {
    const detector = getNativeDetector();
    if (detector) {
      try {
        const results = await detector.detect(canvas);
        const found = results.find((r) => r.rawValue && r.rawValue.trim().length >= 6);
        if (found?.rawValue) {
          return found.rawValue.trim().replace(/\s+/g, '');
        }
      } catch {
        // Fall through to ZXing if enabled
      }
    }

    if (useZxingFallback) {
      try {
        const result = getZxingReader().decodeFromCanvas(canvas);
        const text = result?.getText?.()?.trim() || '';
        if (text.length >= 6) {
          return text.replace(/\s+/g, '');
        }
      } catch {
        // No barcode in this frame
      }
    }
  } catch {
    // Ignore errors
  }
  return '';
}

/**
 * Fast local barcode decoding using native BarcodeDetector API with @zxing/browser fallback.
 * Runs fully offline inside the browser in parallel with Gemini Vision.
 */
export async function detectBarcodeLocally(imageDataUrl: string): Promise<string> {
  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Image load failed'));
      img.src = imageDataUrl;
    });

    // 1. Try native hardware-accelerated BarcodeDetector first (Chrome Android / Edge)
    const detector = getNativeDetector();
    if (detector) {
      try {
        const results = await detector.detect(img);
        const found = results.find((r) => r.rawValue && r.rawValue.trim().length >= 6);
        if (found?.rawValue) {
          return found.rawValue.trim().replace(/\s+/g, '');
        }
      } catch {
        // Continue to ZXing fallback
      }
    }

    // 2. Fallback to @zxing/browser (works on iOS Safari, Firefox, Desktop Chrome)
    try {
      const result = await getZxingReader().decodeFromImageElement(img);
      const text = result?.getText?.()?.trim() || '';
      if (text.length >= 6) {
        return text.replace(/\s+/g, '');
      }
    } catch {
      // No barcode found locally in image
    }
  } catch {
    // Ignore errors
  }
  return '';
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '') // Strip Arabic diacritics
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/**
 * Matches a scanned product against the synced Desktop catalog:
 * 1) Exact barcode match first
 * 2) Normalized (name + flavor + size) match when barcode is absent or unread
 */
export function findCatalogMatch(
  catalog: CatalogProductSummary[],
  candidate: { barcode?: string; name?: string; flavor?: string; size?: string }
): { match: CatalogProductSummary; matchType: 'barcode' | 'attributes' } | null {
  const cleanBarcode = (candidate.barcode || '').trim();
  if (cleanBarcode.length >= 4) {
    const byBarcode = catalog.find(
      (p) => p.barcode && p.barcode.trim() === cleanBarcode
    );
    if (byBarcode) {
      return { match: byBarcode, matchType: 'barcode' };
    }
  }

  const cName = normalizeText(candidate.name || '');
  if (!cName || cName.length < 2) return null;

  const cFlavor = normalizeText(candidate.flavor || '');
  const cSize = normalizeText(candidate.size || '');

  // Strict attribute match: name matches + (flavor matches if both present) + (size matches if both present)
  let best: CatalogProductSummary | null = null;
  let bestScore = 0;

  for (const item of catalog) {
    const iName = normalizeText(item.name);
    if (!iName) continue;

    const nameMatch = iName === cName || (iName.length >= 4 && cName.length >= 4 && (iName.includes(cName) || cName.includes(iName)));
    if (!nameMatch) continue;

    let score = iName === cName ? 4 : 2;
    const iFlavor = normalizeText(item.flavor);
    const iSize = normalizeText(item.size);

    if (cFlavor && iFlavor) {
      if (iFlavor === cFlavor || iFlavor.includes(cFlavor) || cFlavor.includes(iFlavor)) {
        score += 3;
      } else {
        continue; // Explicitly different flavor -> different SKU
      }
    }

    if (cSize && iSize) {
      if (iSize === cSize || iSize.includes(cSize) || cSize.includes(iSize)) {
        score += 2;
      } else {
        continue; // Explicitly different size -> different SKU
      }
    }

    if (score >= 4 && score > bestScore) {
      best = item;
      bestScore = score;
    }
  }

  return best ? { match: best, matchType: 'attributes' } : null;
}

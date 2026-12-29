import type { BarcodeFormat, Language } from '../types';

export const WEIGHT_BARCODE_PREFIX = '20';

/**
 * Calculates GS1 standard EAN-13 check digit from the first 12 numeric digits.
 */
export function computeEan13CheckDigit(digits12: string): string {
  const clean = digits12.replace(/\D/g, '').padStart(12, '0').slice(0, 12);
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const num = Number(clean[i]);
    sum += i % 2 === 0 ? num : num * 3;
  }
  const mod = sum % 10;
  return String(mod === 0 ? 0 : 10 - mod);
}

/**
 * Validates whether a string is a valid 13-digit EAN-13 barcode.
 */
export function isValidEan13(code: string): boolean {
  const clean = code.trim();
  if (!/^\d{13}$/.test(clean)) return false;
  return computeEan13CheckDigit(clean.slice(0, 12)) === clean[12];
}

/**
 * Rounds a quantity (e.g., weight in kg) to 3 decimal places to avoid float drift.
 */
export function roundQty3(val: number): number {
  return Math.round(val * 1000) / 1000;
}

/**
 * Normalizes a PLU code to exactly 5 numeric digits.
 */
export function normalizePluCode(raw: string): string {
  const digits = (raw || '').replace(/\D/g, '').slice(-5);
  return digits.padStart(5, '0');
}

/**
 * Generates the next available unique 5-digit PLU code (starting at 00101).
 */
export function generateUniquePlu(existingPlus: Set<string> = new Set()): string {
  for (let num = 101; num <= 99999; num++) {
    const candidate = String(num).padStart(5, '0');
    if (!existingPlus.has(candidate)) return candidate;
  }
  for (let num = 1; num <= 100; num++) {
    const candidate = String(num).padStart(5, '0');
    if (!existingPlus.has(candidate)) return candidate;
  }
  return String(Math.floor(1 + Math.random() * 99999)).padStart(5, '0');
}

/**
 * Encodes a variable-weight EAN-13 barcode:
 * [2-digit prefix '20'] + [5-digit PLU] + [5-digit weight in grams] + [1 check digit].
 * Example: PLU 00101 + 600g -> 2000101006003
 */
export function encodeWeightBarcode(
  pluCode: string,
  weightGrams: number,
  prefix: string = WEIGHT_BARCODE_PREFIX
): string {
  const cleanPrefix = prefix.replace(/\D/g, '').padStart(2, '0').slice(0, 2);
  const plu5 = normalizePluCode(pluCode);
  const gramsClamped = Math.max(0, Math.min(99999, Math.round(weightGrams)));
  const grams5 = String(gramsClamped).padStart(5, '0');
  const base12 = `${cleanPrefix}${plu5}${grams5}`;
  return `${base12}${computeEan13CheckDigit(base12)}`;
}

export interface ParsedWeightBarcode {
  prefix: string;
  pluCode: string;
  weightGrams: number;
  weightKg: number;
}

/**
 * Decodes a 13-digit EAN-13 variable-weight barcode starting with prefix '20'.
 * Returns null if the barcode is not a valid weight barcode.
 */
export function parseWeightBarcode(barcode: string): ParsedWeightBarcode | null {
  const clean = (barcode || '').trim();
  if (!clean.startsWith(WEIGHT_BARCODE_PREFIX)) return null;
  if (!isValidEan13(clean)) return null;
  const prefix = clean.slice(0, 2);
  const pluCode = clean.slice(2, 7);
  const weightGrams = parseInt(clean.slice(7, 12), 10);
  if (!Number.isFinite(weightGrams) || weightGrams <= 0) return null;
  return {
    prefix,
    pluCode,
    weightGrams,
    weightKg: roundQty3(weightGrams / 1000),
  };
}

/**
 * Formats a weight value in kilograms for display (e.g., "0.600 كغ" / "0.600 kg").
 */
export function formatWeight(kg: number, lang: Language = 'ar'): string {
  const safe = roundQty3(Math.max(0, kg));
  return `${safe.toFixed(3)} ${lang === 'ar' ? 'كغ' : 'kg'}`;
}

/**
 * Formats a weight value in grams for display (e.g., "600 غ" / "600 g").
 */
export function formatGrams(grams: number, lang: Language = 'ar'): string {
  const safe = Math.max(0, Math.round(grams));
  return `${safe.toLocaleString('en-US')} ${lang === 'ar' ? 'غ' : 'g'}`;
}

/**
 * Generates a unique internal-store barcode (EAN-13 with GS1 prefix 201 for in-store items, or Code128).
 */
export function generateUniqueBarcode(
  format: BarcodeFormat = 'EAN13',
  existingBarcodes: Set<string> = new Set()
): string {
  for (let attempt = 0; attempt < 200; attempt++) {
    if (format === 'EAN13') {
      // GS1 internal-use prefix "201" (reserves "20" + 5-digit PLU for variable-weight scale labels)
      const timePart = String(Date.now()).slice(-5);
      const randPart = String(Math.floor(Math.random() * 10000)).padStart(4, '0');
      const base12 = `201${timePart}${randPart}`;
      const code = `${base12}${computeEan13CheckDigit(base12)}`;
      if (!existingBarcodes.has(code)) return code;
    } else {
      const timePart = String(Date.now()).slice(-5);
      const randPart = String(Math.floor(Math.random() * 10000)).padStart(4, '0');
      const code = `RS${timePart}${randPart}`;
      if (!existingBarcodes.has(code)) return code;
    }
  }
  // Guaranteed fallback
  const fallbackBase = `201${String(Date.now()).slice(-9).padStart(9, '0')}`;
  return `${fallbackBase}${computeEan13CheckDigit(fallbackBase)}`;
}

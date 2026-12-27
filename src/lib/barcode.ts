// Barcode normalization, duplicate-scan detection, and catalog uniqueness helpers.

export interface BarcodeAnalysisResult {
  status: 'empty' | 'valid' | 'duplicate_scan' | 'concatenated_scan' | 'invalid';
  code: string;
  raw: string;
  message?: string;
}

export interface BarcodeProductCandidate {
  id: string;
  name: string;
  barcode: string | null;
}

const VALID_BARCODE_PATTERN = /^[A-Za-z0-9._-]{4,48}$/;
const MAX_SINGLE_NUMERIC_BARCODE_LENGTH = 18;

// Finds the repeating base barcode when an HID scanner fires multiple times into one input.
function extractRepeatedBarcodeUnit(raw: string): string | null {
  const len = raw.length;
  for (let repeats = 2; repeats <= 4; repeats++) {
    if (len % repeats !== 0) continue;
    const unitLen = len / repeats;
    if (unitLen < 4 || unitLen > 24) continue;
    const unit = raw.slice(0, unitLen);
    if (!VALID_BARCODE_PATTERN.test(unit)) continue;
    if (unit.repeat(repeats) !== raw) continue;
    // Avoid misclassifying valid 12-digit numeric barcodes or uniform codes as doubled scans.
    const distinctChars = new Set(unit).size;
    const isNumericOnly = /^\d+$/.test(raw);
    if ((len >= 16 && distinctChars >= 2) || (!isNumericOnly && unitLen >= 6 && distinctChars >= 2)) {
      return unit;
    }
  }
  return null;
}

// Detects repeated or concatenated HID barcode scans and validates single barcode format.
export function analyzeBarcodeInput(rawInput: string): BarcodeAnalysisResult {
  const raw = rawInput.trim();
  if (!raw) {
    return { status: 'empty', code: '', raw };
  }

  const repeatedUnit = extractRepeatedBarcodeUnit(raw);
  if (repeatedUnit) {
    return {
      status: 'duplicate_scan',
      code: repeatedUnit,
      raw,
      message: `Duplicate scan detected ("${repeatedUnit}" scanned multiple times). Kept single barcode.`,
    };
  }

  if (/^\d+$/.test(raw) && raw.length > MAX_SINGLE_NUMERIC_BARCODE_LENGTH) {
    return {
      status: 'concatenated_scan',
      code: '',
      raw,
      message: 'Multiple barcodes detected in one input. Please clear and scan one barcode at a time.',
    };
  }

  if (!VALID_BARCODE_PATTERN.test(raw)) {
    return {
      status: 'invalid',
      code: '',
      raw,
      message: 'Barcode must be 4 to 48 alphanumeric or dash characters.',
    };
  }

  return { status: 'valid', code: raw, raw };
}

// Finds an existing product that already uses the given barcode, excluding an optional product ID.
export function findDuplicateProductBarcode<T extends BarcodeProductCandidate>(
  products: T[],
  barcode: string,
  excludeProductId?: string
): T | null {
  const normalized = barcode.trim().toLowerCase();
  if (!normalized) return null;
  return (
    products.find(
      (p) =>
        p.id !== excludeProductId &&
        Boolean(p.barcode) &&
        p.barcode!.trim().toLowerCase() === normalized
    ) ?? null
  );
}
